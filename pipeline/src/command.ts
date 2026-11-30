import { execFile } from "node:child_process";

export interface CommandResult {
  readonly stdout: string;
  readonly stderr: string;
}

const MAX_BUFFER = 32 * 1024 * 1024;

/** Run a command without a shell. Rejects on non-zero exit. */
export function runCommand(
  command: string,
  args: readonly string[],
  options?: { readonly cwd?: string; readonly env?: NodeJS.ProcessEnv },
): Promise<CommandResult> {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      [...args],
      {
        cwd: options?.cwd,
        env: options?.env ?? process.env,
        maxBuffer: MAX_BUFFER,
        encoding: "utf8",
      },
      (error, stdout, stderr) => {
        if (error) {
          const failed = error as Error & { stdout?: string; stderr?: string; code?: number | string };
          const detail = [failed.stderr, failed.stdout, failed.message].filter(Boolean).join("\n");
          reject(new Error(`${command} ${args.join(" ")} failed: ${detail}`));
          return;
        }
        resolve({ stdout: stdout ?? "", stderr: stderr ?? "" });
      },
    );
  });
}

export async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
