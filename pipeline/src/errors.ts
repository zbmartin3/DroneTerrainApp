/**
 * Typed failures for OrbStack, Docker, NodeODM, preflight, and jobs.
 * Each code is stable so Electron main can branch on it later.
 */

export class PipelineError extends Error {
  readonly code: string;

  constructor(code: string, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = new.target.name;
    this.code = code;
  }
}

export class OrbStackError extends PipelineError {
  constructor(message: string, options?: { cause?: unknown }) {
    super("orbstack", message, options);
  }
}

export class DockerSocketError extends PipelineError {
  constructor(message: string, options?: { cause?: unknown }) {
    super("docker_socket", message, options);
  }
}

export class DockerContextError extends PipelineError {
  constructor(message: string, options?: { cause?: unknown }) {
    super("docker_context", message, options);
  }
}

export class ImagePullError extends PipelineError {
  constructor(message: string, options?: { cause?: unknown }) {
    super("image_pull", message, options);
  }
}

export class ComposeError extends PipelineError {
  constructor(message: string, options?: { cause?: unknown }) {
    super("compose", message, options);
  }
}

export class HealthCheckError extends PipelineError {
  constructor(message: string, options?: { cause?: unknown }) {
    super("health_check", message, options);
  }
}

export class PreflightError extends PipelineError {
  constructor(message: string, options?: { cause?: unknown }) {
    super("preflight", message, options);
  }
}

/** Missing GPS or an empty folder. Job submission must not continue. */
export class PreflightBlockedError extends PipelineError {
  constructor(message: string, options?: { cause?: unknown }) {
    super("preflight_blocked", message, options);
  }
}

export class ZeroCopyError extends PipelineError {
  constructor(message: string, options?: { cause?: unknown }) {
    super("zero_copy", message, options);
  }
}

export class NodeOdmError extends PipelineError {
  constructor(message: string, options?: { cause?: unknown }) {
    super("nodeodm", message, options);
  }
}

export class JobError extends PipelineError {
  constructor(message: string, options?: { cause?: unknown }) {
    super("job", message, options);
  }
}

/** Cancel was asked for a task that already reached COMPLETED or FAILED. */
export class CancelRefusedError extends JobError {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
  }
}
