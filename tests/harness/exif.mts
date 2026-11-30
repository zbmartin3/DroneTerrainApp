/**
 * Promoted to pipeline/src/exif.ts. This module re-exports that reader so the
 * M0 harness keeps its import path and the same O_RDONLY behavior.
 */
export { readCameraFrame, type CameraFrame } from "../../pipeline/src/exif.ts";
