import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { runCommand } from "./command.ts";
import { ZeroCopyError } from "./errors.ts";
import { NodeOdmClient, type OdmOption, type TaskInfo } from "./nodeodm.ts";
import { CONTAINER_DATA, CONTAINER_TMP, RUNTIME_DIR } from "./paths.ts";

export interface SymlinkRecord {
  readonly name: string;
  readonly target: string;
  readonly symlink: boolean;
  readonly size: number | null;
}

export interface IngestResult {
  readonly uuid: string;
  readonly sourceDir: string;
  readonly deviceIds: { readonly tmp: number; readonly data: number };
  readonly beforeCommit: readonly SymlinkRecord[];
  readonly afterCommit: readonly SymlinkRecord[];
  readonly taskInfo: TaskInfo;
}

const JPEG_NAME = /^[^/\\]+\.jpe?g$/i;

export function listJpegNames(sourceDir: string): string[] {
  const resolved = path.resolve(sourceDir);
  let names: string[];
  try {
    names = fs.readdirSync(resolved);
  } catch (error) {
    throw new ZeroCopyError(`cannot read source_dir ${resolved}`, { cause: error });
  }
  return names.filter((name) => JPEG_NAME.test(name)).sort();
}

function containerPython(containerId: string, script: string, env: Readonly<Record<string, string>>): Promise<string> {
  const args = ["exec"];
  for (const [key, value] of Object.entries(env)) args.push("-e", `${key}=${value}`);
  args.push(containerId, "python3", "-c", script);
  return runCommand("docker", args).then((result) => result.stdout);
}

const LIST_SCRIPT = `
import json, os
directory = os.environ["CHECK_DIR"]
rows = []
for name in sorted(os.listdir(directory)):
    if name == "body.json":
        continue
    full = os.path.join(directory, name)
    link = os.path.islink(full)
    rows.append({
        "name": name,
        "target": os.readlink(full) if link else None,
        "symlink": link,
        "size": os.path.getsize(full) if link or os.path.isfile(full) else None,
    })
print(json.dumps(rows))
`;

function parseRecords(stdout: string, label: string): SymlinkRecord[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch (error) {
    throw new ZeroCopyError(`${label} did not return JSON: ${stdout}`, { cause: error });
  }
  if (!Array.isArray(parsed)) throw new ZeroCopyError(`${label} did not return a list`);
  return parsed.map((item) => {
    const record = item as { name?: unknown; target?: unknown; symlink?: unknown; size?: unknown };
    if (typeof record.name !== "string" || typeof record.symlink !== "boolean") {
      throw new ZeroCopyError(`${label} returned a bad row`);
    }
    return {
      name: record.name,
      target: typeof record.target === "string" ? record.target : "",
      symlink: record.symlink,
      size: typeof record.size === "number" ? record.size : null,
    };
  });
}

function assertAllSymlinks(records: readonly SymlinkRecord[], sourceDir: string, label: string): void {
  if (records.length === 0) throw new ZeroCopyError(`${label}: no image symlinks`);
  for (const record of records) {
    const expected = path.join(sourceDir, record.name);
    if (!record.symlink) {
      throw new ZeroCopyError(`${label}: ${record.name} is not a symlink (zero-copy failed)`);
    }
    if (path.resolve(record.target) !== path.resolve(expected)) {
      throw new ZeroCopyError(`${label}: ${record.name} points at ${record.target}, expected ${expected}`);
    }
  }
}

async function deviceIds(containerId: string): Promise<{ tmp: number; data: number }> {
  const stdout = await containerPython(
    containerId,
    "import json,os; print(json.dumps({'tmp': os.stat('/var/www/tmp').st_dev, 'data': os.stat('/var/www/data').st_dev}))",
    {},
  );
  const parsed = JSON.parse(stdout) as { tmp: number; data: number };
  return parsed;
}

/**
 * Put source JPEGs on a NodeODM task without uploading or copying bytes.
 * Symlinks are created in the upload directory. Commit renames that directory
 * onto the task images folder because both paths are the runtime bind.
 */
export async function ingestZeroCopy(input: {
  readonly client: NodeOdmClient;
  readonly containerId: string;
  readonly sourceDir: string;
  readonly options: readonly OdmOption[];
  readonly name: string;
  readonly uuid?: string;
}): Promise<IngestResult> {
  const sourceDir = path.resolve(input.sourceDir);
  const names = listJpegNames(sourceDir);
  if (names.length === 0) throw new ZeroCopyError(`no JPEG files in ${sourceDir}`);
  const uuid = input.uuid ?? randomUUID();
  const devices = await deviceIds(input.containerId);
  if (devices.tmp !== devices.data) {
    throw new ZeroCopyError(
      `/var/www/tmp device ${devices.tmp} differs from /var/www/data device ${devices.data}; commit would copy symlink targets`,
    );
  }

  await input.client.initTask(uuid, input.name, input.options);

  for (const name of names) {
    const target = path.join(sourceDir, name);
    const dest = `${CONTAINER_TMP}/${uuid}/${name}`;
    try {
      await runCommand("docker", ["exec", input.containerId, "ln", "-s", target, dest]);
    } catch (error) {
      throw new ZeroCopyError(`failed to symlink ${name}`, { cause: error });
    }
  }

  const beforeStdout = await containerPython(input.containerId, LIST_SCRIPT, {
    CHECK_DIR: `${CONTAINER_TMP}/${uuid}`,
  });
  const beforeCommit = parseRecords(beforeStdout, "upload directory");
  assertAllSymlinks(beforeCommit, sourceDir, "upload directory");

  await input.client.commitTask(uuid);

  const imagesDir = path.join(RUNTIME_DIR, uuid, "images");
  const deadline = Date.now() + 60_000;
  let afterCommit: SymlinkRecord[] = [];
  while (Date.now() < deadline) {
    if (fs.existsSync(imagesDir)) {
      const entries = fs.readdirSync(imagesDir).filter((name) => name !== "body.json").sort();
      afterCommit = entries.map((name) => {
        const full = path.join(imagesDir, name);
        const stat = fs.lstatSync(full);
        return {
          name,
          target: stat.isSymbolicLink() ? fs.readlinkSync(full) : "",
          symlink: stat.isSymbolicLink(),
          size: stat.isSymbolicLink() ? fs.statSync(full).size : stat.size,
        };
      });
      if (afterCommit.length === names.length) break;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  assertAllSymlinks(afterCommit, sourceDir, "task images directory");
  if (afterCommit.length !== names.length) {
    throw new ZeroCopyError(
      `task images directory has ${afterCommit.length} symlinks, expected ${names.length}`,
    );
  }

  const taskInfo = await input.client.taskInfo(uuid);
  if (taskInfo.imagesCount !== names.length) {
    throw new ZeroCopyError(
      `NodeODM imagesCount is ${taskInfo.imagesCount}, expected ${names.length} for ${uuid}`,
    );
  }
  return { uuid, sourceDir, deviceIds: devices, beforeCommit, afterCommit, taskInfo };
}

export function containerImagesPath(uuid: string): string {
  return `${CONTAINER_DATA}/${uuid}/images`;
}
