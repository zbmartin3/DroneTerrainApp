import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/** Same schema as logs/m0-qa/fixture-fingerprint.json, plus nlink checked by the caller. */
export interface FingerprintFile {
  readonly name: string;
  readonly bytes: number;
  readonly mtime_iso: string;
  readonly sha256: string;
  readonly nlink: number;
}

export interface DirectoryFingerprint {
  readonly source_dir: string;
  readonly files: readonly FingerprintFile[];
}

/** SHA-256 each regular file with O_RDONLY. Does not write, copy, or hardlink. */
export function fingerprintDirectory(sourceDir: string): DirectoryFingerprint {
  const resolved = path.resolve(sourceDir);
  const names = fs.readdirSync(resolved).sort();
  const files = names.map((name) => {
    const filePath = path.join(resolved, name);
    const linked = fs.lstatSync(filePath);
    if (!linked.isFile() || linked.isSymbolicLink()) {
      throw new Error(`${filePath} is not a regular file`);
    }
    const hash = createHash("sha256");
    const handle = fs.openSync(filePath, "r");
    try {
      const buffer = Buffer.alloc(1024 * 1024);
      let position = 0;
      while (true) {
        const read = fs.readSync(handle, buffer, 0, buffer.length, position);
        if (read <= 0) break;
        hash.update(buffer.subarray(0, read));
        position += read;
      }
    } finally {
      fs.closeSync(handle);
    }
    return {
      name,
      bytes: linked.size,
      mtime_iso: linked.mtime.toISOString(),
      sha256: hash.digest("hex"),
      nlink: linked.nlink,
    };
  });
  return { source_dir: resolved, files };
}

export function fingerprintDocument(fingerprint: DirectoryFingerprint): string {
  return `${JSON.stringify(
    {
      source_dir: fingerprint.source_dir,
      files: fingerprint.files.map((file) => ({
        name: file.name,
        bytes: file.bytes,
        mtime_iso: file.mtime_iso,
        sha256: file.sha256,
      })),
    },
    null,
    2,
  )}\n`;
}
