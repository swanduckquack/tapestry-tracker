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
import { SessionCardRendererService } from '../../services/session-card-renderer.service';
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

      <div class="preview-box">
        <canvas #previewCanvas class="preview-canvas"></canvas>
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
      background: #27272a;
      border: 1px solid #3f3f46;
      color: #e4e4e7;
    }

    .badge.accent {
      background: rgba(74, 222, 128, 0.13);
      border-color: rgba(74, 222, 128, 0.35);
      color: #86efac;
    }

    .badge.gold {
      background: rgba(250, 204, 21, 0.13);
      border-color: rgba(250, 204, 21, 0.35);
      color: #fde047;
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
      color: #71717a;
      font-family: ui-monospace, monospace;
    }

    .segmented {
      display: inline-flex;
      background: #0d0d0f;
      border: 1px solid #27272a;
      border-radius: 8px;
      padding: 2px;
      gap: 2px;
    }

    .seg-btn {
      background: transparent;
      border: none;
      color: #a1a1aa;
      font-size: 0.74rem;
      font-weight: 600;
      padding: 4px 10px;
      border-radius: 6px;
      cursor: pointer;
    }

    .seg-btn.active {
      background: #27272a;
      color: #f4f4f5;
    }

    .preview-box {
      background: #09090b;
      border: 1px solid #27272a;
      border-radius: 10px;
      padding: 10px;
      display: flex;
      align-items: center;
      justify-content: center;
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
      background: #18181b;
      border: 1px solid #27272a;
      border-radius: 9px;
      padding: 9px 10px;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }

    .stat-label {
      font-size: 0.65rem;
      font-weight: 600;
      color: #71717a;
      font-family: ui-monospace, monospace;
      letter-spacing: 0.03em;
    }

    .stat-value {
      font-size: 1rem;
      font-weight: 700;
      color: #f4f4f5;
      line-height: 1.2;
    }

    .stat-sub {
      font-size: 0.7rem;
      color: #4ade80;
      font-family: ui-monospace, monospace;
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
      color: #a1a1aa;
    }

    .progress-meta strong {
      color: #f4f4f5;
    }

    .delta {
      color: #4ade80;
      font-family: ui-monospace, monospace;
      margin-left: 3px;
    }

    .mono-dim {
      font-family: ui-monospace, monospace;
      color: #71717a;
      font-size: 0.72rem;
    }

    .progress-track {
      position: relative;
      height: 8px;
      background: #27272a;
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
      background: #4ade80;
    }

    .progress-before {
      background: #a1a1aa;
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
      border: 1px solid #27272a;
    }

    .btn:disabled {
      opacity: 0.6;
      cursor: default;
    }

    .btn.primary {
      flex: 1.2;
      background: #f4f4f5;
      border-color: #f4f4f5;
      color: #09090b;
    }

    .btn.primary:hover:not(:disabled) {
      background: #e4e4e7;
    }

    .btn.secondary {
      flex: 1;
      background: #18181b;
      color: #f4f4f5;
    }

    .btn.secondary:hover {
      background: #27272a;
    }

    .btn.icon-only {
      background: #18181b;
      color: #e4e4e7;
      padding: 9px 11px;
    }

    .btn.icon-only:hover {
      background: #27272a;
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
  readonly copyingImage = signal(false);
  readonly imageFeedback = signal<string | null>(null);

  private readonly previewCanvas = viewChild<ElementRef<HTMLCanvasElement>>('previewCanvas');

  constructor() {
    effect(() => {
      const canvasEl = this.previewCanvas()?.nativeElement;
      const proj = this.project();
      const sum = this.summary();
      const mode = this.visualMode();
      if (!canvasEl) return;
      this.drawPreview(canvasEl, proj, sum, mode);
    });
  }

  formatDur(ms: number): string {
    return formatDuration(ms);
  }

  formatEtaStr(hours: number): string {
    return formatEta(hours);
  }

  async onCopyImage(): Promise<void> {
    if (this.copyingImage()) return;
    this.copyingImage.set(true);
    try {
      const outcome = await this.renderer.copyCardImage(
        this.project(),
        this.summary(),
        this.visualMode(),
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
    await this.renderer.downloadCardImage(this.project(), this.summary(), this.visualMode());
  }

  private drawPreview(
    canvas: HTMLCanvasElement,
    project: TapestryProject,
    summary: SessionSummaryData,
    mode: SummaryVisualMode,
  ): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = 520;
    const h = mode === 'strip' ? 190 : 230;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#09090b';
    ctx.fillRect(0, 0, w, h);

    if (mode === 'strip') {
      this.renderer.drawStripWithMinimap(ctx, project, summary, 4, 4, w - 8, h - 8);
    } else {
      this.renderer.drawFullTapestryHighlight(ctx, project, summary, 4, 4, w - 8, h - 8);
    }
  }
}
