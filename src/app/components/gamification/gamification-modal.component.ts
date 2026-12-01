import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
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
      title="Progress & Quests"
      [subtitle]="gamification.config().enabled ? 'Gamification active' : 'Zen mode (gamification off)'"
      maxWidth="440px"
      [zIndex]="60"
      (closed)="closed.emit()"
    >
      <div class="toggles-row">
        <label class="toggle-item">
          <span>Gamification</span>
          <input
            type="checkbox"
            [checked]="gamification.config().enabled"
            (change)="onToggleEnabled($event)"
          />
        </label>

        @if (gamification.config().enabled) {
          <label class="toggle-item">
            <span>Sound chimes</span>
            <input
              type="checkbox"
              [checked]="gamification.config().soundEnabled"
              (change)="onToggleSound($event)"
            />
          </label>
        }
      </div>

      @if (gamification.config().enabled) {
        <div class="section-box">
          <div class="level-head">
            <span class="level-title">Lv. {{ level().level }} · {{ level().title }}</span>
            <span class="mono-dim">
              {{ level().currentLevelXp.toLocaleString() }} /
              {{ level().nextLevelXp.toLocaleString() }} XP
            </span>
          </div>
          <div class="bar-track">
            <div class="bar-fill" [style.width.%]="level().progressPct"></div>
          </div>
          <div class="mult-strip">
            <span class="mult-chip" [class.active]="mult().streakMult > 1">
              Streak {{ mult().streakMult.toFixed(1) }}×
            </span>
            <span class="mult-chip" [class.active]="mult().comboMult > 1">
              Row Combo {{ mult().comboMult.toFixed(2).replace(/\.00$/, '') }}×
            </span>
            <span class="mult-chip" [class.boss]="mult().isBossRow">
              {{ mult().isBossRow ? 'Boss Row 1.5×' : 'Normal Row 1×' }}
            </span>
            <span class="mult-total">= {{ mult().totalMult }}×</span>
          </div>
        </div>

        <div class="section-box goal-box">
          <div class="goal-left">
            <svg class="goal-ring" viewBox="0 0 48 48">
              <circle class="ring-bg" cx="24" cy="24" r="19" />
              <circle
                class="ring-fg"
                cx="24"
                cy="24"
                r="19"
                [attr.stroke-dasharray]="ringCirc"
                [attr.stroke-dashoffset]="ringOffset()"
              />
            </svg>
            <div class="goal-text">
              <div class="goal-title">
                Daily Goal
                @if (goal().completed) {
                  <span class="done-tag">Done</span>
                }
              </div>
              <div class="goal-sub">
                {{ goal().current.toLocaleString() }} / {{ goal().target.toLocaleString() }}
                {{ goal().unit }}
              </div>
            </div>
          </div>

          <div class="goal-controls">
            <select
              class="mini-select"
              [ngModel]="gamification.config().dailyGoalType"
              (ngModelChange)="onGoalTypeChange($event)"
              aria-label="Daily goal unit"
            >
              <option value="stitches">Stitches</option>
              <option value="rows">Rows</option>
            </select>
            <input
              type="number"
              class="mini-input"
              min="0"
              max="10000"
              [ngModel]="gamification.config().dailyGoalTarget"
              (ngModelChange)="onGoalTargetChange($event)"
              placeholder="Auto"
              title="0 = auto-scaled to pattern width"
              aria-label="Daily goal target (0 for auto)"
            />
          </div>
        </div>

        <div class="quests-section">
          <div class="section-label">Daily Quests</div>
          <div class="quest-list">
            @for (q of quests(); track q.id) {
              <div class="quest-row" [class.done]="q.completed">
                <div class="quest-top">
                  <span class="quest-title">{{ q.title }}</span>
                  <span class="quest-reward">
                    {{ q.completed ? '✓' : '+' + q.rewardXp + ' XP' }}
                  </span>
                </div>
                <div class="quest-bottom">
                  <div class="bar-track thin">
                    <div
                      class="bar-fill"
                      [style.width.%]="q.target > 0 ? (q.current / q.target) * 100 : 0"
                    ></div>
                  </div>
                  <span class="mono-dim">{{ q.current }}/{{ q.target }}</span>
                </div>
              </div>
            }
          </div>
        </div>
      } @else {
        <div class="zen-note">
          XP popups, multipliers, Boss Row tags, and daily quests are hidden. Turn Gamification
          back on anytime—your total XP is preserved.
        </div>
      }
    </app-modal-shell>
  `,
  styles: `
    .toggles-row {
      display: flex;
      align-items: center;
      gap: 14px;
      flex-wrap: wrap;
    }

    .toggle-item {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 0.82rem;
      color: #e4e4e7;
      cursor: pointer;
      background: #18181b;
      border: 1px solid #27272a;
      border-radius: 8px;
      padding: 6px 10px;
    }

    .toggle-item input {
      accent-color: #4ade80;
      cursor: pointer;
    }

    .section-box {
      background: #18181b;
      border: 1px solid #27272a;
      border-radius: 10px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .level-head {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 8px;
    }

    .level-title {
      font-size: 0.9rem;
      font-weight: 600;
      color: #f4f4f5;
    }

    .mono-dim {
      font-size: 0.72rem;
      color: #a1a1aa;
      font-family: ui-monospace, monospace;
    }

    .bar-track {
      height: 7px;
      background: #27272a;
      border-radius: 999px;
      overflow: hidden;
      flex: 1;
    }

    .bar-track.thin {
      height: 5px;
    }

    .bar-fill {
      height: 100%;
      background: #4ade80;
      border-radius: 999px;
      transition: width 0.25s ease;
    }

    .mult-strip {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      margin-top: 2px;
    }

    .mult-chip {
      font-size: 0.7rem;
      font-family: ui-monospace, monospace;
      padding: 2px 7px;
      border-radius: 6px;
      background: #0d0d0f;
      border: 1px solid #27272a;
      color: #a1a1aa;
    }

    .mult-chip.active {
      border-color: rgba(74, 222, 128, 0.4);
      color: #86efac;
    }

    .mult-chip.boss {
      border-color: rgba(250, 204, 21, 0.45);
      color: #fde047;
    }

    .mult-total {
      margin-left: auto;
      font-size: 0.78rem;
      font-weight: 700;
      font-family: ui-monospace, monospace;
      color: #f4f4f5;
    }

    .goal-box {
      flex-direction: row;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }

    .goal-left {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .goal-ring {
      width: 44px;
      height: 44px;
      transform: rotate(-90deg);
      flex-shrink: 0;
    }

    .ring-bg {
      fill: none;
      stroke: #27272a;
      stroke-width: 4.5;
    }

    .ring-fg {
      fill: none;
      stroke: #4ade80;
      stroke-width: 4.5;
      stroke-linecap: round;
      transition: stroke-dashoffset 0.3s ease;
    }

    .goal-title {
      font-size: 0.84rem;
      font-weight: 600;
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .done-tag {
      font-size: 0.66rem;
      font-family: ui-monospace, monospace;
      color: #4ade80;
      border: 1px solid rgba(74, 222, 128, 0.35);
      padding: 1px 5px;
      border-radius: 4px;
    }

    .goal-sub {
      font-size: 0.76rem;
      color: #a1a1aa;
      font-family: ui-monospace, monospace;
    }

    .goal-controls {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .mini-select,
    .mini-input {
      background: #0d0d0f;
      color: #f4f4f5;
      border: 1px solid #27272a;
      border-radius: 6px;
      padding: 5px 7px;
      font-size: 0.76rem;
    }

    .mini-input {
      width: 68px;
      font-family: ui-monospace, monospace;
    }

    .quests-section {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .section-label {
      font-size: 0.7rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #71717a;
      font-family: ui-monospace, monospace;
    }

    .quest-list {
      display: flex;
      flex-direction: column;
      gap: 7px;
    }

    .quest-row {
      background: #18181b;
      border: 1px solid #27272a;
      border-radius: 9px;
      padding: 9px 11px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .quest-row.done {
      border-color: rgba(74, 222, 128, 0.3);
    }

    .quest-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }

    .quest-title {
      font-size: 0.8rem;
      color: #e4e4e7;
    }

    .quest-row.done .quest-title {
      color: #a1a1aa;
      text-decoration: line-through;
    }

    .quest-reward {
      font-size: 0.72rem;
      font-weight: 600;
      font-family: ui-monospace, monospace;
      color: #4ade80;
    }

    .quest-bottom {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .zen-note {
      font-size: 0.82rem;
      color: #a1a1aa;
      line-height: 1.45;
      background: #18181b;
      border: 1px solid #27272a;
      border-radius: 9px;
      padding: 12px;
    }
  `,
})
export class GamificationModalComponent {
  readonly gamification = inject(GamificationService);

  readonly project = input<TapestryProject | null>(null);
  readonly closed = output<void>();

  readonly ringCirc = 2 * Math.PI * 19;

  readonly level = this.gamification.levelInfo;
  readonly mult = computed(() => this.gamification.getCurrentMultipliers(this.project()));
  readonly goal = computed(() => this.gamification.getDailyGoalProgress(this.project()));
  readonly quests = computed(() => this.gamification.getDailyQuests(this.project()));

  readonly ringOffset = computed(() => this.ringCirc * (1 - this.goal().pct / 100));

  onToggleEnabled(event: Event): void {
    const input = event.target as HTMLInputElement | null;
    if (input) this.gamification.setEnabled(input.checked);
  }

  onToggleSound(event: Event): void {
    const input = event.target as HTMLInputElement | null;
    if (input) this.gamification.setSoundEnabled(input.checked);
  }

  onGoalTypeChange(type: DailyGoalType): void {
    this.gamification.setDailyGoal(type, this.gamification.config().dailyGoalTarget);
  }

  onGoalTargetChange(val: number): void {
    this.gamification.setDailyGoal(this.gamification.config().dailyGoalType, Number(val) || 0);
  }
}
