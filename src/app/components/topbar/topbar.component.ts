import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { GamificationService } from '../../services/gamification.service';
import { ProjectStoreService } from '../../services/project-store.service';
import { SessionStoreService } from '../../services/session-store.service';
import { formatTimerClock } from '../../services/session-summary.service';
import { SupabaseService } from '../../services/supabase.service';
import { VoiceControlService } from '../../services/voice-control.service';
import { ProjectSwitcherComponent } from './project-switcher.component';

@Component({
  selector: 'app-topbar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ProjectSwitcherComponent],
  template: `
    <header class="topbar">
      <div class="brand">
        <svg class="brand-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-label="Tapestry Tracker">
          <rect x="2.5" y="2.5" width="15" height="15" rx="2" />
          <path d="M7.5 2.5v15M12.5 2.5v15M2.5 7.5h15M2.5 12.5h15" />
        </svg>
        @if (appMode() === 'tapestry' && store.projects().length > 0) {
          <app-project-switcher (importClicked)="importClicked.emit()" />
        } @else {
          <span class="brand-name">{{ appMode() === 'amigurumi' ? 'Amigurumi 3D' : 'Tapestry Tracker' }}</span>
        }
      </div>

      <div class="mode-switch" role="tablist" aria-label="Workspace mode">
        <button
          type="button"
          class="mode-btn"
          [class.active]="appMode() === 'tapestry'"
          (click)="appModeChanged.emit('tapestry')"
        >
          Tapestry
        </button>
        <button
          type="button"
          class="mode-btn"
          [class.active]="appMode() === 'amigurumi'"
          (click)="appModeChanged.emit('amigurumi')"
        >
          Amigurumi 3D
        </button>
      </div>

      <div class="topbar-actions">
        <button
          type="button"
          class="icon-btn voice-btn"
          [class.listening]="voice.listening()"
          [disabled]="!voice.isSupported"
          (click)="voice.toggle()"
          [title]="
            !voice.isSupported
              ? 'Voice commands require Chrome or Edge'
              : voice.listening()
                ? 'Listening — say next, next 3, next round, undo, or stop listening'
                : 'Enable hands-free voice commands (next, next round, undo)'
          "
          aria-label="Toggle voice commands"
        >
          @if (voice.listening()) {
            <span class="voice-dot"></span>
          } @else {
            <svg class="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
              <rect x="5.5" y="2" width="5" height="8" rx="2.5" />
              <path d="M3.5 7.5a4.5 4.5 0 0 0 9 0M8 12v2.2M6 14.2h4" stroke-linecap="round" />
            </svg>
          }
          <span class="voice-label">{{ voice.listening() ? 'Listening' : 'Voice' }}</span>
        </button>

        @if (store.activeProject()) {
          @if (gamification.config().enabled) {
            <button
              type="button"
              class="icon-btn xp-btn"
              (click)="gamificationClicked.emit()"
              [title]="'Lv. ' + gamification.levelInfo().level + ' · Goal ' + dailyGoalProgress().pct + '%'"
              aria-label="Progress and Quests"
            >
              <svg class="mini-ring" viewBox="0 0 20 20">
                <circle class="mini-ring-bg" cx="10" cy="10" r="7.5" />
                <circle
                  class="mini-ring-fg"
                  cx="10"
                  cy="10"
                  r="7.5"
                  [attr.stroke-dasharray]="miniRingCirc"
                  [attr.stroke-dashoffset]="miniRingOffset()"
                />
              </svg>
              <span class="xp-lvl">Lv.{{ gamification.levelInfo().level }}</span>
              @if (currentMult().totalMult > 1) {
                <span class="xp-mult">{{ currentMult().totalMult }}×</span>
              }
            </button>
          } @else {
            <button
              type="button"
              class="icon-btn muted-btn"
              (click)="gamificationClicked.emit()"
              title="Gamification (Off)"
              aria-label="Gamification settings"
            >
              <svg class="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
                <path d="M8 2.2l1.7 3.5 3.8.5-2.8 2.7.7 3.8L8 10.9 4.6 12.7l.7-3.8L2.5 6.2l3.8-.5L8 2.2z" stroke-linejoin="round" />
              </svg>
            </button>
          }

          @if (isActiveSessionForProject()) {
            <div class="session-pill" [class.paused]="!sessionStore.isActiveRunning()">
              <button
                type="button"
                class="session-pill-btn"
                [title]="sessionStore.isActiveRunning() ? 'Pause session' : 'Resume session'"
                [attr.aria-label]="sessionStore.isActiveRunning() ? 'Pause session' : 'Resume session'"
                (click)="sessionStore.isActiveRunning() ? sessionStore.pauseSession() : sessionStore.resumeSession()"
              >
                <span class="session-dot" [class.paused]="!sessionStore.isActiveRunning()"></span>
                <span class="session-clock">{{ formatClock(sessionStore.activeElapsedMs()) }}</span>
                <span class="session-st">+{{ sessionStore.activeStitchCount() }}</span>
              </button>
              <button
                type="button"
                class="session-end-btn"
                title="End session & view summary"
                aria-label="End session"
                (click)="endSessionClicked.emit()"
              >
                <svg class="stop-icon" viewBox="0 0 12 12" fill="currentColor">
                  <rect x="2.5" y="2.5" width="7" height="7" rx="1.2" />
                </svg>
              </button>
            </div>
          } @else {
            <button
              type="button"
              class="icon-btn"
              title="Start timed session"
              aria-label="Start timed session"
              (click)="startSessionClicked.emit()"
            >
              <svg class="icon" viewBox="0 0 16 16" fill="currentColor">
                <path d="M5 3.5l8 4.5-8 4.5V3.5z" />
              </svg>
            </button>
          }

          <button
            type="button"
            class="icon-btn"
            title="Sessions & Daily Log"
            aria-label="Sessions and Daily Log"
            (click)="sessionsClicked.emit()"
          >
            <svg class="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
              <rect x="2.2" y="3" width="11.6" height="10.8" rx="2" />
              <path d="M5 1.8v2.4M11 1.8v2.4M2.2 6.5h11.6" stroke-linecap="round" />
              <path d="M5.5 9.8h2.2M5.5 11.8h5" stroke-linecap="round" />
            </svg>
          </button>
        }

        <button type="button" class="icon-btn primary" (click)="importClicked.emit()" title="New Pattern (PNG or PDF)" aria-label="New Pattern">
          <svg class="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7">
            <path d="M8 3v10M3 8h10" stroke-linecap="round" />
          </svg>
        </button>

        @if (store.activeProject(); as proj) {
          <button type="button" class="icon-btn" (click)="legendClicked.emit()" title="Yarn Colors" aria-label="Yarn Colors">
            <svg class="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
              <circle cx="5.5" cy="6" r="1.4" />
              <circle cx="10.5" cy="6" r="1.4" />
              <circle cx="8" cy="10.5" r="1.4" />
              <rect x="2" y="2" width="12" height="12" rx="2.5" />
            </svg>
            <span class="count-badge">{{ proj.colors.length }}</span>
          </button>
        }

        <button
          type="button"
          class="icon-btn"
          (click)="authClicked.emit()"
          [title]="supabase.user() ? 'Synced as ' + supabase.user()!.email : 'Local Only (Sign in to sync)'"
          aria-label="Sync Settings"
        >
          <svg class="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
            <path d="M4.5 11.5h7.2a2.3 2.3 0 0 0 .3-4.58A3.5 3.5 0 0 0 5.3 5.7 2.8 2.8 0 0 0 4.5 11.5Z" stroke-linejoin="round" />
          </svg>
          <span
            class="sync-dot"
            [class.synced]="store.syncStatus() === 'synced'"
            [class.syncing]="store.syncStatus() === 'syncing'"
            [class.error]="store.syncStatus() === 'error'"
          ></span>
        </button>
      </div>
    </header>
  `,
  styles: `
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 6px 12px;
      height: 46px;
      background: #1c1917;
      border-bottom: 1px solid #2e2925;
      flex-shrink: 0;
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      flex: 1;
      font-weight: 600;
      font-size: 0.92rem;
      letter-spacing: -0.01em;
      color: #f2ede7;
    }

    .brand-icon {
      width: 18px;
      height: 18px;
      color: #f2ede7;
      flex-shrink: 0;
    }

    .icon {
      width: 15px;
      height: 15px;
      flex-shrink: 0;
      display: block;
    }

    .topbar-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }

    .icon-btn {
      position: relative;
      background: #24201d;
      color: #e7e1da;
      border: 1px solid #2e2925;
      border-radius: 7px;
      height: 32px;
      min-width: 32px;
      padding: 0 8px;
      font-size: 0.76rem;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
    }

    .icon-btn:hover {
      background: #2e2925;
    }

    .icon-btn.primary {
      background: #f2ede7;
      border-color: #f2ede7;
      color: #100e0d;
    }

    .icon-btn.primary:hover {
      background: #e7e1da;
    }

    .count-badge {
      font-size: 0.72rem;
      color: #a89f94;
    }

    .sync-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #a89f94;
    }

    .sync-dot.synced {
      background: #8fa889;
    }

    .sync-dot.syncing {
      background: #d97706;
    }

    .sync-dot.error {
      background: #dc2626;
    }

    .session-pill {
      display: inline-flex;
      align-items: center;
      height: 32px;
      background: rgba(201, 138, 91, 0.1);
      border: 1px solid rgba(201, 138, 91, 0.35);
      border-radius: 7px;
      overflow: hidden;
    }

    .session-pill.paused {
      background: rgba(199, 154, 82, 0.1);
      border-color: rgba(199, 154, 82, 0.35);
    }

    .session-pill-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      height: 100%;
      padding: 0 8px;
      background: transparent;
      border: none;
      color: #f2ede7;
      font-size: 0.74rem;
      font-weight: 600;
      font-family: ui-monospace, monospace;
      cursor: pointer;
    }

    .session-pill-btn:hover {
      background: rgba(255, 255, 255, 0.06);
    }

    .session-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #c98a5b;
      flex-shrink: 0;
    }

    .session-dot.paused {
      background: #c79a52;
    }

    .session-clock {
      color: #e7e1da;
    }

    .session-st {
      color: #d9a679;
    }

    .session-pill.paused .session-st {
      color: #d9b97e;
    }

    .session-end-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      height: 100%;
      width: 28px;
      background: rgba(255, 255, 255, 0.04);
      border: none;
      border-left: 1px solid rgba(255, 255, 255, 0.1);
      color: #c96b6b;
      cursor: pointer;
    }

    .session-end-btn:hover {
      background: rgba(201, 107, 107, 0.18);
    }

    .stop-icon {
      width: 11px;
      height: 11px;
      display: block;
    }

    .xp-btn {
      gap: 5px;
      padding: 0 8px;
      font-family: ui-monospace, monospace;
    }

    .mini-ring {
      width: 16px;
      height: 16px;
      transform: rotate(-90deg);
      flex-shrink: 0;
    }

    .mini-ring-bg {
      fill: none;
      stroke: #2e2925;
      stroke-width: 2.4;
    }

    .mini-ring-fg {
      fill: none;
      stroke: #c98a5b;
      stroke-width: 2.4;
      stroke-linecap: round;
      transition: stroke-dashoffset 0.25s ease;
    }

    .xp-lvl {
      font-size: 0.72rem;
      color: #f2ede7;
    }

    .xp-mult {
      font-size: 0.7rem;
      color: #c98a5b;
    }

    .muted-btn {
      color: #787067;
    }

    @media (max-width: 960px) and (orientation: portrait), (max-width: 600px) {
      .topbar {
        padding: 4px 8px;
        gap: 6px;
      }

      .topbar-actions {
        gap: 4px;
      }

      .project-select {
        flex: 1;
        min-width: 68px;
        max-width: none;
        padding: 4px 6px;
        font-size: 0.76rem;
        text-overflow: ellipsis;
      }

      .icon-btn {
        height: 30px;
        min-width: 28px;
        padding: 0 6px;
      }

      .session-pill {
        height: 30px;
      }

      .session-clock,
      .xp-mult,
      .count-badge {
        display: none;
      }
    }

    .topbar {
      position: relative;
    }

    .mode-switch {
      display: inline-flex;
      background: #141210;
      border: 1px solid #2e2925;
      border-radius: 8px;
      padding: 2px;
      gap: 2px;
    }

    .mode-btn {
      background: transparent;
      border: none;
      color: #a89f94;
      font-size: 0.76rem;
      font-weight: 500;
      padding: 4px 10px;
      border-radius: 6px;
      cursor: pointer;
      white-space: nowrap;
    }

    .mode-btn:hover {
      color: #f2ede7;
    }

    .mode-btn.active {
      background: rgba(201, 138, 91, 0.18);
      color: #f2ede7;
    }

    .voice-btn {
      gap: 6px;
      padding: 0 10px;
    }

    .voice-btn.listening {
      background: rgba(201, 138, 91, 0.2);
      border-color: rgba(201, 138, 91, 0.65);
      color: #f2ede7;
    }

    .voice-btn:disabled {
      opacity: 0.4;
      cursor: not-allowed;
    }

    .voice-label {
      font-size: 0.74rem;
      font-weight: 600;
    }

    .voice-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #e6a15c;
      box-shadow: 0 0 8px #e6a15c;
      animation: voicePulse 1.2s ease-in-out infinite;
    }

    @keyframes voicePulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.45; transform: scale(0.8); }
    }

    @media (max-height: 520px) and (orientation: landscape) {
      .topbar {
        height: 38px;
        padding: 4px 10px;
      }

      .icon-btn {
        height: 28px;
        min-width: 28px;
        padding: 0 6px;
      }

      .session-pill {
        height: 28px;
      }
    }
  `,
})
export class TopbarComponent {
  readonly store = inject(ProjectStoreService);
  readonly sessionStore = inject(SessionStoreService);
  readonly gamification = inject(GamificationService);
  readonly supabase = inject(SupabaseService);
  readonly voice = inject(VoiceControlService);

  readonly appMode = input<'tapestry' | 'amigurumi'>('tapestry');
  readonly appModeChanged = output<'tapestry' | 'amigurumi'>();

  readonly importClicked = output<void>();
  readonly legendClicked = output<void>();
  readonly authClicked = output<void>();
  readonly sessionsClicked = output<void>();
  readonly gamificationClicked = output<void>();
  readonly startSessionClicked = output<void>();
  readonly endSessionClicked = output<void>();

  readonly miniRingCirc = 2 * Math.PI * 7.5;

  readonly isActiveSessionForProject = computed(() => {
    const proj = this.store.activeProject();
    const active = this.sessionStore.activeSession();
    return !!proj && !!active && active.projectId === proj.id;
  });

  readonly dailyGoalProgress = computed(() =>
    this.gamification.getDailyGoalProgress(this.store.activeProject()),
  );

  readonly miniRingOffset = computed(
    () => this.miniRingCirc * (1 - this.dailyGoalProgress().pct / 100),
  );

  readonly currentMult = computed(() =>
    this.gamification.getCurrentMultipliers(this.store.activeProject()),
  );

  formatClock(ms: number): string {
    return formatTimerClock(ms);
  }
}
