import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DailyGoalType } from '../../models/gamification.model';
import { TapestryProject } from '../../models/tapestry.model';
import { GamificationService } from '../../services/gamification.service';
import { ModalShellComponent } from '../shared/modal-shell.component';

@Component({
  selector: 'app-gamification-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ModalShellComponent],
  template: `
    <app-modal-shell
      [title]="gamification.config().enabled ? 'Lv. ' + level().level : 'Gamification'"
      maxWidth="400px"
      [zIndex]="60"
      (closed)="closed.emit()"
    >
      <!-- Header Icon Toggles -->
      @if (gamification.config().enabled) {
        <button
          type="button"
          modalActions
          class="hdr-icon-btn"
          [class.active]="gamification.config().soundEnabled"
          (click)="gamification.setSoundEnabled(!gamification.config().soundEnabled)"
          [title]="gamification.config().soundEnabled ? 'Sound on' : 'Sound off'"
          aria-label="Toggle sound"
        >
          <svg class="hdr-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
            <path d="M2.5 6.2h2.4L8.2 3.5v9L4.9 9.8H2.5V6.2Z" stroke-linejoin="round" />
            @if (gamification.config().soundEnabled) {
              <path d="M10.5 5.8a3.2 3.2 0 0 1 0 4.4M12.3 4a5.6 5.6 0 0 1 0 8" stroke-linecap="round" />
            } @else {
              <path d="M10.5 6l3.5 4M14 6l-3.5 4" stroke-linecap="round" />
            }
          </svg>
        </button>
      }

      <button
        type="button"
        modalActions
        class="switch-btn"
        role="switch"
        [attr.aria-checked]="gamification.config().enabled"
        [class.on]="gamification.config().enabled"
        (click)="gamification.setEnabled(!gamification.config().enabled)"
        [title]="gamification.config().enabled ? 'Turn off gamification' : 'Turn on gamification'"
        aria-label="Toggle gamification"
      >
        <span class="switch-thumb"></span>
      </button>

      @if (gamification.config().enabled) {
        <!-- XP Bar & Multipliers -->
        <div class="block">
          <div class="xp-head">
            <span class="mono-main">
              {{ level().currentLevelXp.toLocaleString() }}
              <span class="mono-dim">/ {{ level().nextLevelXp.toLocaleString() }} XP</span>
            </span>
            <span class="mult-total" [class.boosted]="mult().totalMult > 1">
              {{ mult().totalMult }}×
            </span>
          </div>

          <div class="xp-track">
            <div class="xp-fill" [style.width.%]="level().progressPct"></div>
          </div>

          <div class="mult-row">
            <span class="mult-item" [class.active]="mult().streakMult > 1">
              Streak {{ mult().streakMult.toFixed(1) }}×
            </span>
            <span class="sep">·</span>
            <span class="mult-item" [class.active]="mult().comboMult > 1">
              Rows {{ mult().comboMult.toFixed(2).replace(/\.00$/, '') }}×
            </span>
            <span class="sep">·</span>
            <span class="mult-item" [class.boss]="mult().isBossRow">
              {{ mult().isBossRow ? 'Dense 1.5×' : 'Normal 1×' }}
            </span>
          </div>
        </div>

        <!-- Daily Goal -->
        <div class="block goal-block">
          <div class="goal-row">
            <div class="goal-left">
              <svg class="goal-ring" viewBox="0 0 40 40">
                <circle class="ring-bg" cx="20" cy="20" r="16" />
                <circle
                  class="ring-fg"
                  cx="20"
                  cy="20"
                  r="16"
                  [attr.stroke-dasharray]="ringCirc"
                  [attr.stroke-dashoffset]="ringOffset()"
                />
              </svg>
              <div class="goal-info">
                <div class="goal-title">
                  <span>Daily Goal</span>
                  @if (goal().completed) {
                    <svg class="check-icon" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2">
                      <path d="M3 7.3l2.6 2.6L11 4.5" stroke-linecap="round" stroke-linejoin="round" />
                    </svg>
                  }
                </div>
                <div class="mono-dim">
                  {{ goal().current.toLocaleString() }} / {{ goal().target.toLocaleString() }}
                  {{ goal().unit }}
                </div>
              </div>
            </div>

            <button
              type="button"
              class="hdr-icon-btn"
              [class.active]="editingGoal()"
              (click)="editingGoal.set(!editingGoal())"
              title="Edit daily goal"
              aria-label="Edit daily goal"
            >
              <svg class="hdr-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
                <path d="M11.2 2.8l2 2-7.4 7.4-2.5.5.5-2.5 7.4-7.4Z" stroke-linejoin="round" />
              </svg>
            </button>
          </div>

          @if (editingGoal()) {
            <div class="goal-editor">
              <div class="segmented">
                <button
                  type="button"
                  class="seg-btn"
                  [class.active]="gamification.config().dailyGoalType === 'stitches'"
                  (click)="onGoalTypeChange('stitches')"
                >
                  Stitches
                </button>
                <button
                  type="button"
                  class="seg-btn"
                  [class.active]="gamification.config().dailyGoalType === 'rows'"
                  (click)="onGoalTypeChange('rows')"
                >
                  Rows
                </button>
              </div>

              <div class="preset-row">
                @for (p of goalPresets(); track p) {
                  <button
                    type="button"
                    class="chip"
                    [class.active]="gamification.config().dailyGoalTarget === p"
                    (click)="onGoalTargetChange(p)"
                  >
                    {{ p === 0 ? 'Auto' : p }}
                  </button>
                }
                <input
                  type="number"
                  class="custom-input"
                  min="0"
                  max="10000"
                  [ngModel]="gamification.config().dailyGoalTarget || null"
                  (ngModelChange)="onGoalTargetChange($event)"
                  placeholder="Custom"
                  aria-label="Custom daily goal"
                />
              </div>
            </div>
          }
        </div>

        <!-- Daily Quests (Unified Hairline List) -->
        <div class="quest-list">
          @for (q of quests(); track q.id) {
            <div class="quest-item" [class.done]="q.completed">
              <svg class="quest-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
                @switch (q.kind) {
                  @case ('stitches') {
                    <rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" />
                    <rect x="9" y="2.5" width="4.5" height="4.5" rx="1" />
                    <rect x="2.5" y="9" width="4.5" height="4.5" rx="1" />
                    <rect x="9" y="9" width="4.5" height="4.5" rx="1" />
                  }
                  @case ('rows') {
                    <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" stroke-linecap="round" />
                  }
                  @default {
                    <path d="M3 5.5h8.5M9.5 3.5l2 2-2 2M13 10.5H4.5M6.5 8.5l-2 2 2 2" stroke-linecap="round" stroke-linejoin="round" />
                  }
                }
              </svg>

              <div class="quest-mid">
                <div class="quest-top">
                  <span class="quest-title">{{ q.title }}</span>
                  <span class="mono-dim">{{ q.current }}/{{ q.target }}</span>
                </div>
                <div class="quest-track">
                  <div
                    class="quest-fill"
                    [style.width.%]="q.target > 0 ? (q.current / q.target) * 100 : 0"
                  ></div>
                </div>
              </div>

              <div class="quest-right">
                @if (q.completed) {
                  <svg class="check-icon" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M3 7.3l2.6 2.6L11 4.5" stroke-linecap="round" stroke-linejoin="round" />
                  </svg>
                } @else {
                  <span class="quest-xp">+{{ q.rewardXp }}</span>
                }
              </div>
            </div>
          }
        </div>
      } @else {
        <div class="zen-note">
          XP, multipliers, and quests are hidden. Toggle the switch above to re-enable.
        </div>
      }
    </app-modal-shell>
  `,
  styles: `
    .hdr-icon-btn {
      width: 28px;
      height: 28px;
      border-radius: 7px;
      background: #18181b;
      border: 1px solid #27272a;
      color: #71717a;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      padding: 0;
    }

    .hdr-icon-btn:hover {
      background: #27272a;
      color: #e4e4e7;
    }

    .hdr-icon-btn.active {
      color: #4ade80;
      border-color: rgba(74, 222, 128, 0.35);
    }

    .hdr-icon {
      width: 14px;
      height: 14px;
      display: block;
    }

    .switch-btn {
      width: 34px;
      height: 20px;
      border-radius: 999px;
      background: #27272a;
      border: 1px solid #3f3f46;
      padding: 2px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      transition: background 0.15s ease, border-color 0.15s ease;
    }

    .switch-btn.on {
      background: rgba(74, 222, 128, 0.25);
      border-color: rgba(74, 222, 128, 0.5);
    }

    .switch-thumb {
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: #a1a1aa;
      transition: transform 0.15s ease, background 0.15s ease;
    }

    .switch-btn.on .switch-thumb {
      transform: translateX(14px);
      background: #4ade80;
    }

    .block {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding-bottom: 14px;
      border-bottom: 1px solid #222226;
    }

    .xp-head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
    }

    .mono-main {
      font-size: 0.84rem;
      font-weight: 600;
      color: #f4f4f5;
      font-family: ui-monospace, monospace;
    }

    .mono-dim {
      font-size: 0.74rem;
      color: #71717a;
      font-family: ui-monospace, monospace;
      font-weight: 500;
    }

    .mult-total {
      font-size: 0.82rem;
      font-weight: 700;
      font-family: ui-monospace, monospace;
      color: #a1a1aa;
    }

    .mult-total.boosted {
      color: #4ade80;
    }

    .xp-track {
      width: 100%;
      height: 6px;
      background: #27272a;
      border-radius: 999px;
      overflow: hidden;
    }

    .xp-fill {
      height: 100%;
      background: #4ade80;
      border-radius: 999px;
      transition: width 0.25s ease;
    }

    .mult-row {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 0.72rem;
      font-family: ui-monospace, monospace;
      color: #71717a;
    }

    .mult-item.active {
      color: #86efac;
    }

    .mult-item.boss {
      color: #fde047;
    }

    .sep {
      color: #3f3f46;
    }

    .goal-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }

    .goal-left {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .goal-ring {
      width: 38px;
      height: 38px;
      transform: rotate(-90deg);
      flex-shrink: 0;
    }

    .ring-bg {
      fill: none;
      stroke: #27272a;
      stroke-width: 4;
    }

    .ring-fg {
      fill: none;
      stroke: #4ade80;
      stroke-width: 4;
      stroke-linecap: round;
      transition: stroke-dashoffset 0.3s ease;
    }

    .goal-info {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .goal-title {
      display: flex;
      align-items: center;
      gap: 5px;
      font-size: 0.84rem;
      font-weight: 600;
      color: #f4f4f5;
    }

    .check-icon {
      width: 14px;
      height: 14px;
      color: #4ade80;
      display: block;
      flex-shrink: 0;
    }

    .goal-editor {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding-top: 6px;
    }

    .segmented {
      display: inline-flex;
      align-self: flex-start;
      background: #0d0d0f;
      border: 1px solid #27272a;
      border-radius: 7px;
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
      border-radius: 5px;
      cursor: pointer;
    }

    .seg-btn.active {
      background: #27272a;
      color: #f4f4f5;
    }

    .preset-row {
      display: flex;
      align-items: center;
      gap: 5px;
      flex-wrap: wrap;
    }

    .chip {
      background: #18181b;
      color: #d4d4d8;
      border: 1px solid #27272a;
      border-radius: 6px;
      height: 26px;
      padding: 0 9px;
      font-size: 0.74rem;
      font-weight: 600;
      font-family: ui-monospace, monospace;
      cursor: pointer;
    }

    .chip:hover {
      background: #27272a;
    }

    .chip.active {
      background: #f4f4f5;
      border-color: #f4f4f5;
      color: #09090b;
    }

    .custom-input {
      width: 72px;
      height: 26px;
      background: #0d0d0f;
      color: #f4f4f5;
      border: 1px solid #27272a;
      border-radius: 6px;
      padding: 0 7px;
      font-size: 0.74rem;
      font-family: ui-monospace, monospace;
    }

    .quest-list {
      display: flex;
      flex-direction: column;
    }

    .quest-item {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 9px 0;
      border-bottom: 1px solid #1f1f23;
    }

    .quest-item:last-child {
      border-bottom: none;
      padding-bottom: 2px;
    }

    .quest-item:first-child {
      padding-top: 2px;
    }

    .quest-icon {
      width: 16px;
      height: 16px;
      color: #71717a;
      flex-shrink: 0;
    }

    .quest-item.done .quest-icon {
      color: #4ade80;
    }

    .quest-mid {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 5px;
    }

    .quest-top {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 8px;
    }

    .quest-title {
      font-size: 0.82rem;
      font-weight: 500;
      color: #e4e4e7;
    }

    .quest-item.done .quest-title {
      color: #a1a1aa;
    }

    .quest-track {
      width: 100%;
      height: 4px;
      background: #27272a;
      border-radius: 999px;
      overflow: hidden;
    }

    .quest-fill {
      height: 100%;
      background: #4ade80;
      border-radius: 999px;
      transition: width 0.25s ease;
    }

    .quest-right {
      min-width: 36px;
      display: flex;
      justify-content: flex-end;
      flex-shrink: 0;
    }

    .quest-xp {
      font-size: 0.72rem;
      font-weight: 600;
      font-family: ui-monospace, monospace;
      color: #a1a1aa;
    }

    .zen-note {
      font-size: 0.82rem;
      color: #a1a1aa;
      line-height: 1.45;
    }
  `,
})
export class GamificationModalComponent {
  readonly gamification = inject(GamificationService);

  readonly project = input<TapestryProject | null>(null);
  readonly closed = output<void>();

  readonly editingGoal = signal(false);
  readonly ringCirc = 2 * Math.PI * 16;

  readonly level = this.gamification.levelInfo;
  readonly mult = computed(() => this.gamification.getCurrentMultipliers(this.project()));
  readonly goal = computed(() => this.gamification.getDailyGoalProgress(this.project()));
  readonly quests = computed(() => this.gamification.getDailyQuests(this.project()));
  readonly goalPresets = computed(() =>
    this.gamification.config().dailyGoalType === 'rows' ? [0, 1, 2, 4] : [0, 100, 250, 500],
  );

  readonly ringOffset = computed(() => this.ringCirc * (1 - this.goal().pct / 100));

  onGoalTypeChange(type: DailyGoalType): void {
    this.gamification.setDailyGoal(type, 0);
  }

  onGoalTargetChange(val: number | null): void {
    this.gamification.setDailyGoal(this.gamification.config().dailyGoalType, Number(val) || 0);
  }
}
