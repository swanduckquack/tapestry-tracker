import {
  ChangeDetectionStrategy,
  Component,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { SessionSummaryData, SummaryVisualMode } from '../../models/session.model';
import { TapestryProject } from '../../models/tapestry.model';
import {
  PreviewCamera,
  SessionCardRendererService,
} from '../../services/session-card-renderer.service';
import { formatDuration, formatEta } from '../../services/session-summary.service';
import { ModalShellComponent } from '../shared/modal-shell.component';

@Component({
  selector: 'app-session-summary-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ModalShellComponent],
  template: `
    <app-modal-shell
      [title]="summary().title"
      [subtitle]="summary().subtitle"
      maxWidth="580px"
      [zIndex]="65"
      (closed)="closed.emit()"
    >
      @if (summary().badges.length > 0 || summary().xpEarned > 0) {
        <div class="badges-row">
          @if (summary().xpEarned > 0) {
            <span class="badge accent">
              <span>+{{ summary().xpEarned.toLocaleString() }} XP</span>
              @if (summary().peakMultiplier > 1) {
                <span>· {{ summary().peakMultiplier }}× peak</span>
              }
            </span>
          }
          @if (summary().levelLabel; as lvl) {
            <span class="badge">{{ lvl }}</span>
          }
          @for (b of summary().badges; track b.label) {
            <span class="badge" [class.gold]="b.tone === 'gold'" [class.accent]="b.tone === 'accent'">
              <svg class="badge-icon" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5">
                @switch (b.icon) {
                  @case ('milestone') {
                    <circle cx="7" cy="7" r="5" />
                    <circle cx="7" cy="7" r="1.6" fill="currentColor" stroke="none" />
                  }
                  @case ('trophy') {
                    <path d="M3.5 3h7l-1.2 4.5a2.3 2.3 0 0 1-4.6 0L3.5 3Z" stroke-linejoin="round" />
                    <path d="M7 9.5V12M4.8 12h4.4" stroke-linecap="round" />
                  }
                  @case ('clock') {
                    <circle cx="7" cy="7" r="5" />
                    <path d="M7 4.2V7l2 1.2" stroke-linecap="round" stroke-linejoin="round" />
                  }
                  @default {
                    <path d="M7.8 2L3.8 7.5h3l-.6 4.5 4-5.5h-3l.6-4.5Z" stroke-linejoin="round" />
                  }
                }
              </svg>
              <span>{{ b.label }}</span>
            </span>
          }
        </div>
      }

      <div class="visual-toolbar">
        <div class="segmented" role="tablist" aria-label="View mode">
          <button
            type="button"
            class="seg-btn"
            [class.active]="visualMode() === 'strip'"
            (click)="visualMode.set('strip')"
          >
            Context
          </button>
          <button
            type="button"
            class="seg-btn"
            [class.active]="visualMode() === 'full'"
            (click)="visualMode.set('full')"
          >
            Full
          </button>
        </div>
      </div>

      <div
        class="preview-box"
        [class.interactive]="visualMode() === 'strip'"
        (pointerdown)="onPreviewPointerDown($event)"
        (pointermove)="onPreviewPointerMove($event)"
        (pointerup)="onPreviewPointerUp($event)"
        (pointercancel)="onPreviewPointerUp($event)"
        (wheel)="onPreviewWheel($event)"
        (dblclick)="resetCamera()"
      >
        <canvas #previewCanvas class="preview-canvas"></canvas>

        @if (visualMode() === 'strip') {
          <div class="zoom-controls" (pointerdown)="$event.stopPropagation()">
            <button
              type="button"
              class="zoom-btn"
              (click)="zoomBy(1.4)"
              title="Zoom in"
              aria-label="Zoom in"
            >
              <svg class="zoom-icon" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.6">
                <path d="M7 3v8M3 7h8" stroke-linecap="round" />
              </svg>
            </button>
            <button
              type="button"
              class="zoom-btn"
              (click)="zoomBy(0.7)"
              [disabled]="camera().zoom <= 1.01"
              title="Zoom out"
              aria-label="Zoom out"
            >
              <svg class="zoom-icon" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.6">
                <path d="M3 7h8" stroke-linecap="round" />
              </svg>
            </button>
            @if (camera().zoom > 1.01 || camera().panCol !== 0 || camera().panRow !== 0) {
              <button
                type="button"
                class="zoom-btn"
                (click)="resetCamera()"
                title="Reset zoom"
                aria-label="Reset zoom"
              >
                <svg class="zoom-icon" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5">
                  <path d="M2.8 7a4.2 4.2 0 1 0 1.2-3M2.8 3.2V5.6h2.4" stroke-linecap="round" stroke-linejoin="round" />
                </svg>
              </button>
            }
          </div>
        }
      </div>

      <div class="stats-grid" [class.three-col]="summary().durationMs < 1000">
        <div class="stat-tile">
          <span class="stat-label">STITCHES</span>
          <span class="stat-value">+{{ summary().stitchCount.toLocaleString() }}</span>
          @if (summary().completedRowsCount > 0) {
            <span class="stat-sub">
              {{ summary().completedRowsCount }}
              {{ summary().completedRowsCount === 1 ? 'row' : 'rows' }}
            </span>
          }
        </div>

        <div class="stat-tile">
          <span class="stat-label">ROWS</span>
          <span class="stat-value">
            @if (summary().minDisplayRow !== null && summary().maxDisplayRow !== null) {
              @if (summary().minDisplayRow === summary().maxDisplayRow) {
                R{{ summary().minDisplayRow }}
              } @else {
                R{{ summary().minDisplayRow }}–R{{ summary().maxDisplayRow }}
              }
            } @else {
              —
            }
          </span>
        </div>

        @if (summary().durationMs >= 1000) {
          <div class="stat-tile">
            <span class="stat-label">TIME</span>
            <span class="stat-value">{{ formatDur(summary().durationMs) }}</span>
            @if (summary().stitchesPerHour; as pace) {
              <span class="stat-sub">{{ pace.toLocaleString() }}/h</span>
            }
          </div>
        }

        <div class="stat-tile">
          <span class="stat-label">DONE</span>
          <span class="stat-value">{{ summary().progressAfterPct.toFixed(1) }}%</span>
          @if (summary().etaHours !== null) {
            <span class="stat-sub">{{ formatEtaStr(summary().etaHours!) }}</span>
          } @else {
            <span class="stat-sub">+{{ summary().progressDeltaPct.toFixed(1) }}%</span>
          }
        </div>
      </div>

      @if (summary().colorBreakdown.length > 0) {
        <div class="color-breakdown" aria-label="Stitches per yarn color">
          @for (c of summary().colorBreakdown; track c.colorId) {
            <span class="color-chip" [title]="c.name + ': ' + c.count.toLocaleString() + ' st'">
              <span
                class="chip-swatch"
                [style.background]="c.hex"
                [style.color]="isLightHex(c.hex) ? '#1c1917' : '#f2ede7'"
              >
                {{ c.symbol }}
              </span>
              <span class="chip-count">{{ c.count.toLocaleString() }}</span>
            </span>
          }
        </div>
      }

      <div class="progress-block">
        <div class="progress-meta">
          <span>
            {{ summary().progressBeforePct.toFixed(1) }}% →
            <strong>{{ summary().progressAfterPct.toFixed(1) }}%</strong>
            <span class="delta">(+{{ summary().progressDeltaPct.toFixed(1) }}%)</span>
          </span>
          <span class="mono-dim">
            {{ summary().endCompletedCount.toLocaleString() }} /
            {{ summary().totalStitches.toLocaleString() }}
          </span>
        </div>
        <div class="progress-track">
          <div class="progress-after" [style.width.%]="summary().progressAfterPct"></div>
          <div class="progress-before" [style.width.%]="summary().progressBeforePct"></div>
        </div>
      </div>

      <div class="actions-bar">
        <button
          type="button"
          class="btn primary"
          [disabled]="copyingImage()"
          (click)="onCopyImage()"
        >
          <svg class="btn-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6">
            <rect x="2" y="3" width="12" height="10" rx="1.8" />
            <circle cx="5.5" cy="6.5" r="1.1" />
            <path d="M2.5 11.5l3.2-3 2.4 2.2 2.2-2 3.2 2.8" stroke-linejoin="round" />
          </svg>
          {{ imageFeedback() || 'Copy Card' }}
        </button>

        <button
          type="button"
          class="btn icon-only"
          title="Download PNG"
          aria-label="Download PNG"
          (click)="onDownloadPng()"
        >
          <svg class="btn-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6">
            <path d="M8 2.5v8M5 7.5l3 3 3-3M2.5 12.5h11" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>
      </div>
    </app-modal-shell>
  `,
  styles: `
    .badges-row {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    .badge {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 0.74rem;
      font-weight: 600;
      background: #2e2925;
      border: 1px solid #443c35;
      color: #e7e1da;
    }

    .badge.accent {
      background: rgba(201, 138, 91, 0.13);
      border-color: rgba(201, 138, 91, 0.35);
      color: #d9a679;
    }

    .badge.gold {
      background: rgba(212, 180, 131, 0.13);
      border-color: rgba(212, 180, 131, 0.35);
      color: #d4b483;
    }

    .badge-icon {
      width: 13px;
      height: 13px;
      flex-shrink: 0;
      display: block;
    }

    .visual-toolbar {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
    }

    .section-label {
      font-size: 0.74rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #787067;
      font-family: ui-monospace, monospace;
    }

    .segmented {
      display: inline-flex;
      background: #141210;
      border: 1px solid #2e2925;
      border-radius: 8px;
      padding: 2px;
      gap: 2px;
    }

    .seg-btn {
      background: transparent;
      border: none;
      color: #a89f94;
      font-size: 0.74rem;
      font-weight: 600;
      padding: 4px 10px;
      border-radius: 6px;
      cursor: pointer;
    }

    .seg-btn.active {
      background: #2e2925;
      color: #f2ede7;
    }

    .preview-box {
      position: relative;
      background: #100e0d;
      border: 1px solid #2e2925;
      border-radius: 10px;
      padding: 8px;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
    }

    .preview-box.interactive {
      touch-action: none;
      cursor: grab;
      user-select: none;
    }

    .preview-box.interactive:active {
      cursor: grabbing;
    }

    .zoom-controls {
      position: absolute;
      top: 8px;
      right: 8px;
      display: flex;
      gap: 4px;
      z-index: 4;
    }

    .zoom-btn {
      width: 26px;
      height: 26px;
      border-radius: 6px;
      background: rgba(28, 25, 23, 0.85);
      border: 1px solid #443c35;
      color: #e7e1da;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      padding: 0;
    }

    .zoom-btn:hover:not(:disabled) {
      background: #2e2925;
    }

    .zoom-btn:disabled {
      opacity: 0.35;
      cursor: default;
    }

    .zoom-icon {
      width: 13px;
      height: 13px;
      display: block;
    }

    .preview-canvas {
      width: 100%;
      height: auto;
      display: block;
      border-radius: 6px;
    }

    .stats-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 8px;
    }

    .stats-grid.three-col {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }

    .stat-tile {
      background: #24201d;
      border: 1px solid #2e2925;
      border-radius: 9px;
      padding: 9px 10px;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }

    .stat-label {
      font-size: 0.65rem;
      font-weight: 600;
      color: #787067;
      font-family: ui-monospace, monospace;
      letter-spacing: 0.03em;
    }

    .stat-value {
      font-size: 1rem;
      font-weight: 700;
      color: #f2ede7;
      line-height: 1.2;
    }

    .stat-sub {
      font-size: 0.7rem;
      color: #c98a5b;
      font-family: ui-monospace, monospace;
    }

    .color-breakdown {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }

    .color-chip {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      background: #24201d;
      border: 1px solid #2e2925;
      border-radius: 7px;
      padding: 3px 7px 3px 4px;
      font-size: 0.74rem;
      font-family: ui-monospace, monospace;
      color: #e7e1da;
    }

    .chip-swatch {
      width: 16px;
      height: 16px;
      border-radius: 4px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 0.64rem;
      font-weight: 700;
      border: 1px solid rgba(255, 255, 255, 0.14);
      flex-shrink: 0;
    }

    .chip-count {
      font-weight: 600;
    }

    .progress-block {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .progress-meta {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 0.76rem;
      color: #a89f94;
    }

    .progress-meta strong {
      color: #f2ede7;
    }

    .delta {
      color: #c98a5b;
      font-family: ui-monospace, monospace;
      margin-left: 3px;
    }

    .mono-dim {
      font-family: ui-monospace, monospace;
      color: #787067;
      font-size: 0.72rem;
    }

    .progress-track {
      position: relative;
      height: 8px;
      background: #2e2925;
      border-radius: 999px;
      overflow: hidden;
    }

    .progress-after,
    .progress-before {
      position: absolute;
      inset: 0 auto 0 0;
      border-radius: 999px;
    }

    .progress-after {
      background: #c98a5b;
    }

    .progress-before {
      background: #a89f94;
    }

    .actions-bar {
      display: flex;
      gap: 8px;
      margin-top: 2px;
    }

    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 7px;
      border-radius: 8px;
      padding: 9px 13px;
      font-size: 0.82rem;
      font-weight: 600;
      cursor: pointer;
      border: 1px solid #2e2925;
    }

    .btn:disabled {
      opacity: 0.6;
      cursor: default;
    }

    .btn.primary {
      flex: 1.2;
      background: #f2ede7;
      border-color: #f2ede7;
      color: #100e0d;
    }

    .btn.primary:hover:not(:disabled) {
      background: #e7e1da;
    }

    .btn.secondary {
      flex: 1;
      background: #24201d;
      color: #f2ede7;
    }

    .btn.secondary:hover {
      background: #2e2925;
    }

    .btn.icon-only {
      background: #24201d;
      color: #e7e1da;
      padding: 9px 11px;
    }

    .btn.icon-only:hover {
      background: #2e2925;
    }

    .btn-icon {
      width: 15px;
      height: 15px;
      flex-shrink: 0;
    }

    @media (max-width: 560px) {
      .stats-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }

      .stats-grid.three-col {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }

      .stat-tile {
        padding: 7px 8px;
      }

      .stat-value {
        font-size: 0.9rem;
      }
    }

    @media (max-height: 520px) and (orientation: landscape) {
      .preview-box {
        padding: 6px;
      }

      .preview-canvas {
        max-height: 36dvh;
        width: auto;
        max-width: 100%;
      }
    }
  `,
})
export class SessionSummaryModalComponent {
  private readonly renderer = inject(SessionCardRendererService);

  readonly project = input.required<TapestryProject>();
  readonly summary = input.required<SessionSummaryData>();
  readonly closed = output<void>();

  readonly visualMode = signal<SummaryVisualMode>('strip');
  readonly camera = signal<PreviewCamera>({ zoom: 1, panCol: 0, panRow: 0 });
  readonly copyingImage = signal(false);
  readonly imageFeedback = signal<string | null>(null);

  private readonly previewCanvas = viewChild<ElementRef<HTMLCanvasElement>>('previewCanvas');
  private lastCellSize = 2;
  private activePointers = new Map<number, { x: number; y: number }>();
  private lastPinchDist: number | null = null;
  private lastDragPt: { x: number; y: number } | null = null;

  constructor() {
    effect(() => {
      const canvasEl = this.previewCanvas()?.nativeElement;
      const proj = this.project();
      const sum = this.summary();
      const mode = this.visualMode();
      const cam = this.camera();
      if (!canvasEl) return;
      this.drawPreview(canvasEl, proj, sum, mode, cam);
    });
  }

  zoomBy(factor: number): void {
    this.camera.update((c) => {
      const nextZoom = Math.max(1, Math.min(12, c.zoom * factor));
      return nextZoom <= 1.01
        ? { zoom: 1, panCol: 0, panRow: 0 }
        : { ...c, zoom: nextZoom };
    });
  }

  resetCamera(): void {
    this.camera.set({ zoom: 1, panCol: 0, panRow: 0 });
  }

  onPreviewWheel(event: WheelEvent): void {
    if (this.visualMode() !== 'strip') return;
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.18 : 0.85;
    this.zoomBy(factor);
  }

  onPreviewPointerDown(event: PointerEvent): void {
    if (this.visualMode() !== 'strip') return;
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

  onPreviewPointerMove(event: PointerEvent): void {
    if (this.visualMode() !== 'strip' || !this.activePointers.has(event.pointerId)) return;
    this.activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (this.activePointers.size === 1 && this.lastDragPt) {
      const dx = event.clientX - this.lastDragPt.x;
      const dy = event.clientY - this.lastDragPt.y;
      this.lastDragPt = { x: event.clientX, y: event.clientY };

      const canvasEl = this.previewCanvas()?.nativeElement;
      const rect = canvasEl?.getBoundingClientRect();
      const cssToLogical = rect && rect.width > 0 ? 520 / rect.width : 1;
      const pxPerStitch = Math.max(0.5, this.lastCellSize);
      const dCol = -(dx * cssToLogical) / pxPerStitch;
      const dRow = -(dy * cssToLogical) / pxPerStitch;

      this.camera.update((c) => ({
        ...c,
        panCol: c.panCol + dCol,
        panRow: c.panRow + dRow,
      }));
    } else if (this.activePointers.size === 2) {
      const dist = this.getPinchDistance();
      if (this.lastPinchDist && this.lastPinchDist > 0 && dist > 0) {
        this.zoomBy(dist / this.lastPinchDist);
      }
      this.lastPinchDist = dist;
    }
  }

  onPreviewPointerUp(event: PointerEvent): void {
    this.activePointers.delete(event.pointerId);
    if (this.activePointers.size < 2) {
      this.lastPinchDist = null;
    }
    if (this.activePointers.size === 1) {
      const remaining = [...this.activePointers.values()][0];
      this.lastDragPt = remaining ?? null;
    } else {
      this.lastDragPt = null;
    }
  }

  private getPinchDistance(): number {
    const pts = [...this.activePointers.values()];
    if (pts.length < 2) return 0;
    return Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
  }

  formatDur(ms: number): string {
    return formatDuration(ms);
  }

  formatEtaStr(hours: number): string {
    return formatEta(hours);
  }

  isLightHex(hex: string): boolean {
    const r = parseInt(hex.slice(1, 3), 16) || 0;
    const g = parseInt(hex.slice(3, 5), 16) || 0;
    const b = parseInt(hex.slice(5, 7), 16) || 0;
    return (r * 299 + g * 587 + b * 114) / 1000 > 145;
  }

  async onCopyImage(): Promise<void> {
    if (this.copyingImage()) return;
    this.copyingImage.set(true);
    try {
      const outcome = await this.renderer.copyCardImage(
        this.project(),
        this.summary(),
        this.visualMode(),
        this.camera(),
      );
      this.imageFeedback.set(outcome === 'copied' ? 'Copied PNG!' : 'Saved PNG!');
      setTimeout(() => this.imageFeedback.set(null), 2200);
    } catch {
      this.imageFeedback.set('Copy failed');
      setTimeout(() => this.imageFeedback.set(null), 2200);
    } finally {
      this.copyingImage.set(false);
    }
  }

  async onDownloadPng(): Promise<void> {
    await this.renderer.downloadCardImage(
      this.project(),
      this.summary(),
      this.visualMode(),
      this.camera(),
    );
  }

  private drawPreview(
    canvas: HTMLCanvasElement,
    project: TapestryProject,
    summary: SessionSummaryData,
    mode: SummaryVisualMode,
    camera: PreviewCamera,
  ): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = 520;
    const h = mode === 'strip' ? 196 : 230;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#100e0d';
    ctx.fillRect(0, 0, w, h);

    if (mode === 'strip') {
      this.lastCellSize = this.renderer.drawStripWithMinimap(
        ctx,
        project,
        summary,
        2,
        2,
        w - 4,
        h - 4,
        camera,
      );
    } else {
      this.renderer.drawFullTapestryHighlight(ctx, project, summary, 2, 2, w - 4, h - 4);
    }
  }
}
