import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { DayGroupSummary, StitchSession } from '../../models/session.model';
import { TapestryProject } from '../../models/tapestry.model';
import { SessionStoreService, toLocalDateString } from '../../services/session-store.service';
import {
  formatDateLabel,
  formatDuration,
  formatTimerClock,
  SessionSummaryService,
} from '../../services/session-summary.service';
import { ModalShellComponent } from '../shared/modal-shell.component';
import { ActivityHeatmapComponent } from './activity-heatmap.component';

@Component({
  selector: 'app-session-history-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ModalShellComponent, ActivityHeatmapComponent],
  template: `
    <app-modal-shell
      title="Sessions & Daily Log"
      [subtitle]="project().name"
      maxWidth="540px"
      [zIndex]="55"
      (closed)="closed.emit()"
    >
      @if (isActiveForThisProject()) {
        <div class="active-banner">
          <div class="active-info">
            <span class="pulse-dot" [class.paused]="!sessionStore.isActiveRunning()"></span>
            <div>
              <div class="active-title">
                {{ sessionStore.isActiveRunning() ? 'Session in progress' : 'Session paused' }}
              </div>
              <div class="active-meta">
                {{ formatClock(sessionStore.activeElapsedMs()) }} ·
                +{{ sessionStore.activeStitchCount().toLocaleString() }} stitches
              </div>
            </div>
          </div>
          <div class="active-actions">
            @if (sessionStore.isActiveRunning()) {
              <button type="button" class="pill-btn" (click)="sessionStore.pauseSession()">
                Pause
              </button>
            } @else {
              <button type="button" class="pill-btn" (click)="sessionStore.resumeSession()">
                Resume
              </button>
            }
            <button type="button" class="pill-btn primary" (click)="endSessionClicked.emit()">
              End &amp; Summary
            </button>
          </div>
        </div>
      } @else {
        <div class="quick-bar">
          <button type="button" class="pill-btn primary" (click)="startSessionClicked.emit()">
            <svg class="mini-icon" viewBox="0 0 14 14" fill="currentColor">
              <path d="M3.5 2.5l8 4.5-8 4.5V2.5z" />
            </svg>
            Start Session
          </button>
          <button type="button" class="pill-btn" (click)="batchLogClicked.emit()">
            <svg class="mini-icon" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.6">
              <path d="M7 2.5v9M2.5 7h9" stroke-linecap="round" />
            </svg>
            Log Range
          </button>
          @if (todayGroup(); as today) {
            <button type="button" class="pill-btn" (click)="daySelected.emit(today)">
              Today (+{{ today.totalStitches.toLocaleString() }})
            </button>
          }
        </div>
      }

      <div class="kpi-row">
        <div class="kpi">
          <span class="kpi-label">STREAK</span>
          <span class="kpi-val">{{ currentStreak() }}d</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">LOGGED</span>
          <span class="kpi-val">{{ totalLoggedStitches().toLocaleString() }}</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">TIMED</span>
          <span class="kpi-val">{{ totalTimedMs() > 0 ? formatDur(totalTimedMs()) : '—' }}</span>
        </div>
        <div class="kpi">
          <span class="kpi-label">AVG PACE</span>
          <span class="kpi-val">{{ avgPace() ? avgPace() + '/hr' : '—' }}</span>
        </div>
      </div>

      <app-activity-heatmap
        [dayGroups]="dayGroups()"
        (daySelected)="daySelected.emit($event)"
      />

      <div class="timeline-section">
        <span class="section-label">Day-by-Day History</span>

        @if (dayGroups().length === 0) {
          <div class="empty-history">
            No sessions recorded yet. Stitch a section or start a timed session to track your
            progress here.
          </div>
        } @else {
          <div class="day-list">
            @for (day of dayGroups(); track day.date) {
              <div class="day-card">
                <div class="day-head">
                  <div class="day-title-wrap">
                    <span class="day-date">{{ formatDate(day.date) }}</span>
                    <span class="day-stats">
                      +{{ day.totalStitches.toLocaleString() }} st
                      @if (day.totalDurationMs >= 1000) {
                        · {{ formatDur(day.totalDurationMs) }}
                      }
                    </span>
                  </div>
                  <button type="button" class="summary-link" (click)="daySelected.emit(day)">
                    Summary →
                  </button>
                </div>

                @if (getTimedSessions(day).length > 0) {
                  <div class="session-sublist">
                    @for (s of getTimedSessions(day); track s.id) {
                      <div class="session-row">
                        <button
                          type="button"
                          class="session-row-btn"
                          (click)="sessionSelected.emit(s)"
                        >
                          <span class="session-time">{{ formatTime(s.startedAt) }}</span>
                          <span class="session-pill">+{{ s.stitchCount.toLocaleString() }} st</span>
                          <span class="session-dur">{{ formatDur(s.durationMs) }}</span>
                        </button>
                        @if (s.endedAt) {
                          <button
                            type="button"
                            class="del-btn"
                            title="Delete session"
                            aria-label="Delete session"
                            (click)="sessionStore.deleteSession(s.id)"
                          >
                            ×
                          </button>
                        }
                      </div>
                    }
                  </div>
                }
              </div>
            }
          </div>
        }
      </div>
    </app-modal-shell>
  `,
  styles: `
    .active-banner {
      background: rgba(74, 222, 128, 0.08);
      border: 1px solid rgba(74, 222, 128, 0.3);
      border-radius: 10px;
      padding: 11px 12px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }

    .active-info {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .pulse-dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: #4ade80;
      box-shadow: 0 0 0 3px rgba(74, 222, 128, 0.25);
      flex-shrink: 0;
    }

    .pulse-dot.paused {
      background: #f59e0b;
      box-shadow: 0 0 0 3px rgba(245, 158, 11, 0.25);
    }

    .active-title {
      font-size: 0.82rem;
      font-weight: 600;
      color: #f4f4f5;
    }

    .active-meta {
      font-size: 0.76rem;
      color: #86efac;
      font-family: ui-monospace, monospace;
    }

    .active-actions,
    .quick-bar {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }

    .pill-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: #18181b;
      border: 1px solid #27272a;
      color: #f4f4f5;
      border-radius: 8px;
      padding: 7px 12px;
      font-size: 0.78rem;
      font-weight: 600;
      cursor: pointer;
    }

    .pill-btn:hover {
      background: #27272a;
    }

    .pill-btn.primary {
      background: #f4f4f5;
      border-color: #f4f4f5;
      color: #09090b;
    }

    .pill-btn.primary:hover {
      background: #e4e4e7;
    }

    .mini-icon {
      width: 12px;
      height: 12px;
      display: block;
    }

    .kpi-row {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 8px;
    }

    .kpi {
      background: #18181b;
      border: 1px solid #27272a;
      border-radius: 9px;
      padding: 8px 10px;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .kpi-label {
      font-size: 0.64rem;
      font-weight: 600;
      color: #71717a;
      font-family: ui-monospace, monospace;
    }

    .kpi-val {
      font-size: 0.95rem;
      font-weight: 700;
      color: #f4f4f5;
    }

    .section-label {
      font-size: 0.72rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #71717a;
      font-family: ui-monospace, monospace;
    }

    .timeline-section {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .empty-history {
      background: #0d0d0f;
      border: 1px dashed #27272a;
      border-radius: 10px;
      padding: 20px;
      text-align: center;
      font-size: 0.82rem;
      color: #a1a1aa;
    }

    .day-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .day-card {
      background: #18181b;
      border: 1px solid #27272a;
      border-radius: 10px;
      overflow: hidden;
    }

    .day-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 10px 12px;
    }

    .day-title-wrap {
      display: flex;
      align-items: baseline;
      gap: 8px;
      flex-wrap: wrap;
    }

    .day-date {
      font-size: 0.86rem;
      font-weight: 600;
      color: #f4f4f5;
    }

    .day-stats {
      font-size: 0.76rem;
      color: #4ade80;
      font-family: ui-monospace, monospace;
    }

    .summary-link {
      background: transparent;
      border: 1px solid #3f3f46;
      color: #e4e4e7;
      border-radius: 6px;
      padding: 4px 9px;
      font-size: 0.74rem;
      font-weight: 600;
      cursor: pointer;
    }

    .summary-link:hover {
      background: #27272a;
    }

    .session-sublist {
      border-top: 1px solid #27272a;
      background: #121215;
      display: flex;
      flex-direction: column;
    }

    .session-row {
      display: flex;
      align-items: center;
      border-bottom: 1px solid #1f1f23;
    }

    .session-row:last-child {
      border-bottom: none;
    }

    .session-row-btn {
      flex: 1;
      display: flex;
      align-items: center;
      gap: 10px;
      background: transparent;
      border: none;
      color: #d4d4d8;
      padding: 8px 12px;
      font-size: 0.78rem;
      cursor: pointer;
      text-align: left;
    }

    .session-row-btn:hover {
      background: #1c1c21;
    }

    .session-time {
      color: #a1a1aa;
      font-family: ui-monospace, monospace;
      min-width: 66px;
    }

    .session-pill {
      font-weight: 600;
      color: #f4f4f5;
      font-family: ui-monospace, monospace;
    }

    .session-dur {
      color: #71717a;
      font-family: ui-monospace, monospace;
      margin-left: auto;
    }

    .del-btn {
      background: transparent;
      border: none;
      color: #71717a;
      font-size: 1rem;
      padding: 6px 10px;
      cursor: pointer;
    }

    .del-btn:hover {
      color: #f87171;
    }

    @media (max-width: 500px) {
      .kpi-row {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
  `,
})
export class SessionHistoryModalComponent {
  readonly sessionStore = inject(SessionStoreService);
  private readonly summarySvc = inject(SessionSummaryService);

  readonly project = input.required<TapestryProject>();
  readonly closed = output<void>();
  readonly startSessionClicked = output<void>();
  readonly endSessionClicked = output<void>();
  readonly batchLogClicked = output<void>();
  readonly daySelected = output<DayGroupSummary>();
  readonly sessionSelected = output<StitchSession>();

  readonly isActiveForThisProject = computed(() => {
    const active = this.sessionStore.activeSession();
    return !!active && active.projectId === this.project().id;
  });

  readonly dayGroups = computed(() => this.sessionStore.getDayGroups(this.project().id));

  readonly todayGroup = computed(() => {
    const today = toLocalDateString();
    return this.dayGroups().find((g) => g.date === today) ?? null;
  });

  readonly currentStreak = computed(() => this.summarySvc.computeCurrentStreak(this.dayGroups()));

  readonly totalLoggedStitches = computed(() =>
    this.dayGroups().reduce((sum, g) => sum + g.totalStitches, 0),
  );

  readonly totalTimedMs = computed(() =>
    this.dayGroups().reduce((sum, g) => sum + g.totalDurationMs, 0),
  );

  readonly avgPace = computed(() =>
    this.summarySvc.computeAveragePace(this.sessionStore.getProjectSessions(this.project().id)),
  );

  getTimedSessions(day: DayGroupSummary): StitchSession[] {
    return day.sessions.filter((s) => s.kind === 'timed');
  }

  formatDate(dateStr: string): string {
    return formatDateLabel(dateStr);
  }

  formatDur(ms: number): string {
    return formatDuration(ms);
  }

  formatClock(ms: number): string {
    return formatTimerClock(ms);
  }

  formatTime(iso: string): string {
    return new Date(iso).toLocaleTimeString(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    });
  }
}
