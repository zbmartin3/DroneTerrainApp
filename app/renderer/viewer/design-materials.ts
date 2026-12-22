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
  const warm = hash(seed) > 0.48;
  paintFbm(ctx, 256, 256, seed, (n, x, y) => {
    const region = fbm(x / 70 + hash(seed) * 3, y / 64, seed + 2, 4);
    const mineral = fbm(x / 29, y / 41, seed + 11, 4);
    const grain = (fbm(x / 7.5, y / 8.2, seed + 19, 3) - 0.5) * 14;
    const seam = Math.abs(fbm(x / 36 + mineral * 1.6, y / 19, seed + 27, 3) - 0.5);
    const chip = fbm(x / 15, y / 13, seed + 41, 2);
    let r = warm ? 108 + region * 46 : 86 + region * 40;
    let g = warm ? 96 + region * 36 : 84 + region * 34;
    let b = warm ? 78 + region * 26 : 80 + region * 28;
    r += (n - 0.5) * 18 + grain;
    g += (n - 0.5) * 15 + grain * 0.85;
    b += (n - 0.5) * 12 + grain * 0.7;
    if (mineral > 0.64) {
      const k = (mineral - 0.64) / 0.36;
      r = lerp(r, warm ? 138 : 124, k * 0.5);
      g = lerp(g, warm ? 118 : 116, k * 0.42);
      b = lerp(b, warm ? 82 : 96, k * 0.4);
    } else if (mineral < 0.3) {
      const k = (0.3 - mineral) / 0.3;
      r = lerp(r, 64, k * 0.55);
      g = lerp(g, 62, k * 0.55);
      b = lerp(b, 58, k * 0.55);
    }
    if (seam < 0.04) {
      const k = 1 - seam / 0.04;
      r *= 1 - k * 0.32;
      g *= 1 - k * 0.32;
      b *= 1 - k * 0.28;
    }
    if (chip > 0.78) {
      r -= 16;
      g -= 14;
      b -= 12;
    }
    return [r, g, b];
  });
  ctx.globalAlpha = 0.2;
  for (let i = 0; i < 7; i += 1) {
    const lichen = hash(seed + i * 4) > 0.58;
    ctx.fillStyle = lichen ? "#6f7d4c" : hash(seed + i) > 0.5 ? "#8a6244" : "#6a6560";
    ctx.beginPath();
    ctx.ellipse(
      hash(seed + i * 3) * 256,
      hash(seed + i * 5) * 256,
      14 + hash(seed + i) * 28,
      9 + hash(seed + i + 2) * 18,
      hash(seed + i) * 3,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  return textureFromCanvas(canvas, 1.15);
}

export function stoneRoughnessTexture(seed: number): THREE.CanvasTexture | null {
  const canvas = makeCanvas(128);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  paintFbm(ctx, 128, 128, seed + 4, (n, x, y) => {
    const patch = fbm(x / 28, y / 31, seed + 6, 3);
    const worn = patch > 0.7 ? 18 : 0;
    const v = 188 + n * 48 - worn + (patch - 0.5) * 28;
    return [v, v, v];
  });
  const texture = textureFromCanvas(canvas, 1.15);
  texture.colorSpace = THREE.NoColorSpace;
  return texture;
}

export function barkTexture(seed = 4.2): THREE.CanvasTexture | null {
  const canvas = makeCanvas(256);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  paintFbm(ctx, 256, 256, seed, (n, x, y) => {
    const warp = fbm(x / (36 + hash(seed) * 18), y / (70 + hash(seed + 1) * 24), seed + 2, 3);
    const plates = fbm((x + warp * 48) / (16 + hash(seed + 3) * 12), y / (48 + hash(seed + 4) * 20), seed + 5, 4);
    const ridge = fbm(x / 9.5, y / 28, seed + 8, 3);
    const furrow = plates < 0.38 ? 0.26 + plates * 0.38 : 0.72 + (plates - 0.38) * 0.48;
    const char = fbm(x / 27, y / 16, seed + 9, 3);
    let r = (86 + n * 44 + plates * 28 + ridge * 14) * furrow;
    let g = (50 + n * 24 + plates * 14 + ridge * 8) * furrow;
    let b = (26 + n * 12 + plates * 7) * furrow;
    if (char > 0.68) {
      const k = (char - 0.68) / 0.32;
      r = lerp(r, 30, k);
      g = lerp(g, 22, k);
      b = lerp(b, 16, k);
    }
    return [r, g, b];
  });
  for (let i = 0; i < 9; i += 1) {
    const cx = hash(seed + i * 5) * 256;
    const cy = hash(seed + i * 8) * 256;
    ctx.fillStyle = "rgba(22, 12, 8, 0.56)";
    ctx.beginPath();
    ctx.ellipse(cx, cy, 3 + hash(seed + i) * 11, 6 + hash(seed + i + 2) * 14, hash(seed + i) * 2.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(150, 104, 62, 0.28)";
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }
  ctx.strokeStyle = "rgba(16, 8, 4, 0.48)";
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 11; i += 1) {
    let x = hash(seed + i * 6) * 256;
    let y = hash(seed + i * 3) * 36;
    ctx.beginPath();
    ctx.moveTo(x, y);
    const len = 60 + hash(seed + i) * 150;
    for (let s = 0; s < len; s += 5) {
      x += (hash(seed + i * 13 + s) - 0.48) * 8;
      y += 3.5 + hash(seed + s + i) * 3.4;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  return textureFromCanvas(canvas, 1, 1.6);
}

export function charredBarkTexture(): THREE.CanvasTexture | null {
  const canvas = makeCanvas(256);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  paintFbm(ctx, 256, 256, 8.8, (n, x, y) => {
    const crack = Math.abs(fbm(x / 17 + n * 0.8, y / 24, 12, 4) - 0.48);
    const flake = fbm(x / 10, y / 12, 15, 3);
    if (crack < 0.042 && flake > 0.52) return [176 + n * 46, 44 + flake * 34, 10];
    if (crack < 0.068) return [18 + n * 10, 14 + n * 8, 12];
    const ash = flake > 0.8 ? 20 : 0;
    return [14 + n * 18 + ash, 12 + n * 12 + ash * 0.7, 10 + n * 8];
  });
  return textureFromCanvas(canvas, 1.2, 1.5);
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
  const image = ctx.createImageData(128, 128);
  const palettes: Array<readonly [number, number, number]> = [
    [96, 158, 58],
    [118, 172, 64],
    [82, 146, 52],
    [148, 164, 68],
    [104, 152, 50],
    [132, 164, 60],
  ];
  const base = palettes[Math.floor(hash(seed) * palettes.length)] ?? palettes[0]!;
  for (let y = 0; y < 128; y += 1) {
    for (let x = 0; x < 128; x += 1) {
      const u = x / 127;
      const v = y / 127;
      const midU = (u - 0.5) * 16;
      const veinU = (u - 0.5) * 6.4;
      const mid = Math.exp(-(midU * midU));
      const lateral = Math.abs(Math.sin(v * (8.2 + hash(seed) * 3) + seed + (u - 0.5) * 3.1));
      const branch = lateral > 0.72 ? Math.exp(-(veinU * veinU * 0.32)) * (1 - mid) * ((lateral - 0.72) / 0.28) : 0;
      const mottling = (fbm(x / 14, y / 13, seed, 4) - 0.5) * 24;
      const blotch = fbm(x / 22, y / 19, seed + 4, 3);
      const i = (y * 128 + x) * 4;
      const vein = mid * 42 + branch * 26;
      image.data[i] = clampByte(base[0] + mottling - vein + (blotch - 0.5) * 14);
      image.data[i + 1] = clampByte(base[1] + mottling * 1.05 - vein * 0.7 + (blotch - 0.5) * 10);
      image.data[i + 2] = clampByte(base[2] + mottling * 0.45 - vein * 0.26);
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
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
  const lean = (hash(seed) - 0.5) * 22;
  for (let y = 0; y < 256; y += 1) {
    for (let x = 0; x < 128; x += 1) {
      const fromBase = y / 255;
      const n = fbm(x / 11, y / 15, seed, 5);
      const breakUp = fbm(x / 6.4, y / 8.6, seed + 5, 4);
      const swirl = fbm(x / 9.2 + n * 1.4, y / 12.5, seed + 8, 3);
      const nx = (x - 64 - lean * (1 - fromBase) - (n - 0.5) * 22 - (swirl - 0.5) * 10) / 64;
      const width = 0.24 + fromBase * 0.64 + (n - 0.5) * 0.24;
      const edge = Math.abs(nx) / Math.max(0.08, width);
      const body = Math.max(0, 1 - Math.pow(edge, 1.18));
      const tipFade = Math.min(1, fromBase * 3.6 + 0.1);
      let alpha = Math.pow(body, 0.92) * tipFade * (0.38 + breakUp * 0.62);
      if (breakUp < 0.3 && fromBase < 0.8) alpha *= 0.38 + breakUp;
      if (swirl < 0.34 && fromBase < 0.7) alpha *= 0.55 + swirl;
      const heat = body * (0.22 + 0.78 * fromBase) * (0.72 + n * 0.28);
      let r = 196;
      let g = 26;
      let b = 6;
      if (heat > 0.66) {
        r = 255;
        g = 188 + (heat - 0.66) * 70;
        b = 36 + (heat - 0.66) * 50;
      } else if (heat > 0.34) {
        const t = (heat - 0.34) / 0.32;
        r = 255;
        g = 82 + t * 106;
        b = 8 + t * 22;
      } else {
        r = 158 + heat * 190;
        g = 14 + heat * 48;
        b = 4;
      }
      const i = (y * 128 + x) * 4;
      image.data[i] = clampByte(r);
      image.data[i + 1] = clampByte(Math.min(220, g));
      image.data[i + 2] = clampByte(Math.min(80, b));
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
  gradient.addColorStop(0, "rgba(255, 204, 72, 0.88)");
  gradient.addColorStop(0.28, "rgba(255, 112, 24, 0.56)");
  gradient.addColorStop(0.62, "rgba(176, 40, 8, 0.24)");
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
