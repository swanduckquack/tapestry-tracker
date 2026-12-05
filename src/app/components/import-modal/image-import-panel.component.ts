import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CraftMode, TapestryProject } from '../../models/tapestry.model';
import { ProjectStoreService } from '../../services/project-store.service';
import { ColorPickerComponent } from '../shared/color-picker.component';
import {
  computeAutoHeight,
  ImagePatternPreview,
  ImagePatternService,
  ImageSamplingMode,
  LoadedImageSource,
  MAX_PATTERN_DIM,
  StitchAspectRatio,
} from '../../services/image-pattern.service';

@Component({
  selector: 'app-image-import-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ColorPickerComponent],
  template: `
    @if (!source()) {
      <label
        class="dropzone"
        [class.dragging]="isDragging()"
        (dragover)="onDragOver($event)"
        (dragleave)="isDragging.set(false)"
        (drop)="onDrop($event)"
      >
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
          hidden
          (change)="onFileSelected($event)"
        />
        <svg class="drop-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <rect x="3" y="4" width="18" height="16" rx="2.5" />
          <circle cx="8.5" cy="9.5" r="1.5" />
          <path d="M3.5 17.5l5-5 3.5 3.5 3-3 5.5 4.5" stroke-linejoin="round" />
        </svg>
        <div class="drop-title">Drop a PNG or image here</div>
        <div class="drop-sub">Convert pixel art, alpha charts, or photos into a pattern</div>
      </label>
    } @else {
      <div class="converter-layout">
        <!-- Left: Large Interactive Zoomable Preview -->
        <div class="preview-col">
          <div
            class="preview-stage"
            (pointerdown)="onPointerDown($event)"
            (pointermove)="onPointerMove($event)"
            (pointerup)="onPointerUp($event)"
            (pointercancel)="onPointerUp($event)"
            (wheel)="onWheel($event)"
            (dblclick)="resetZoom()"
          >
            <canvas #previewCanvas class="preview-canvas"></canvas>

            <div class="preview-tools" (pointerdown)="$event.stopPropagation()">
              <button
                type="button"
                class="tool-btn"
                [class.active]="showGrid()"
                (click)="showGrid.set(!showGrid())"
                title="Toggle stitch gridlines"
                aria-label="Toggle gridlines"
              >
                <svg class="tool-icon" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.4">
                  <rect x="1.8" y="1.8" width="10.4" height="10.4" rx="1.2" />
                  <path d="M5.3 1.8v10.4M8.7 1.8v10.4M1.8 5.3h10.4M1.8 8.7h10.4" />
                </svg>
              </button>
              <button type="button" class="tool-btn" (click)="zoomBy(1.35)" title="Zoom in" aria-label="Zoom in">
                <svg class="tool-icon" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.6">
                  <path d="M7 3v8M3 7h8" stroke-linecap="round" />
                </svg>
              </button>
              <button
                type="button"
                class="tool-btn"
                (click)="zoomBy(0.75)"
                [disabled]="zoom() <= 1.01"
                title="Zoom out"
                aria-label="Zoom out"
              >
                <svg class="tool-icon" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.6">
                  <path d="M3 7h8" stroke-linecap="round" />
                </svg>
              </button>
              @if (zoom() > 1.01 || panX() !== 0 || panY() !== 0) {
                <button type="button" class="tool-btn" (click)="resetZoom()" title="Reset zoom" aria-label="Reset zoom">
                  <svg class="tool-icon" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5">
                    <path d="M2.8 7a4.2 4.2 0 1 0 1.2-3M2.8 3.2V5.6h2.4" stroke-linecap="round" stroke-linejoin="round" />
                  </svg>
                </button>
              }
            </div>
          </div>

          <div class="preview-meta">
            <span class="mono-dim">
              {{ preview()?.width }} × {{ preview()?.height }} ·
              {{ ((preview()?.width ?? 0) * (preview()?.height ?? 0)).toLocaleString() }}
              {{ craftMode() === 'alpha' ? 'knots' : 'st' }}
              @if (zoom() > 1.01) {
                · {{ zoom().toFixed(1) }}×
              }
            </span>
            <button type="button" class="text-btn" (click)="resetImage()">Change image</button>
          </div>
        </div>

        <!-- Right: Controls -->
        <div class="controls-col">
          <div class="row-2">
            <label class="field">
              <span>Name</span>
              <input
                type="text"
                class="text-input"
                [ngModel]="projectName()"
                (ngModelChange)="projectName.set($event)"
                placeholder="Pattern name"
              />
            </label>

            <div class="field">
              <span>Craft</span>
              <div class="segmented">
                <button
                  type="button"
                  class="seg-btn"
                  [class.active]="craftMode() === 'tapestry'"
                  (click)="setCraftMode('tapestry')"
                >
                  Tapestry
                </button>
                <button
                  type="button"
                  class="seg-btn"
                  [class.active]="craftMode() === 'alpha'"
                  (click)="setCraftMode('alpha')"
                >
                  Alpha
                </button>
              </div>
            </div>
          </div>

          <div class="dim-card">
            <div class="dim-head">
              <span class="opt-label">Grid Size</span>
              <div class="head-actions">
                @if (store.activeProject(); as active) {
                  <button
                    type="button"
                    class="lock-pill"
                    (click)="matchActiveSize(active)"
                    title="Copy width, height, and craft mode from your active project"
                  >
                    Match {{ active.width }}×{{ active.height }}
                  </button>
                }
                <button
                  type="button"
                  class="lock-pill"
                  [class.active]="lockAspect()"
                  (click)="toggleLockAspect()"
                  [title]="lockAspect() ? 'Aspect ratio locked' : 'Aspect ratio unlocked'"
                >
                  <svg class="mini-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
                    @if (lockAspect()) {
                      <rect x="4" y="7.5" width="8" height="6" rx="1.2" />
                      <path d="M5.8 7.5V5.3a2.2 2.2 0 1 1 4.4 0v2.2" />
                    } @else {
                      <rect x="4" y="7.5" width="8" height="6" rx="1.2" />
                      <path d="M5.8 7.5V5.3a2.2 2.2 0 0 1 4.2-.8" stroke-linecap="round" />
                    }
                  </svg>
                  <span>{{ lockAspect() ? 'Locked' : 'Free' }}</span>
                </button>
              </div>
            </div>

            <div class="param-row">
              <span class="param-label">Width ({{ craftMode() === 'alpha' ? 'str' : 'st' }})</span>
              <input
                type="range"
                class="param-slider"
                min="8"
                [max]="sliderMaxWidth()"
                [ngModel]="clamp(targetWidth(), 8, sliderMaxWidth())"
                (ngModelChange)="onWidthChange($event)"
                aria-label="Width slider"
              />
              <input
                type="number"
                class="num-input"
                min="4"
                [max]="maxDim"
                [ngModel]="targetWidth()"
                (ngModelChange)="onWidthChange($event)"
                aria-label="Width"
              />
            </div>

            <div class="param-row">
              <span class="param-label">Height (rows)</span>
              <input
                type="range"
                class="param-slider"
                min="8"
                [max]="sliderMaxHeight()"
                [ngModel]="clamp(targetHeight(), 8, sliderMaxHeight())"
                (ngModelChange)="onHeightChange($event)"
                aria-label="Height slider"
              />
              <input
                type="number"
                class="num-input"
                min="4"
                [max]="maxDim"
                [ngModel]="targetHeight()"
                (ngModelChange)="onHeightChange($event)"
                aria-label="Height"
              />
            </div>
          </div>

          <div class="options-grid">
            <div class="opt-item">
              <span class="opt-label">Mode</span>
              <div class="segmented">
                <button
                  type="button"
                  class="seg-btn"
                  [class.active]="sampling() === 'smooth'"
                  (click)="setSampling('smooth')"
                >
                  Photo
                </button>
                <button
                  type="button"
                  class="seg-btn"
                  [class.active]="sampling() === 'lines'"
                  (click)="setSampling('lines')"
                >
                  Lines
                </button>
                <button
                  type="button"
                  class="seg-btn"
                  [class.active]="sampling() === 'pixel-art'"
                  (click)="setSampling('pixel-art')"
                >
                  Pixel
                </button>
              </div>
            </div>

            <div class="opt-item">
              <span class="opt-label">Ratio</span>
              <div class="segmented">
                <button
                  type="button"
                  class="seg-btn"
                  [class.active]="stitchRatio() === 'square'"
                  (click)="setStitchRatio('square')"
                >
                  1:1
                </button>
                <button
                  type="button"
                  class="seg-btn"
                  [class.active]="stitchRatio() === 'crochet-sc'"
                  (click)="setStitchRatio('crochet-sc')"
                >
                  SC
                </button>
              </div>
            </div>

            @if (source()!.hasTransparency) {
              <div class="opt-item">
                <span class="opt-label">BG</span>
                <app-color-picker
                  size="sm"
                  [value]="bgColor()"
                  title="Transparent background fill"
                  (valueChange)="bgColor.set($event)"
                />
              </div>
            }
          </div>

          <div class="tune-card">
            <div class="dim-head">
              <span class="opt-label">Tune Detail & Tone</span>
              @if (hasTuningChanges()) {
                <button type="button" class="text-btn" (click)="resetTuning()">Reset</button>
              }
            </div>

            <div class="param-row" title="Preserves thin borders and fine outlines when downscaling">
              <span class="param-label">Line Boost</span>
              <input
                type="range"
                class="param-slider"
                min="0"
                max="100"
                [ngModel]="detailBoost()"
                (ngModelChange)="onDetailBoostChange($event)"
                aria-label="Line boost slider"
              />
              <input
                type="number"
                class="num-input"
                min="0"
                max="100"
                [ngModel]="detailBoost()"
                (ngModelChange)="onDetailBoostChange($event)"
                aria-label="Line boost"
              />
            </div>

            <div class="param-row">
              <span class="param-label">Contrast</span>
              <input
                type="range"
                class="param-slider"
                min="-100"
                max="100"
                [ngModel]="contrast()"
                (ngModelChange)="onContrastChange($event)"
                aria-label="Contrast slider"
              />
              <input
                type="number"
                class="num-input"
                min="-100"
                max="100"
                [ngModel]="contrast()"
                (ngModelChange)="onContrastChange($event)"
                aria-label="Contrast"
              />
            </div>

            <div class="param-row">
              <span class="param-label">Brightness</span>
              <input
                type="range"
                class="param-slider"
                min="-100"
                max="100"
                [ngModel]="brightness()"
                (ngModelChange)="onBrightnessChange($event)"
                aria-label="Brightness slider"
              />
              <input
                type="number"
                class="num-input"
                min="-100"
                max="100"
                [ngModel]="brightness()"
                (ngModelChange)="onBrightnessChange($event)"
                aria-label="Brightness"
              />
            </div>

            <div class="param-row">
              <span class="param-label">Saturation</span>
              <input
                type="range"
                class="param-slider"
                min="-100"
                max="100"
                [ngModel]="saturation()"
                (ngModelChange)="onSaturationChange($event)"
                aria-label="Saturation slider"
              />
              <input
                type="number"
                class="num-input"
                min="-100"
                max="100"
                [ngModel]="saturation()"
                (ngModelChange)="onSaturationChange($event)"
                aria-label="Saturation"
              />
            </div>

            <div class="param-row">
              <span class="param-label">Dither %</span>
              <input
                type="range"
                class="param-slider"
                min="0"
                max="100"
                [ngModel]="ditherStrength()"
                (ngModelChange)="onDitherChange($event)"
                aria-label="Dither strength slider"
              />
              <input
                type="number"
                class="num-input"
                min="0"
                max="100"
                [ngModel]="ditherStrength()"
                (ngModelChange)="onDitherChange($event)"
                aria-label="Dither strength"
              />
            </div>

            <div class="param-row" title="Trim outer margin evenly from all four edges">
              <span class="param-label">Edge Crop %</span>
              <input
                type="range"
                class="param-slider"
                min="0"
                max="25"
                step="0.5"
                [ngModel]="cropMargin()"
                (ngModelChange)="onCropMarginChange($event)"
                aria-label="Edge crop slider"
              />
              <input
                type="number"
                class="num-input"
                min="0"
                max="25"
                step="0.5"
                [ngModel]="cropMargin()"
                (ngModelChange)="onCropMarginChange($event)"
                aria-label="Edge crop"
              />
            </div>
          </div>

          <div class="palette-block">
            <div class="palette-head">
              <span class="opt-label">
                Colors ({{ preview()?.palette?.length ?? 0 }})
                @if (customPalette()) {
                  <span class="custom-tag">Locked</span>
                }
              </span>

              <div class="head-actions">
                @if (store.activeProject(); as active) {
                  <button
                    type="button"
                    class="text-btn subtle-link"
                    (click)="useActivePalette(active)"
                    title="Lock to the yarn colors from your active project"
                  >
                    Active colors
                  </button>
                }
                @if (customPalette()) {
                  <button type="button" class="text-btn" (click)="customPalette.set(null)">
                    Auto
                  </button>
                } @else {
                  <button
                    type="button"
                    class="text-btn"
                    (click)="lockCurrentPalette()"
                    title="Freeze these colors so tuning sliders won't change them"
                  >
                    Lock
                  </button>
                  <div class="slider-wrap">
                    <input
                      type="range"
                      min="2"
                      max="24"
                      [ngModel]="clamp(maxColors(), 2, 24)"
                      (ngModelChange)="onMaxColorsChange($event)"
                      aria-label="Maximum colors slider"
                    />
                    <input
                      type="number"
                      class="num-input num-sm"
                      min="2"
                      max="32"
                      [ngModel]="maxColors()"
                      (ngModelChange)="onMaxColorsChange($event)"
                      aria-label="Maximum colors"
                    />
                  </div>
                }
              </div>
            </div>

            @if (preview(); as prev) {
              <div class="swatch-list">
                @for (c of prev.palette; track $index) {
                  <div class="swatch-pill">
                    <app-color-picker
                      size="sm"
                      [value]="c.hex"
                      [label]="c.symbol"
                      [title]="'Edit ' + c.name + ' (' + c.hex + ')'"
                      (valueChange)="onEditPaletteColor($index, $event)"
                    />
                    <span class="swatch-cnt">{{ c.count.toLocaleString() }}</span>
                    @if (prev.palette.length > 2) {
                      <button
                        type="button"
                        class="swatch-del"
                        title="Remove color"
                        aria-label="Remove color"
                        (click)="onRemovePaletteColor($index)"
                      >
                        ×
                      </button>
                    }
                  </div>
                }
                @if (prev.palette.length < 32) {
                  <button
                    type="button"
                    class="add-swatch-btn"
                    title="Add custom yarn color"
                    (click)="onAddCustomColor()"
                  >
                    +
                  </button>
                }
              </div>
            }
          </div>

          <div class="action-row">
            <button
              type="button"
              class="primary-btn"
              [disabled]="!preview()"
              (click)="onCreate()"
            >
              Create Pattern
            </button>
            @if (store.activeProject(); as active) {
              <button
                type="button"
                class="secondary-btn"
                [disabled]="!preview()"
                (click)="onReplaceCurrent()"
                [title]="'Replace grid & colors on ' + active.name + ' while keeping your stitch progress'"
              >
                Update Current
              </button>
            }
          </div>
        </div>
      </div>
    }

    @if (errorMsg()) {
      <div class="error-box">{{ errorMsg() }}</div>
    }
  `,
  styles: `
    .dropzone {
      border: 1.5px dashed #443c35;
      border-radius: 10px;
      padding: 28px 20px;
      text-align: center;
      cursor: pointer;
      background: #24201d;
      display: block;
      transition: border-color 0.15s ease, background 0.15s ease;
    }

    .dropzone:hover,
    .dropzone.dragging {
      border-color: #c98a5b;
      background: #2e2925;
    }

    .drop-icon {
      width: 28px;
      height: 28px;
      color: #a89f94;
      margin-bottom: 8px;
    }

    .drop-title {
      font-weight: 600;
      font-size: 0.9rem;
      color: #f2ede7;
    }

    .drop-sub {
      font-size: 0.78rem;
      color: #a89f94;
      margin-top: 3px;
    }

    .converter-layout {
      display: grid;
      grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
      gap: 14px;
      align-items: start;
    }

    .preview-col {
      display: flex;
      flex-direction: column;
      gap: 7px;
      min-width: 0;
      position: sticky;
      top: 0;
    }

    .preview-stage {
      position: relative;
      background: #100e0d;
      border: 1px solid #2e2925;
      border-radius: 10px;
      width: 100%;
      height: 440px;
      overflow: hidden;
      touch-action: none;
      cursor: grab;
      user-select: none;
    }

    .preview-stage:active {
      cursor: grabbing;
    }

    .preview-canvas {
      width: 100%;
      height: 100%;
      display: block;
    }

    .preview-tools {
      position: absolute;
      top: 8px;
      right: 8px;
      display: flex;
      gap: 4px;
      z-index: 4;
    }

    .tool-btn {
      width: 26px;
      height: 26px;
      border-radius: 6px;
      background: rgba(28, 25, 23, 0.88);
      border: 1px solid #443c35;
      color: #e7e1da;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      padding: 0;
    }

    .tool-btn:hover:not(:disabled) {
      background: #2e2925;
    }

    .tool-btn.active {
      color: #d9a679;
      border-color: rgba(201, 138, 91, 0.45);
    }

    .tool-btn:disabled {
      opacity: 0.35;
      cursor: default;
    }

    .tool-icon {
      width: 13px;
      height: 13px;
      display: block;
    }

    .preview-meta {
      width: 100%;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }

    .controls-col {
      display: flex;
      flex-direction: column;
      gap: 11px;
      min-width: 0;
    }

    .mono-dim {
      font-size: 0.72rem;
      font-family: ui-monospace, monospace;
      color: #a89f94;
    }

    .text-btn {
      background: transparent;
      border: none;
      color: #d9a679;
      font-size: 0.74rem;
      font-weight: 600;
      cursor: pointer;
      padding: 0;
    }

    .text-btn:hover {
      text-decoration: underline;
    }

    .row-2 {
      display: grid;
      grid-template-columns: 1.15fr 1fr;
      gap: 8px;
    }

    .dim-card,
    .tune-card,
    .palette-block {
      display: flex;
      flex-direction: column;
      gap: 6px;
      background: #171412;
      border: 1px solid #2e2925;
      border-radius: 9px;
      padding: 8px 10px;
    }

    .dim-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }

    .head-actions {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }

    .subtle-link {
      color: #a89f94;
    }

    .subtle-link:hover {
      color: #f2ede7;
    }

    .action-row {
      display: flex;
      gap: 8px;
    }

    .action-row .primary-btn {
      flex: 1;
    }

    .secondary-btn {
      background: #24201d;
      color: #f2ede7;
      border: 1px solid #3a332d;
      border-radius: 8px;
      padding: 10px 12px;
      font-size: 0.8rem;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
    }

    .secondary-btn:hover:not(:disabled) {
      background: #2e2925;
      border-color: #c98a5b;
    }

    .secondary-btn:disabled {
      opacity: 0.45;
      cursor: default;
    }

    .lock-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 7px;
      border-radius: 5px;
      background: #24201d;
      border: 1px solid #2e2925;
      color: #787067;
      font-size: 0.68rem;
      font-weight: 600;
      cursor: pointer;
    }

    .lock-pill.active {
      color: #d9a679;
      border-color: rgba(201, 138, 91, 0.36);
    }

    .param-row {
      display: grid;
      grid-template-columns: 78px minmax(0, 1fr) 54px;
      align-items: center;
      gap: 8px;
    }

    .param-label {
      font-size: 0.7rem;
      color: #a89f94;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .param-slider {
      width: 100%;
      accent-color: #c98a5b;
      cursor: pointer;
      margin: 0;
    }

    .num-input {
      width: 54px;
      height: 24px;
      background: #141210;
      color: #f2ede7;
      border: 1px solid #2e2925;
      border-radius: 5px;
      padding: 2px 5px;
      font-size: 0.74rem;
      font-family: ui-monospace, monospace;
      text-align: right;
    }

    .num-sm {
      width: 46px;
    }

    .field {
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 0.72rem;
      color: #a89f94;
      min-width: 0;
    }

    .text-input {
      background: #141210;
      color: #f2ede7;
      border: 1px solid #2e2925;
      border-radius: 7px;
      padding: 6px 9px;
      font-size: 0.82rem;
      height: 32px;
      min-width: 0;
    }

    .mini-icon {
      width: 12px;
      height: 12px;
      display: block;
    }

    .options-grid {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }

    .opt-item {
      display: flex;
      align-items: center;
      gap: 5px;
    }

    .opt-label {
      font-size: 0.7rem;
      font-family: ui-monospace, monospace;
      color: #787067;
      display: inline-flex;
      align-items: center;
      gap: 5px;
    }

    .custom-tag {
      color: #d9a679;
      background: rgba(201, 138, 91, 0.13);
      border: 1px solid rgba(201, 138, 91, 0.36);
      border-radius: 4px;
      padding: 0 4px;
      font-size: 0.64rem;
    }

    .segmented {
      display: inline-flex;
      background: #141210;
      border: 1px solid #2e2925;
      border-radius: 7px;
      padding: 2px;
      gap: 2px;
      height: 32px;
      align-items: center;
    }

    .options-grid .segmented {
      height: 26px;
    }

    .seg-btn {
      background: transparent;
      border: none;
      color: #a89f94;
      font-size: 0.72rem;
      font-weight: 600;
      padding: 3px 8px;
      border-radius: 5px;
      cursor: pointer;
      flex: 1;
    }

    .seg-btn.active {
      background: #2e2925;
      color: #f2ede7;
    }

    .bg-swatch {
      width: 24px;
      height: 24px;
      border-radius: 6px;
      border: 1px solid #443c35;
      cursor: pointer;
      display: inline-block;
      position: relative;
      overflow: hidden;
    }

    .hidden-color {
      position: absolute;
      inset: 0;
      opacity: 0;
      cursor: pointer;
      width: 100%;
      height: 100%;
    }

    .palette-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }

    .slider-wrap {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }

    .slider-wrap input[type='range'] {
      width: 96px;
      accent-color: #c98a5b;
    }

    .swatch-list {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      max-height: 92px;
      overflow-y: auto;
    }

    .swatch-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      background: #24201d;
      border: 1px solid #2e2925;
      border-radius: 6px;
      padding: 2px 5px 2px 3px;
    }

    .swatch-dot {
      position: relative;
      width: 18px;
      height: 18px;
      border-radius: 4px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 0.64rem;
      font-weight: 700;
      cursor: pointer;
      border: 1px solid rgba(255, 255, 255, 0.14);
      overflow: hidden;
    }

    .swatch-cnt {
      font-size: 0.68rem;
      font-family: ui-monospace, monospace;
      color: #d6cfc7;
    }

    .swatch-del {
      background: transparent;
      border: none;
      color: #787067;
      font-size: 0.85rem;
      line-height: 1;
      padding: 0 2px;
      cursor: pointer;
    }

    .swatch-del:hover {
      color: #c96b6b;
    }

    .add-swatch-btn {
      width: 24px;
      height: 24px;
      border-radius: 6px;
      background: #24201d;
      border: 1px dashed #443c35;
      color: #a89f94;
      font-size: 0.9rem;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    .add-swatch-btn:hover {
      background: #2e2925;
      color: #f2ede7;
    }

    .primary-btn {
      background: #f2ede7;
      color: #100e0d;
      border: none;
      border-radius: 8px;
      padding: 10px 14px;
      font-size: 0.85rem;
      font-weight: 700;
      cursor: pointer;
    }

    .primary-btn:hover:not(:disabled) {
      background: #e7e1da;
    }

    .primary-btn:disabled {
      opacity: 0.45;
      cursor: default;
    }

    .error-box {
      background: rgba(201, 107, 107, 0.13);
      border: 1px solid rgba(201, 107, 107, 0.4);
      color: #e09191;
      border-radius: 8px;
      padding: 8px 10px;
      font-size: 0.8rem;
    }

    @media (max-width: 720px) {
      .converter-layout {
        grid-template-columns: 1fr;
      }

      .preview-col {
        position: static;
      }

      .preview-stage {
        height: 250px;
      }
    }
  `,
})
export class ImageImportPanelComponent {
  private readonly imgSvc = inject(ImagePatternService);
  readonly store = inject(ProjectStoreService);

  readonly imported = output<TapestryProject>();
  readonly replaced = output<void>();

  readonly source = signal<LoadedImageSource | null>(null);
  readonly isDragging = signal(false);
  readonly errorMsg = signal<string | null>(null);

  readonly projectName = signal('');
  readonly craftMode = signal<CraftMode>('alpha');
  readonly targetWidth = signal(32);
  readonly targetHeight = signal(32);
  readonly lockAspect = signal(true);
  readonly maxColors = signal(8);
  readonly sampling = signal<ImageSamplingMode>('lines');
  readonly ditherStrength = signal(0);
  readonly detailBoost = signal(55);
  readonly contrast = signal(0);
  readonly brightness = signal(0);
  readonly saturation = signal(0);
  readonly cropMargin = signal(0);
  readonly stitchRatio = signal<StitchAspectRatio>('square');
  readonly bgColor = signal('#f2ede7');
  readonly customPalette = signal<string[] | null>(null);

  readonly showGrid = signal(true);
  readonly zoom = signal(1);
  readonly panX = signal(0);
  readonly panY = signal(0);

  private readonly previewCanvas = viewChild<ElementRef<HTMLCanvasElement>>('previewCanvas');
  private activePointers = new Map<number, { x: number; y: number }>();
  private lastDragPt: { x: number; y: number } | null = null;
  private lastPinchDist: number | null = null;

  readonly maxDim = MAX_PATTERN_DIM;
  readonly sliderMaxWidth = computed(() =>
    Math.min(MAX_PATTERN_DIM, Math.max(400, this.source()?.naturalWidth ?? 400, this.targetWidth())),
  );
  readonly sliderMaxHeight = computed(() =>
    Math.min(MAX_PATTERN_DIM, Math.max(400, this.source()?.naturalHeight ?? 400, this.targetHeight())),
  );

  readonly hasTuningChanges = computed(
    () =>
      this.detailBoost() !== 0 ||
      this.contrast() !== 0 ||
      this.brightness() !== 0 ||
      this.saturation() !== 0 ||
      this.ditherStrength() !== 0 ||
      this.cropMargin() !== 0,
  );

  readonly preview = computed<ImagePatternPreview | null>(() => {
    const src = this.source();
    if (!src) return null;
    return this.imgSvc.convertToPattern(src, {
      width: this.targetWidth(),
      height: this.targetHeight(),
      maxColors: this.maxColors(),
      sampling: this.sampling(),
      ditherStrength: this.ditherStrength(),
      detailBoost: this.detailBoost(),
      contrast: this.contrast(),
      brightness: this.brightness(),
      saturation: this.saturation(),
      cropMargin: this.cropMargin(),
      bgColor: this.bgColor(),
      customPalette: this.customPalette(),
    });
  });

  constructor() {
    effect(() => {
      const prev = this.preview();
      const canvas = this.previewCanvas()?.nativeElement;
      const z = this.zoom();
      const px = this.panX();
      const py = this.panY();
      const gridOn = this.showGrid();
      if (!prev || !canvas) return;
      this.drawPreview(canvas, prev, z, px, py, gridOn);
    });
  }

  zoomBy(factor: number): void {
    const next = Math.max(1, Math.min(10, this.zoom() * factor));
    if (next <= 1.01) {
      this.resetZoom();
    } else {
      this.zoom.set(next);
    }
  }

  resetZoom(): void {
    this.zoom.set(1);
    this.panX.set(0);
    this.panY.set(0);
  }

  onWheel(event: WheelEvent): void {
    event.preventDefault();
    this.zoomBy(event.deltaY < 0 ? 1.18 : 0.85);
  }

  onPointerDown(event: PointerEvent): void {
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (this.activePointers.size === 1) {
      this.lastDragPt = { x: event.clientX, y: event.clientY };
      this.lastPinchDist = null;
    } else if (this.activePointers.size === 2) {
      this.lastDragPt = null;
      this.lastPinchDist = this.getPinchDistance();
    }
  }

  onPointerMove(event: PointerEvent): void {
    if (!this.activePointers.has(event.pointerId)) return;
    this.activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (this.activePointers.size === 1 && this.lastDragPt) {
      const dx = event.clientX - this.lastDragPt.x;
      const dy = event.clientY - this.lastDragPt.y;
      this.lastDragPt = { x: event.clientX, y: event.clientY };
      this.panX.update((v) => v + dx);
      this.panY.update((v) => v + dy);
    } else if (this.activePointers.size === 2) {
      const dist = this.getPinchDistance();
      if (this.lastPinchDist && this.lastPinchDist > 0 && dist > 0) {
        this.zoomBy(dist / this.lastPinchDist);
      }
      this.lastPinchDist = dist;
    }
  }

  onPointerUp(event: PointerEvent): void {
    this.activePointers.delete(event.pointerId);
    if (this.activePointers.size < 2) this.lastPinchDist = null;
    if (this.activePointers.size === 1) {
      this.lastDragPt = [...this.activePointers.values()][0] ?? null;
    } else {
      this.lastDragPt = null;
    }
  }

  private getPinchDistance(): number {
    const pts = [...this.activePointers.values()];
    if (pts.length < 2) return 0;
    return Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.isDragging.set(true);
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.isDragging.set(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) this.loadFile(file);
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) this.loadFile(file);
  }

  resetImage(): void {
    this.source.set(null);
    this.customPalette.set(null);
    this.errorMsg.set(null);
    this.resetZoom();
  }

  setCraftMode(mode: CraftMode): void {
    this.craftMode.set(mode);
    const nextRatio: StitchAspectRatio = mode === 'alpha' ? 'square' : this.stitchRatio();
    this.stitchRatio.set(nextRatio);
    this.recomputeHeightIfLocked();
  }

  setStitchRatio(ratio: StitchAspectRatio): void {
    this.stitchRatio.set(ratio);
    this.recomputeHeightIfLocked();
  }

  toggleLockAspect(): void {
    this.lockAspect.update((v) => !v);
    this.recomputeHeightIfLocked();
  }

  clamp(val: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, Number(val) || 0));
  }

  setSampling(mode: ImageSamplingMode): void {
    this.sampling.set(mode);
    if (mode === 'lines') {
      if (this.detailBoost() < 15) this.detailBoost.set(55);
    } else {
      this.detailBoost.set(0);
    }
  }

  onDetailBoostChange(val: number): void {
    const next = Math.round(this.clamp(val, 0, 100));
    this.detailBoost.set(next);
    if (next > 0 && this.sampling() !== 'lines') {
      this.sampling.set('lines');
    } else if (next === 0 && this.sampling() === 'lines') {
      this.sampling.set('smooth');
    }
  }

  onContrastChange(val: number): void {
    this.contrast.set(Math.round(this.clamp(val, -100, 100)));
  }

  onBrightnessChange(val: number): void {
    this.brightness.set(Math.round(this.clamp(val, -100, 100)));
  }

  onSaturationChange(val: number): void {
    this.saturation.set(Math.round(this.clamp(val, -100, 100)));
  }

  onDitherChange(val: number): void {
    this.ditherStrength.set(Math.round(this.clamp(val, 0, 100)));
  }

  onCropMarginChange(val: number): void {
    const clean = Math.round(this.clamp(val, 0, 25) * 2) / 2;
    this.cropMargin.set(clean);
  }

  onMaxColorsChange(val: number): void {
    this.maxColors.set(Math.round(this.clamp(val, 2, 32)));
  }

  resetTuning(): void {
    this.detailBoost.set(0);
    this.contrast.set(0);
    this.brightness.set(0);
    this.saturation.set(0);
    this.ditherStrength.set(0);
    this.cropMargin.set(0);
    if (this.sampling() === 'lines') {
      this.sampling.set('smooth');
    }
  }

  onWidthChange(val: number): void {
    const clean = Math.max(4, Math.min(MAX_PATTERN_DIM, Math.round(+val || 4)));
    this.targetWidth.set(clean);
    this.recomputeHeightIfLocked();
  }

  onHeightChange(val: number): void {
    const clean = Math.max(4, Math.min(MAX_PATTERN_DIM, Math.round(+val || 4)));
    this.lockAspect.set(false);
    this.targetHeight.set(clean);
  }

  onEditPaletteColor(index: number, hex: string): void {
    const prev = this.preview();
    if (!hex || !prev) return;
    const base = this.customPalette() ?? prev.palette.map((c) => c.hex);
    const next = [...base];
    next[index] = hex.toLowerCase();
    this.customPalette.set(next);
  }

  onRemovePaletteColor(index: number): void {
    const prev = this.preview();
    if (!prev || prev.palette.length <= 2) return;
    const base = this.customPalette() ?? prev.palette.map((c) => c.hex);
    const next = base.filter((_, i) => i !== index);
    if (next.length >= 2) {
      this.customPalette.set(next);
    }
  }

  onAddCustomColor(): void {
    const prev = this.preview();
    if (!prev || prev.palette.length >= 32) return;
    const base = this.customPalette() ?? prev.palette.map((c) => c.hex);
    this.customPalette.set([...base, '#c98a5b']);
  }

  lockCurrentPalette(): void {
    const prev = this.preview();
    if (!prev || prev.palette.length < 2) return;
    this.customPalette.set(prev.palette.map((c) => c.hex));
  }

  matchActiveSize(active: TapestryProject): void {
    this.lockAspect.set(false);
    this.targetWidth.set(active.width);
    this.targetHeight.set(active.height);
    if (active.craftMode) {
      this.craftMode.set(active.craftMode);
    }
  }

  useActivePalette(active: TapestryProject): void {
    const hexes = active.colors
      .filter((c) => !c.mergedIntoId)
      .map((c) => c.hex.toLowerCase());
    if (hexes.length >= 2) {
      this.customPalette.set(hexes);
    }
  }

  onCreate(): void {
    const prev = this.preview();
    if (!prev) return;
    const project = this.imgSvc.buildProject(this.projectName(), prev, this.craftMode());
    this.imported.emit(project);
  }

  onReplaceCurrent(): void {
    const prev = this.preview();
    if (!prev) return;
    const built = this.imgSvc.buildProject(this.projectName(), prev, this.craftMode());
    this.store.replaceActivePattern({
      width: built.width,
      height: built.height,
      colors: built.colors,
      grid: built.grid,
    });
    this.replaced.emit();
  }

  isLightHex(hex: string): boolean {
    const r = parseInt(hex.slice(1, 3), 16) || 0;
    const g = parseInt(hex.slice(3, 5), 16) || 0;
    const b = parseInt(hex.slice(5, 7), 16) || 0;
    return (r * 299 + g * 587 + b * 114) / 1000 > 145;
  }

  private async loadFile(file: File): Promise<void> {
    this.errorMsg.set(null);
    this.resetZoom();
    try {
      const loaded = await this.imgSvc.loadImageFile(file);
      this.source.set(loaded);
      this.projectName.set(loaded.name);
      this.customPalette.set(null);

      const isLikelyPixelArt = loaded.naturalWidth <= 120 && loaded.naturalHeight <= 120;
      this.sampling.set(isLikelyPixelArt ? 'pixel-art' : 'lines');
      this.detailBoost.set(isLikelyPixelArt ? 0 : 45);
      this.contrast.set(0);
      this.brightness.set(0);
      this.saturation.set(0);
      this.ditherStrength.set(0);
      this.cropMargin.set(0);
      const initW = isLikelyPixelArt
        ? Math.max(4, loaded.naturalWidth)
        : Math.min(80, Math.max(24, Math.round(loaded.naturalWidth / 6)));
      this.targetWidth.set(initW);
      this.lockAspect.set(true);
      this.targetHeight.set(
        computeAutoHeight(loaded.naturalWidth, loaded.naturalHeight, initW, this.stitchRatio()),
      );
    } catch (err) {
      this.errorMsg.set(err instanceof Error ? err.message : 'Failed to load image.');
    }
  }

  private recomputeHeightIfLocked(): void {
    const src = this.source();
    if (!src || !this.lockAspect()) return;
    this.targetHeight.set(
      computeAutoHeight(src.naturalWidth, src.naturalHeight, this.targetWidth(), this.stitchRatio()),
    );
  }

  private drawPreview(
    canvas: HTMLCanvasElement,
    prev: ImagePatternPreview,
    zoom: number,
    panX: number,
    panY: number,
    showGrid: boolean,
  ): void {
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(240, Math.round(rect.width || 400));
    const cssH = Math.max(200, Math.round(rect.height || 360));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#100e0d';
    ctx.fillRect(0, 0, cssW, cssH);

    // Render crisp 1:1 offscreen pixel bitmap then scale cleanly with imageSmoothingEnabled = false
    const off = document.createElement('canvas');
    off.width = prev.width;
    off.height = prev.height;
    const offCtx = off.getContext('2d')!;
    const imgData = offCtx.createImageData(prev.width, prev.height);
    const data = imgData.data;

    const rgb = prev.palette.map((c) => [
      parseInt(c.hex.slice(1, 3), 16) || 0,
      parseInt(c.hex.slice(3, 5), 16) || 0,
      parseInt(c.hex.slice(5, 7), 16) || 0,
    ]);

    for (let i = 0; i < prev.grid.length; i++) {
      const c = rgb[prev.grid[i]] ?? [120, 120, 120];
      const p = i * 4;
      data[p] = c[0];
      data[p + 1] = c[1];
      data[p + 2] = c[2];
      data[p + 3] = 255;
    }
    offCtx.putImageData(imgData, 0, 0);

    const pad = 12;
    const baseCell = Math.min((cssW - pad * 2) / prev.width, (cssH - pad * 2) / prev.height);
    const cell = baseCell * zoom;
    const drawW = cell * prev.width;
    const drawH = cell * prev.height;
    const ox = (cssW - drawW) / 2 + panX;
    const oy = (cssH - drawH) / 2 + panY;

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(off, ox, oy, drawW, drawH);

    // Optional crisp stitch gridlines (1x1 + 5x5 major lines when cell size is large enough)
    if (showGrid && cell >= 4) {
      ctx.beginPath();
      for (let c = 0; c <= prev.width; c++) {
        const x = ox + c * cell;
        if (x < -1 || x > cssW + 1) continue;
        ctx.moveTo(x, Math.max(0, oy));
        ctx.lineTo(x, Math.min(cssH, oy + drawH));
      }
      for (let r = 0; r <= prev.height; r++) {
        const y = oy + r * cell;
        if (y < -1 || y > cssH + 1) continue;
        ctx.moveTo(Math.max(0, ox), y);
        ctx.lineTo(Math.min(cssW, ox + drawW), y);
      }
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.22)';
      ctx.lineWidth = 0.75;
      ctx.stroke();

      // Major 5x5 gridlines
      if (cell >= 6) {
        ctx.beginPath();
        for (let c = 0; c <= prev.width; c += 5) {
          const x = ox + c * cell;
          ctx.moveTo(x, Math.max(0, oy));
          ctx.lineTo(x, Math.min(cssH, oy + drawH));
        }
        for (let r = 0; r <= prev.height; r += 5) {
          const y = oy + r * cell;
          ctx.moveTo(Math.max(0, ox), y);
          ctx.lineTo(Math.min(cssW, ox + drawW), y);
        }
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // Crisp outer border
    ctx.strokeStyle = '#443c35';
    ctx.lineWidth = 1;
    ctx.strokeRect(ox, oy, drawW, drawH);
  }
}
