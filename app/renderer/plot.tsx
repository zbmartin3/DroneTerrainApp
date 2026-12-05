import type { BoundingBoxWgs84, FootprintPoint } from "../shared/types.ts";

const WIDTH = 640;
const HEIGHT = 420;
const PAD = 36;

interface FootprintPlotProps {
  points: readonly FootprintPoint[];
  box: BoundingBoxWgs84;
}

export function FootprintPlot({ points, box }: FootprintPlotProps) {
  const spanLon = Math.max(box.max_lon - box.min_lon, 1e-8);
  const spanLat = Math.max(box.max_lat - box.min_lat, 1e-8);
  const xOf = (lon: number): number => PAD + ((lon - box.min_lon) / spanLon) * (WIDTH - PAD * 2);
  const yOf = (lat: number): number => PAD + (1 - (lat - box.min_lat) / spanLat) * (HEIGHT - PAD * 2);
  return (
    <figure className="plot" data-testid="plot">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label="GPS footprint of the photos">
        <rect
          x={xOf(box.min_lon)}
          y={yOf(box.max_lat)}
          width={Math.max(xOf(box.max_lon) - xOf(box.min_lon), 1)}
          height={Math.max(yOf(box.min_lat) - yOf(box.max_lat), 1)}
          className="plot-box"
        />
        {points.map((point) => (
          <circle key={point.file} cx={xOf(point.lon)} cy={yOf(point.lat)} r={5} className="plot-point">
            <title>{point.file}</title>
          </circle>
        ))}
      </svg>
      <figcaption>GPS footprint. The drawing is stretched to fit this panel. It is not a map.</figcaption>
    </figure>
  );
}
