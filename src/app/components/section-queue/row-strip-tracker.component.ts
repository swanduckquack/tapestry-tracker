import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { StitchColor, StitchSection, TapestryProject } from '../../models/tapestry.model';
import { SectionEngineService } from '../../services/section-engine.service';

interface RowCellItem {
  linearIndex: number;
  stepInRow: number;
  col: number;
  color: StitchColor;
  done: boolean;
  isCurrent: boolean;
}

@Component({
  selector: 'app-row-strip-tracker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (currentRowData(); as row) {
      <div class="strip-card">
        <div class="strip-top">
          <div class="row-meta">
            <span class="row-num">R{{ row.displayRow }}</span>
            <span class="dir-tag" [title]="row.dirTitle">
              {{ row.dirLabel }}
              <svg class="dir-icon" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.7">
                @if (row.rowDirection === 'rtl') {
                  <path d="M11 7H3M6 4L3 7l3 3" stroke-linecap="round" stroke-linejoin="round" />
                } @else {
                  <path d="M3 7h8M8 4l3 3-3 3" stroke-linecap="round" stroke-linejoin="round" />
                }
              </svg>
            </span>
            @if (isAlpha()) {
              <span class="strings-tag" title="Base strings needed">{{ project().width }} str</span>
            }
          </div>
          <span class="pos-readout">
            {{ row.currentStep }}/{{ project().width }}
          </span>
        </div>

        @if (row.currentCell; as curr) {
          <div class="current-bar">
            <div
              class="curr-swatch"
              [style.background]="curr.color.hex"
              [style.color]="isLightHex(curr.color.hex) ? '#1c1917' : '#f2ede7'"
            >
              {{ curr.color.symbol }}
            </div>
            <div class="curr-info">
              <div class="curr-name">{{ curr.color.name }}</div>
              <div class="curr-sub">
                {{ isAlpha() ? 'Knot' : 'Stitch' }} {{ curr.stepInRow }} · C{{ curr.col + 1 }}
              </div>
            </div>
            @if (activeSection(); as sec) {
              @if (sec.count > 1) {
                <button
                  type="button"
                  class="run-btn"
                  (click)="completeSectionClicked.emit()"
                  [title]="'Finish remaining ' + sec.count + ' of this color'"
                >
                  +{{ sec.count }} run
                </button>
              }
            }
          </div>
        }

        <div
          class="cell-grid"
          [class.rtl]="row.rowDirection === 'rtl'"
          role="list"
          [attr.aria-label]="'Row ' + row.displayRow + ' cells'"
        >
          @for (cell of row.cells; track cell.linearIndex) {
            <button
              type="button"
              class="knot-cell"
              [class.done]="cell.done"
              [class.current]="cell.isCurrent"
              [style.background]="cell.color.hex"
              [style.color]="isLightHex(cell.color.hex) ? '#1c1917' : '#f2ede7'"
              [title]="(isAlpha() ? 'Knot ' : 'Stitch ') + cell.stepInRow + ': ' + cell.color.name"
              (click)="onCellTap(cell)"
            >
              <span>{{ cell.color.symbol }}</span>
            </button>
          }
        </div>

        <div class="actions">
          <button
            type="button"
            class="next-btn"
            (click)="advanceOneClicked.emit()"
            [title]="isAlpha() ? 'Next knot (Space)' : 'Next stitch (Space)'"
          >
            <svg class="btn-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.1">
              <path d="M4.5 10.5l3.8 3.8L15.5 6" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
            <span>+1 {{ isAlpha() ? 'Knot' : 'Stitch' }}</span>
          </button>

          <button
            type="button"
            class="undo-btn"
            [disabled]="!canUndo()"
            (click)="undoClicked.emit()"
            title="Undo (Z)"
            aria-label="Undo"
          >
            <svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9">
              <path d="M7 9h7.5a4.5 4.5 0 1 1 0 9H10" stroke-linecap="round" />
              <path d="M10 6L6.5 9 10 12" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
        </div>
      </div>
    } @else {
      <div class="done-card">
        <svg class="done-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
          <circle cx="12" cy="12" r="9" />
          <path d="M8.5 12.5l2.5 2.5 4.5-5" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <h3>Complete</h3>
        @if (canUndo()) {
          <button type="button" class="undo-btn" (click)="undoClicked.emit()" title="Undo" aria-label="Undo">
            <svg class="btn-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9">
              <path d="M7 9h7.5a4.5 4.5 0 1 1 0 9H10" stroke-linecap="round" />
              <path d="M10 6L6.5 9 10 12" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
        }
      </div>
    }
  `,
  styles: `
    .strip-card {
      background: #1c1917;
      border: 1px solid #443c35;
      border-radius: 12px;
      padding: 11px 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      flex-shrink: 0;
    }

    .strip-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }

    .row-meta {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }

    .row-num {
      font-size: 0.82rem;
      font-weight: 700;
      font-family: ui-monospace, monospace;
      color: #f2ede7;
    }

    .dir-tag {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      font-size: 0.7rem;
      font-weight: 600;
      font-family: ui-monospace, monospace;
      color: #d9a679;
      background: rgba(201, 138, 91, 0.13);
      border: 1px solid rgba(201, 138, 91, 0.35);
      border-radius: 5px;
      padding: 1px 6px;
    }

    .dir-icon {
      width: 11px;
      height: 11px;
      display: block;
    }

    .strings-tag {
      font-size: 0.7rem;
      font-family: ui-monospace, monospace;
      color: #a89f94;
      background: #24201d;
      border: 1px solid #2e2925;
      border-radius: 5px;
      padding: 1px 6px;
    }

    .pos-readout {
      font-size: 0.74rem;
      font-family: ui-monospace, monospace;
      color: #a89f94;
    }

    .current-bar {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .curr-swatch {
      width: 38px;
      height: 38px;
      border-radius: 8px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 1rem;
      font-weight: 700;
      border: 1px solid rgba(255, 255, 255, 0.14);
      flex-shrink: 0;
    }

    .curr-info {
      flex: 1;
      min-width: 0;
    }

    .curr-name {
      font-size: 0.88rem;
      font-weight: 600;
      color: #f2ede7;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .curr-sub {
      font-size: 0.72rem;
      font-family: ui-monospace, monospace;
      color: #a89f94;
    }

    .run-btn {
      background: #24201d;
      color: #e7e1da;
      border: 1px solid #2e2925;
      border-radius: 7px;
      padding: 5px 9px;
      font-size: 0.72rem;
      font-weight: 600;
      font-family: ui-monospace, monospace;
      cursor: pointer;
      flex-shrink: 0;
    }

    .run-btn:hover {
      background: #2e2925;
    }

    .cell-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 3px;
      max-height: 126px;
      overflow-y: auto;
      padding: 6px;
      background: #141210;
      border: 1px solid #2e2925;
      border-radius: 8px;
    }

    .knot-cell {
      width: 24px;
      height: 24px;
      border-radius: 4px;
      border: 1px solid rgba(255, 255, 255, 0.12);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 0.66rem;
      font-weight: 700;
      cursor: pointer;
      padding: 0;
      transition: transform 0.1s ease, opacity 0.12s ease;
    }

    .knot-cell.done {
      opacity: 0.22;
    }

    .knot-cell.current {
      outline: 2px solid #f2ede7;
      outline-offset: 1px;
      transform: scale(1.08);
      z-index: 1;
    }

    .knot-cell:hover:not(.done) {
      filter: brightness(1.12);
    }

    .actions {
      display: flex;
      gap: 8px;
    }

    .next-btn {
      flex: 1;
      height: 42px;
      background: #f2ede7;
      color: #100e0d;
      border: none;
      border-radius: 9px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      font-size: 0.84rem;
      font-weight: 700;
      cursor: pointer;
    }

    .next-btn:hover {
      background: #e7e1da;
    }

    .undo-btn {
      width: 46px;
      height: 42px;
      background: #24201d;
      color: #e7e1da;
      border: 1px solid #2e2925;
      border-radius: 9px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      flex-shrink: 0;
    }

    .undo-btn:hover:not(:disabled) {
      background: #2e2925;
    }

    .undo-btn:disabled {
      opacity: 0.35;
      cursor: default;
    }

    .btn-icon {
      width: 18px;
      height: 18px;
      display: block;
    }

    .done-card {
      background: #1c1917;
      border: 1px solid #2e2925;
      border-radius: 10px;
      padding: 20px;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
    }

    .done-icon {
      width: 30px;
      height: 30px;
      color: #c98a5b;
    }

    .done-card h3 {
      margin: 0;
      font-size: 1rem;
    }

    @media (max-height: 520px) and (orientation: landscape) {
      .strip-card {
        padding: 8px 10px;
        gap: 6px;
      }

      .cell-grid {
        max-height: 82px;
      }

      .next-btn,
      .undo-btn {
        height: 34px;
      }
    }
  `,
})
export class RowStripTrackerComponent {
  private readonly engine = inject(SectionEngineService);

  readonly project = input.required<TapestryProject>();
  readonly activeSection = input<StitchSection | null>(null);
  readonly canUndo = input(false);

  readonly advanceOneClicked = output<void>();
  readonly advanceToCountClicked = output<number>();
  readonly completeSectionClicked = output<void>();
  readonly undoClicked = output<void>();

  readonly isAlpha = computed(() => this.project().craftMode === 'alpha');

  readonly currentRowData = computed(() => {
    const proj = this.project();
    const total = proj.width * proj.height;
    if (proj.completedCount >= total) return null;

    const stitchRowIdx = Math.floor(proj.completedCount / proj.width);
    const rowStart = stitchRowIdx * proj.width;
    const rowEnd = Math.min(total, rowStart + proj.width);
    const firstCell = this.engine.linearToCell(rowStart, proj.width, proj.height, proj.direction);

    const cells: RowCellItem[] = [];
    for (let lin = rowStart; lin < rowEnd; lin++) {
      const c = this.engine.linearToCell(lin, proj.width, proj.height, proj.direction);
      const rawIdx = proj.grid[c.row * proj.width + c.col] ?? 0;
      const effIdx = this.engine.resolveEffectiveColorIndex(proj.colors, rawIdx);
      const color = proj.colors[effIdx] ?? proj.colors[0];
      cells.push({
        linearIndex: lin,
        stepInRow: lin - rowStart + 1,
        col: c.col,
        color,
        done: lin < proj.completedCount,
        isCurrent: lin === proj.completedCount,
      });
    }

    const alpha = proj.craftMode === 'alpha';
    const dirLabel = alpha
      ? firstCell.rowDirection === 'ltr'
        ? 'FWD'
        : 'BWD'
      : firstCell.sideLabel;
    const dirTitle = alpha
      ? firstCell.rowDirection === 'ltr'
        ? 'Forward knots (left to right)'
        : 'Backward knots (right to left)'
      : firstCell.sideLabel === 'RS'
        ? 'Right side'
        : 'Wrong side';

    return {
      displayRow: stitchRowIdx + 1,
      rowDirection: firstCell.rowDirection,
      dirLabel,
      dirTitle,
      currentStep: proj.completedCount - rowStart + 1,
      currentCell: cells.find((c) => c.isCurrent) ?? null,
      cells,
    };
  });

  onCellTap(cell: RowCellItem): void {
    if (cell.done) return;
    this.advanceToCountClicked.emit(cell.linearIndex + 1);
  }

  isLightHex(hex: string): boolean {
    const r = parseInt(hex.slice(1, 3), 16) || 0;
    const g = parseInt(hex.slice(3, 5), 16) || 0;
    const b = parseInt(hex.slice(5, 7), 16) || 0;
    return (r * 299 + g * 587 + b * 114) / 1000 > 145;
  }
}
