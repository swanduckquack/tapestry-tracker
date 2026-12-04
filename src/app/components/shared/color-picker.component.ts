import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';

export type ColorFormatMode = 'hex' | 'hsl' | 'rgb';

interface Hsv {
  h: number; // 0..360
  s: number; // 0..100
  v: number; // 0..100
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

interface Hsl {
  h: number;
  s: number;
  l: number;
}

interface EyeDropperCtor {
  new (): { open(): Promise<{ sRGBHex: string }> };
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function hexToRgb(hex: string): Rgb | null {
  const clean = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    };
  }
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return {
      r: parseInt(clean[0] + clean[0], 16),
      g: parseInt(clean[1] + clean[1], 16),
      b: parseInt(clean[2] + clean[2], 16),
    };
  }
  return null;
}

function rgbToHex({ r, g, b }: Rgb): string {
  const f = (n: number) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
  return `#${f(r)}${f(g)}${f(b)}`;
}

function rgbToHsv({ r, g, b }: Rgb): Hsv {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d > 0) {
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
    else if (max === gn) h = ((bn - rn) / d + 2) * 60;
    else h = ((rn - gn) / d + 4) * 60;
  }
  const s = max === 0 ? 0 : (d / max) * 100;
  const v = max * 100;
  return { h, s, v };
}

function hsvToRgb({ h, s, v }: Hsv): Rgb {
  const sn = clamp(s, 0, 100) / 100;
  const vn = clamp(v, 0, 100) / 100;
  const c = vn * sn;
  const hh = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  const m = vn - c;

  let r = 0;
  let g = 0;
  let b = 0;
  if (hh < 1) [r, g, b] = [c, x, 0];
  else if (hh < 2) [r, g, b] = [x, c, 0];
  else if (hh < 3) [r, g, b] = [0, c, x];
  else if (hh < 4) [r, g, b] = [0, x, c];
  else if (hh < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  return {
    r: Math.round((r + m) * 255),
    g: Math.round((g + m) * 255),
    b: Math.round((b + m) * 255),
  };
}

function rgbToHsl({ r, g, b }: Rgb): Hsl {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;

  let h = 0;
  let s = 0;
  if (d > 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
    else if (max === gn) h = ((bn - rn) / d + 2) * 60;
    else h = ((rn - gn) / d + 4) * 60;
  }
  return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
}

function hslToRgb({ h, s, l }: Hsl): Rgb {
  const sn = clamp(s, 0, 100) / 100;
  const ln = clamp(l, 0, 100) / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const hh = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  const m = ln - c / 2;

  let r = 0;
  let g = 0;
  let b = 0;
  if (hh < 1) [r, g, b] = [c, x, 0];
  else if (hh < 2) [r, g, b] = [x, c, 0];
  else if (hh < 3) [r, g, b] = [0, c, x];
  else if (hh < 4) [r, g, b] = [0, x, c];
  else if (hh < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];

  return {
    r: Math.round((r + m) * 255),
    g: Math.round((g + m) * 255),
    b: Math.round((b + m) * 255),
  };
}

@Component({
  selector: 'app-color-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.escape)': 'close()',
  },
  template: `
    <button
      #triggerBtn
      type="button"
      class="swatch-trigger"
      [class.size-sm]="size() === 'sm'"
      [class.size-md]="size() === 'md'"
      [style.background]="value()"
      [style.color]="isLight() ? '#1c1917' : '#f2ede7'"
      [title]="title()"
      [attr.aria-label]="title()"
      (click)="toggle($event)"
    >
      @if (label()) {
        <span>{{ label() }}</span>
      }
    </button>

    @if (open()) {
      <div class="picker-backdrop" (click)="close()"></div>
      <div
        class="picker-popover"
        [style.left.px]="popLeft()"
        [style.top.px]="popTop()"
        (click)="$event.stopPropagation()"
      >
        <!-- Visual 2D Saturation / Brightness area -->
        <div
          class="sv-area"
          [style.background]="'hsl(' + hsv().h + ', 100%, 50%)'"
          (pointerdown)="onSvPointerDown($event)"
          (pointermove)="onSvPointerMove($event)"
          (pointerup)="onSvPointerUp()"
          (pointercancel)="onSvPointerUp()"
        >
          <div class="sv-white"></div>
          <div class="sv-black"></div>
          <div
            class="sv-thumb"
            [style.left.%]="hsv().s"
            [style.top.%]="100 - hsv().v"
            [style.background]="currentHex()"
          ></div>
        </div>

        <!-- Hue spectrum bar + preview + optional eyedropper -->
        <div class="hue-row">
          <div class="preview-chip" [style.background]="currentHex()"></div>
          <div
            class="hue-track"
            (pointerdown)="onHuePointerDown($event)"
            (pointermove)="onHuePointerMove($event)"
            (pointerup)="onHuePointerUp()"
            (pointercancel)="onHuePointerUp()"
          >
            <div class="hue-thumb" [style.left.%]="(hsv().h / 360) * 100"></div>
          </div>
          @if (supportsEyeDropper) {
            <button
              type="button"
              class="eyedrop-btn"
              title="Pick color from screen"
              aria-label="Pick color from screen"
              (click)="pickFromScreen()"
            >
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
                <path d="M11.2 2.4a1.7 1.7 0 0 1 2.4 2.4l-1.5 1.5.7.7-1 1-.7-.7-4.7 4.7-2.6.6.6-2.6 4.7-4.7-.7-.7 1-1 .7.7 1.1-1.9z" stroke-linejoin="round" />
              </svg>
            </button>
          }
        </div>

        <!-- Format Switcher: auto HEX, switchable to HSL / RGB -->
        <div class="mode-bar">
          @for (m of modes; track m) {
            <button
              type="button"
              class="mode-btn"
              [class.active]="mode() === m"
              (click)="mode.set(m)"
            >
              {{ m.toUpperCase() }}
            </button>
          }
        </div>

        <!-- Value Inputs -->
        @if (mode() === 'hex') {
          <div class="hex-row">
            <input
              type="text"
              class="hex-input"
              maxlength="7"
              spellcheck="false"
              [value]="hexDraft()"
              (input)="onHexInput($event)"
              (blur)="syncHexDraft()"
              aria-label="Hex color code"
            />
          </div>
        } @else if (mode() === 'hsl') {
          <div class="triple-row">
            <label class="chan">
              <input
                type="number"
                class="chan-input"
                min="0"
                max="360"
                [value]="hsl().h"
                (input)="onHslInput('h', $event)"
              />
              <span>H</span>
            </label>
            <label class="chan">
              <input
                type="number"
                class="chan-input"
                min="0"
                max="100"
                [value]="hsl().s"
                (input)="onHslInput('s', $event)"
              />
              <span>S</span>
            </label>
            <label class="chan">
              <input
                type="number"
                class="chan-input"
                min="0"
                max="100"
                [value]="hsl().l"
                (input)="onHslInput('l', $event)"
              />
              <span>L</span>
            </label>
          </div>
        } @else {
          <div class="triple-row">
            <label class="chan">
              <input
                type="number"
                class="chan-input"
                min="0"
                max="255"
                [value]="rgb().r"
                (input)="onRgbInput('r', $event)"
              />
              <span>R</span>
            </label>
            <label class="chan">
              <input
                type="number"
                class="chan-input"
                min="0"
                max="255"
                [value]="rgb().g"
                (input)="onRgbInput('g', $event)"
              />
              <span>G</span>
            </label>
            <label class="chan">
              <input
                type="number"
                class="chan-input"
                min="0"
                max="255"
                [value]="rgb().b"
                (input)="onRgbInput('b', $event)"
              />
              <span>B</span>
            </label>
          </div>
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      vertical-align: middle;
    }

    .swatch-trigger {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: 5px;
      border: 1px solid rgba(255, 255, 255, 0.16);
      font-weight: 700;
      cursor: pointer;
      padding: 0;
      flex-shrink: 0;
      transition: transform 0.1s ease, border-color 0.12s ease;
    }

    .swatch-trigger:hover {
      border-color: rgba(255, 255, 255, 0.42);
    }

    .size-sm {
      width: 20px;
      height: 20px;
      font-size: 0.65rem;
    }

    .size-md {
      width: 36px;
      height: 36px;
      border-radius: 8px;
      font-size: 0.9rem;
    }

    .picker-backdrop {
      position: fixed;
      inset: 0;
      z-index: 998;
    }

    .picker-popover {
      position: fixed;
      z-index: 999;
      width: 232px;
      background: #1c1917;
      border: 1px solid #3a332d;
      border-radius: 10px;
      padding: 10px;
      box-shadow: 0 14px 36px rgba(0, 0, 0, 0.55);
      display: flex;
      flex-direction: column;
      gap: 9px;
      user-select: none;
    }

    .sv-area {
      position: relative;
      width: 100%;
      height: 126px;
      border-radius: 7px;
      overflow: hidden;
      cursor: crosshair;
      touch-action: none;
      border: 1px solid rgba(255, 255, 255, 0.08);
    }

    .sv-white {
      position: absolute;
      inset: 0;
      background: linear-gradient(to right, #ffffff, transparent);
    }

    .sv-black {
      position: absolute;
      inset: 0;
      background: linear-gradient(to top, #000000, transparent);
    }

    .sv-thumb {
      position: absolute;
      width: 13px;
      height: 13px;
      border-radius: 50%;
      border: 2px solid #ffffff;
      box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.65);
      transform: translate(-50%, -50%);
      pointer-events: none;
    }

    .hue-row {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .preview-chip {
      width: 22px;
      height: 22px;
      border-radius: 5px;
      border: 1px solid rgba(255, 255, 255, 0.16);
      flex-shrink: 0;
    }

    .hue-track {
      position: relative;
      flex: 1;
      height: 12px;
      border-radius: 999px;
      background: linear-gradient(
        to right,
        #ff0000,
        #ffff00,
        #00ff00,
        #00ffff,
        #0000ff,
        #ff00ff,
        #ff0000
      );
      cursor: pointer;
      touch-action: none;
    }

    .hue-thumb {
      position: absolute;
      top: 50%;
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: #f2ede7;
      border: 2px solid #1c1917;
      box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.45);
      transform: translate(-50%, -50%);
      pointer-events: none;
    }

    .eyedrop-btn {
      width: 22px;
      height: 22px;
      border-radius: 5px;
      background: #24201d;
      border: 1px solid #3a332d;
      color: #d6cfc7;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      padding: 3px;
      flex-shrink: 0;
    }

    .eyedrop-btn:hover {
      background: #2e2925;
      color: #f2ede7;
    }

    .mode-bar {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      background: #141210;
      border: 1px solid #2e2925;
      border-radius: 6px;
      padding: 2px;
      gap: 2px;
    }

    .mode-btn {
      background: transparent;
      border: none;
      color: #a89f94;
      font-size: 0.66rem;
      font-family: ui-monospace, monospace;
      font-weight: 700;
      padding: 3px 0;
      border-radius: 4px;
      cursor: pointer;
    }

    .mode-btn.active {
      background: #2e2925;
      color: #f2ede7;
    }

    .hex-input,
    .chan-input {
      width: 100%;
      background: #141210;
      color: #f2ede7;
      border: 1px solid #2e2925;
      border-radius: 6px;
      padding: 5px 7px;
      font-size: 0.78rem;
      font-family: ui-monospace, monospace;
      text-align: center;
      box-sizing: border-box;
    }

    .hex-input:focus,
    .chan-input:focus {
      outline: none;
      border-color: #c98a5b;
    }

    .triple-row {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 6px;
    }

    .chan {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
      font-size: 0.64rem;
      font-family: ui-monospace, monospace;
      color: #787067;
    }
  `,
})
export class ColorPickerComponent {
  readonly value = input.required<string>();
  readonly label = input<string>('');
  readonly title = input<string>('Pick color');
  readonly size = input<'sm' | 'md'>('sm');

  readonly valueChange = output<string>();

  readonly modes: readonly ColorFormatMode[] = ['hex', 'hsl', 'rgb'];
  readonly mode = signal<ColorFormatMode>('hex');
  readonly open = signal(false);
  readonly popLeft = signal(0);
  readonly popTop = signal(0);

  readonly hsv = signal<Hsv>({ h: 25, s: 55, v: 79 });
  readonly hexDraft = signal('#c98a5b');

  readonly rgb = computed(() => hsvToRgb(this.hsv()));
  readonly hsl = computed(() => rgbToHsl(this.rgb()));
  readonly currentHex = computed(() => rgbToHex(this.rgb()));
  readonly isLight = computed(() => {
    const c = hexToRgb(this.value()) ?? { r: 200, g: 200, b: 200 };
    return (c.r * 299 + c.g * 587 + c.b * 114) / 1000 > 145;
  });

  readonly supportsEyeDropper =
    typeof window !== 'undefined' && 'EyeDropper' in window;

  private readonly triggerBtn = viewChild<ElementRef<HTMLButtonElement>>('triggerBtn');
  private draggingSv = false;
  private draggingHue = false;

  constructor() {
    effect(() => {
      const parsed = hexToRgb(this.value());
      if (!parsed) return;
      const incomingHex = rgbToHex(parsed);
      if (incomingHex !== this.currentHex()) {
        this.hsv.set(rgbToHsv(parsed));
      }
      this.hexDraft.set(incomingHex);
    });
  }

  toggle(event: MouseEvent): void {
    event.stopPropagation();
    if (this.open()) {
      this.open.set(false);
      return;
    }
    const btn = this.triggerBtn()?.nativeElement;
    if (btn) {
      const rect = btn.getBoundingClientRect();
      const popW = 232;
      const popH = 260;
      const left = clamp(rect.left, 8, Math.max(8, window.innerWidth - popW - 8));
      const spaceBelow = window.innerHeight - rect.bottom;
      const top =
        spaceBelow >= popH + 10
          ? rect.bottom + 6
          : clamp(rect.top - popH - 6, 8, Math.max(8, window.innerHeight - popH - 8));
      this.popLeft.set(left);
      this.popTop.set(top);
    }
    this.hexDraft.set(this.currentHex());
    this.open.set(true);
  }

  close(): void {
    this.open.set(false);
  }

  onSvPointerDown(event: PointerEvent): void {
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.draggingSv = true;
    this.updateSvFromEvent(event);
  }

  onSvPointerMove(event: PointerEvent): void {
    if (!this.draggingSv) return;
    this.updateSvFromEvent(event);
  }

  onSvPointerUp(): void {
    this.draggingSv = false;
  }

  onHuePointerDown(event: PointerEvent): void {
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.draggingHue = true;
    this.updateHueFromEvent(event);
  }

  onHuePointerMove(event: PointerEvent): void {
    if (!this.draggingHue) return;
    this.updateHueFromEvent(event);
  }

  onHuePointerUp(): void {
    this.draggingHue = false;
  }

  onHexInput(event: Event): void {
    const raw = (event.target as HTMLInputElement).value;
    this.hexDraft.set(raw);
    const parsed = hexToRgb(raw);
    if (parsed) {
      this.hsv.set(rgbToHsv(parsed));
      this.valueChange.emit(rgbToHex(parsed));
    }
  }

  syncHexDraft(): void {
    this.hexDraft.set(this.currentHex());
  }

  onHslInput(channel: 'h' | 's' | 'l', event: Event): void {
    const num = Number((event.target as HTMLInputElement).value);
    if (Number.isNaN(num)) return;
    const cur = this.hsl();
    const next: Hsl = {
      h: channel === 'h' ? clamp(num, 0, 360) : cur.h,
      s: channel === 's' ? clamp(num, 0, 100) : cur.s,
      l: channel === 'l' ? clamp(num, 0, 100) : cur.l,
    };
    const nextRgb = hslToRgb(next);
    this.hsv.set(rgbToHsv(nextRgb));
    const hex = rgbToHex(nextRgb);
    this.hexDraft.set(hex);
    this.valueChange.emit(hex);
  }

  onRgbInput(channel: 'r' | 'g' | 'b', event: Event): void {
    const num = Number((event.target as HTMLInputElement).value);
    if (Number.isNaN(num)) return;
    const cur = this.rgb();
    const next: Rgb = {
      r: channel === 'r' ? clamp(num, 0, 255) : cur.r,
      g: channel === 'g' ? clamp(num, 0, 255) : cur.g,
      b: channel === 'b' ? clamp(num, 0, 255) : cur.b,
    };
    this.hsv.set(rgbToHsv(next));
    const hex = rgbToHex(next);
    this.hexDraft.set(hex);
    this.valueChange.emit(hex);
  }

  async pickFromScreen(): Promise<void> {
    const Ctor = (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper;
    if (!Ctor) return;
    try {
      const result = await new Ctor().open();
      const parsed = hexToRgb(result.sRGBHex);
      if (parsed) {
        const hex = rgbToHex(parsed);
        this.hsv.set(rgbToHsv(parsed));
        this.hexDraft.set(hex);
        this.valueChange.emit(hex);
      }
    } catch {
      // User cancelled eyedropper
    }
  }

  private updateSvFromEvent(event: PointerEvent): void {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const s = clamp(((event.clientX - rect.left) / rect.width) * 100, 0, 100);
    const v = clamp(100 - ((event.clientY - rect.top) / rect.height) * 100, 0, 100);
    this.hsv.update((cur) => ({ ...cur, s, v }));
    const hex = this.currentHex();
    this.hexDraft.set(hex);
    this.valueChange.emit(hex);
  }

  private updateHueFromEvent(event: PointerEvent): void {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const h = clamp(((event.clientX - rect.left) / rect.width) * 360, 0, 360);
    this.hsv.update((cur) => ({ ...cur, h }));
    const hex = this.currentHex();
    this.hexDraft.set(hex);
    this.valueChange.emit(hex);
  }
}
