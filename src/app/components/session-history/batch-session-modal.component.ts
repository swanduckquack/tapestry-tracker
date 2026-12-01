import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TapestryProject } from '../../models/tapestry.model';
import { SessionStoreService, toLocalDateString } from '../../services/session-store.service';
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
      maxWidth="400px"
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
          <div class="field">
            <div class="field-head">
              <span>From</span>
              @if (lastSessionEnd() !== null) {
                <button
                  type="button"
                  class="mode-chip"
                  [class.active]="fromMode() === 'last'"
                  (click)="toggleFromLast()"
                >
                  Last
                </button>
              }
            </div>
            @if (fromMode() === 'last' && lastSessionEnd() !== null) {
              <button
                type="button"
                class="locked-input"
                (click)="fromMode.set('row')"
                title="Click to enter a row number instead"
              >
                {{ formatStitchPos(lastSessionEnd()!) }}
              </button>
            } @else {
              <input
                type="number"
                class="text-input"
                min="1"
                [max]="project().height"
                placeholder="Row #"
                [ngModel]="fromRow()"
                (ngModelChange)="onFromRowInput($event)"
              />
            }
          </div>

          <div class="field">
            <div class="field-head">
              <span>To</span>
              @if (project().completedCount > 0) {
                <button
                  type="button"
                  class="mode-chip"
                  [class.active]="toMode() === 'current'"
                  (click)="toggleToCurrent()"
                >
                  Current
                </button>
              }
            </div>
            @if (toMode() === 'current' && project().completedCount > 0) {
              <button
                type="button"
                class="locked-input"
                (click)="toMode.set('row')"
                title="Click to enter a row number instead"
              >
                {{ formatStitchPos(project().completedCount) }}
              </button>
            } @else {
              <input
                type="number"
                class="text-input"
                min="1"
                [max]="project().height"
                placeholder="Row #"
                [ngModel]="toRow()"
                (ngModelChange)="onToRowInput($event)"
              />
            }
          </div>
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
      gap: 5px;
      font-size: 0.74rem;
      color: #a1a1aa;
      min-width: 0;
    }

    .field-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }

    .mode-chip {
      background: #18181b;
      color: #a1a1aa;
      border: 1px solid #27272a;
      border-radius: 5px;
      padding: 1px 6px;
      font-size: 0.68rem;
      font-weight: 600;
      font-family: ui-monospace, monospace;
      cursor: pointer;
    }

    .mode-chip:hover {
      background: #27272a;
      color: #f4f4f5;
    }

    .mode-chip.active {
      background: rgba(74, 222, 128, 0.14);
      border-color: rgba(74, 222, 128, 0.45);
      color: #86efac;
    }

    .text-input,
    .locked-input {
      background: #0d0d0f;
      color: #f4f4f5;
      border: 1px solid #27272a;
      border-radius: 7px;
      padding: 7px 9px;
      font-size: 0.82rem;
      font-family: ui-monospace, monospace;
      min-width: 0;
      height: 34px;
      text-align: left;
    }

    .locked-input {
      border-color: rgba(74, 222, 128, 0.35);
      color: #86efac;
      cursor: pointer;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .locked-input:hover {
      background: #18181b;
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
  private readonly sessionStore = inject(SessionStoreService);

  readonly project = input.required<TapestryProject>();
  /** Pre-selected exact stitch range from canvas Point A -> Point B, or null for row picker. */
  readonly presetRange = input<{ startIndex: number; endIndex: number } | null>(null);
  readonly closed = output<void>();
  readonly submitted = output<BatchSessionSubmit>();

  readonly fromMode = signal<'row' | 'last'>('row');
  readonly toMode = signal<'row' | 'current'>('current');
  readonly fromRow = signal(1);
  readonly toRow = signal(1);
  readonly dateStr = signal(toLocalDateString());
  readonly durationMin = signal<number | null>(null);

  /** Exact stitch index where the most recent logged session for this project ended. */
  readonly lastSessionEnd = computed<number | null>(() => {
    const sessions = this.sessionStore.getProjectSessions(this.project().id);
    if (sessions.length === 0) return null;
    const latest = sessions[0];
    return latest.endCompletedCount > 0 ? latest.endCompletedCount : null;
  });

  constructor() {
    effect(() => {
      const proj = this.project();
      const preset = this.presetRange();
      const lastEnd = this.lastSessionEnd();

      if (!preset) {
        const currRow = Math.max(
          1,
          Math.min(proj.height, Math.floor(Math.max(0, proj.completedCount - 1) / proj.width) + 1),
        );
        const useCurrent = proj.completedCount > 0;
        const useLast = lastEnd !== null && lastEnd < proj.completedCount;

        this.toMode.set(useCurrent ? 'current' : 'row');
        this.toRow.set(currRow);

        this.fromMode.set(useLast ? 'last' : 'row');
        this.fromRow.set(Math.max(1, currRow - 4));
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

    const lastEnd = this.lastSessionEnd();
    const startIndex =
      this.fromMode() === 'last' && lastEnd !== null
        ? Math.max(0, Math.min(total, lastEnd))
        : (Math.max(1, Math.min(proj.height, this.fromRow())) - 1) * proj.width;

    const endIndex =
      this.toMode() === 'current' && proj.completedCount > 0
        ? Math.max(0, Math.min(total, proj.completedCount))
        : Math.min(total, Math.max(1, Math.min(proj.height, this.toRow())) * proj.width);

    if (endIndex <= startIndex) {
      return { startIndex, endIndex: startIndex };
    }
    return { startIndex, endIndex };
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

  toggleFromLast(): void {
    this.fromMode.update((m) => (m === 'last' ? 'row' : 'last'));
  }

  toggleToCurrent(): void {
    this.toMode.update((m) => (m === 'current' ? 'row' : 'current'));
  }

  onFromRowInput(val: number): void {
    this.fromMode.set('row');
    this.fromRow.set(+val || 1);
  }

  onToRowInput(val: number): void {
    this.toMode.set('row');
    this.toRow.set(+val || 1);
  }

  formatStitchPos(linearCount: number): string {
    const w = this.project().width;
    if (linearCount <= 0) return 'R1 · 0';
    const row = Math.floor((linearCount - 1) / w) + 1;
    const colInRow = ((linearCount - 1) % w) + 1;
    return colInRow === w ? `R${row} (end)` : `R${row} · ${colInRow}/${w}`;
  }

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
