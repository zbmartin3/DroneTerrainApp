import type { OdmOption } from "./nodeodm.ts";
import type { JobPreset } from "./metadata.ts";

/**
 * ODM options for one NodeODM task.
 *
 * The container is limited to 12 CPUs and 32 GB (compose mem_limit / cpus).
 * The host is an 18-core Apple M5 Pro with 64 GB. These presets stay inside
 * that container ceiling for a 100-photo job: no `ultra` feature or point-cloud
 * quality, mesh size capped, and `max-concurrency` at 12 rather than the VM's 18.
 * `pc-quality: high|ultra` is the option that blows past 32 GB on 100+ photos,
 * so high_detail stops at `medium`.
 *
 * `gltf: true` is always set. NodeODM `skipPostProcessing` is also set by the
 * job runner so the extra entwine/COG step does not compete for the 32 GB.
 * That flag is not an ODM option; the glTF file is written by ODM itself.
 *
 * `use-3dmesh` stays false. The product is a terrain mesh, and a full Poisson
 * 3D mesh is the stage that fails or OOMs on a thin strip and on 100+ photos
 * inside 32 GB. high_detail is a dense 2.5D terrain mesh, not the fast orthophoto shortcut.
 *
 * `matcher-neighbors: 0` skips GPS pre-matching and pairs every image. That
 * keeps the unpaired east-end frames of a 2-line strip, and at 100 photos the
 * pair count is still small.
 */
export interface PresetDefinition {
  readonly preset: JobPreset;
  readonly summary: string;
  readonly options: readonly OdmOption[];
}

const FAST_PREVIEW: readonly OdmOption[] = [
  { name: "gltf", value: true },
  { name: "fast-orthophoto", value: true },
  { name: "feature-quality", value: "low" },
  { name: "feature-type", value: "dspsift" },
  { name: "pc-quality", value: "low" },
  { name: "mesh-size", value: 100000 },
  { name: "mesh-octree-depth", value: 8 },
  { name: "orthophoto-resolution", value: 5 },
  { name: "max-concurrency", value: 12 },
  { name: "min-num-features", value: 8000 },
  { name: "matcher-type", value: "flann" },
  { name: "matcher-neighbors", value: 0 },
  { name: "use-hybrid-bundle-adjustment", value: true },
  { name: "auto-boundary", value: true },
  { name: "texturing-skip-global-seam-leveling", value: true },
  { name: "texturing-single-material", value: true },
  { name: "use-3dmesh", value: false },
  { name: "skip-3dmodel", value: false },
];

const HIGH_DETAIL: readonly OdmOption[] = [
  { name: "gltf", value: true },
  { name: "fast-orthophoto", value: false },
  { name: "feature-quality", value: "high" },
  { name: "feature-type", value: "dspsift" },
  { name: "pc-quality", value: "medium" },
  { name: "pc-filter", value: 2.5 },
  { name: "mesh-size", value: 300000 },
  { name: "mesh-octree-depth", value: 11 },
  { name: "orthophoto-resolution", value: 2 },
  { name: "max-concurrency", value: 12 },
  { name: "min-num-features", value: 12000 },
  { name: "matcher-type", value: "flann" },
  { name: "matcher-neighbors", value: 0 },
  { name: "use-hybrid-bundle-adjustment", value: true },
  { name: "auto-boundary", value: true },
  { name: "texturing-skip-global-seam-leveling", value: false },
  { name: "texturing-single-material", value: true },
  { name: "use-3dmesh", value: false },
  { name: "skip-3dmodel", value: false },
];

export const PRESETS: Readonly<Record<JobPreset, PresetDefinition>> = {
  fast_preview: {
    preset: "fast_preview",
    summary:
      "Fast 2.5D preview: fast-orthophoto, low features, 100k faces, 5 cm orthophoto, seam leveling skipped.",
    options: FAST_PREVIEW,
  },
  high_detail: {
    preset: "high_detail",
    summary:
      "Dense 2.5D terrain: high features, medium point cloud (32 GB ceiling for 100+ photos), 300k faces, 2 cm orthophoto.",
    options: HIGH_DETAIL,
  },
};

export function presetOptions(preset: JobPreset): readonly OdmOption[] {
  return PRESETS[preset].options;
}
