import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { XpAwardResult } from '../../models/gamification.model';
import { StitchSection, TapestryProject } from '../../models/tapestry.model';
import { GamificationService } from '../../services/gamification.service';
import { SectionEngineService } from '../../services/section-engine.service';

@Component({
  selector: 'app-active-section-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (active(); as sec) {
      @let color = getColor(sec.colorIndex);
      <div class="active-card">
        @if (gamification.config().enabled) {
          @for (pop of xpPops(); track pop.seq) {
            <div class="xp-pop" [class.major]="pop.completedRow || pop.confettiChain >= 2" aria-hidden="true">
              +{{ pop.totalXp }} XP
              @if (pop.tag) {
                <span class="xp-pop-tag">{{ pop.tag }}</span>
              }
            </div>
          }
        }

        <div class="active-top">
          <span class="coords">
            R{{ sec.displayRow }} · {{ sec.startCol }}–{{ sec.endCol }}
            @if (isAlpha()) {
              <span class="alpha-dir">{{ sec.rowDirection === 'ltr' ? 'FWD' : 'BWD' }}</span>
            }
            <svg class="dir-icon" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.6">
              @if (sec.rowDirection === 'rtl') {
                <path d="M11 7H3M6 4L3 7l3 3" stroke-linecap="round" stroke-linejoin="round" />
              } @else {
                <path d="M3 7h8M8 4l3 3-3 3" stroke-linecap="round" stroke-linejoin="round" />
              }
            </svg>
            @if (isAlpha()) {
              <span class="strings-pill">{{ project().width }} str</span>
            }
            @if (gamification.config().enabled && currentRowIsBoss()) {
              <span class="game-tag boss" title="Dense row (1.5× XP)">DENSE 1.5×</span>
            }
            @if (gamification.config().enabled && gamification.confettiChain() >= 2) {
              <span class="game-tag chain" title="Consecutive short color switches">
                ×{{ gamification.confettiChain() }}
              </span>
            }
          </span>

          @if (nextAppearance(); as next) {
            <span class="carry-badge" [title]="'Returns in ' + next.gapStitches + ' stitches in this row'">
              <svg class="mini-icon" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5">
                <path d="M2.5 9.5a4.5 4.5 0 0 1 8.5-2" stroke-linecap="round" />
                <path d="M9.5 5.5l1.8 2-2.3.8" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
              {{ next.gapStitches }}
            </span>
          } @else {
            <span class="carry-badge drop" title="Last of this color in this row — safe to cut/drop">
              <svg class="mini-icon" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5">
                <circle cx="4" cy="4.2" r="1.5" />
                <circle cx="4" cy="9.8" r="1.5" />
                <path d="M5.2 5.2L11.5 10M5.2 8.8L11.5 4" stroke-linecap="round" />
              </svg>
            </span>
          }
        </div>

        <div class="active-main">
          <div
            class="big-swatch"
            [style.background]="color.hex"
            [style.color]="isLightHex(color.hex) ? '#24201d' : '#ffffff'"
          >
            {{ color.symbol }}
          </div>

          <div class="active-details">
            <div class="stitch-count">
              {{ sec.count }}
              @if (cmPerStitch() > 0) {
                <span class="len-badge">~{{ formatYarnLen(sec.count) }}</span>
              }
            </div>
            <div class="color-name">{{ color.name }}</div>
          </div>

          @if (nextSections().length > 0) {
            <div class="next-two" aria-label="Next two sections">
              @for (next of nextSections(); track next.startIndex) {
                @let nc = getColor(next.colorIndex);
                <div
                  class="next-pill"
                  [title]="next.count + ' × ' + nc.name + ' (R' + next.displayRow + ' · ' + next.startCol + '–' + next.endCol + ')'"
                >
                  <span
                    class="next-dot"
                    [style.background]="nc.hex"
                    [style.color]="isLightHex(nc.hex) ? '#24201d' : '#ffffff'"
                  >
                    {{ nc.symbol }}
                  </span>
                  <span class="next-cnt">{{ next.count }}</span>
                  @if (next.displayRow !== sec.displayRow) {
                    <svg class="turn-icon" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" aria-label="Next row">
                      <path d="M9 3.5v3a2 2 0 0 1-2 2H3.5M5.5 6.5L3.5 8.5l2 2" stroke-linecap="round" stroke-linejoin="round" />
                    </svg>
                  }
                </div>
              }
            </div>
          }
        </div>

        @if (sec.count > 1) {
          <div class="step-buttons">
            @for (step of [1, 5, 10]; track step) {
              @if (step < sec.count) {
                <button
                  type="button"
                  class="step-btn"
                  [title]="'Advance ' + step + ' stitches'"
                  (click)="advanceStitchesClicked.emit(step)"
                >
                  +{{ step }}
                </button>
              }
            }
          </div>
        }

        @if (!isAlpha() && underneathRuns().length > 0) {
          <div
            class="under-wrap"
            [title]="sec.rowDirection === 'ltr' ? 'Previous row below (flipped for →)' : 'Previous row below'"
          >
            <div
              class="under-current-bar"
              [style.background]="color.hex"
            ></div>
            <div class="under-prev-bar" [class.flipped]="sec.rowDirection === 'ltr'">
              @for (u of underneathRuns(); track $index) {
                <div
                  class="under-seg"
                  [style.flex-grow]="u.count"
                  [style.background]="u.color.hex"
                  [style.color]="isLightHex(u.color.hex) ? '#24201d' : '#ffffff'"
                  [title]="'Below: ' + u.count + ' × ' + u.color.name"
                >
                  <span>{{ u.count }}</span>
                </div>
              }
            </div>
          </div>
        }

        <div class="active-actions">
          <button
            type="button"
            class="complete-btn"
            (click)="completeClicked.emit()"
            title="Complete section (Space)"
            aria-label="Complete section"
          >
            <svg class="action-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
              <path d="M5 13l4.5 4.5L19 7" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
          <button
            type="button"
            class="undo-btn"
            [disabled]="!canUndo()"
            (click)="undoClicked.emit()"
            title="Undo (Z)"
            aria-label="Undo"
          >
            <svg class="action-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9">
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
            <svg class="action-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9">
              <path d="M7 9h7.5a4.5 4.5 0 1 1 0 9H10" stroke-linecap="round" />
              <path d="M10 6L6.5 9 10 12" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
        }
      </div>
    }
  `,
  styles: `
    .active-card {
      position: relative;
      background: #1c1917;
      border: 1px solid #443c35;
      border-radius: 12px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      flex-shrink: 0;
    }

    .active-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
    }

    .coords {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 0.76rem;
      font-family: ui-monospace, monospace;
      color: #a89f94;
      flex-wrap: wrap;
    }

    .dir-icon,
    .mini-icon {
      width: 13px;
      height: 13px;
      display: block;
    }

    .carry-badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 0.72rem;
      font-family: ui-monospace, monospace;
      color: #a89f94;
      background: #24201d;
      border: 1px solid #2e2925;
      border-radius: 6px;
      padding: 2px 6px;
    }

    .carry-badge.drop {
      color: #c96b6b;
      border-color: rgba(201, 107, 107, 0.35);
    }

    .active-main {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .big-swatch {
      width: 48px;
      height: 48px;
      border-radius: 10px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 1.25rem;
      font-weight: 700;
      border: 1px solid rgba(255, 255, 255, 0.14);
      flex-shrink: 0;
    }

    .active-details {
      flex: 1;
      min-width: 0;
    }

    .stitch-count {
      font-size: 1.55rem;
      font-weight: 700;
      line-height: 1.1;
      color: #f2ede7;
      display: flex;
      align-items: baseline;
      gap: 6px;
    }

    .len-badge {
      font-size: 0.74rem;
      font-weight: 500;
      color: #a89f94;
      font-family: ui-monospace, monospace;
    }

    .color-name {
      font-size: 0.84rem;
      color: #a89f94;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      margin-top: 2px;
    }

    .next-two {
      display: flex;
      flex-direction: column;
      gap: 4px;
      flex-shrink: 0;
    }

    .next-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      background: #24201d;
      border: 1px solid #2e2925;
      border-radius: 7px;
      padding: 3px 7px 3px 4px;
      min-width: 54px;
    }

    .next-dot {
      width: 20px;
      height: 20px;
      border-radius: 5px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 0.7rem;
      font-weight: 700;
      border: 1px solid rgba(255, 255, 255, 0.14);
      flex-shrink: 0;
    }

    .next-cnt {
      font-size: 0.78rem;
      font-weight: 700;
      font-family: ui-monospace, monospace;
      color: #e7e1da;
    }

    .turn-icon {
      width: 11px;
      height: 11px;
      color: #787067;
      flex-shrink: 0;
    }

    .step-buttons {
      display: flex;
      flex-direction: row;
      gap: 5px;
    }

    .step-btn {
      flex: 1;
      background: #24201d;
      color: #e7e1da;
      border: 1px solid #2e2925;
      border-radius: 6px;
      padding: 4px 8px;
      font-size: 0.72rem;
      font-weight: 600;
      font-family: ui-monospace, monospace;
      cursor: pointer;
    }

    .step-btn:hover {
      background: #2e2925;
    }

    .under-wrap {
      display: flex;
      flex-direction: column;
      gap: 2px;
      border: 1px solid #2e2925;
      border-radius: 6px;
      overflow: hidden;
      background: #141210;
    }

    .under-current-bar {
      height: 5px;
      width: 100%;
    }

    .under-prev-bar {
      display: flex;
      height: 18px;
      width: 100%;
    }

    .under-prev-bar.flipped {
      flex-direction: row-reverse;
    }

    .under-seg {
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 0.68rem;
      font-weight: 700;
      font-family: ui-monospace, monospace;
      overflow: hidden;
      min-width: 12px;
    }

    .active-actions {
      display: flex;
      gap: 8px;
    }

    .complete-btn {
      flex: 1;
      height: 44px;
      background: #f2ede7;
      color: #100e0d;
      border: none;
      border-radius: 9px;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }

    .complete-btn:hover {
      background: #e7e1da;
    }

    .undo-btn {
      width: 48px;
      height: 44px;
      background: #24201d;
      color: #e7e1da;
      border: 1px solid #2e2925;
      border-radius: 9px;
      display: flex;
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

    .action-icon {
      width: 20px;
      height: 20px;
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

    .game-tag {
      font-size: 0.64rem;
      font-weight: 700;
      font-family: ui-monospace, monospace;
      padding: 1px 5px;
      border-radius: 4px;
    }

    .alpha-dir {
      color: #d9a679;
      font-weight: 700;
    }

    .strings-pill {
      font-size: 0.64rem;
      color: #a89f94;
      background: #24201d;
      border: 1px solid #2e2925;
      border-radius: 4px;
      padding: 1px 5px;
    }

    .game-tag.boss {
      background: rgba(212, 180, 131, 0.14);
      border: 1px solid rgba(212, 180, 131, 0.4);
      color: #d4b483;
    }

    .game-tag.chain {
      background: rgba(201, 138, 91, 0.14);
      border: 1px solid rgba(201, 138, 91, 0.4);
      color: #d9a679;
    }

    .xp-pop {
      position: absolute;
      top: 10px;
      right: 12px;
      pointer-events: none;
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-family: ui-monospace, monospace;
      font-size: 0.78rem;
      font-weight: 700;
      color: #c98a5b;
      z-index: 10;
      animation: xpFloat 0.9s cubic-bezier(0.22, 1, 0.36, 1) forwards;
    }

    .xp-pop.major {
      color: #d4b483;
      font-size: 0.84rem;
    }

    .xp-pop-tag {
      font-size: 0.64rem;
      padding: 1px 5px;
      border-radius: 4px;
      background: #24201d;
      border: 1px solid #443c35;
      color: #f2ede7;
    }

    @keyframes xpFloat {
      0% {
        opacity: 0;
        transform: translateY(6px);
      }
      18% {
        opacity: 1;
        transform: translateY(0);
      }
      100% {
        opacity: 0;
        transform: translateY(-22px);
      }
    }

    @media (max-height: 520px) and (orientation: landscape) {
      .active-card {
        padding: 8px 10px;
        gap: 6px;
      }

      .big-swatch {
        width: 38px;
        height: 38px;
        font-size: 1rem;
      }

      .stitch-count {
        font-size: 1.25rem;
      }

      .complete-btn,
      .undo-btn {
        height: 34px;
      }
    }
  `,
})
export class ActiveSectionCardComponent {
  private readonly engine = inject(SectionEngineService);
  private readonly destroyRef = inject(DestroyRef);
  readonly gamification = inject(GamificationService);

  readonly project = input.required<TapestryProject>();
  readonly active = input<StitchSection | null>(null);
  readonly nextSections = input<StitchSection[]>([]);
  readonly canUndo = input(false);
  readonly cmPerStitch = input(0);

  readonly completeClicked = output<void>();
  readonly advanceStitchesClicked = output<number>();
  readonly undoClicked = output<void>();

  readonly xpPops = signal<XpAwardResult[]>([]);
  readonly isAlpha = computed(() => this.project().craftMode === 'alpha');

  readonly nextAppearance = computed(() => {
    const sec = this.active();
    if (!sec) return null;
    return this.engine.getNextAppearanceInRow(this.project(), sec);
  });

  readonly underneathRuns = computed(() => {
    const sec = this.active();
    if (!sec) return [];
    return this.engine.getUnderneathRuns(this.project(), sec);
  });

  readonly currentRowIsBoss = computed(() => {
    const sec = this.active();
    if (!sec) return false;
    return this.gamification.getRowDifficulty(this.project(), sec.displayRow - 1).isBossRow;
  });

  private readonly pendingTimers = new Set<ReturnType<typeof setTimeout>>();

  constructor() {
    this.destroyRef.onDestroy(() => {
      for (const t of this.pendingTimers) clearTimeout(t);
      this.pendingTimers.clear();
    });

    effect(() => {
      const ev = this.gamification.lastXpEvent();
      if (!ev || !this.gamification.config().enabled) return;
      this.xpPops.update((list) => [...list.slice(-3), ev]);
      const timer = setTimeout(() => {
        this.pendingTimers.delete(timer);
        this.xpPops.update((list) => list.filter((item) => item.seq !== ev.seq));
      }, 950);
      this.pendingTimers.add(timer);
    });
  }

  getColor(index: number) {
    return (
      this.project().colors[index] ?? {
        id: 'unknown',
        symbol: '?',
        hex: '#a89f94',
        name: 'Unknown',
      }
    );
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
