import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { AmigurumiStudioComponent } from './components/amigurumi-studio/amigurumi-studio.component';
import { AuthSyncModalComponent } from './components/auth-sync/auth-sync-modal.component';
import { ColorLegendModalComponent } from './components/color-legend/color-legend-modal.component';
import { GamificationModalComponent } from './components/gamification/gamification-modal.component';
import { ImportModalComponent } from './components/import-modal/import-modal.component';
import { SectionQueueComponent } from './components/section-queue/section-queue.component';
import {
  BatchSessionModalComponent,
  BatchSessionSubmit,
} from './components/session-history/batch-session-modal.component';
import { SessionHistoryModalComponent } from './components/session-history/session-history-modal.component';
import { SessionSummaryModalComponent } from './components/session-summary/session-summary-modal.component';
import { TapestryCanvasComponent } from './components/tapestry-canvas/tapestry-canvas.component';
import { TopbarComponent } from './components/topbar/topbar.component';
import { GamificationToast } from './models/gamification.model';
import { DayGroupSummary, SessionSummaryData, StitchSession } from './models/session.model';
import { GamificationService } from './services/gamification.service';
import { PdfParserService } from './services/pdf-parser.service';
import { ProjectStoreService } from './services/project-store.service';
import { SessionStoreService } from './services/session-store.service';
import { SessionSummaryService } from './services/session-summary.service';
import { SupabaseService } from './services/supabase.service';
import { VoiceControlService } from './services/voice-control.service';

@Component({
  selector: 'app-root',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(window:keydown)': 'onKeyDown($event)',
  },
  imports: [
    TopbarComponent,
    AmigurumiStudioComponent,
    TapestryCanvasComponent,
    SectionQueueComponent,
    ColorLegendModalComponent,
    ImportModalComponent,
    AuthSyncModalComponent,
    SessionHistoryModalComponent,
    SessionSummaryModalComponent,
    BatchSessionModalComponent,
    GamificationModalComponent,
  ],
  template: `
    <div class="app-shell">
      <app-topbar
        [appMode]="appMode()"
        (appModeChanged)="appMode.set($event)"
        (importClicked)="onTopbarImport()"
        (legendClicked)="showLegend.set(true)"
        (authClicked)="showAuth.set(true)"
        (sessionsClicked)="showSessions.set(true)"
        (gamificationClicked)="showGamification.set(true)"
        (startSessionClicked)="startActiveSession()"
        (endSessionClicked)="endActiveSession()"
      />

      @if (supabase.sessionExpired(); as exp) {
        <div class="session-banner" role="alert">
          <span>Session expired ({{ exp.email }}) — your progress is still saved locally.</span>
          <button type="button" class="banner-btn" (click)="showAuth.set(true)">
            Sign in to sync
          </button>
        </div>
      }

      <main class="workspace">
        @if (appMode() === 'amigurumi') {
          @defer {
            <app-amigurumi-studio [openImportSeq]="amigurumiImportSeq()" />
          } @placeholder {
            <div class="empty-state">
              <div class="empty-card">
                <h1>Loading Amigurumi 3D Simulator...</h1>
                <p>Preparing Three.js renderer and stitch physics engine.</p>
              </div>
            </div>
          }
        } @else if (store.activeProject(); as project) {
          <div class="split-layout">
            <section class="canvas-pane">
              <app-tapestry-canvas
                #canvasComp
                [project]="project"
                [sections]="store.upcomingSections()"
                [rowGlowEvent]="rowGlowEvent()"
                (jumpRequested)="store.jumpToCount($event)"
                (rangeLogRequested)="openBatchModal($event)"
              />
            </section>

            <aside class="queue-pane">
              <app-section-queue
                [project]="project"
                [sections]="store.upcomingSections()"
                [canUndo]="store.undoStack().length > 0"
                [cmPerStitch]="store.cmPerStitch()"
                [rowCelebration]="store.rowCelebrationEnabled()"
                [startupMode]="startupMode()"
                (completeClicked)="store.completeCurrentSection()"
                (advanceStitchesClicked)="store.advanceStitches($event)"
                (advanceToCountClicked)="store.advanceToCount($event)"
                (undoClicked)="store.undo()"
                (jumpToCountClicked)="store.jumpToCount($event)"
                (cmPerStitchChanged)="store.setCmPerStitch($event)"
                (rowCelebrationChanged)="store.setRowCelebrationEnabled($event)"
                (startupModeChanged)="setStartupMode($event)"
                (stripSegmentClicked)="canvasComp.focusOnCell($event.row, $event.col)"
                (settingsChanged)="store.updateProjectSettings($event)"
              />
            </aside>
          </div>
        } @else {
          <div class="empty-state">
            <div class="empty-card">
              <svg class="empty-icon" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.5">
                <rect x="4" y="4" width="24" height="24" rx="3" />
                <path d="M12 4v24M20 4v24M4 12h24M4 20h24" />
              </svg>
              <h1>Import a Pixel Stitch pattern</h1>
              <p>
                Upload your Pixel Stitch PDF to extract the grid, colors, and symbols. Track your
                next stitch sections while watching progress on the full tapestry.
              </p>
              <div class="empty-actions">
                <button type="button" class="hero-btn primary" (click)="showImport.set(true)">
                  Import Pixel Stitch PDF
                </button>
                <button type="button" class="hero-btn" (click)="loadSample()">
                  Load Sample Pattern
                </button>
              </div>
            </div>
          </div>
        }
      </main>
    </div>

    @if (rowToast(); as toast) {
      <div class="row-toast" role="status" aria-live="polite">
        <svg class="toast-check" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="10" cy="10" r="8" />
          <path d="M6.5 10.3l2.3 2.3 4.7-5" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <span class="toast-row">R{{ toast.completedRow }}</span>
        @if (toast.nextRow && toast.nextDir) {
          <span class="toast-sep">·</span>
          <span class="toast-next">
            R{{ toast.nextRow }}
            <svg class="toast-dir" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.8">
              @if (toast.nextDir === 'rtl') {
                <path d="M11 7H3M6 4L3 7l3 3" stroke-linecap="round" stroke-linejoin="round" />
              } @else {
                <path d="M3 7h8M8 4l3 3-3 3" stroke-linecap="round" stroke-linejoin="round" />
              }
            </svg>
          </span>
        }
      </div>
    }

    @if (gameToast(); as gt) {
      <div class="row-toast game-toast" role="status" aria-live="polite">
        <span class="toast-row">{{ gt.title }}</span>
        <span class="toast-sep">·</span>
        <span class="game-toast-detail">{{ gt.detail }}</span>
      </div>
    }

    @if (voiceToast(); as vt) {
      <div class="row-toast voice-toast" role="status" aria-live="polite">
        <span class="toast-row">🎙 "{{ vt.phrase }}"</span>
        <span class="toast-sep">·</span>
        <span class="game-toast-detail">{{ vt.label }}</span>
      </div>
    }

    @if (voice.error(); as verr) {
      <div class="row-toast voice-toast" role="alert">
        <span class="toast-row">{{ verr }}</span>
      </div>
    }

    @if (showImport()) {
      <app-import-modal
        (closed)="showImport.set(false)"
        (imported)="store.addProject($event)"
      />
    }

    @if (showLegend() && store.activeProject(); as project) {
      <app-color-legend-modal
        [project]="project"
        (closed)="showLegend.set(false)"
        (colorRenamed)="store.renameColor($event.colorId, $event.name)"
        (colorHexChanged)="store.updateColorHex($event.colorId, $event.hex)"
        (colorReset)="store.resetColorHex($event)"
        (allColorsReset)="store.resetAllColors()"
        (colorMerged)="store.mergeColors($event.sourceId, $event.targetId)"
      />
    }

    @if (showAuth()) {
      <app-auth-sync-modal (closed)="showAuth.set(false)" />
    }

    @if (showSessions() && store.activeProject(); as project) {
      <app-session-history-modal
        [project]="project"
        (closed)="showSessions.set(false)"
        (startSessionClicked)="startActiveSession()"
        (endSessionClicked)="endActiveSession()"
        (batchLogClicked)="openBatchModal(null)"
        (daySelected)="openDaySummary($event)"
        (sessionSelected)="openSessionSummary($event)"
      />
    }

    @if (showBatchModal() && store.activeProject(); as project) {
      <app-batch-session-modal
        [project]="project"
        [presetRange]="batchPresetRange()"
        (closed)="showBatchModal.set(false)"
        (submitted)="onBatchSubmitted($event)"
      />
    }

    @if (activeSummary(); as summary) {
      @if (store.activeProject(); as project) {
        <app-session-summary-modal
          [project]="project"
          [summary]="summary"
          (closed)="activeSummary.set(null)"
        />
      }
    }

    @if (showGamification()) {
      <app-gamification-modal
        [project]="store.activeProject()"
        (closed)="showGamification.set(false)"
      />
    }
  `,
  styles: `
    .app-shell {
      display: flex;
      flex-direction: column;
      height: 100vh;
      height: 100dvh;
      overflow: hidden;
      background: #141210;
    }

    .session-banner {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      padding: 6px 12px;
      background: rgba(201, 138, 91, 0.14);
      border-bottom: 1px solid rgba(201, 138, 91, 0.36);
      color: #f2ede7;
      font-size: 0.76rem;
      flex-shrink: 0;
      flex-wrap: wrap;
    }

    .banner-btn {
      background: #c98a5b;
      color: #141210;
      border: none;
      border-radius: 6px;
      padding: 3px 9px;
      font-size: 0.72rem;
      font-weight: 700;
      cursor: pointer;
    }

    .banner-btn:hover {
      background: #d9a679;
    }

    .workspace {
      flex: 1;
      min-height: 0;
      min-width: 0;
      width: 100%;
      padding: 12px;
      overflow: hidden;
    }

    .split-layout {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 390px;
      gap: 12px;
      height: 100%;
      width: 100%;
      min-width: 0;
    }

    .canvas-pane,
    .queue-pane {
      min-height: 0;
      min-width: 0;
      height: 100%;
      overflow: hidden;
    }

    .empty-state {
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
    }

    .empty-card {
      max-width: 460px;
      background: #1c1917;
      border: 1px solid #2e2925;
      border-radius: 12px;
      padding: 32px;
      text-align: center;
    }

    .empty-icon {
      width: 34px;
      height: 34px;
      color: #a89f94;
      margin-bottom: 12px;
    }

    .empty-card h1 {
      margin: 0 0 8px;
      font-size: 1.2rem;
      font-weight: 600;
      color: #f2ede7;
    }

    .empty-card p {
      margin: 0 0 20px;
      color: #a89f94;
      font-size: 0.9rem;
      line-height: 1.5;
    }

    .empty-actions {
      display: flex;
      gap: 8px;
      justify-content: center;
      flex-wrap: wrap;
    }

    .hero-btn {
      background: #24201d;
      color: #f2ede7;
      border: 1px solid #2e2925;
      border-radius: 8px;
      padding: 9px 16px;
      font-size: 0.88rem;
      font-weight: 500;
      cursor: pointer;
    }

    .hero-btn:hover {
      background: #2e2925;
    }

    .hero-btn.primary {
      background: #f2ede7;
      border-color: #f2ede7;
      color: #100e0d;
    }

    .hero-btn.primary:hover {
      background: #e7e1da;
    }

    .row-toast {
      position: fixed;
      top: 56px;
      left: 50%;
      transform: translateX(-50%);
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 8px 14px;
      background: rgba(28, 25, 23, 0.94);
      backdrop-filter: blur(10px);
      border: 1px solid #443c35;
      border-radius: 999px;
      color: #f2ede7;
      font-size: 0.84rem;
      font-weight: 600;
      font-family: ui-monospace, monospace;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
      pointer-events: none;
      z-index: 60;
      animation: toastPop 0.28s cubic-bezier(0.22, 1, 0.36, 1);
    }

    .game-toast {
      top: 98px;
      border-color: rgba(201, 138, 91, 0.35);
    }

    .game-toast-detail {
      color: #c98a5b;
    }

    .toast-check {
      width: 18px;
      height: 18px;
      color: #c98a5b;
      flex-shrink: 0;
    }

    .toast-sep {
      color: #5c534a;
    }

    .toast-next {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      color: #a89f94;
    }

    .toast-dir {
      width: 13px;
      height: 13px;
      display: block;
    }

    @keyframes toastPop {
      0% {
        opacity: 0;
        transform: translate(-50%, -8px) scale(0.94);
      }
      100% {
        opacity: 1;
        transform: translate(-50%, 0) scale(1);
      }
    }

    @media (max-width: 960px) and (orientation: portrait), (max-width: 600px) {
      .workspace {
        padding: 6px;
      }

      .split-layout {
        grid-template-columns: minmax(0, 1fr);
        grid-template-rows: 30dvh 1fr;
        gap: 6px;
        height: 100%;
      }
    }

    @media (max-height: 520px) and (orientation: landscape) {
      .workspace {
        padding: 6px;
      }

      .split-layout {
        grid-template-columns: 1fr 310px;
        grid-template-rows: 1fr;
        gap: 8px;
        height: 100%;
      }
    }
  `,
})
export class App {
  readonly store = inject(ProjectStoreService);
  readonly sessionStore = inject(SessionStoreService);
  readonly gamification = inject(GamificationService);
  readonly supabase = inject(SupabaseService);
  readonly voice = inject(VoiceControlService);
  private readonly summarySvc = inject(SessionSummaryService);
  private readonly parser = inject(PdfParserService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly tapestryCanvas = viewChild(TapestryCanvasComponent);

  readonly startupMode = signal<'tapestry' | 'last' | 'amigurumi'>(this.loadStartupMode());
  readonly appMode = signal<'tapestry' | 'amigurumi'>(this.resolveInitialAppMode());
  readonly amigurumiImportSeq = signal(0);
  readonly showImport = signal(false);
  readonly showLegend = signal(false);
  readonly showAuth = signal(false);
  readonly showSessions = signal(false);
  readonly showBatchModal = signal(false);
  readonly batchPresetRange = signal<{ startIndex: number; endIndex: number } | null>(null);
  readonly showGamification = signal(false);
  readonly activeSummary = signal<SessionSummaryData | null>(null);
  readonly gameToast = signal<GamificationToast | null>(null);
  readonly voiceToast = signal<{ phrase: string; label: string } | null>(null);
  readonly rowGlowEvent = signal<{ visualRow: number; seq: number } | null>(null);
  readonly rowToast = signal<{
    completedRow: number;
    nextRow: number | null;
    nextDir: 'rtl' | 'ltr' | null;
  } | null>(null);

  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private gameToastTimer: ReturnType<typeof setTimeout> | null = null;
  private voiceToastTimer: ReturnType<typeof setTimeout> | null = null;
  private lastVoiceSeq = 0;

  constructor() {
    this.destroyRef.onDestroy(() => {
      if (this.toastTimer) clearTimeout(this.toastTimer);
      if (this.gameToastTimer) clearTimeout(this.gameToastTimer);
      if (this.voiceToastTimer) clearTimeout(this.voiceToastTimer);
    });

    effect(() => {
      const mode = this.appMode();
      try {
        localStorage.setItem('tapestry_last_app_mode', mode);
      } catch {
        // Ignore storage quota errors
      }
    });

    effect(() => {
      const ev = this.store.rowCompletedEvent();
      if (!ev) return;
      this.rowGlowEvent.set({ visualRow: ev.completedVisualRow, seq: ev.seq });
      this.rowToast.set({
        completedRow: ev.completedRow,
        nextRow: ev.nextRow,
        nextDir: ev.nextDir,
      });
      if (this.toastTimer) clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(() => this.rowToast.set(null), 2600);
    });

    effect(() => {
      const gt = this.gamification.lastToast();
      if (!gt || !this.gamification.config().enabled) return;
      this.gameToast.set(gt);
      if (this.gameToastTimer) clearTimeout(this.gameToastTimer);
      this.gameToastTimer = setTimeout(() => this.gameToast.set(null), 2800);
    });

    effect(() => {
      const cmd = this.voice.lastCommand();
      if (!cmd || cmd.seq === this.lastVoiceSeq) return;
      this.lastVoiceSeq = cmd.seq;

      this.voiceToast.set({ phrase: cmd.phrase, label: cmd.label });
      if (this.voiceToastTimer) clearTimeout(this.voiceToastTimer);
      this.voiceToastTimer = setTimeout(() => this.voiceToast.set(null), 1800);

      if (this.appMode() === 'tapestry' && this.store.activeProject()) {
        const proj = this.store.activeProject()!;
        const isRowStrip = proj.trackingMode === 'row-strip';
        if (cmd.type === 'next_stitch') {
          if (cmd.count === 1 && !isRowStrip && cmd.phrase === 'next') {
            this.store.completeCurrentSection();
          } else {
            this.store.advanceStitches(cmd.count);
          }
        } else if (cmd.type === 'next_section') {
          this.store.completeCurrentSection();
        } else if (cmd.type === 'next_round') {
          const explicitRowOrRound = /\b(?:row|rows|round|rounds)\b/i.test(cmd.phrase);
          if (isRowStrip || explicitRowOrRound) {
            this.store.completeCurrentRow();
          } else {
            this.store.completeCurrentSection();
          }
        } else if (cmd.type === 'undo') {
          this.store.undo();
        } else if (cmd.type === 'camera' && cmd.cameraAction) {
          const canvas = this.tapestryCanvas();
          if (canvas) {
            if (cmd.cameraAction === 'zoom_in') {
              canvas.zoomBy(1.35);
            } else if (cmd.cameraAction === 'zoom_out') {
              canvas.zoomBy(0.74);
            } else if (cmd.cameraAction === 'focus') {
              canvas.centerOnActive();
            } else if (cmd.cameraAction === 'reset') {
              canvas.fitToView();
            } else if (cmd.cameraAction === 'row_focus') {
              canvas.toggleRowFocus();
            }
          }
        }
      }
    });
  }

  setStartupMode(pref: 'tapestry' | 'last' | 'amigurumi'): void {
    this.startupMode.set(pref);
    try {
      localStorage.setItem('tapestry_startup_mode', pref);
    } catch {
      // Ignore storage quota errors
    }
  }

  private loadStartupMode(): 'tapestry' | 'last' | 'amigurumi' {
    try {
      const raw = localStorage.getItem('tapestry_startup_mode');
      if (raw === 'tapestry' || raw === 'last' || raw === 'amigurumi') return raw;
    } catch {
      // Ignore storage errors
    }
    return 'tapestry';
  }

  private resolveInitialAppMode(): 'tapestry' | 'amigurumi' {
    const pref = this.loadStartupMode();
    if (pref === 'amigurumi') return 'amigurumi';
    if (pref === 'last') {
      try {
        return localStorage.getItem('tapestry_last_app_mode') === 'amigurumi'
          ? 'amigurumi'
          : 'tapestry';
      } catch {
        return 'tapestry';
      }
    }
    return 'tapestry';
  }

  onTopbarImport(): void {
    if (this.appMode() === 'amigurumi') {
      this.amigurumiImportSeq.update((n) => n + 1);
    } else {
      this.showImport.set(true);
    }
  }

  loadSample(): void {
    this.store.addProject(this.parser.createSampleProject());
  }

  startActiveSession(): void {
    const project = this.store.activeProject();
    if (!project) return;
    this.gamification.resetSessionMomentum();
    this.sessionStore.startSession(project.id, project.completedCount);
  }

  endActiveSession(): void {
    const project = this.store.activeProject();
    const ended = this.sessionStore.endSession();
    this.gamification.resetSessionMomentum();
    if (!project || !ended) return;
    this.openSessionSummary(ended);
  }

  openSessionSummary(session: StitchSession): void {
    const project = this.store.activeProject();
    if (!project) return;
    const all = this.sessionStore.getProjectSessions(project.id);
    const days = this.sessionStore.getDayGroups(project.id);
    const lvl = this.gamification.levelInfo();
    this.activeSummary.set(
      this.summarySvc.buildForSession(project, session, all, days, {
        enabled: this.gamification.config().enabled,
        levelLabel: `Lv. ${lvl.level}`,
      }),
    );
  }

  openDaySummary(day: DayGroupSummary): void {
    const project = this.store.activeProject();
    if (!project) return;
    const all = this.sessionStore.getProjectSessions(project.id);
    const days = this.sessionStore.getDayGroups(project.id);
    const lvl = this.gamification.levelInfo();
    this.activeSummary.set(
      this.summarySvc.buildForDay(project, day, all, days, {
        enabled: this.gamification.config().enabled,
        levelLabel: `Lv. ${lvl.level}`,
      }),
    );
  }

  openBatchModal(preset: { startIndex: number; endIndex: number } | null): void {
    this.batchPresetRange.set(preset);
    this.showBatchModal.set(true);
  }

  onBatchSubmitted(ev: BatchSessionSubmit): void {
    const project = this.store.activeProject();
    this.showBatchModal.set(false);
    if (!project) return;

    const created = this.sessionStore.logBatchSession({
      projectId: project.id,
      startIndex: ev.startIndex,
      endIndex: ev.endIndex,
      date: ev.date,
      durationMs: ev.durationMs,
    });
    this.store.advanceProgressIfAhead(ev.endIndex);
    if (created) {
      this.openSessionSummary(created);
    }
  }

  onKeyDown(event: KeyboardEvent): void {
    if (
      this.showImport() ||
      this.showLegend() ||
      this.showAuth() ||
      this.showSessions() ||
      this.showBatchModal() ||
      this.showGamification() ||
      this.activeSummary() !== null
    ) {
      return;
    }
    if (this.appMode() !== 'tapestry') return;
    if (!this.store.activeProject()) return;

    const target = event.target as HTMLElement | null;
    const tag = target?.tagName?.toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

    if (event.code === 'Space' || event.code === 'Enter') {
      event.preventDefault();
      if (this.store.activeProject()?.trackingMode === 'row-strip') {
        this.store.advanceStitches(1);
      } else {
        this.store.completeCurrentSection();
      }
    } else if (event.key === 'z' || event.key === 'Z') {
      event.preventDefault();
      this.store.undo();
    }
  }
}
