import type { RobustExtent } from "../../shared/frame.ts";

export interface MeshPayload {
  imageIndex: number;
  chunkIndex: number;
  chunkCount: number;
  position: Float32Array;
  normal: Float32Array | null;
  uv: Float32Array | null;
}

export type WorkerInbound =
  | { type: "bytes"; buffer: ArrayBuffer }
  | { type: "finish" }
  | { type: "cancel" };

export type WorkerOutbound =
  | { type: "ready" }
  | { type: "extent"; extent: RobustExtent }
  | { type: "image"; index: number; bitmap: ImageBitmap }
  | ({ type: "mesh" } & MeshPayload)
  | { type: "done"; vertices: number }
  | { type: "error"; message: string };
