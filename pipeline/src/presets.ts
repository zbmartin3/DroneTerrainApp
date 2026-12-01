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
 * `matcher-neighbors: 0` skips GPS pre-matching and pairs every image. At 100
 * photos the pair count is still small. Pairing alone did not keep the east
 * end of this fixture: with `feature-quality: low`, OpenSfM stopped at 14
 * images and never added DJI_0035–DJI_0040. fast_preview now asks for high
 * features and triangulation SfM so those frames stay in one 20-image model.
 * `gps-accuracy: 1` keeps the vertical range stable. At the default of 3 m
 * the full Y extent wandered from about 41 m to 47 m because a low edge
 * skirt appeared on some runs.
 *
 * fast_preview also turns `fast-orthophoto` off. That shortcut builds the
 * 2.5D mesh from the sparse cloud (~1.1k points here). The mesh was a
 * ~65 x 111 m strip, and on some runs the interior dropped into a ~20 m bowl.
 * A low-quality dense cloud is what keeps the open field on the west and the
 * canopy on the east. `pc-quality: low`, a 100k vertex cap, octree depth 8,
 * `skip-3dmodel`, and a 5 cm orthophoto keep the Poisson mesh off the clock.
 * ODM still packs the 2.5D atlas up to 8192 on a side (~29 MB). fast_preview
 * embeds that image with the long side capped at 3072. The cap resamples
 * texels only. high_detail is unchanged.
 */
export interface PresetDefinition {
  readonly preset: JobPreset;
  readonly summary: string;
  readonly options: readonly OdmOption[];
  /**
   * Longest side of textures embedded in the preview glb. Null embeds the
   * ODM image unchanged. This does not move vertices. ODM has no texture-size
   * option; a full-site packed atlas is already about 29 MB before the mesh.
   */
  readonly maxTextureEdge: number | null;
}

const FAST_PREVIEW: readonly OdmOption[] = [
  { name: "gltf", value: true },
  { name: "fast-orthophoto", value: false },
  { name: "feature-quality", value: "high" },
  { name: "feature-type", value: "dspsift" },
  { name: "pc-quality", value: "low" },
  { name: "gps-accuracy", value: 1 },
  { name: "mesh-size", value: 100000 },
  { name: "mesh-octree-depth", value: 8 },
  { name: "orthophoto-resolution", value: 5 },
  { name: "max-concurrency", value: 12 },
  { name: "min-num-features", value: 12000 },
  { name: "matcher-type", value: "flann" },
  { name: "matcher-neighbors", value: 0 },
  { name: "sfm-algorithm", value: "triangulation" },
  { name: "use-hybrid-bundle-adjustment", value: true },
  { name: "auto-boundary", value: true },
  { name: "texturing-skip-global-seam-leveling", value: true },
  { name: "texturing-single-material", value: true },
  { name: "use-3dmesh", value: false },
  { name: "skip-3dmodel", value: true },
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
      "Preview 2.5D of all 20 photos in one model: high features, triangulation SfM, gps-accuracy 1 m, low-quality dense cloud, 100k vertices, 5 cm orthophoto, 3D model skipped. The fast-orthophoto shortcut is off. The embedded texture long side is capped at 3072 so the glb stays under 30 MB; vertices are not resampled.",
    options: FAST_PREVIEW,
    maxTextureEdge: 3072,
  },
  high_detail: {
    preset: "high_detail",
    summary:
      "Dense 2.5D terrain: high features, medium point cloud (32 GB ceiling for 100+ photos), 300k faces, 2 cm orthophoto.",
    options: HIGH_DETAIL,
    maxTextureEdge: null,
  },
};

export function presetOptions(preset: JobPreset): readonly OdmOption[] {
  return PRESETS[preset].options;
}
