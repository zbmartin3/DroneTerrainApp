import * as THREE from "three";

function hash(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function makeCanvas(width: number, height = width): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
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
  const canvas = makeCanvas(256);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  fillNoise(ctx, 256, [138, 128, 114], 42, seed);
  ctx.globalAlpha = 0.34;
  for (let i = 0; i < 36; i += 1) {
    const warm = hash(seed + i) > 0.45;
    ctx.fillStyle = warm ? "#b7a48a" : "#6f675c";
    ctx.beginPath();
    ctx.ellipse(
      hash(seed + i * 3) * 256,
      hash(seed + i * 5) * 256,
      10 + hash(i) * 22,
      6 + hash(i + 2) * 16,
      hash(i) * 3,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  ctx.globalAlpha = 0.45;
  ctx.strokeStyle = "#5c564c";
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 14; i += 1) {
    ctx.beginPath();
    const x = hash(seed + i * 7) * 256;
    const y = hash(seed + i * 9) * 256;
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + 18, y + 8, x + 34, y - 6);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.22;
  for (let i = 0; i < 10; i += 1) {
    ctx.fillStyle = hash(seed + i + 40) > 0.5 ? "#8a9a62" : "#cfc6b4";
    ctx.beginPath();
    ctx.ellipse(hash(seed + i * 11) * 256, hash(seed + i * 13) * 256, 7, 4, hash(i) * 2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  return textureFromCanvas(canvas, 1);
}

export function barkTexture(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(256);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  fillNoise(ctx, 256, [78, 50, 30], 36, 4.2);
  ctx.strokeStyle = "rgba(28, 16, 8, 0.72)";
  ctx.lineWidth = 2.4;
  for (let x = 8; x < 256; x += 11) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    for (let y = 0; y <= 256; y += 8) {
      ctx.lineTo(x + Math.sin(y * 0.16 + x) * 3.2, y);
    }
    ctx.stroke();
  }
  ctx.strokeStyle = "rgba(150, 112, 72, 0.28)";
  ctx.lineWidth = 1;
  for (let y = 10; y < 256; y += 18) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y + 3);
    ctx.stroke();
  }
  return textureFromCanvas(canvas, 2);
}

export function cutWoodTexture(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(128);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#d7b07a";
  ctx.fillRect(0, 0, 128, 128);
  for (let r = 8; r < 62; r += 5) {
    const shade = 150 + Math.floor(hash(r) * 40);
    ctx.strokeStyle = `rgb(${shade + 30}, ${shade - 10}, ${shade - 50})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(64, 64, r, r * 0.92, 0.1, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = "#8a5a32";
  ctx.beginPath();
  ctx.arc(64, 64, 5, 0, Math.PI * 2);
  ctx.fill();
  return textureFromCanvas(canvas, 1);
}

export function charTexture(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(128);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  fillNoise(ctx, 128, [28, 22, 18], 18, 8.8);
  ctx.globalAlpha = 0.4;
  for (let i = 0; i < 20; i += 1) {
    ctx.fillStyle = hash(i) > 0.5 ? "#3a2418" : "#1a1410";
    ctx.fillRect(hash(i * 2) * 128, hash(i * 3) * 128, 10, 18);
  }
  ctx.globalAlpha = 1;
  return textureFromCanvas(canvas, 1);
}

export function leafTexture(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(128);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  fillNoise(ctx, 128, [52, 118, 46], 36, 9.1);
  for (let i = 0; i < 40; i += 1) {
    ctx.fillStyle = hash(i + 20) > 0.5 ? "rgba(92, 158, 58, 0.55)" : "rgba(28, 78, 30, 0.45)";
    ctx.beginPath();
    ctx.ellipse(hash(i * 2) * 128, hash(i * 3.3) * 128, 7, 3.2, hash(i) * 4, 0, Math.PI * 2);
    ctx.fill();
  }
  return textureFromCanvas(canvas, 2);
}

export function leafCardTexture(seed: number): THREE.CanvasTexture | null {
  const canvas = makeCanvas(128);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.clearRect(0, 0, 128, 128);
  const greens = ["#3f8a34", "#2f6e2c", "#5aa043", "#6eae4a", "#245c28", "#4c9338"];
  for (let i = 0; i < 7; i += 1) {
    const cx = 28 + hash(seed + i * 3) * 72;
    const cy = 24 + hash(seed + i * 5) * 80;
    const rx = 10 + hash(seed + i) * 12;
    const ry = 18 + hash(seed + i + 2) * 16;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(hash(seed + i * 7) * Math.PI);
    ctx.fillStyle = greens[Math.floor(hash(seed + i * 11) * greens.length)] ?? "#3f8a34";
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(20, 48, 18, 0.45)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, -ry + 2);
    ctx.lineTo(0, ry - 2);
    ctx.stroke();
    ctx.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function fireTexture(seed = 1): THREE.CanvasTexture | null {
  const canvas = makeCanvas(128, 256);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.clearRect(0, 0, 128, 256);
  const lean = (hash(seed) - 0.5) * 18;
  const gradient = ctx.createLinearGradient(64, 250, 64 + lean, 12);
  gradient.addColorStop(0, "rgba(180, 28, 6, 0.15)");
  gradient.addColorStop(0.14, "rgba(214, 42, 8, 0.92)");
  gradient.addColorStop(0.4, "rgba(242, 92, 12, 0.95)");
  gradient.addColorStop(0.68, "rgba(255, 154, 28, 0.9)");
  gradient.addColorStop(0.86, "rgba(255, 206, 72, 0.7)");
  gradient.addColorStop(1, "rgba(255, 220, 120, 0)");
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.moveTo(64 + lean, 10);
  ctx.bezierCurveTo(98 + lean, 46, 120, 96, 104, 156);
  ctx.bezierCurveTo(96, 204, 82, 238, 64, 250);
  ctx.bezierCurveTo(46, 238, 28, 204, 22, 156);
  ctx.bezierCurveTo(8, 96, 30 + lean, 50, 64 + lean, 10);
  ctx.fill();
  const core = ctx.createRadialGradient(64, 176, 3, 64, 160, 38);
  core.addColorStop(0, "rgba(255, 236, 150, 0.95)");
  core.addColorStop(0.4, "rgba(255, 168, 36, 0.7)");
  core.addColorStop(1, "rgba(220, 60, 10, 0)");
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.ellipse(64, 168, 22, 54, 0, 0, Math.PI * 2);
  ctx.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function ashTexture(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(128);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  fillNoise(ctx, 128, [118, 112, 104], 28, 1.7);
  ctx.globalAlpha = 0.55;
  for (let i = 0; i < 28; i += 1) {
    ctx.fillStyle = hash(i) > 0.55 ? "#3a342e" : "#8a8176";
    ctx.beginPath();
    ctx.ellipse(hash(i * 2) * 128, hash(i * 4) * 128, 4 + hash(i) * 8, 3 + hash(i + 1) * 5, hash(i) * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 0.8;
  for (let i = 0; i < 16; i += 1) {
    ctx.fillStyle = hash(i + 9) > 0.5 ? "#ff6a22" : "#c43a12";
    ctx.beginPath();
    ctx.arc(40 + hash(i * 3) * 48, 40 + hash(i * 5) * 48, 1.4 + hash(i) * 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  return textureFromCanvas(canvas, 1);
}

export function metalTexture(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(64);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  fillNoise(ctx, 64, [78, 74, 70], 18, 6.4);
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
  gradient.addColorStop(0, "rgba(0,0,0,0.62)");
  gradient.addColorStop(0.55, "rgba(0,0,0,0.26)");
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
