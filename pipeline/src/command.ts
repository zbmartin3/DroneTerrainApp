import { execFile } from "node:child_process";

export interface CommandResult {
  readonly stdout: string;
  readonly stderr: string;
}

/**
 * Non-zero exit or a failed spawn. `exitCode` is set when the process ran
 * and exited. `spawnCode` is set when the binary could not be executed
 * (`ENOENT`, `EACCES`, and other spawn errors). Stdout and stderr are the
 * streams captured by the callback, including when the exit code is non-zero.
 */
export class CommandError extends Error {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number | null;
  readonly spawnCode: string | null;

  constructor(
    message: string,
    captured: {
      readonly stdout: string;
      readonly stderr: string;
      readonly exitCode: number | null;
      readonly spawnCode: string | null;
    },
  ) {
    super(message);
    this.name = "CommandError";
    this.stdout = captured.stdout;
    this.stderr = captured.stderr;
    this.exitCode = captured.exitCode;
    this.spawnCode = captured.spawnCode;
  }
}

const MAX_BUFFER = 32 * 1024 * 1024;

/**
 * Run a command without a shell. Rejects with CommandError on a non-zero
 * exit or when the binary cannot be spawned.
 */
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
        const out = stdout ?? "";
        const err = stderr ?? "";
        if (error) {
          const failed = error as Error & { stdout?: string; stderr?: string; code?: number | string };
          const code = failed.code;
          const detail = [failed.stderr, failed.stdout, failed.message].filter(Boolean).join("\n");
          reject(
            new CommandError(`${command} ${args.join(" ")} failed: ${detail}`, {
              stdout: out,
              stderr: err,
              exitCode: typeof code === "number" ? code : null,
              spawnCode: typeof code === "string" ? code : null,
            }),
          );
          return;
        }
        resolve({ stdout: out, stderr: err });
      },
    );
  });
}

export type CommandRunner = typeof runCommand;

export async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
