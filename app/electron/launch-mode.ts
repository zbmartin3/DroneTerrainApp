export function isHeadless(): boolean {
  return process.env.DRONE_TERRAIN_HEADLESS === "1";
}
