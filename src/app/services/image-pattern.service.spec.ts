import { TestBed } from '@angular/core/testing';
import {
  adjustPixelRgb,
  computeAutoHeight,
  ImagePatternService,
  quantizePixelsToGrid,
  sampleRgbaToGrid,
} from './image-pattern.service';

describe('ImagePatternService', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({});
  });

  it('preserves exact colors when pixel art has <= maxColors unique colors', () => {
    const pixels = [
      { r: 200, g: 40, b: 40 },
      { r: 200, g: 40, b: 40 },
      { r: 30, g: 80, b: 200 },
      { r: 240, g: 240, b: 240 },
    ];
    const result = quantizePixelsToGrid(pixels, 2, 2, {
      maxColors: 6,
      dither: false,
      customPalette: null,
    });

    expect(result.palette.length).toBe(3);
    expect(result.palette[0].hex).toBe('#c82828');
    expect(result.palette[0].count).toBe(2);
    expect(result.grid.length).toBe(4);
  });

  it('quantizes multi-shade pixels down to maxColors and supports dithering', () => {
    const pixels = [];
    for (let i = 0; i < 16; i++) {
      pixels.push({ r: i * 16, g: i * 12, b: 255 - i * 15 });
    }
    const solid = quantizePixelsToGrid(pixels, 4, 4, {
      maxColors: 3,
      dither: false,
      customPalette: null,
    });
    const dithered = quantizePixelsToGrid(pixels, 4, 4, {
      maxColors: 3,
      dither: true,
      customPalette: null,
    });

    expect(solid.palette.length).toBeLessThanOrEqual(3);
    expect(dithered.palette.length).toBeLessThanOrEqual(3);
    expect(solid.palette.reduce((s, c) => s + c.count, 0)).toBe(16);
    expect(dithered.palette.reduce((s, c) => s + c.count, 0)).toBe(16);
  });

  it('snaps strictly to a custom locked palette', () => {
    const pixels = [
      { r: 210, g: 50, b: 40 },
      { r: 20, g: 30, b: 40 },
      { r: 250, g: 245, b: 240 },
      { r: 190, g: 60, b: 50 },
    ];
    const result = quantizePixelsToGrid(pixels, 2, 2, {
      maxColors: 8,
      dither: false,
      customPalette: ['#000000', '#ffffff', '#cc0000'],
    });

    expect(result.palette.map((c) => c.hex)).toEqual(['#000000', '#ffffff', '#cc0000']);
    expect(result.palette[2].count).toBe(2);
  });

  it('computes auto height for square vs crochet-sc stitch ratios and builds alpha/tapestry projects', () => {
    expect(computeAutoHeight(100, 100, 40, 'square')).toBe(40);
    expect(computeAutoHeight(100, 100, 40, 'crochet-sc')).toBe(35);

    const svc = TestBed.inject(ImagePatternService);
    const preview = quantizePixelsToGrid(
      [
        { r: 0, g: 0, b: 0 },
        { r: 255, g: 255, b: 255 },
        { r: 255, g: 255, b: 255 },
        { r: 0, g: 0, b: 0 },
      ],
      2,
      2,
      { maxColors: 2, dither: false, customPalette: null },
    );

    const alphaProj = svc.buildProject('Bracelet', preview, 'alpha');
    expect(alphaProj.craftMode).toBe('alpha');
    expect(alphaProj.direction).toBe('top-down-serpentine');
    expect(alphaProj.trackingMode).toBe('row-strip');

    const tapProj = svc.buildProject('Wall Hanging', preview, 'tapestry');
    expect(tapProj.craftMode).toBe('tapestry');
    expect(tapProj.direction).toBe('bottom-up-serpentine');
    expect(tapProj.trackingMode).toBe('sections');
  });

  it('recovers thin borders when downscaling with detailBoost and supports color adjustments', () => {
    // 20x20 cream canvas with a 1px dark green border along the bottom row (y = 19)
    const srcW = 20;
    const srcH = 20;
    const rgba = new Uint8ClampedArray(srcW * srcH * 4);
    for (let y = 0; y < srcH; y++) {
      for (let x = 0; x < srcW; x++) {
        const p = (y * srcW + x) * 4;
        const isBottomBorder = y === 19;
        rgba[p] = isBottomBorder ? 15 : 230;
        rgba[p + 1] = isBottomBorder ? 95 : 220;
        rgba[p + 2] = isBottomBorder ? 20 : 205;
        rgba[p + 3] = 255;
      }
    }

    // Without detailBoost, nearest-neighbor misses y = 19 when downscaling 20x20 -> 5x5
    const plain = sampleRgbaToGrid(rgba, srcW, srcH, 5, 5, {
      sampling: 'pixel-art',
      detailBoost: 0,
      cropMargin: 0,
    });
    expect(plain[4 * 5 + 2].r).toBeGreaterThan(200);

    // With detailBoost = 80, the bottom row recovers the dark green border
    const boosted = sampleRgbaToGrid(rgba, srcW, srcH, 5, 5, {
      sampling: 'lines',
      detailBoost: 80,
      cropMargin: 0,
    });
    expect(boosted[4 * 5 + 2].r).toBeLessThan(80);
    expect(boosted[4 * 5 + 2].g).toBeGreaterThan(boosted[4 * 5 + 2].r);

    // Contrast & brightness adjustment sanity check
    const brighter = adjustPixelRgb({ r: 100, g: 100, b: 100 }, 50, 0, 0);
    expect(brighter.r).toBeGreaterThan(150);
  });
});
