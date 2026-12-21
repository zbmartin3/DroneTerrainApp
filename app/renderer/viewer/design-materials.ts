import * as THREE from "three";

function hash(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function makeCanvas(size: number): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  return canvas;
}

function textureFromCanvas(canvas: HTMLCanvasElement, repeat = 1): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function fillNoise(
  ctx: CanvasRenderingContext2D,
  size: number,
  base: readonly [number, number, number],
  variance: number,
  seed: number,
): void {
  const image = ctx.createImageData(size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const n = hash(seed + x * 0.17 + y * 0.31) * variance;
      const i = (y * size + x) * 4;
      image.data[i] = Math.max(0, Math.min(255, base[0] + n));
      image.data[i + 1] = Math.max(0, Math.min(255, base[1] + n * 0.85));
      image.data[i + 2] = Math.max(0, Math.min(255, base[2] + n * 0.7));
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
}

export function stoneTexture(seed: number): THREE.CanvasTexture | null {
  const canvas = makeCanvas(128);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  fillNoise(ctx, 128, [112, 108, 102], 38, seed);
  ctx.globalAlpha = 0.28;
  for (let i = 0; i < 18; i += 1) {
    ctx.fillStyle = hash(seed + i) > 0.5 ? "#6d6458" : "#cfc3b0";
    ctx.beginPath();
    ctx.ellipse(hash(seed + i * 3) * 128, hash(seed + i * 5) * 128, 8 + hash(i) * 14, 5 + hash(i + 2) * 10, hash(i) * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  return textureFromCanvas(canvas, 1);
}

export function barkTexture(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(128);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  fillNoise(ctx, 128, [92, 62, 38], 28, 4.2);
  ctx.strokeStyle = "rgba(48, 30, 18, 0.55)";
  ctx.lineWidth = 2;
  for (let x = 6; x < 128; x += 9) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    for (let y = 0; y <= 128; y += 8) {
      ctx.lineTo(x + Math.sin(y * 0.2 + x) * 2.4, y);
    }
    ctx.stroke();
  }
  return textureFromCanvas(canvas, 2);
}

export function leafTexture(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(128);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  fillNoise(ctx, 128, [46, 112, 42], 36, 9.1);
  for (let i = 0; i < 40; i += 1) {
    ctx.fillStyle = hash(i + 20) > 0.5 ? "rgba(78, 150, 52, 0.55)" : "rgba(28, 78, 30, 0.45)";
    ctx.beginPath();
    ctx.ellipse(hash(i * 2) * 128, hash(i * 3.3) * 128, 7, 3.2, hash(i) * 4, 0, Math.PI * 2);
    ctx.fill();
  }
  return textureFromCanvas(canvas, 2);
}

export function ashTexture(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(64);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  fillNoise(ctx, 64, [62, 58, 54], 30, 1.7);
  return textureFromCanvas(canvas, 1);
}

export function metalTexture(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(64);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  fillNoise(ctx, 64, [42, 40, 38], 16, 6.4);
  return textureFromCanvas(canvas, 1);
}

export function shingleTexture(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(128);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#6d3a2c";
  ctx.fillRect(0, 0, 128, 128);
  for (let row = 0; row < 8; row += 1) {
    const y = row * 16;
    const offset = row % 2 === 0 ? 0 : 10;
    for (let col = -1; col < 8; col += 1) {
      const x = col * 20 + offset;
      const shade = 90 + Math.floor(hash(row * 11 + col) * 40);
      ctx.fillStyle = `rgb(${shade + 40}, ${shade - 10}, ${shade - 28})`;
      ctx.fillRect(x + 1, y + 1, 18, 14);
      ctx.strokeStyle = "rgba(40, 18, 12, 0.45)";
      ctx.strokeRect(x + 1, y + 1, 18, 14);
    }
  }
  return textureFromCanvas(canvas, 3);
}

export function woodTexture(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(64);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  fillNoise(ctx, 64, [156, 118, 72], 22, 2.8);
  ctx.strokeStyle = "rgba(90, 60, 32, 0.35)";
  for (let y = 4; y < 64; y += 6) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(64, y + 1);
    ctx.stroke();
  }
  return textureFromCanvas(canvas, 2);
}

export function contactShadowTexture(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(64);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const gradient = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  gradient.addColorStop(0, "rgba(0,0,0,0.55)");
  gradient.addColorStop(0.55, "rgba(0,0,0,0.22)");
  gradient.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

export function standardMap(
  map: THREE.Texture | null,
  color: number,
  extras: Partial<THREE.MeshStandardMaterialParameters> = {},
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: map ? 0xffffff : color,
    map: map ?? undefined,
    roughness: 0.78,
    metalness: 0.04,
    ...extras,
  });
}
