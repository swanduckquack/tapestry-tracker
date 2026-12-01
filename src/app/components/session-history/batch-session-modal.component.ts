import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TapestryProject } from '../../models/tapestry.model';
import { toLocalDateString } from '../../services/session-store.service';
import { ModalShellComponent } from '../shared/modal-shell.component';

export interface BatchSessionSubmit {
  startIndex: number;
  endIndex: number;
  date: string;
  durationMs: number;
}

@Component({
  selector: 'app-batch-session-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ModalShellComponent],
  template: `
    <app-modal-shell
      title="Log Batch Session"
      [subtitle]="project().name"
      maxWidth="390px"
      [zIndex]="62"
      (closed)="closed.emit()"
    >
      @if (presetRange(); as preset) {
        <div class="preset-summary">
          <span class="preset-count">+{{ (preset.endIndex - preset.startIndex).toLocaleString() }} st</span>
          <span class="mono-dim">{{ rangeRowLabel() }}</span>
        </div>
      } @else {
        <div class="row-grid">
          <label class="field">
            <span>From Row (1–{{ project().height }})</span>
            <input
              type="number"
              class="text-input"
              min="1"
              [max]="project().height"
              [ngModel]="fromRow()"
              (ngModelChange)="fromRow.set(+$event || 1)"
            />
          </label>

          <label class="field">
            <span>To Row (1–{{ project().height }})</span>
            <input
              type="number"
              class="text-input"
              min="1"
              [max]="project().height"
              [ngModel]="toRow()"
              (ngModelChange)="toRow.set(+$event || 1)"
            />
          </label>
        </div>

        <div class="preset-summary">
          <span class="preset-count">+{{ computedCount().toLocaleString() }} st</span>
          <span class="mono-dim">{{ rangeRowLabel() }}</span>
        </div>
      }

      <div class="row-grid">
        <label class="field">
          <span>Date</span>
          <input
            type="date"
            class="text-input"
            [ngModel]="dateStr()"
            (ngModelChange)="dateStr.set($event)"
          />
        </label>

        <label class="field">
          <span>Duration (min)</span>
          <input
            type="number"
            class="text-input"
            min="0"
            max="1440"
            placeholder="Optional"
            [ngModel]="durationMin()"
            (ngModelChange)="durationMin.set($event === '' || $event === null ? null : +$event)"
          />
        </label>
      </div>

      @if (willAdvanceProgress()) {
        <div class="hint-line">Advances current progress to {{ endRowDisplay() }}</div>
      }

      <button
        type="button"
        class="primary-btn"
        [disabled]="computedCount() <= 0"
        (click)="onSubmit()"
      >
        Log &amp; View Card
      </button>
    </app-modal-shell>
  `,
  styles: `
    .preset-summary {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      background: #18181b;
      border: 1px solid #27272a;
      border-radius: 9px;
      padding: 10px 12px;
    }

    .preset-count {
      font-size: 1rem;
      font-weight: 700;
      font-family: ui-monospace, monospace;
      color: #4ade80;
    }

    .mono-dim {
      font-size: 0.78rem;
      font-family: ui-monospace, monospace;
      color: #a1a1aa;
    }

    .row-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
    }

    .field {
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 0.74rem;
      color: #a1a1aa;
    }

    .text-input {
      background: #0d0d0f;
      color: #f4f4f5;
      border: 1px solid #27272a;
      border-radius: 7px;
      padding: 7px 9px;
      font-size: 0.82rem;
      font-family: ui-monospace, monospace;
      min-width: 0;
    }

    .hint-line {
      font-size: 0.74rem;
      color: #86efac;
      font-family: ui-monospace, monospace;
    }

    .primary-btn {
      background: #f4f4f5;
      color: #09090b;
      border: none;
      border-radius: 8px;
      padding: 10px 14px;
      font-size: 0.84rem;
      font-weight: 700;
      cursor: pointer;
    }

    .primary-btn:hover:not(:disabled) {
      background: #e4e4e7;
    }

    .primary-btn:disabled {
      opacity: 0.45;
      cursor: default;
    }
  `,
})
export class BatchSessionModalComponent {
  readonly project = input.required<TapestryProject>();
  /** Pre-selected exact stitch range from canvas Point A -> Point B, or null for row picker. */
  readonly presetRange = input<{ startIndex: number; endIndex: number } | null>(null);
  readonly closed = output<void>();
  readonly submitted = output<BatchSessionSubmit>();

  readonly fromRow = signal(1);
  readonly toRow = signal(1);
  readonly dateStr = signal(toLocalDateString());
  readonly durationMin = signal<number | null>(null);

  constructor() {
    effect(() => {
      const proj = this.project();
      const preset = this.presetRange();
      if (!preset) {
        const currRow = Math.max(
          1,
          Math.min(proj.height, Math.floor(proj.completedCount / proj.width) + 1),
        );
        this.fromRow.set(Math.max(1, currRow - 4));
        this.toRow.set(currRow);
      }
      this.dateStr.set(toLocalDateString());
      this.durationMin.set(null);
    });
  }

  readonly resolvedRange = computed(() => {
    const preset = this.presetRange();
    const proj = this.project();
    const total = proj.width * proj.height;
    if (preset) {
      const s = Math.max(0, Math.min(total, Math.min(preset.startIndex, preset.endIndex)));
      const e = Math.max(s, Math.min(total, Math.max(preset.startIndex, preset.endIndex)));
      return { startIndex: s, endIndex: e };
    }
    const r1 = Math.max(1, Math.min(proj.height, Math.min(this.fromRow(), this.toRow())));
    const r2 = Math.max(r1, Math.min(proj.height, Math.max(this.fromRow(), this.toRow())));
    return {
      startIndex: (r1 - 1) * proj.width,
      endIndex: Math.min(total, r2 * proj.width),
    };
  });

  readonly computedCount = computed(() => {
    const r = this.resolvedRange();
    return Math.max(0, r.endIndex - r.startIndex);
  });

  readonly rangeRowLabel = computed(() => {
    const r = this.resolvedRange();
    if (r.endIndex <= r.startIndex) return '—';
    const w = this.project().width;
    const r1 = Math.floor(r.startIndex / w) + 1;
    const r2 = Math.floor((r.endIndex - 1) / w) + 1;
    return r1 === r2 ? `R${r1}` : `R${r1}–R${r2}`;
  });

  readonly willAdvanceProgress = computed(
    () => this.resolvedRange().endIndex > this.project().completedCount,
  );

  readonly endRowDisplay = computed(() => {
    const r = this.resolvedRange();
    const w = this.project().width;
    return `R${Math.floor(Math.max(0, r.endIndex - 1) / w) + 1}`;
  });

  onSubmit(): void {
    const r = this.resolvedRange();
    if (r.endIndex <= r.startIndex) return;
    const mins = this.durationMin();
    const durationMs = mins && mins > 0 ? Math.round(mins * 60_000) : 0;
    this.submitted.emit({
      startIndex: r.startIndex,
      endIndex: r.endIndex,
      date: this.dateStr() || toLocalDateString(),
      durationMs,
    });
  }
}
