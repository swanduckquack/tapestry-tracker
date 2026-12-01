import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { StitchColor, TapestryProject } from '../../models/tapestry.model';
import { SectionEngineService } from '../../services/section-engine.service';
import { ModalShellComponent } from '../shared/modal-shell.component';

interface YarnPreset {
  name: string;
  hex: string;
}

const YARN_PRESETS: YarnPreset[] = [
  { name: 'Cream', hex: '#f3efe0' },
  { name: 'White', hex: '#fafafa' },
  { name: 'Oatmeal', hex: '#d8ceb8' },
  { name: 'Mustard', hex: '#d4a017' },
  { name: 'Terracotta', hex: '#b85435' },
  { name: 'Crimson', hex: '#9e2a2b' },
  { name: 'Burgundy', hex: '#5e1922' },
  { name: 'Blush', hex: '#dba6a6' },
  { name: 'Sage', hex: '#8fa889' },
  { name: 'Forest', hex: '#284b3c' },
  { name: 'Olive', hex: '#5c6638' },
  { name: 'Navy', hex: '#1d2d44' },
  { name: 'Denim', hex: '#4a6b8c' },
  { name: 'Espresso', hex: '#3d281e' },
  { name: 'Charcoal', hex: '#2b2d30' },
  { name: 'Black', hex: '#111214' },
];

@Component({
  selector: 'app-color-legend-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ModalShellComponent],
  template: `
    <app-modal-shell
      [title]="'Yarn Colors (' + project().colors.length + ')'"
      subtitle="Tap any color swatch to match your yarn, rename it, or merge similar shades."
      maxWidth="620px"
      [zIndex]="50"
      (closed)="closed.emit()"
    >
      @if (hasCustomColors()) {
        <button type="button" modalActions class="reset-all-btn" (click)="allColorsReset.emit()">
          Reset all
        </button>
      }

      <!-- Live Tapestry Preview -->
      <div class="preview-strip">
        <canvas #previewCanvas class="preview-canvas"></canvas>
        <div class="preview-caption">
          <span class="preview-title">Live Preview</span>
          <span class="preview-sub">Updates as you swap yarn colors</span>
        </div>
      </div>

      <div class="legend-list">
        @for (color of project().colors; track color.id) {
          @let isExpanded = activePickerId() === color.id;
          @let isModified = !!color.originalHex && color.hex.toLowerCase() !== color.originalHex.toLowerCase();
          <div class="legend-item" [class.merged]="!!color.mergedIntoId">
            <div class="legend-row">
              <!-- Native color picker wrapped over the swatch -->
              <label
                class="swatch-picker"
                [style.background]="color.hex"
                [style.color]="isLightHex(color.hex) ? '#24201d' : '#ffffff'"
                title="Pick yarn color"
              >
                <input
                  type="color"
                  class="native-color-input"
                  [value]="color.hex"
                  (input)="onColorInputEvent(color.id, $event)"
                />
                <span>{{ color.symbol }}</span>
              </label>

                <div class="legend-fields">
                  <input
                    type="text"
                    class="name-input"
                    [ngModel]="color.name"
                    (ngModelChange)="colorRenamed.emit({ colorId: color.id, name: $event })"
                    placeholder="Yarn name..."
                  />
                  <div class="meta-row">
                    <span class="stitch-meta">
                      {{ (colorCounts().get(color.id) ?? 0).toLocaleString() }} stitches ·
                      {{ color.hex }}
                    </span>
                    <button
                      type="button"
                      class="inline-btn"
                      (click)="togglePresets(color.id)"
                    >
                      {{ isExpanded ? 'Hide presets' : 'Presets' }}
                    </button>
                    @if (isModified) {
                      <button
                        type="button"
                        class="inline-btn"
                        (click)="colorReset.emit(color.id)"
                      >
                        Reset
                      </button>
                    }
                  </div>
                </div>

                <div class="merge-col">
                  <label class="merge-label">Merge into</label>
                  <select
                    class="merge-select"
                    [ngModel]="color.mergedIntoId ?? ''"
                    (ngModelChange)="
                      colorMerged.emit({ sourceId: color.id, targetId: $event || undefined })
                    "
                  >
                    <option value="">None</option>
                    @for (target of project().colors; track target.id) {
                      @if (target.id !== color.id && !target.mergedIntoId) {
                        <option [value]="target.id">
                          {{ target.symbol }} — {{ target.name }}
                        </option>
                      }
                    }
                  </select>
                </div>
              </div>

              @if (isExpanded) {
                <div class="preset-drawer">
                  <div class="preset-grid">
                    @for (preset of presets; track preset.hex) {
                      <button
                        type="button"
                        class="preset-chip"
                        [class.selected]="color.hex.toLowerCase() === preset.hex"
                        (click)="applyPreset(color, preset)"
                        [title]="preset.name + ' (' + preset.hex + ')'"
                      >
                        <span class="preset-dot" [style.background]="preset.hex"></span>
                        <span>{{ preset.name }}</span>
                      </button>
                    }
                  </div>
                </div>
              }
            </div>
          }
        </div>
    </app-modal-shell>
  `,
  styles: `
    .reset-all-btn {
      background: #24201d;
      color: #e7e1da;
      border: 1px solid #2e2925;
      border-radius: 6px;
      padding: 5px 10px;
      font-size: 0.76rem;
      font-weight: 500;
      cursor: pointer;
    }

    .reset-all-btn:hover {
      background: #2e2925;
    }

    .preview-strip {
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 10px 18px;
      background: #141210;
      border-bottom: 1px solid #2e2925;
    }

    .preview-canvas {
      height: 74px;
      width: auto;
      max-width: 110px;
      border-radius: 5px;
      border: 1px solid #2e2925;
      image-rendering: pixelated;
      flex-shrink: 0;
    }

    .preview-caption {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .preview-title {
      font-size: 0.84rem;
      font-weight: 600;
      color: #f2ede7;
    }

    .preview-sub {
      font-size: 0.76rem;
      color: #787067;
    }

    .legend-list {
      padding: 12px 18px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .legend-item {
      background: #24201d;
      border: 1px solid #2e2925;
      border-radius: 8px;
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .legend-item.merged {
      opacity: 0.55;
    }

    .legend-row {
      display: flex;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
    }

    .swatch-picker {
      position: relative;
      width: 40px;
      height: 40px;
      border-radius: 7px;
      border: 1.5px solid rgba(255, 255, 255, 0.25);
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: ui-monospace, monospace;
      font-weight: 700;
      cursor: pointer;
      flex-shrink: 0;
      overflow: hidden;
    }

    .swatch-picker:hover {
      border-color: #ffffff;
    }

    .native-color-input {
      position: absolute;
      inset: 0;
      opacity: 0;
      width: 100%;
      height: 100%;
      cursor: pointer;
      border: none;
      padding: 0;
    }

    .legend-fields {
      flex: 1;
      min-width: 170px;
      display: flex;
      flex-direction: column;
      gap: 5px;
    }

    .name-input,
    .merge-select {
      background: #141210;
      color: #f2ede7;
      border: 1px solid #2e2925;
      border-radius: 6px;
      padding: 5px 8px;
      font-size: 0.82rem;
    }

    .meta-row {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }

    .stitch-meta {
      font-size: 0.74rem;
      color: #a89f94;
    }

    .inline-btn {
      background: #2e2925;
      color: #e7e1da;
      border: none;
      border-radius: 4px;
      padding: 2px 7px;
      font-size: 0.72rem;
      font-weight: 500;
      cursor: pointer;
    }

    .inline-btn:hover {
      background: #443c35;
    }

    .merge-col {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }

    .merge-label {
      font-size: 0.68rem;
      color: #a89f94;
      text-transform: uppercase;
    }

    .preset-drawer {
      padding-top: 8px;
      border-top: 1px solid #2e2925;
    }

    .preset-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    .preset-chip {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      background: #141210;
      color: #d6cfc7;
      border: 1px solid #2e2925;
      border-radius: 6px;
      padding: 4px 8px;
      font-size: 0.74rem;
      cursor: pointer;
    }

    .preset-chip:hover {
      border-color: #5c534a;
    }

    .preset-chip.selected {
      border-color: #f2ede7;
      color: #ffffff;
    }

    .preset-dot {
      width: 12px;
      height: 12px;
      border-radius: 3px;
      border: 1px solid rgba(255, 255, 255, 0.2);
      flex-shrink: 0;
    }
  `,
})
export class ColorLegendModalComponent {
  private readonly engine = inject(SectionEngineService);

  readonly project = input.required<TapestryProject>();
  readonly closed = output<void>();
  readonly colorRenamed = output<{ colorId: string; name: string }>();
  readonly colorHexChanged = output<{ colorId: string; hex: string }>();
  readonly colorReset = output<string>();
  readonly allColorsReset = output<void>();
  readonly colorMerged = output<{ sourceId: string; targetId?: string }>();

  private readonly previewCanvasRef = viewChild<ElementRef<HTMLCanvasElement>>('previewCanvas');

  readonly activePickerId = signal<string | null>(null);
  readonly presets = YARN_PRESETS;

  readonly colorCounts = computed(() => this.engine.getColorCounts(this.project()));
  readonly hasCustomColors = computed(() =>
    this.project()
      .colors.some((c) => !!c.originalHex && c.hex.toLowerCase() !== c.originalHex.toLowerCase()),
  );

  constructor() {
    effect(() => {
      const proj = this.project();
      const canvas = this.previewCanvasRef()?.nativeElement;
      if (canvas) {
        this.drawPreview(canvas, proj);
      }
    });
  }

  onColorInputEvent(colorId: string, event: Event): void {
    const input = event.target as HTMLInputElement | null;
    if (input?.value) {
      this.colorHexChanged.emit({ colorId, hex: input.value });
    }
  }

  togglePresets(colorId: string): void {
    this.activePickerId.update((curr) => (curr === colorId ? null : colorId));
  }

  applyPreset(color: StitchColor, preset: YarnPreset): void {
    this.colorHexChanged.emit({ colorId: color.id, hex: preset.hex });
    if (color.name.startsWith('Color ')) {
      this.colorRenamed.emit({ colorId: color.id, name: `${preset.name} Yarn` });
    }
  }

  isLightHex(hex: string): boolean {
    const r = parseInt(hex.slice(1, 3), 16) || 0;
    const g = parseInt(hex.slice(3, 5), 16) || 0;
    const b = parseInt(hex.slice(5, 7), 16) || 0;
    return (r * 299 + g * 587 + b * 114) / 1000 > 145;
  }

  private drawPreview(canvas: HTMLCanvasElement, proj: TapestryProject): void {
    if (canvas.width !== proj.width || canvas.height !== proj.height) {
      canvas.width = proj.width;
      canvas.height = proj.height;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const imgData = ctx.createImageData(proj.width, proj.height);
    const data = imgData.data;

    const rgbPalette = proj.colors.map((_, i) => {
      const effIdx = this.engine.resolveEffectiveColorIndex(proj.colors, i);
      const hex = proj.colors[effIdx]?.hex ?? '#787067';
      return [
        parseInt(hex.slice(1, 3), 16) || 0,
        parseInt(hex.slice(3, 5), 16) || 0,
        parseInt(hex.slice(5, 7), 16) || 0,
      ];
    });

    for (let i = 0; i < proj.grid.length; i++) {
      const rgb = rgbPalette[proj.grid[i]] ?? [120, 120, 120];
      const p = i * 4;
      data[p] = rgb[0];
      data[p + 1] = rgb[1];
      data[p + 2] = rgb[2];
      data[p + 3] = 255;
    }

    ctx.putImageData(imgData, 0, 0);
  }
}
