import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { StitchSection, TapestryProject } from '../../models/tapestry.model';
import { SectionEngineService } from '../../services/section-engine.service';

@Component({
  selector: 'app-row-progress-strip',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="progress-card">
      <div class="progress-header">
        <div class="progress-text">
          <span class="progress-pct">{{ progressPercent() }}%</span>
          <span class="progress-counts">
            {{ project().completedCount.toLocaleString() }}/{{ totalStitches().toLocaleString() }}
          </span>
        </div>
        @if (activeSection(); as active) {
          <span class="row-pill" [title]="'Row ' + active.displayRow + ' (' + active.sideLabel + ')'">
            R{{ active.displayRow }}
            <svg class="dir-icon" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.7">
              @if (active.rowDirection === 'rtl') {
                <path d="M11 7H3M6 4L3 7l3 3" stroke-linecap="round" stroke-linejoin="round" />
              } @else {
                <path d="M3 7h8M8 4l3 3-3 3" stroke-linecap="round" stroke-linejoin="round" />
              }
            </svg>
          </span>
        }
      </div>
      <div class="progress-track">
        <div class="progress-fill" [style.width.%]="progressPercent()"></div>
      </div>

      @if (upcomingStrip().totalStitches > 0) {
        <div class="strip-wrap">
          <div class="strip-header">
            <div class="strip-totals">
              @for (t of upcomingStrip().totals; track t.color.id) {
                <span class="strip-total-pill" [title]="t.color.name + ': ' + t.count + ' left in row'">
                  <span
                    class="yarn-dot"
                    [style.background]="t.color.hex"
                    [style.color]="isLightHex(t.color.hex) ? '#24201d' : '#ffffff'"
                  >
                    {{ t.color.symbol }}
                  </span>
                  {{ t.count }}@if (cmPerStitch() > 0) {<span class="len-hint">·{{ formatYarnLen(t.count) }}</span>}
                </span>
              }
            </div>
            <span class="rem-count" title="Remaining stitches in row">{{ upcomingStrip().totalStitches }}</span>
          </div>
          <div
            class="yarn-strip"
            [class.rtl]="activeSection()?.rowDirection === 'rtl'"
            role="img"
            aria-label="Remaining stitches color strip"
          >
            @for (run of upcomingStrip().runs; track $index) {
              <button
                type="button"
                class="strip-seg"
                [style.flex-grow]="run.count"
                [style.background]="run.color.hex"
                [title]="run.count + ' × ' + run.color.name + (run.offsetFromNow > 0 ? ' (+' + run.offsetFromNow + ' st)' : ' (now)')"
                (click)="onStripClick(run)"
              ></button>
            }
          </div>
          @if (selectedStripInfo(); as info) {
            <div class="strip-readout">{{ info }}</div>
          }
        </div>
      }
    </div>
  `,
  styles: `
    .progress-card {
      background: #1c1917;
      border: 1px solid #2e2925;
      border-radius: 10px;
      padding: 9px 11px;
      flex-shrink: 0;
      min-width: 0;
      max-width: 100%;
    }

    .progress-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 6px;
      gap: 8px;
    }

    .progress-text {
      display: flex;
      align-items: baseline;
      gap: 7px;
      min-width: 0;
    }

    .progress-pct {
      font-size: 0.92rem;
      font-weight: 700;
      color: #f2ede7;
      font-family: ui-monospace, monospace;
    }

    .progress-counts {
      font-size: 0.74rem;
      color: #a89f94;
      font-family: ui-monospace, monospace;
    }

    .row-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      background: #24201d;
      border: 1px solid #2e2925;
      border-radius: 6px;
      padding: 2px 7px;
      font-size: 0.74rem;
      font-weight: 600;
      color: #e7e1da;
      font-family: ui-monospace, monospace;
      flex-shrink: 0;
    }

    .dir-icon {
      width: 12px;
      height: 12px;
      display: block;
    }

    .progress-track {
      height: 5px;
      background: #2e2925;
      border-radius: 999px;
      overflow: hidden;
    }

    .progress-fill {
      height: 100%;
      background: #f2ede7;
      transition: width 0.2s ease;
    }

    .strip-wrap {
      margin-top: 8px;
      padding-top: 7px;
      border-top: 1px solid #2e2925;
      display: flex;
      flex-direction: column;
      gap: 5px;
    }

    .strip-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }

    .strip-totals {
      display: flex;
      align-items: center;
      gap: 5px;
      flex-wrap: wrap;
      min-width: 0;
    }

    .strip-total-pill {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      font-size: 0.7rem;
      font-family: ui-monospace, monospace;
      color: #d6cfc7;
      background: #24201d;
      border: 1px solid #2e2925;
      border-radius: 5px;
      padding: 1px 5px 1px 3px;
    }

    .yarn-dot {
      width: 14px;
      height: 14px;
      border-radius: 3px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 0.62rem;
      font-weight: 700;
    }

    .len-hint {
      color: #787067;
      font-size: 0.66rem;
    }

    .rem-count {
      font-size: 0.7rem;
      font-family: ui-monospace, monospace;
      color: #787067;
      flex-shrink: 0;
    }

    .yarn-strip {
      display: flex;
      height: 14px;
      border-radius: 5px;
      overflow: hidden;
      border: 1px solid #2e2925;
      background: #141210;
    }

    .yarn-strip.rtl {
      flex-direction: row-reverse;
    }

    .strip-seg {
      border: none;
      padding: 0;
      margin: 0;
      min-width: 2px;
      height: 100%;
      cursor: pointer;
    }

    .strip-seg:hover {
      filter: brightness(1.15);
    }

    .strip-readout {
      font-size: 0.72rem;
      color: #a89f94;
      font-family: ui-monospace, monospace;
    }

    @media (max-height: 520px) and (orientation: landscape) {
      .progress-card {
        padding: 7px 9px;
      }

      .strip-wrap {
        margin-top: 6px;
        padding-top: 5px;
      }
    }
  `,
})
export class RowProgressStripComponent {
  private readonly engine = inject(SectionEngineService);

  readonly project = input.required<TapestryProject>();
  readonly activeSection = input<StitchSection | null>(null);
  readonly cmPerStitch = input(0);
  readonly stripSegmentClicked = output<{ row: number; col: number }>();

  readonly selectedStripInfo = signal<string | null>(null);

  readonly totalStitches = computed(() => this.project().width * this.project().height);
  readonly progressPercent = computed(() => {
    const total = this.totalStitches();
    if (total === 0) return '0.0';
    return ((this.project().completedCount / total) * 100).toFixed(1);
  });

  readonly upcomingStrip = computed(() => this.engine.getUpcomingRowStrip(this.project()));

  onStripClick(run: {
    color: { name: string };
    count: number;
    startRow: number;
    startCol: number;
    endCol: number;
    offsetFromNow: number;
  }): void {
    const when = run.offsetFromNow === 0 ? 'now' : `+${run.offsetFromNow} st`;
    this.selectedStripInfo.set(`${run.count} × ${run.color.name} · ${when}`);
    const midCol = Math.round((run.startCol + run.endCol) / 2);
    this.stripSegmentClicked.emit({ row: run.startRow, col: midCol });
  }

  formatYarnLen(stitches: number): string {
    const cm = Math.round(stitches * this.cmPerStitch());
    return cm >= 100 ? `${(cm / 100).toFixed(1)}m` : `${cm}cm`;
  }

  isLightHex(hex: string): boolean {
    const r = parseInt(hex.slice(1, 3), 16) || 0;
    const g = parseInt(hex.slice(3, 5), 16) || 0;
    const b = parseInt(hex.slice(5, 7), 16) || 0;
    return (r * 299 + g * 587 + b * 114) / 1000 > 145;
  }
}
