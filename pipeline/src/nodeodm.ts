import { NodeOdmError } from "./errors.ts";
import { NODEODM_URL } from "./paths.ts";

export interface OdmOption {
  readonly name: string;
  readonly value: string | number | boolean;
}

export interface HttpExchange {
  readonly method: string;
  readonly path: string;
  readonly requestBytes: number;
  readonly requestContentType: string | null;
  readonly responseStatus: number;
  readonly responseBytes: number;
  /** True when the request body contains a JPEG SOI marker (FF D8 FF). */
  readonly jpegMagicInRequest: boolean;
}

export interface TaskInfo {
  readonly uuid: string;
  readonly statusCode: number;
  readonly progress: number;
  readonly imagesCount: number;
  readonly processingTimeMs: number;
  readonly errorMessage: string | null;
  readonly raw: unknown;
}

const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);

function containsJpegMagic(body: Buffer): boolean {
  return body.includes(JPEG_MAGIC);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/**
 * NodeODM HTTP client. It has no image-upload method. Callers that need
 * images on disk use symlinks and /task/new/init + /task/new/commit.
 */
export class NodeOdmClient {
  readonly exchanges: HttpExchange[] = [];
  private readonly baseUrl: string;

  constructor(baseUrl: string = NODEODM_URL) {
    this.baseUrl = baseUrl;
  }

  requestBytes(): number {
    return this.exchanges.reduce((sum, exchange) => sum + exchange.requestBytes, 0);
  }

  jpegBytesSent(): boolean {
    return this.exchanges.some((exchange) => exchange.jpegMagicInRequest);
  }

  async request(
    method: string,
    requestPath: string,
    body?: Buffer | string,
    headers?: Readonly<Record<string, string>>,
  ): Promise<{ status: number; body: Buffer; json: unknown | null }> {
    const payload = body === undefined ? Buffer.alloc(0) : Buffer.isBuffer(body) ? body : Buffer.from(body);
    const requestHeaders = new Headers(headers);
    if (payload.length > 0 && !requestHeaders.has("content-type")) {
      requestHeaders.set("content-type", "application/x-www-form-urlencoded");
    }
    let response: Response;
    try {
      response = await fetch(`${this.baseUrl}${requestPath}`, {
        method,
        headers: requestHeaders,
        body: method === "GET" || method === "HEAD" || payload.length === 0 ? undefined : payload,
      });
    } catch (error) {
      throw new NodeOdmError(`${method} ${requestPath} failed`, { cause: error });
    }
    const responseBody = Buffer.from(await response.arrayBuffer());
    this.exchanges.push({
      method,
      path: requestPath,
      requestBytes: payload.length,
      requestContentType: requestHeaders.get("content-type"),
      responseStatus: response.status,
      responseBytes: responseBody.length,
      jpegMagicInRequest: containsJpegMagic(payload),
    });
    let json: unknown | null = null;
    const type = response.headers.get("content-type") ?? "";
    if (type.includes("json") || responseBody.length === 0 || responseBody[0] === 0x7b || responseBody[0] === 0x5b) {
      try {
        json = JSON.parse(responseBody.toString("utf8")) as unknown;
      } catch {
        json = null;
      }
    }
    return { status: response.status, body: responseBody, json };
  }

  async initTask(
    uuid: string,
    name: string,
    options: readonly OdmOption[],
    skipPostProcessing = true,
  ): Promise<void> {
    // NodeODM's init route uses multer().none(), which reads multipart fields
    // and ignores application/x-www-form-urlencoded. No file parts are sent.
    const form = encodeMultipart({
      name,
      options: JSON.stringify(options),
      skipPostProcessing: skipPostProcessing ? "true" : "false",
    });
    const result = await this.request("POST", "/task/new/init", form.body, {
      "content-type": form.contentType,
      "set-uuid": uuid,
    });
    const record = asRecord(result.json);
    if (result.status !== 200 || record === null || record.uuid !== uuid) {
      const error = record?.error;
      throw new NodeOdmError(
        `task init failed (${result.status}): ${typeof error === "string" ? error : result.body.toString("utf8")}`,
      );
    }
  }

  async commitTask(uuid: string): Promise<void> {
    const result = await this.request("POST", `/task/new/commit/${uuid}`);
    const record = asRecord(result.json);
    if (result.status !== 200 || record === null || record.uuid !== uuid) {
      const error = record?.error;
      throw new NodeOdmError(
        `task commit failed (${result.status}): ${typeof error === "string" ? error : result.body.toString("utf8")}`,
      );
    }
  }

  async taskInfo(uuid: string): Promise<TaskInfo> {
    const result = await this.request("GET", `/task/${uuid}/info`);
    const record = asRecord(result.json);
    if (result.status !== 200 || record === null) {
      throw new NodeOdmError(`task info failed (${result.status}) for ${uuid}`);
    }
    const status = asRecord(record.status);
    const code = status?.code;
    if (typeof record.uuid !== "string" || typeof code !== "number") {
      throw new NodeOdmError(`task info for ${uuid} is missing uuid or status`);
    }
    const errorMessage = typeof status?.errorMessage === "string" ? status.errorMessage : null;
    return {
      uuid: record.uuid,
      statusCode: code,
      progress: typeof record.progress === "number" ? record.progress : 0,
      imagesCount: typeof record.imagesCount === "number" ? record.imagesCount : 0,
      processingTimeMs: typeof record.processingTime === "number" ? record.processingTime : -1,
      errorMessage,
      raw: result.json,
    };
  }

  async taskOutput(uuid: string, line = 0): Promise<string> {
    const result = await this.request("GET", `/task/${uuid}/output?line=${line}`);
    if (result.status !== 200) throw new NodeOdmError(`task output failed (${result.status}) for ${uuid}`);
    return result.body.toString("utf8");
  }

  async cancelTask(uuid: string): Promise<void> {
    const result = await this.request(
      "POST",
      "/task/cancel",
      JSON.stringify({ uuid }),
      { "content-type": "application/json" },
    );
    const record = asRecord(result.json);
    if (result.status !== 200 || record?.success !== true) {
      const error = record?.error;
      throw new NodeOdmError(
        `task cancel failed (${result.status}): ${typeof error === "string" ? error : result.body.toString("utf8")}`,
      );
    }
  }
}

export const TASK_STATUS = {
  QUEUED: 10,
  RUNNING: 20,
  FAILED: 30,
  COMPLETED: 40,
  CANCELED: 50,
} as const;

function encodeMultipart(fields: Readonly<Record<string, string>>): { body: Buffer; contentType: string } {
  const boundary = `----DroneTerrain${Date.now().toString(16)}`;
  const chunks: Buffer[] = [];
  for (const [key, value] of Object.entries(fields)) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`,
      ),
    );
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return { body: Buffer.concat(chunks), contentType: `multipart/form-data; boundary=${boundary}` };
}
