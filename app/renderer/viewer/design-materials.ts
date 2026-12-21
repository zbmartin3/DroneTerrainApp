import * as THREE from "three";

function hash(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function fade(t: number): number {
  return t * t * (3 - 2 * t);
}

function valueNoise(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = fade(x - x0);
  const fy = fade(y - y0);
  const n00 = hash(seed + x0 * 19.1 + y0 * 47.7);
  const n10 = hash(seed + (x0 + 1) * 19.1 + y0 * 47.7);
  const n01 = hash(seed + x0 * 19.1 + (y0 + 1) * 47.7);
  const n11 = hash(seed + (x0 + 1) * 19.1 + (y0 + 1) * 47.7);
  return lerp(lerp(n00, n10, fx), lerp(n01, n11, fx), fy);
}

function fbm(x: number, y: number, seed: number, octaves = 5): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i += 1) {
    sum += valueNoise(x * freq, y * freq, seed + i * 13.7) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

function makeCanvas(width: number, height = width): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function textureFromCanvas(canvas: HTMLCanvasElement, repeatX = 1, repeatY = repeatX): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

function clampByte(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function paintFbm(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  seed: number,
  colorAt: (n: number, x: number, y: number) => readonly [number, number, number],
): void {
  const image = ctx.createImageData(width, height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const n = fbm(x / 42, y / 42, seed, 5);
      const rgb = colorAt(n, x, y);
      const i = (y * width + x) * 4;
      image.data[i] = clampByte(rgb[0]);
      image.data[i + 1] = clampByte(rgb[1]);
      image.data[i + 2] = clampByte(rgb[2]);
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
  const warm = hash(seed) > 0.5;
  paintFbm(ctx, 256, 256, seed, (n, x, y) => {
    const grain = fbm(x / 11, y / 11, seed + 8, 3);
    const crack = Math.abs(fbm(x / 28, y / 9, seed + 21, 4) - 0.5);
    const pit = fbm(x / 6, y / 6, seed + 33, 2);
    let r = warm ? 92 + n * 48 : 78 + n * 42;
    let g = warm ? 84 + n * 40 : 76 + n * 38;
    let b = warm ? 70 + n * 32 : 72 + n * 34;
    r += (grain - 0.5) * 36;
    g += (grain - 0.5) * 30;
    b += (grain - 0.5) * 24;
    if (crack < 0.035) {
      r *= 0.55;
      g *= 0.55;
      b *= 0.52;
    }
    if (pit > 0.72) {
      r -= 18;
      g -= 16;
      b -= 14;
    }
    return [r, g, b];
  });
  ctx.globalAlpha = 0.28;
  for (let i = 0; i < 18; i += 1) {
    ctx.fillStyle = hash(seed + i) > 0.55 ? "#6d7a4a" : "#c4b49a";
    ctx.beginPath();
    ctx.ellipse(
      hash(seed + i * 3) * 256,
      hash(seed + i * 5) * 256,
      6 + hash(i) * 16,
      4 + hash(i + 2) * 10,
      hash(i) * 3,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  ctx.globalAlpha = 0.55;
  ctx.strokeStyle = "#3f3a34";
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 11; i += 1) {
    ctx.beginPath();
    const x = hash(seed + i * 7) * 256;
    const y = hash(seed + i * 9) * 256;
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + 22, y + 10, x + 40, y - 8);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  return textureFromCanvas(canvas, 1.4);
}

export function stoneRoughnessTexture(seed: number): THREE.CanvasTexture | null {
  const canvas = makeCanvas(128);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  paintFbm(ctx, 128, 128, seed + 4, (n) => {
    const v = 150 + n * 90;
    return [v, v, v];
  });
  const texture = textureFromCanvas(canvas, 1.4);
  texture.colorSpace = THREE.NoColorSpace;
  return texture;
}

export function barkTexture(seed = 4.2): THREE.CanvasTexture | null {
  const canvas = makeCanvas(256);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  paintFbm(ctx, 256, 256, seed, (n, x, y) => {
    const ridge = Math.abs(Math.sin(x * 0.11 + fbm(x / 22, y / 48, seed, 3) * 3.2));
    const plate = fbm(x / 30, y / 18, seed + 5, 3);
    const furrow = ridge < 0.28 ? 0.28 : 0.72 + ridge * 0.4;
    const r = (78 + n * 50 + plate * 36) * furrow;
    const g = (48 + n * 30 + plate * 20) * furrow;
    const b = (24 + n * 16 + plate * 10) * furrow;
    return [r, g, b];
  });
  ctx.strokeStyle = "rgba(12, 6, 3, 0.88)";
  ctx.lineWidth = 3.4;
  for (let x = 4; x < 256; x += 14) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    for (let y = 0; y <= 256; y += 5) {
      ctx.lineTo(x + Math.sin(y * 0.11 + x * 0.25) * 5.2 + (hash(seed + x + y) - 0.5) * 2.2, y);
    }
    ctx.stroke();
  }
  ctx.strokeStyle = "rgba(196, 148, 88, 0.42)";
  ctx.lineWidth = 1.6;
  for (let x = 10; x < 256; x += 14) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    for (let y = 0; y <= 256; y += 8) {
      ctx.lineTo(x + 3 + Math.sin(y * 0.09 + x) * 2.4, y);
    }
    ctx.stroke();
  }
  ctx.strokeStyle = "rgba(40, 22, 12, 0.55)";
  ctx.lineWidth = 1.4;
  for (let y = 10; y < 256; y += 22) {
    ctx.beginPath();
    ctx.moveTo(0, y + hash(seed + y) * 6);
    ctx.lineTo(256, y + 3);
    ctx.stroke();
  }
  for (let i = 0; i < 9; i += 1) {
    ctx.fillStyle = "rgba(22, 12, 8, 0.62)";
    ctx.beginPath();
    ctx.ellipse(hash(seed + i * 4) * 256, hash(seed + i * 6) * 256, 7, 11, 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(160, 112, 64, 0.35)";
    ctx.stroke();
  }
  return textureFromCanvas(canvas, 1.1, 1.8);
}

export function charredBarkTexture(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(256);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  paintFbm(ctx, 256, 256, 8.8, (n, x, y) => {
    const crack = Math.abs(fbm(x / 16, y / 22, 12, 3) - 0.5);
    const ember = crack < 0.04 && n > 0.45;
    if (ember) return [210 + n * 40, 62 + n * 28, 12];
    return [10 + n * 14, 8 + n * 10, 6 + n * 6];
  });
  ctx.strokeStyle = "rgba(8, 6, 4, 0.7)";
  ctx.lineWidth = 2;
  for (let x = 8; x < 256; x += 12) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    for (let y = 0; y <= 256; y += 8) ctx.lineTo(x + Math.sin(y * 0.12 + x) * 2.4, y);
    ctx.stroke();
  }
  return textureFromCanvas(canvas, 1.4, 1.8);
}

export function brokenEndTexture(seed: number): THREE.CanvasTexture | null {
  const canvas = makeCanvas(128);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.clearRect(0, 0, 128, 128);
  paintFbm(ctx, 128, 128, seed, (n, x, y) => {
    const dx = x - 64;
    const dy = y - 64;
    const r = Math.hypot(dx, dy);
    if (r > 60) return [0, 0, 0];
    const ring = Math.sin(r * 0.55 + n * 2) * 0.5 + 0.5;
    const split = Math.abs(Math.sin(Math.atan2(dy, dx) * 3 + seed));
    return [118 + ring * 50 - split * 20, 78 + ring * 28, 42 + ring * 12];
  });
  ctx.globalCompositeOperation = "destination-in";
  ctx.beginPath();
  ctx.moveTo(64, 8);
  for (let i = 0; i < 18; i += 1) {
    const angle = (i / 18) * Math.PI * 2;
    const radius = 46 + hash(seed + i) * 16;
    ctx.lineTo(64 + Math.cos(angle) * radius, 64 + Math.sin(angle) * radius);
  }
  ctx.closePath();
  ctx.fill();
  ctx.globalCompositeOperation = "source-over";
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function leafSurfaceTexture(seed: number): THREE.CanvasTexture | null {
  const canvas = makeCanvas(128);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const palettes: Array<readonly [number, number, number]> = [
    [46, 104, 38],
    [62, 118, 42],
    [38, 92, 40],
    [78, 122, 48],
    [52, 96, 34],
    [90, 112, 44],
  ];
  const base = palettes[Math.floor(hash(seed) * palettes.length)] ?? palettes[0]!;
  paintFbm(ctx, 128, 128, seed, (n, x, y) => {
    const vein = Math.abs(x - 64) < 2.2 ? 0.72 : 1;
    const side = Math.abs(Math.sin((y / 128) * 9 + seed)) > 0.92 ? 0.86 : 1;
    return [
      (base[0] + n * 28) * vein * side,
      (base[1] + n * 32) * vein * side,
      (base[2] + n * 16) * vein * side,
    ];
  });
  return textureFromCanvas(canvas, 1);
}

export function leafCardTexture(seed: number): THREE.CanvasTexture | null {
  const canvas = makeCanvas(128);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.clearRect(0, 0, 128, 128);
  const palettes: Array<readonly [string, string, string]> = [
    ["#2f6a28", "#4f8d34", "#1d4318"],
    ["#3d7424", "#6a9a38", "#c4b24a"],
    ["#245c2c", "#3f7a30", "#8a9a3a"],
    ["#4a7a28", "#7aa344", "#d0c060"],
    ["#1f4e22", "#356828", "#2a5824"],
    ["#5a6e28", "#8a9440", "#c8a848"],
  ];
  const palette = palettes[Math.floor(hash(seed) * palettes.length)] ?? palettes[0]!;
  for (let i = 0; i < 6; i += 1) {
    const cx = 26 + hash(seed + i * 3) * 76;
    const cy = 22 + hash(seed + i * 5) * 84;
    const rx = 9 + hash(seed + i) * 11;
    const ry = 16 + hash(seed + i + 2) * 18;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((hash(seed + i * 7) - 0.5) * 1.4);
    ctx.fillStyle = hash(seed + i * 11) > 0.72 ? palette[2] : hash(seed + i) > 0.45 ? palette[0] : palette[1];
    ctx.beginPath();
    ctx.moveTo(0, -ry);
    ctx.bezierCurveTo(rx * 1.05, -ry * 0.45, rx * 0.95, ry * 0.35, 0, ry);
    ctx.bezierCurveTo(-rx * 0.95, ry * 0.35, -rx * 1.05, -ry * 0.45, 0, -ry);
    ctx.fill();
    ctx.strokeStyle = "rgba(18, 36, 14, 0.55)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, -ry + 2);
    ctx.quadraticCurveTo(1.5, 0, 0, ry - 2);
    ctx.stroke();
    ctx.strokeStyle = "rgba(210, 220, 140, 0.22)";
    for (let v = -2; v <= 2; v += 1) {
      ctx.beginPath();
      ctx.moveTo(0, v * ry * 0.22);
      ctx.quadraticCurveTo(rx * 0.45, v * ry * 0.18, rx * 0.7, v * ry * 0.28);
      ctx.stroke();
    }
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
  const image = ctx.createImageData(128, 256);
  const lean = (hash(seed) - 0.5) * 16;
  for (let y = 0; y < 256; y += 1) {
    const v = 1 - y / 255;
    for (let x = 0; x < 128; x += 1) {
      const nx = (x - 64 - lean * v) / 64;
      const n = fbm(x / 18, y / 22, seed, 4);
      const width = 0.18 + v * 0.62 + n * 0.12;
      const edge = Math.abs(nx) / width;
      const body = Math.max(0, 1 - edge * edge);
      const tipFade = Math.min(1, (1 - v) * 3.2) * Math.min(1, v * 8);
      const alpha = Math.pow(body, 1.35) * tipFade * (0.55 + n * 0.45);
      const core = Math.max(0, 1 - Math.abs(nx) * 3.2) * Math.max(0, 1 - v * 1.15);
      let r = 255;
      let g = 70 + core * 160 + (1 - v) * 40;
      let b = 8 + core * 90;
      if (v > 0.55) {
        r = 255;
        g = 90 + (1 - v) * 80;
        b = 12;
      }
      if (v > 0.82) {
        r = 210;
        g = 36;
        b = 8;
      }
      const i = (y * 128 + x) * 4;
      image.data[i] = clampByte(r);
      image.data[i + 1] = clampByte(g);
      image.data[i + 2] = clampByte(b);
      image.data[i + 3] = clampByte(alpha * 255);
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function glowTexture(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(128);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const gradient = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  gradient.addColorStop(0, "rgba(255, 210, 90, 0.85)");
  gradient.addColorStop(0.28, "rgba(255, 120, 28, 0.45)");
  gradient.addColorStop(0.62, "rgba(180, 40, 8, 0.16)");
  gradient.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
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
  paintFbm(ctx, 128, 128, 1.7, (n) => [96 + n * 40, 90 + n * 34, 82 + n * 28]);
  ctx.globalAlpha = 0.55;
  for (let i = 0; i < 28; i += 1) {
    ctx.fillStyle = hash(i) > 0.55 ? "#3a342e" : "#8a8176";
    ctx.beginPath();
    ctx.ellipse(hash(i * 2) * 128, hash(i * 4) * 128, 4 + hash(i) * 8, 3 + hash(i + 1) * 5, hash(i) * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 0.9;
  for (let i = 0; i < 18; i += 1) {
    ctx.fillStyle = hash(i + 9) > 0.5 ? "#ff6a22" : "#c43a12";
    ctx.beginPath();
    ctx.arc(36 + hash(i * 3) * 56, 36 + hash(i * 5) * 56, 1.4 + hash(i) * 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  return textureFromCanvas(canvas, 1);
}

export function weatheredMetalTexture(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(256);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  paintFbm(ctx, 256, 256, 6.4, (n, x, y) => {
    const rust = fbm(x / 22, y / 22, 19, 4);
    const scratch = Math.abs(Math.sin(y * 0.4 + fbm(x / 30, y / 8, 3, 2) * 6));
    let r = 62 + n * 28;
    let g = 58 + n * 24;
    let b = 54 + n * 20;
    if (rust > 0.58) {
      r = 118 + rust * 40;
      g = 62 + rust * 18;
      b = 32;
    }
    if (scratch > 0.92) {
      r += 28;
      g += 24;
      b += 20;
    }
    return [r, g, b];
  });
  return textureFromCanvas(canvas, 2.2);
}

export function bowlInteriorTexture(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(256);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  paintFbm(ctx, 256, 256, 11.2, (n, x, y) => {
    const soot = fbm(x / 18, y / 18, 5, 3);
    return [48 + n * 30 - soot * 16, 40 + n * 22 - soot * 12, 34 + n * 16];
  });
  return textureFromCanvas(canvas, 1.6);
}

export function metalRoughnessTexture(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(128);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  paintFbm(ctx, 128, 128, 7.1, (n, x, y) => {
    const rust = fbm(x / 16, y / 16, 21, 3);
    const v = rust > 0.58 ? 210 : 90 + n * 70;
    return [v, v, v];
  });
  const texture = textureFromCanvas(canvas, 2.2);
  texture.colorSpace = THREE.NoColorSpace;
  return texture;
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
  paintFbm(ctx, 64, 64, 2.8, (n) => [140 + n * 30, 104 + n * 22, 64 + n * 14]);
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
