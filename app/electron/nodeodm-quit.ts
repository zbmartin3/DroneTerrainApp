export interface QuitShutdown {
  readonly viewerOnly: boolean;
  readonly shutdown: () => Promise<unknown>;
  readonly exit: () => void;
  readonly timeoutMs?: number;
}

/**
 * Delay process exit until the shared NodeODM safety check finishes.
 * A second quit request is ignored. The timeout exits even if the check hangs.
 */
export function createQuitGate(options: QuitShutdown): {
  begin: () => Promise<void>;
  started: () => boolean;
} {
  let started = false;
  return {
    started: () => started,
    begin: async () => {
      if (started) return;
      started = true;
      if (options.viewerOnly) {
        options.exit();
        return;
      }
      const timeoutMs = options.timeoutMs ?? 8_000;
      let finished = false;
      const finish = (): void => {
        if (finished) return;
        finished = true;
        options.exit();
      };
      const timer = setTimeout(finish, timeoutMs);
      try {
        await options.shutdown();
      } catch {
        // Quit still proceeds. The container is left as the safety check decided.
      } finally {
        clearTimeout(timer);
        finish();
      }
    },
  };
}
