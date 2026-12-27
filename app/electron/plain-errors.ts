import type { PlainError } from "../shared/types.ts";

function codeOf(error: unknown): string | null {
  if (typeof error === "object" && error !== null && "code" in error && typeof (error as { code: unknown }).code === "string") {
    return (error as { code: string }).code;
  }
  return null;
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "";
}

export function isCanceledError(error: unknown): boolean {
  return /was canceled/.test(messageOf(error));
}

export function isMemoryError(error: unknown): boolean {
  return /out of memory|cannot allocate memory|bad_alloc|\bENOMEM\b|\bKilled\b/.test(messageOf(error));
}

export function isContainerError(error: unknown): boolean {
  const code = codeOf(error);
  return (
    code === "compose" ||
    code === "health_check" ||
    code === "nodeodm" ||
    code === "docker_socket" ||
    code === "docker_context" ||
    code === "image_pull"
  );
}

function looksLikeACommand(text: string): boolean {
  return /\b(orb|orbctl|docker|brew|npm|npx|sudo)\b/.test(text);
}

export function plainError(error: unknown): PlainError {
  const code = codeOf(error) ?? "unknown";
  const message = messageOf(error);
  if (code === "orbstack") {
    return {
      code,
      title: "OrbStack is not running",
      detail: "OrbStack is installed, but it is not running. Retry starts it.",
    };
  }
  if (code === "docker_socket") {
    return {
      code,
      title: "OrbStack stopped",
      detail: "OrbStack stopped before the processing engine could connect. Retry starts it again.",
    };
  }
  if (code === "image_pull") {
    return {
      code,
      title: "The processing engine could not be prepared",
      detail: "The terrain engine could not be downloaded. Check that this Mac is online, then retry.",
    };
  }
  if (code === "compose" && /previous workspace folder/.test(message)) {
    return {
      code,
      title: "The processing engine is using the previous workspace",
      detail: message,
    };
  }
  if (code === "compose" || code === "health_check" || code === "nodeodm" || code === "docker_context") {
    return {
      code,
      title: "The processing engine stopped",
      detail: "The local terrain engine stopped. Retry checks OrbStack and starts the engine again.",
    };
  }
  if (code === "preflight" || code === "preflight_blocked") {
    if (/no \.jpg|no \.jpeg|no JPEG/i.test(message)) {
      return {
        code,
        title: "No JPEG photos",
        detail: "This folder has no JPEG photos. Choose a folder of drone pictures.",
      };
    }
    if (/GPS/i.test(message)) {
      return {
        code,
        title: "Photos are missing GPS",
        detail: "Some photos are missing GPS locations, so the terrain job cannot start.",
      };
    }
    if (/cannot read|ENOENT|not a director/i.test(message)) {
      return {
        code,
        title: "That folder cannot be read",
        detail: "Choose a folder of drone photos.",
      };
    }
    return {
      code,
      title: "That folder cannot be used",
      detail: "Choose a folder of drone photos.",
    };
  }
  if (isMemoryError(error)) {
    return {
      code: "memory",
      title: "This Mac ran out of memory",
      detail: "The terrain job ran out of memory and stopped. Close other large apps, then retry.",
    };
  }
  if (code === "zero_copy") {
    return {
      code,
      title: "The photos could not be used in place",
      detail: "The photos could not be read in place. Nothing was copied. Retry, or choose the folder again.",
    };
  }
  const first = message.split("\n").map((line) => line.trim()).find((line) => line.length > 0) ?? "The terrain job failed.";
  if (looksLikeACommand(first)) {
    return {
      code,
      title: "The terrain job failed",
      detail: "The terrain job stopped. Retry checks the processing engine and runs it again.",
    };
  }
  const detail = first.length > 240 ? `${first.slice(0, 237)}…` : first;
  return { code, title: "The terrain job failed", detail };
}

export function containerRecoveredError(restarted: boolean): PlainError {
  if (restarted) {
    return {
      code: "container",
      title: "The processing engine stopped",
      detail: "The terrain engine stopped during the job. It has been started again. Retry the job.",
    };
  }
  return {
    code: "container",
    title: "The processing engine stopped",
    detail: "The terrain engine stopped and could not be started again. Retry checks OrbStack once more.",
  };
}

export function folderError(message: string): PlainError {
  return { code: "folder", title: "That folder cannot be used", detail: message };
}

export function noJpegError(): PlainError {
  return {
    code: "preflight",
    title: "No JPEG photos",
    detail: "This folder has no JPEG photos. Choose a folder of drone pictures.",
  };
}
