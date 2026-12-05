import { Injectable } from '@angular/core';
import { CraftMode, StitchColor, TapestryProject } from '../models/tapestry.model';
import { generateUuid } from './session-store.service';

export type ImageSamplingMode = 'smooth' | 'lines' | 'pixel-art';
export type StitchAspectRatio = 'square' | 'crochet-sc';

export interface LoadedImageSource {
  name: string;
  naturalWidth: number;
  naturalHeight: number;
  hasTransparency: boolean;
  image: HTMLImageElement;
}

export interface ImagePatternOptions {
  width: number;
  height: number;
  maxColors: number;
  sampling: ImageSamplingMode;
  /** Floyd-Steinberg error-diffusion strength (0 = solid, 100 = full dither). */
  ditherStrength: number;
  /** Thin-line & border preservation when downscaling (0 = off, 100 = max). */
  detailBoost: number;
  /** Contrast adjustment (-100 to 100). */
  contrast: number;
  /** Brightness adjustment (-100 to 100). */
  brightness: number;
  /** Saturation adjustment (-100 to 100). */
  saturation: number;
  /** Uniform outer edge crop percentage per side (0 to 25). */
  cropMargin: number;
  bgColor: string;
  /** When non-empty (>= 2 colors), snaps every pixel strictly to these hex colors. */
  customPalette: string[] | null;
}

export interface QuantizedColorInfo {
  hex: string;
  symbol: string;
  name: string;
  count: number;
}

export interface ImagePatternPreview {
  width: number;
  height: number;
  palette: QuantizedColorInfo[];
  grid: number[];
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

const SYMBOLS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789@#$%&*+='.split('');

const NAMED_SWATCHES: Array<{ name: string; rgb: Rgb }> = [
  { name: 'Black', rgb: { r: 20, g: 20, b: 22 } },
  { name: 'Charcoal', rgb: { r: 58, g: 58, b: 64 } },
  { name: 'Gray', rgb: { r: 128, g: 128, b: 134 } },
  { name: 'Silver', rgb: { r: 192, g: 192, b: 198 } },
  { name: 'White', rgb: { r: 245, g: 245, b: 245 } },
  { name: 'Cream', rgb: { r: 240, g: 232, b: 214 } },
  { name: 'Sand', rgb: { r: 212, g: 184, b: 140 } },
  { name: 'Brown', rgb: { r: 112, g: 72, b: 48 } },
  { name: 'Espresso', rgb: { r: 58, g: 38, b: 28 } },
  { name: 'Terracotta', rgb: { r: 194, g: 102, b: 68 } },
  { name: 'Red', rgb: { r: 204, g: 46, b: 46 } },
  { name: 'Burgundy', rgb: { r: 112, g: 28, b: 42 } },
  { name: 'Pink', rgb: { r: 226, g: 132, b: 158 } },
  { name: 'Orange', rgb: { r: 228, g: 126, b: 42 } },
  { name: 'Mustard', rgb: { r: 212, g: 164, b: 42 } },
  { name: 'Yellow', rgb: { r: 240, g: 214, b: 68 } },
  { name: 'Olive', rgb: { r: 108, g: 122, b: 58 } },
  { name: 'Sage', rgb: { r: 142, g: 168, b: 136 } },
  { name: 'Green', rgb: { r: 48, g: 142, b: 78 } },
  { name: 'Forest', rgb: { r: 34, g: 78, b: 56 } },
  { name: 'Teal', rgb: { r: 44, g: 138, b: 142 } },
  { name: 'Sky', rgb: { r: 112, g: 178, b: 226 } },
  { name: 'Blue', rgb: { r: 48, g: 98, b: 196 } },
  { name: 'Navy', rgb: { r: 30, g: 46, b: 78 } },
  { name: 'Purple', rgb: { r: 128, g: 74, b: 178 } },
  { name: 'Lavender', rgb: { r: 178, g: 152, b: 214 } },
];

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    clamp(r).toString(16).padStart(2, '0') +
    clamp(g).toString(16).padStart(2, '0') +
    clamp(b).toString(16).padStart(2, '0')
  );
}

export function parseHexRgb(hex: string): Rgb {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return { r: 242, g: 237, b: 231 };
  return {
    r: parseInt(clean.slice(0, 2), 16) || 0,
    g: parseInt(clean.slice(2, 4), 16) || 0,
    b: parseInt(clean.slice(4, 6), 16) || 0,
  };
}

/** Perceptually weighted squared RGB distance. */
export function colorDistSq(a: Rgb, b: Rgb): number {
  const rMean = (a.r + b.r) / 2;
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return (2 + rMean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rMean) / 256) * db * db;
}

export function nearestColorName(rgb: Rgb): string {
  let best = NAMED_SWATCHES[0].name;
  let bestD = Infinity;
  for (const s of NAMED_SWATCHES) {
    const d = colorDistSq(rgb, s.rgb);
    if (d < bestD) {
      bestD = d;
      best = s.name;
    }
  }
  return best;
}

export const MAX_PATTERN_DIM = 2000;

/** Computes target height preserving visual aspect ratio for square or crochet-SC stitches. */
export function computeAutoHeight(
  naturalWidth: number,
  naturalHeight: number,
  targetWidth: number,
  stitchRatio: StitchAspectRatio,
): number {
  if (naturalWidth <= 0 || naturalHeight <= 0) return targetWidth;
  // Single crochet stitches are slightly taller than wide (~1.12x)
  const ratioFactor = stitchRatio === 'crochet-sc' ? 0.88 : 1.0;
  return Math.max(4, Math.min(MAX_PATTERN_DIM, Math.round((naturalHeight / naturalWidth) * targetWidth * ratioFactor)));
}

/** Applies brightness (-100..100), contrast (-100..100), and saturation (-100..100) to an RGB pixel. */
export function adjustPixelRgb(
  rgb: Rgb,
  brightness: number,
  contrast: number,
  saturation: number,
): Rgb {
  let r = rgb.r;
  let g = rgb.g;
  let b = rgb.b;

  if (brightness !== 0) {
    const shift = (brightness / 100) * 128;
    r += shift;
    g += shift;
    b += shift;
  }

  if (contrast !== 0) {
    const c = Math.max(-100, Math.min(100, contrast)) * 2.55;
    const factor = (259 * (c + 255)) / (255 * (259 - c));
    r = factor * (r - 128) + 128;
    g = factor * (g - 128) + 128;
    b = factor * (b - 128) + 128;
  }

  if (saturation !== 0) {
    const s = 1 + saturation / 100;
    const gray = 0.299 * r + 0.587 * g + 0.114 * b;
    r = gray + (r - gray) * s;
    g = gray + (g - gray) * s;
    b = gray + (b - gray) * s;
  }

  return {
    r: Math.max(0, Math.min(255, Math.round(r))),
    g: Math.max(0, Math.min(255, Math.round(g))),
    b: Math.max(0, Math.min(255, Math.round(b))),
  };
}

/**
 * Downsamples an RGBA buffer into a target W x H grid.
 * When `detailBoost > 0`, blends each cell's average toward the pixel inside that cell's
 * footprint that contrasts most strongly with the image's dominant background color,
 * recovering thin borders and fine line art that normal downscaling drops.
 */
export function sampleRgbaToGrid(
  data: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  targetW: number,
  targetH: number,
  options: {
    sampling: ImageSamplingMode;
    detailBoost: number;
    cropMargin: number;
  },
): Rgb[] {
  const margin = Math.max(0, Math.min(25, options.cropMargin)) / 100;
  const cropX = Math.floor(srcW * margin);
  const cropY = Math.floor(srcH * margin);
  const cropW = Math.max(1, srcW - cropX * 2);
  const cropH = Math.max(1, srcH - cropY * 2);

  const boost = Math.max(0, Math.min(100, options.detailBoost)) / 100;
  const pixels: Rgb[] = new Array(targetW * targetH);

  // Pure nearest-neighbor when in pixel-art mode with no detail boost
  if (options.sampling === 'pixel-art' && boost <= 0.001) {
    for (let y = 0; y < targetH; y++) {
      const sy = Math.min(srcH - 1, cropY + Math.floor(((y + 0.5) * cropH) / targetH));
      for (let x = 0; x < targetW; x++) {
        const sx = Math.min(srcW - 1, cropX + Math.floor(((x + 0.5) * cropW) / targetW));
        const p = (sy * srcW + sx) * 4;
        pixels[y * targetW + x] = { r: data[p], g: data[p + 1], b: data[p + 2] };
      }
    }
    return pixels;
  }

  // Estimate dominant background color (32-step quantized mode) for line/border contrast detection
  const bgRef = boost > 0.001 ? estimateDominantBg(data, srcW, cropX, cropY, cropW, cropH) : null;

  for (let y = 0; y < targetH; y++) {
    const sy0 = cropY + Math.floor((y * cropH) / targetH);
    const sy1 = Math.min(srcH, Math.max(sy0 + 1, cropY + Math.ceil(((y + 1) * cropH) / targetH)));

    for (let x = 0; x < targetW; x++) {
      const sx0 = cropX + Math.floor((x * cropW) / targetW);
      const sx1 = Math.min(srcW, Math.max(sx0 + 1, cropX + Math.ceil(((x + 1) * cropW) / targetW)));

      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let count = 0;

      let bestR = 0;
      let bestG = 0;
      let bestB = 0;
      let bestDist = -1;

      for (let sy = sy0; sy < sy1; sy++) {
        const rowOff = sy * srcW;
        for (let sx = sx0; sx < sx1; sx++) {
          const p = (rowOff + sx) * 4;
          const r = data[p];
          const g = data[p + 1];
          const b = data[p + 2];
          sumR += r;
          sumG += g;
          sumB += b;
          count++;

          if (bgRef) {
            const dr = r - bgRef.r;
            const dg = g - bgRef.g;
            const db = b - bgRef.b;
            const d = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
            if (d > bestDist) {
              bestDist = d;
              bestR = r;
              bestG = g;
              bestB = b;
            }
          }
        }
      }

      const avgR = sumR / count;
      const avgG = sumG / count;
      const avgB = sumB / count;

      if (bgRef && boost > 0.001) {
        pixels[y * targetW + x] = {
          r: Math.round(avgR + (bestR - avgR) * boost),
          g: Math.round(avgG + (bestG - avgG) * boost),
          b: Math.round(avgB + (bestB - avgB) * boost),
        };
      } else {
        pixels[y * targetW + x] = {
          r: Math.round(avgR),
          g: Math.round(avgG),
          b: Math.round(avgB),
        };
      }
    }
  }

  return pixels;
}

function estimateDominantBg(
  data: Uint8ClampedArray,
  srcW: number,
  cropX: number,
  cropY: number,
  cropW: number,
  cropH: number,
): Rgb {
  const buckets = new Map<number, { count: number; sumR: number; sumG: number; sumB: number }>();
  const stepX = Math.max(1, Math.floor(cropW / 48));
  const stepY = Math.max(1, Math.floor(cropH / 48));

  for (let sy = cropY; sy < cropY + cropH; sy += stepY) {
    const rowOff = sy * srcW;
    for (let sx = cropX; sx < cropX + cropW; sx += stepX) {
      const p = (rowOff + sx) * 4;
      const r = data[p];
      const g = data[p + 1];
      const b = data[p + 2];
      const key = ((r >> 5) << 10) | ((g >> 5) << 5) | (b >> 5);
      const bkt = buckets.get(key);
      if (bkt) {
        bkt.count++;
        bkt.sumR += r;
        bkt.sumG += g;
        bkt.sumB += b;
      } else {
        buckets.set(key, { count: 1, sumR: r, sumG: g, sumB: b });
      }
    }
  }

  let best = { count: 0, sumR: 242, sumG: 237, sumB: 231 };
  for (const bkt of buckets.values()) {
    if (bkt.count > best.count) best = bkt;
  }
  const denom = Math.max(1, best.count);
  return {
    r: Math.round(best.sumR / denom),
    g: Math.round(best.sumG / denom),
    b: Math.round(best.sumB / denom),
  };
}

/** Pure pixel-array quantizer (also directly unit-testable without DOM image decoding). */
export function quantizePixelsToGrid(
  pixels: Rgb[],
  width: number,
  height: number,
  options: {
    maxColors: number;
    dither?: boolean;
    ditherStrength?: number;
    customPalette: string[] | null;
  },
): ImagePatternPreview {
  const total = width * height;
  const maxColors = Math.max(2, Math.min(32, Math.round(options.maxColors)));
  const ditherFactor =
    options.ditherStrength !== undefined
      ? Math.max(0, Math.min(100, options.ditherStrength)) / 100
      : options.dither
        ? 1
        : 0;

  let paletteRgb: Rgb[];
  if (options.customPalette && options.customPalette.length >= 2) {
    paletteRgb = options.customPalette.map((h) => parseHexRgb(h));
  } else {
    paletteRgb = extractPalette(pixels, maxColors);
  }

  const grid = new Array<number>(total);
  const counts = new Array<number>(paletteRgb.length).fill(0);

  if (ditherFactor > 0.001) {
    // Working float copy for scaled Floyd-Steinberg error diffusion
    const buf = pixels.map((p) => ({ r: p.r, g: p.g, b: p.b }));
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        const old = buf[idx];
        const bestIdx = findNearestIndex(old, paletteRgb);
        grid[idx] = bestIdx;
        counts[bestIdx]++;

        const chosen = paletteRgb[bestIdx];
        const er = (old.r - chosen.r) * ditherFactor;
        const eg = (old.g - chosen.g) * ditherFactor;
        const eb = (old.b - chosen.b) * ditherFactor;

        distributeError(buf, width, height, x + 1, y, er, eg, eb, 7 / 16);
        distributeError(buf, width, height, x - 1, y + 1, er, eg, eb, 3 / 16);
        distributeError(buf, width, height, x, y + 1, er, eg, eb, 5 / 16);
        distributeError(buf, width, height, x + 1, y + 1, er, eg, eb, 1 / 16);
      }
    }
  } else {
    for (let i = 0; i < total; i++) {
      const bestIdx = findNearestIndex(pixels[i], paletteRgb);
      grid[i] = bestIdx;
      counts[bestIdx]++;
    }
  }

  // Sort palette by descending frequency (keep all custom palette entries even if 0 count so UI stays stable)
  const keepZero = !!(options.customPalette && options.customPalette.length >= 2);
  const order = paletteRgb
    .map((rgb, origIdx) => ({ rgb, origIdx, count: counts[origIdx] }))
    .filter((item) => keepZero || item.count > 0)
    .sort((a, b) => (keepZero ? a.origIdx - b.origIdx : b.count - a.count));

  const remap = new Map<number, number>();
  order.forEach((item, newIdx) => remap.set(item.origIdx, newIdx));

  for (let i = 0; i < total; i++) {
    grid[i] = remap.get(grid[i]) ?? 0;
  }

  const nameCounts = new Map<string, number>();
  const palette: QuantizedColorInfo[] = order.map((item, idx) => {
    const baseName = nearestColorName(item.rgb);
    const seen = (nameCounts.get(baseName) ?? 0) + 1;
    nameCounts.set(baseName, seen);
    return {
      hex: rgbToHex(item.rgb.r, item.rgb.g, item.rgb.b),
      symbol: SYMBOLS[idx] ?? String(idx + 1),
      name: seen > 1 ? `${baseName} ${seen}` : baseName,
      count: item.count,
    };
  });

  return { width, height, palette, grid };
}

function distributeError(
  buf: Rgb[],
  w: number,
  h: number,
  x: number,
  y: number,
  er: number,
  eg: number,
  eb: number,
  weight: number,
): void {
  if (x < 0 || x >= w || y < 0 || y >= h) return;
  const p = buf[y * w + x];
  p.r = Math.max(0, Math.min(255, p.r + er * weight));
  p.g = Math.max(0, Math.min(255, p.g + eg * weight));
  p.b = Math.max(0, Math.min(255, p.b + eb * weight));
}

function findNearestIndex(pixel: Rgb, palette: Rgb[]): number {
  let best = 0;
  let bestDist = Infinity;
  for (let i = 0; i < palette.length; i++) {
    const d = colorDistSq(pixel, palette[i]);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

function extractPalette(pixels: Rgb[], maxColors: number): Rgb[] {
  // Fast exact path: if image already uses <= maxColors distinct colors (pixel art / alpha PNGs)
  const uniqueMap = new Map<number, { rgb: Rgb; count: number }>();
  for (const p of pixels) {
    const key = ((p.r & 0xff) << 16) | ((p.g & 0xff) << 8) | (p.b & 0xff);
    const existing = uniqueMap.get(key);
    if (existing) {
      existing.count++;
    } else {
      uniqueMap.set(key, { rgb: { r: p.r, g: p.g, b: p.b }, count: 1 });
      if (uniqueMap.size > maxColors) break;
    }
  }
  if (uniqueMap.size <= maxColors) {
    return [...uniqueMap.values()].sort((a, b) => b.count - a.count).map((v) => v.rgb);
  }

  // Deterministic stratified sampling up to 10,000 pixels for fast K-means++
  const sampleStep = Math.max(1, Math.floor(pixels.length / 10_000));
  const samples: Rgb[] = [];
  for (let i = 0; i < pixels.length; i += sampleStep) {
    samples.push(pixels[i]);
  }

  // Deterministic farthest-point K-means++ seeding
  const centroids: Rgb[] = [{ ...samples[0] }];
  const minDists = new Float64Array(samples.length).fill(Infinity);

  while (centroids.length < maxColors) {
    const last = centroids[centroids.length - 1];
    let farthestIdx = 0;
    let farthestDist = -1;
    for (let i = 0; i < samples.length; i++) {
      const d = colorDistSq(samples[i], last);
      if (d < minDists[i]) minDists[i] = d;
      if (minDists[i] > farthestDist) {
        farthestDist = minDists[i];
        farthestIdx = i;
      }
    }
    if (farthestDist <= 0) break;
    centroids.push({ ...samples[farthestIdx] });
  }

  // 10 iterations of Lloyd's K-means
  const k = centroids.length;
  const sumR = new Float64Array(k);
  const sumG = new Float64Array(k);
  const sumB = new Float64Array(k);
  const cnt = new Int32Array(k);

  for (let iter = 0; iter < 10; iter++) {
    sumR.fill(0);
    sumG.fill(0);
    sumB.fill(0);
    cnt.fill(0);

    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      const idx = findNearestIndex(s, centroids);
      sumR[idx] += s.r;
      sumG[idx] += s.g;
      sumB[idx] += s.b;
      cnt[idx]++;
    }

    let moved = false;
    for (let c = 0; c < k; c++) {
      if (cnt[c] === 0) continue;
      const nr = Math.round(sumR[c] / cnt[c]);
      const ng = Math.round(sumG[c] / cnt[c]);
      const nb = Math.round(sumB[c] / cnt[c]);
      if (nr !== centroids[c].r || ng !== centroids[c].g || nb !== centroids[c].b) {
        centroids[c] = { r: nr, g: ng, b: nb };
        moved = true;
      }
    }
    if (!moved) break;
  }

  return centroids;
}

@Injectable({ providedIn: 'root' })
export class ImagePatternService {
  private readonly bufferCache = new WeakMap<
    HTMLImageElement,
    { bgKey: string; width: number; height: number; data: Uint8ClampedArray }
  >();

  /** Loads an image File and checks if it contains any transparent pixels. */
  async loadImageFile(file: File): Promise<LoadedImageSource> {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Could not decode image file.'));
        el.src = url;
      });

      // Check transparency on a small probe canvas (max 256px) for instant speed
      const probeScale = Math.min(1, 256 / Math.max(img.naturalWidth, img.naturalHeight, 1));
      const pw = Math.max(1, Math.round(img.naturalWidth * probeScale));
      const ph = Math.max(1, Math.round(img.naturalHeight * probeScale));
      const canvas = document.createElement('canvas');
      canvas.width = pw;
      canvas.height = ph;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0, pw, ph);
      const data = ctx.getImageData(0, 0, pw, ph).data;
      let hasTransparency = false;
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] < 250) {
          hasTransparency = true;
          break;
        }
      }

      const cleanName = file.name.replace(/\.[^.]+$/, '') || 'Image Pattern';
      return {
        name: cleanName,
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        hasTransparency,
        image: img,
      };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /** Resizes, composites transparent pixels, applies tuning adjustments, and quantizes colors. */
  convertToPattern(
    source: LoadedImageSource,
    options: ImagePatternOptions,
  ): ImagePatternPreview {
    const w = Math.max(4, Math.min(MAX_PATTERN_DIM, Math.round(options.width)));
    const h = Math.max(4, Math.min(MAX_PATTERN_DIM, Math.round(options.height)));
    const maxDim = Math.max(source.naturalWidth, source.naturalHeight, 1);
    // Keep small patterns fast (640px buffer), scale buffer up cleanly for large high-res patterns
    const desiredBuf = Math.max(640, Math.min(MAX_PATTERN_DIM, Math.max(w, h) * 2));
    const bufCap = Math.min(maxDim, desiredBuf);
    const bgKey = `${source.hasTransparency ? options.bgColor || '#f2ede7' : 'opaque'}:${bufCap}`;

    let cached = this.bufferCache.get(source.image);
    if (!cached || cached.bgKey !== bgKey) {
      const scale = Math.min(1, bufCap / maxDim);
      const sw = Math.max(1, Math.round(source.naturalWidth * scale));
      const sh = Math.max(1, Math.round(source.naturalHeight * scale));

      const canvas = document.createElement('canvas');
      canvas.width = sw;
      canvas.height = sh;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = options.bgColor || '#f2ede7';
      ctx.fillRect(0, 0, sw, sh);
      ctx.imageSmoothingEnabled = scale < 1;
      ctx.drawImage(source.image, 0, 0, sw, sh);

      cached = {
        bgKey,
        width: sw,
        height: sh,
        data: ctx.getImageData(0, 0, sw, sh).data,
      };
      this.bufferCache.set(source.image, cached);
    }

    const sampled = sampleRgbaToGrid(cached.data, cached.width, cached.height, w, h, {
      sampling: options.sampling,
      detailBoost: options.detailBoost,
      cropMargin: options.cropMargin,
    });

    const hasColorAdj =
      options.brightness !== 0 || options.contrast !== 0 || options.saturation !== 0;
    const pixels = hasColorAdj
      ? sampled.map((p) => adjustPixelRgb(p, options.brightness, options.contrast, options.saturation))
      : sampled;

    return quantizePixelsToGrid(pixels, w, h, {
      maxColors: options.maxColors,
      ditherStrength: options.ditherStrength,
      customPalette: options.customPalette,
    });
  }

  /** Builds a TapestryProject from a converted preview and selected craft preset. */
  buildProject(
    name: string,
    preview: ImagePatternPreview,
    craftMode: CraftMode,
  ): TapestryProject {
    const colors: StitchColor[] = preview.palette.map((c, idx) => ({
      id: `color-${idx}`,
      symbol: c.symbol,
      hex: c.hex,
      name: c.name,
    }));

    return {
      id: generateUuid(),
      name: name.trim() || 'Untitled Pattern',
      width: preview.width,
      height: preview.height,
      colors,
      grid: preview.grid,
      completedCount: 0,
      direction: craftMode === 'alpha' ? 'top-down-serpentine' : 'bottom-up-serpentine',
      maxChunkStitches: 0,
      queueLength: 5,
      craftMode,
      trackingMode: craftMode === 'alpha' ? 'row-strip' : 'sections',
      updatedAt: new Date().toISOString(),
    };
  }
}
