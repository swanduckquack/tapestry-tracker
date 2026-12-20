import { computed, DestroyRef, effect, inject, Injectable, signal } from '@angular/core';
import {
  CraftLevelInfo,
  DailyGamificationStats,
  DailyGoalType,
  DailyQuest,
  GamificationConfig,
  GamificationToast,
  RowDifficultyInfo,
  XpAwardResult,
} from '../models/gamification.model';
import { TapestryProject } from '../models/tapestry.model';
import { SectionEngineService } from './section-engine.service';
import { SessionStoreService, toLocalDateString } from './session-store.service';
import { SessionSummaryService } from './session-summary.service';
import { SoundFeedbackService } from './sound-feedback.service';
import { SupabaseService } from './supabase.service';

const LEGACY_GAMIFICATION_STORAGE_KEY = 'tapestry_gamification_v1';
const GAMIFICATION_STORAGE_PREFIX = 'tapestry_gamification_v1_';
const CLOUD_METADATA_KEY = 'tapestry_gamification';

interface PersistedGamificationState {
  config: GamificationConfig;
  totalXp: number;
  daily: DailyGamificationStats;
  updatedAt?: string;
}

const RANK_TITLES: Array<{ minLevel: number; title: string }> = [
  { minLevel: 1, title: 'Threadling' },
  { minLevel: 3, title: 'Stitcher' },
  { minLevel: 6, title: 'Weaver' },
  { minLevel: 10, title: 'Patternist' },
  { minLevel: 15, title: 'Colorist' },
  { minLevel: 22, title: 'Loomhand' },
  { minLevel: 30, title: 'Artisan' },
  { minLevel: 42, title: 'Master' },
  { minLevel: 60, title: 'Grandmaster' },
];

export function computeLevelInfo(totalXp: number): CraftLevelInfo {
  const safeXp = Math.max(0, Math.floor(totalXp));
  // Smooth quadratic curve: Lv 1 = 0, Lv 2 = 250, Lv 3 = 1000, Lv 4 = 2250...
  const level = Math.floor(Math.sqrt(safeXp / 250)) + 1;
  const levelStartXp = (level - 1) * (level - 1) * 250;
  const nextLevelTotalXp = level * level * 250;
  const span = Math.max(1, nextLevelTotalXp - levelStartXp);
  const currentLevelXp = safeXp - levelStartXp;
  const progressPct = Math.min(100, Math.max(0, (currentLevelXp / span) * 100));

  let title = RANK_TITLES[0].title;
  for (const r of RANK_TITLES) {
    if (level >= r.minLevel) title = r.title;
  }

  return {
    level,
    title,
    totalXp: safeXp,
    currentLevelXp,
    nextLevelXp: span,
    progressPct,
  };
}

/** Inverse-length bonus for a color run following a color switch. */
export function getShortRunBonus(runLength: number): number {
  if (runLength <= 1) return 35;
  if (runLength === 2) return 25;
  if (runLength === 3) return 18;
  if (runLength <= 5) return 10;
  return 5;
}

@Injectable({ providedIn: 'root' })
export class GamificationService {
  private readonly engine = inject(SectionEngineService);
  private readonly sessionStore = inject(SessionStoreService);
  private readonly summarySvc = inject(SessionSummaryService);
  private readonly feedback = inject(SoundFeedbackService);
  private readonly supabase = inject(SupabaseService);
  private readonly destroyRef = inject(DestroyRef);

  readonly config = signal<GamificationConfig>({
    enabled: true,
    soundEnabled: false,
    dailyGoalType: 'stitches',
    dailyGoalTarget: 0,
  });
  readonly totalXp = signal<number>(0);
  readonly dailyStats = signal<DailyGamificationStats>(this.emptyDaily());

  /** Live sitting momentum */
  readonly sessionRowCombo = signal<number>(0);
  readonly confettiChain = signal<number>(0);
  readonly lastXpEvent = signal<XpAwardResult | null>(null);
  readonly lastToast = signal<GamificationToast | null>(null);

  readonly levelInfo = computed(() => computeLevelInfo(this.totalXp()));

  private eventSeq = 0;
  private toastSeq = 0;
  private rowCacheKey = '';
  private rowCacheMap = new Map<number, RowDifficultyInfo>();
  private avgSwitchesPerRowCache = 4;
  private activeScopeKey = '';
  private cloudSyncTimer: ReturnType<typeof setTimeout> | null = null;
  private cloudDirty = false;
  private lastSyncedSignature = '';

  // Undo log for XP awards so Undo reverses points cleanly
  private undoXpStack: Array<{
    xp: number;
    stitches: number;
    rowsCompleted: number;
    confettiSwitches: number;
    prevConfettiChain: number;
    prevRowCombo: number;
  }> = [];

  constructor() {
    this.loadScope('guest', null);

    // Scope XP & settings per signed-in account and merge with Supabase user_metadata
    effect(() => {
      if (!this.supabase.authReady()) return;
      const user = this.supabase.user();
      const expired = this.supabase.sessionExpired();
      const scopeKey = user
        ? `user_${user.id}`
        : expired
          ? `user_${expired.userId}`
          : 'guest';

      const remoteRaw = user?.user_metadata?.[CLOUD_METADATA_KEY] as
        | Partial<PersistedGamificationState>
        | undefined;

      if (scopeKey !== this.activeScopeKey) {
        this.flushCloudSync();
        this.loadScope(scopeKey, remoteRaw ?? null);
      } else if (user && remoteRaw) {
        // Reconcile if another device updated user_metadata (e.g. token refresh on tab focus)
        this.mergeRemoteState(remoteRaw);
      }
    });

    // Automatic XP recovery from synced tapestry_sessions (restores XP on new devices even before
    // user_metadata has been written for existing accounts)
    effect(() => {
      const sessions = this.sessionStore.sessions();
      const active = this.sessionStore.activeSession();
      if (!this.supabase.authReady()) return;

      let sessionXp = active?.xpEarned ?? 0;
      for (const s of sessions) {
        sessionXp += s.xpEarned ?? 0;
      }
      if (sessionXp > this.totalXp()) {
        this.totalXp.set(Math.floor(sessionXp));
        this.persistState();
      }
    });

    if (typeof document !== 'undefined') {
      const onVis = () => {
        if (document.visibilityState === 'hidden') {
          this.flushCloudSync();
        }
      };
      document.addEventListener('visibilitychange', onVis);
      this.destroyRef.onDestroy(() => {
        document.removeEventListener('visibilitychange', onVis);
        this.flushCloudSync();
      });
    }
  }

  setEnabled(enabled: boolean): void {
    this.config.update((c) => ({ ...c, enabled }));
    this.persistState();
  }

  setSoundEnabled(soundEnabled: boolean): void {
    this.config.update((c) => ({ ...c, soundEnabled }));
    this.persistState();
    if (soundEnabled) {
      this.feedback.playTone(520, 0.06);
    }
  }

  setDailyGoal(type: DailyGoalType, target: number): void {
    const clean = Math.max(0, Math.min(10000, Math.round(Number.isFinite(target) ? target : 0)));
    this.config.update((c) => ({ ...c, dailyGoalType: type, dailyGoalTarget: clean }));
    this.persistState();
  }

  resetSessionMomentum(): void {
    this.sessionRowCombo.set(0);
    this.confettiChain.set(0);
  }

  /** Effective daily goal target, auto-scaled to the active project if target === 0. */
  getEffectiveDailyGoal(project: TapestryProject | null): { type: DailyGoalType; target: number } {
    const cfg = this.config();
    if (cfg.dailyGoalTarget > 0) {
      return { type: cfg.dailyGoalType, target: cfg.dailyGoalTarget };
    }
    if (!project) {
      return { type: cfg.dailyGoalType, target: cfg.dailyGoalType === 'rows' ? 1 : 100 };
    }
    if (cfg.dailyGoalType === 'rows') {
      const autoRows = project.width >= 150 ? 1 : project.width >= 60 ? 2 : 4;
      return { type: 'rows', target: autoRows };
    }
    // Stitches: roughly 1 row clamped between 50 and 250, rounded to nearest 10
    const autoStitches = Math.round(Math.max(50, Math.min(250, project.width)) / 10) * 10;
    return { type: 'stitches', target: autoStitches };
  }

  /** Daily goal completion progress (0..100). */
  getDailyGoalProgress(project: TapestryProject | null): {
    current: number;
    target: number;
    unit: string;
    pct: number;
    completed: boolean;
  } {
    this.ensureToday();
    const { type, target } = this.getEffectiveDailyGoal(project);
    const stats = this.dailyStats();
    const current = type === 'rows' ? stats.rowsCompleted : stats.stitches;
    const pct = target > 0 ? Math.min(100, Math.round((current / target) * 100)) : 0;
    return {
      current,
      target,
      unit: type === 'rows' ? (target === 1 ? 'row' : 'rows') : 'st',
      pct,
      completed: current >= target && target > 0,
    };
  }

  /** Pattern-scaled 3 Daily Micro-Quests. */
  getDailyQuests(project: TapestryProject | null): DailyQuest[] {
    this.ensureToday();
    const stats = this.dailyStats();
    const width = project?.width ?? 80;
    if (project) {
      this.ensureRowDifficultyCache(project);
    }

    const stitchTarget = Math.round(Math.max(60, Math.min(400, width * 1.5)) / 10) * 10;
    const rowTarget = width >= 160 ? 1 : width >= 70 ? 2 : 4;
    const avgSw = project ? this.avgSwitchesPerRowCache : 6;
    const confettiTarget = Math.max(5, Math.min(40, Math.round(avgSw * Math.max(1, rowTarget * 0.7))));

    const quests: DailyQuest[] = [
      {
        id: 'q-stitches',
        kind: 'stitches',
        title: `${stitchTarget.toLocaleString()} st`,
        current: Math.min(stats.stitches, stitchTarget),
        target: stitchTarget,
        rewardXp: 250,
        completed: stats.completedQuestIds.includes('q-stitches') || stats.stitches >= stitchTarget,
      },
      {
        id: 'q-rows',
        kind: 'rows',
        title: `${rowTarget} ${rowTarget === 1 ? 'row' : 'rows'}`,
        current: Math.min(stats.rowsCompleted, rowTarget),
        target: rowTarget,
        rewardXp: 300,
        completed: stats.completedQuestIds.includes('q-rows') || stats.rowsCompleted >= rowTarget,
      },
      {
        id: 'q-confetti',
        kind: 'confetti',
        title: `${confettiTarget} switches`,
        current: Math.min(stats.confettiSwitches, confettiTarget),
        target: confettiTarget,
        rewardXp: 250,
        completed:
          stats.completedQuestIds.includes('q-confetti') || stats.confettiSwitches >= confettiTarget,
      },
    ];

    return quests;
  }

  /** Computes & caches per-row difficulty for the project, flagging top ~15% as Boss Rows. */
  getRowDifficulty(project: TapestryProject, stitchRowIndex: number): RowDifficultyInfo {
    this.ensureRowDifficultyCache(project);
    return (
      this.rowCacheMap.get(stitchRowIndex) ?? {
        stitchRowIndex,
        displayRow: stitchRowIndex + 1,
        switches: 0,
        shortRuns: 0,
        distinctColors: 1,
        score: 0,
        isBossRow: false,
      }
    );
  }

  /** Returns current active multiplier breakdown for the active project & row. */
  getCurrentMultipliers(project: TapestryProject | null): {
    streakDays: number;
    streakMult: number;
    rowCombo: number;
    comboMult: number;
    isBossRow: boolean;
    bossMult: number;
    totalMult: number;
  } {
    const streakDays = project
      ? this.summarySvc.computeCurrentStreak(this.sessionStore.getDayGroups(project.id))
      : 0;
    const streakMult = 1 + Math.min(10, Math.max(0, streakDays - 1)) * 0.1;

    const rowCombo = this.sessionRowCombo();
    const comboMult = Math.min(2.0, 1 + rowCombo * 0.25);

    let isBossRow = false;
    if (project && project.completedCount < project.width * project.height) {
      const currentRowIdx = Math.floor(project.completedCount / project.width);
      isBossRow = this.getRowDifficulty(project, currentRowIdx).isBossRow;
    }
    const bossMult = isBossRow ? 1.5 : 1.0;

    const totalMult = Math.round(streakMult * comboMult * bossMult * 100) / 100;
    return { streakDays, streakMult, rowCombo, comboMult, isBossRow, bossMult, totalMult };
  }

  /** Scores a normal stitch advance [prevCount, newCount) and returns the XP award (or null if disabled). */
  awardForAdvance(
    project: TapestryProject,
    prevCount: number,
    newCount: number,
  ): XpAwardResult | null {
    if (newCount <= prevCount) return null;
    this.ensureToday();
    this.ensureRowDifficultyCache(project);

    const stitchCount = newCount - prevCount;
    const prevRowIdx = Math.floor(prevCount / project.width);
    const nextRowIdx = Math.floor(newCount / project.width);
    const rowsFinished = Math.max(0, nextRowIdx - prevRowIdx);

    const rowInfo = this.getRowDifficulty(project, prevRowIdx);
    const multInfo = this.getCurrentMultipliers(project);

    const prevChain = this.confettiChain();
    const prevCombo = this.sessionRowCombo();

    // Walk runs in [prevCount, newCount) to compute confetti-weighted switch bonuses
    let confettiBonus = 0;
    let confettiSwitches = 0;
    let chain = prevChain;

    let cursor = prevCount;
    let prevColorIdx: number | null = null;
    if (prevCount > 0 && prevCount % project.width !== 0) {
      const prevCell = this.engine.linearToCell(
        prevCount - 1,
        project.width,
        project.height,
        project.direction,
      );
      const rawPrev = project.grid[prevCell.row * project.width + prevCell.col] ?? 0;
      prevColorIdx = this.engine.resolveEffectiveColorIndex(project.colors, rawPrev);
    }

    while (cursor < newCount) {
      const rowIdx = Math.floor(cursor / project.width);
      const cell = this.engine.linearToCell(cursor, project.width, project.height, project.direction);
      const raw = project.grid[cell.row * project.width + cell.col] ?? 0;
      const eff = this.engine.resolveEffectiveColorIndex(project.colors, raw);

      let runEnd = cursor + 1;
      while (runEnd < newCount && Math.floor(runEnd / project.width) === rowIdx) {
        const nextCell = this.engine.linearToCell(
          runEnd,
          project.width,
          project.height,
          project.direction,
        );
        const nextRaw = project.grid[nextCell.row * project.width + nextCell.col] ?? 0;
        const nextEff = this.engine.resolveEffectiveColorIndex(project.colors, nextRaw);
        if (nextEff !== eff) break;
        runEnd++;
      }

      const runLen = runEnd - cursor;
      const isColorSwitch = prevColorIdx !== null && eff !== prevColorIdx;

      if (isColorSwitch) {
        confettiBonus += getShortRunBonus(runLen);
        if (runLen <= 3) {
          confettiSwitches++;
          chain++;
          if (chain >= 2) {
            confettiBonus += Math.min(60, (chain - 1) * 12);
          }
        } else if (runLen >= 6) {
          chain = 0;
        }
      } else if (runLen >= 6) {
        chain = 0;
      }

      // Reset chain on row boundary
      if (runEnd % project.width === 0) {
        prevColorIdx = null;
        chain = 0;
      } else {
        prevColorIdx = eff;
      }
      cursor = runEnd;
    }

    const baseXp = stitchCount * 10;
    const rowBonus = rowsFinished > 0 ? Math.round((50 + project.width * 1.5) * rowsFinished) : 0;

    // Apply multipliers
    const rawTotal = baseXp + confettiBonus + rowBonus;
    const totalXp = Math.round(rawTotal * multInfo.totalMult);

    this.confettiChain.set(chain);
    if (rowsFinished > 0) {
      this.sessionRowCombo.set(prevCombo + rowsFinished);
    }

    const prevLevel = this.levelInfo().level;

    // Always track daily stats & XP even if UI is temporarily toggled off, OR only when enabled?
    // Keeping XP/daily stats updated when enabled feels clean; when disabled we skip popups/sounds/haptics.
    if (!this.config().enabled) {
      return null;
    }

    this.undoXpStack.push({
      xp: totalXp,
      stitches: stitchCount,
      rowsCompleted: rowsFinished,
      confettiSwitches,
      prevConfettiChain: prevChain,
      prevRowCombo: prevCombo,
    });
    if (this.undoXpStack.length > 50) {
      this.undoXpStack.shift();
    }

    this.totalXp.update((v) => v + totalXp);
    this.dailyStats.update((d) => ({
      ...d,
      stitches: d.stitches + stitchCount,
      rowsCompleted: d.rowsCompleted + rowsFinished,
      confettiSwitches: d.confettiSwitches + confettiSwitches,
      xpEarned: d.xpEarned + totalXp,
    }));

    // Check Daily Goal & Quests completion
    let bonusAwarded = 0;
    const goal = this.getDailyGoalProgress(project);
    if (goal.completed && !this.dailyStats().goalAwarded) {
      bonusAwarded += 200;
      this.dailyStats.update((d) => ({ ...d, goalAwarded: true, xpEarned: d.xpEarned + 200 }));
      this.emitToast('goal', 'Daily Goal Complete', '+200 XP');
    }

    const quests = this.getDailyQuests(project);
    for (const q of quests) {
      if (q.completed && !this.dailyStats().completedQuestIds.includes(q.id)) {
        bonusAwarded += q.rewardXp;
        this.dailyStats.update((d) => ({
          ...d,
          completedQuestIds: [...d.completedQuestIds, q.id],
          xpEarned: d.xpEarned + q.rewardXp,
        }));
        this.emitToast('quest', q.title, `+${q.rewardXp} XP`);
      }
    }

    if (bonusAwarded > 0) {
      this.totalXp.update((v) => v + bonusAwarded);
    }

    const newLevel = this.levelInfo();
    if (newLevel.level > prevLevel) {
      this.emitToast('level', `Lv. ${newLevel.level}`, '+XP');
    }

    let tag: string | null = null;
    if (rowsFinished > 0) {
      tag = rowInfo.isBossRow ? 'DENSE CLEAR' : `ROW ×${this.sessionRowCombo()}`;
    } else if (chain >= 2) {
      tag = `SWITCH ×${chain}`;
    } else if (rowInfo.isBossRow && confettiBonus > 0) {
      tag = 'DENSE 1.5×';
    }

    const award: XpAwardResult = {
      seq: ++this.eventSeq,
      totalXp,
      baseXp,
      confettiBonus,
      rowBonus,
      multiplier: multInfo.totalMult,
      confettiChain: chain,
      isBossRow: rowInfo.isBossRow,
      completedRow: rowsFinished > 0,
      tag,
    };

    this.lastXpEvent.set(award);
    this.feedback.playXpFeedback(
      award,
      this.config().soundEnabled,
      newLevel.level > prevLevel || bonusAwarded > 0,
    );
    this.persistState();
    return award;
  }

  /** Reverts the last XP award on Undo. */
  undoLastAward(): number {
    const entry = this.undoXpStack.pop();
    if (!entry) return 0;

    this.totalXp.update((v) => Math.max(0, v - entry.xp));
    this.dailyStats.update((d) => ({
      ...d,
      stitches: Math.max(0, d.stitches - entry.stitches),
      rowsCompleted: Math.max(0, d.rowsCompleted - entry.rowsCompleted),
      confettiSwitches: Math.max(0, d.confettiSwitches - entry.confettiSwitches),
      xpEarned: Math.max(0, d.xpEarned - entry.xp),
    }));
    this.confettiChain.set(entry.prevConfettiChain);
    this.sessionRowCombo.set(entry.prevRowCombo);
    this.persistState();
    return entry.xp;
  }

  private emitToast(kind: 'quest' | 'goal' | 'level', title: string, detail: string): void {
    this.lastToast.set({ seq: ++this.toastSeq, kind, title, detail });
  }

  private ensureRowDifficultyCache(project: TapestryProject): void {
    const sig = `${project.id}:${project.width}x${project.height}:${project.direction}:${project.colors.map((c) => c.mergedIntoId ?? '').join(',')}`;
    if (sig === this.rowCacheKey && this.rowCacheMap.size === project.height) return;

    this.rowCacheKey = sig;
    this.rowCacheMap.clear();

    const rows: RowDifficultyInfo[] = [];
    let totalSwitches = 0;

    for (let stitchRowIndex = 0; stitchRowIndex < project.height; stitchRowIndex++) {
      const baseLinear = stitchRowIndex * project.width;
      const distinct = new Set<number>();
      let switches = 0;
      let shortRuns = 0;
      let shortRunWeight = 0;

      let prevEff = -1;
      let runLen = 0;

      for (let colInRow = 0; colInRow < project.width; colInRow++) {
        const cell = this.engine.linearToCell(
          baseLinear + colInRow,
          project.width,
          project.height,
          project.direction,
        );
        const raw = project.grid[cell.row * project.width + cell.col] ?? 0;
        const eff = this.engine.resolveEffectiveColorIndex(project.colors, raw);
        distinct.add(eff);

        if (prevEff === -1) {
          prevEff = eff;
          runLen = 1;
        } else if (eff === prevEff) {
          runLen++;
        } else {
          switches++;
          if (runLen <= 3) {
            shortRuns++;
            shortRunWeight += 4 - runLen;
          }
          prevEff = eff;
          runLen = 1;
        }
      }
      if (switches > 0 && runLen <= 3) {
        shortRuns++;
        shortRunWeight += 4 - runLen;
      }

      totalSwitches += switches;
      const switchDensity = switches / Math.max(1, project.width);
      const confettiDensity = shortRunWeight / Math.max(1, project.width);
      const score = switchDensity * 100 + confettiDensity * 80 + distinct.size * 3;

      rows.push({
        stitchRowIndex,
        displayRow: stitchRowIndex + 1,
        switches,
        shortRuns,
        distinctColors: distinct.size,
        score,
        isBossRow: false,
      });
    }

    this.avgSwitchesPerRowCache = totalSwitches / Math.max(1, project.height);

    // Flag top ~15% most complex rows (among rows with >= 2 switches) as Boss Rows
    const eligible = rows.filter((r) => r.switches >= 2).sort((a, b) => b.score - a.score);
    if (eligible.length > 0) {
      const bossCount = Math.max(1, Math.round(project.height * 0.15));
      const cutoffScore = eligible[Math.min(bossCount - 1, eligible.length - 1)].score;
      for (const r of rows) {
        if (r.switches >= 2 && r.score >= cutoffScore) {
          r.isBossRow = true;
        }
      }
    }

    for (const r of rows) {
      this.rowCacheMap.set(r.stitchRowIndex, r);
    }
  }

  private ensureToday(): void {
    const today = toLocalDateString();
    if (this.dailyStats().date !== today) {
      this.dailyStats.set(this.emptyDaily(today));
      this.sessionRowCombo.set(0);
      this.confettiChain.set(0);
      this.persistState();
    }
  }

  private emptyDaily(date: string = toLocalDateString()): DailyGamificationStats {
    return {
      date,
      stitches: 0,
      rowsCompleted: 0,
      confettiSwitches: 0,
      xpEarned: 0,
      goalAwarded: false,
      completedQuestIds: [],
    };
  }

  private storageKeyFor(scopeKey: string): string {
    return `${GAMIFICATION_STORAGE_PREFIX}${scopeKey}`;
  }

  private readLocalState(scopeKey: string): Partial<PersistedGamificationState> | null {
    try {
      const scopedKey = this.storageKeyFor(scopeKey);
      let raw = localStorage.getItem(scopedKey);
      if (!raw) {
        // One-time migration from legacy unscoped key so existing users never lose local XP
        const legacyRaw = localStorage.getItem(LEGACY_GAMIFICATION_STORAGE_KEY);
        if (legacyRaw) {
          raw = legacyRaw;
          localStorage.setItem(scopedKey, legacyRaw);
          if (scopeKey.startsWith('user_')) {
            // Remove legacy key once claimed by a signed-in account so other accounts on this browser don't inherit it
            localStorage.removeItem(LEGACY_GAMIFICATION_STORAGE_KEY);
          }
        }
      }
      if (!raw) return null;
      return JSON.parse(raw) as Partial<PersistedGamificationState>;
    } catch {
      return null;
    }
  }

  private loadScope(
    scopeKey: string,
    remote: Partial<PersistedGamificationState> | null,
  ): void {
    this.activeScopeKey = scopeKey;
    this.undoXpStack = [];
    this.sessionRowCombo.set(0);
    this.confettiChain.set(0);
    this.lastSyncedSignature = '';

    const local = this.readLocalState(scopeKey);
    const today = toLocalDateString();

    const baseConfig: GamificationConfig = {
      enabled: true,
      soundEnabled: false,
      dailyGoalType: 'stitches',
      dailyGoalTarget: 0,
    };
    const cfgSrc = remote?.config ?? local?.config;
    if (cfgSrc) {
      baseConfig.enabled = cfgSrc.enabled ?? true;
      baseConfig.soundEnabled = cfgSrc.soundEnabled ?? false;
      baseConfig.dailyGoalType = cfgSrc.dailyGoalType ?? 'stitches';
      baseConfig.dailyGoalTarget = Number(cfgSrc.dailyGoalTarget) || 0;
    }
    this.config.set(baseConfig);

    const localXp =
      typeof local?.totalXp === 'number' && Number.isFinite(local.totalXp)
        ? Math.max(0, Math.floor(local.totalXp))
        : 0;
    const remoteXp =
      typeof remote?.totalXp === 'number' && Number.isFinite(remote.totalXp)
        ? Math.max(0, Math.floor(remote.totalXp))
        : 0;
    const mergedXp = Math.max(localXp, remoteXp);
    this.totalXp.set(mergedXp);

    const mergedDaily = this.mergeDailyStats(
      local?.daily?.date === today ? local.daily : null,
      remote?.daily?.date === today ? remote.daily : null,
      today,
    );
    this.dailyStats.set(mergedDaily);
    this.saveToLocal();

    // If local had higher XP or newer daily progress than cloud, push merged state back to Supabase
    if (this.supabase.isConfigured() && (localXp > remoteXp || (!remote && mergedXp > 0))) {
      this.scheduleCloudSync();
    } else if (remote) {
      this.lastSyncedSignature = this.buildPayloadSignature(this.buildPayload());
    }
  }

  private mergeRemoteState(remote: Partial<PersistedGamificationState>): void {
    const today = toLocalDateString();
    const remoteXp =
      typeof remote.totalXp === 'number' && Number.isFinite(remote.totalXp)
        ? Math.max(0, Math.floor(remote.totalXp))
        : 0;
    let changed = false;

    if (remoteXp > this.totalXp()) {
      this.totalXp.set(remoteXp);
      changed = true;
    }

    if (remote.daily?.date === today) {
      const cur = this.dailyStats();
      const merged = this.mergeDailyStats(cur.date === today ? cur : null, remote.daily, today);
      if (JSON.stringify(merged) !== JSON.stringify(cur)) {
        this.dailyStats.set(merged);
        changed = true;
      }
    }

    if (changed) {
      this.saveToLocal();
      this.lastSyncedSignature = this.buildPayloadSignature(this.buildPayload());
    }
  }

  private mergeDailyStats(
    a: Partial<DailyGamificationStats> | null,
    b: Partial<DailyGamificationStats> | null,
    today: string,
  ): DailyGamificationStats {
    if (!a && !b) return this.emptyDaily(today);
    const quests = new Set<string>([
      ...(Array.isArray(a?.completedQuestIds) ? a.completedQuestIds : []),
      ...(Array.isArray(b?.completedQuestIds) ? b.completedQuestIds : []),
    ]);
    return {
      date: today,
      stitches: Math.max(Number(a?.stitches) || 0, Number(b?.stitches) || 0),
      rowsCompleted: Math.max(Number(a?.rowsCompleted) || 0, Number(b?.rowsCompleted) || 0),
      confettiSwitches: Math.max(Number(a?.confettiSwitches) || 0, Number(b?.confettiSwitches) || 0),
      xpEarned: Math.max(Number(a?.xpEarned) || 0, Number(b?.xpEarned) || 0),
      goalAwarded: !!(a?.goalAwarded || b?.goalAwarded),
      completedQuestIds: Array.from(quests),
    };
  }

  private buildPayload(): PersistedGamificationState {
    return {
      config: this.config(),
      totalXp: this.totalXp(),
      daily: this.dailyStats(),
      updatedAt: new Date().toISOString(),
    };
  }

  private buildPayloadSignature(p: PersistedGamificationState): string {
    return JSON.stringify({
      config: p.config,
      totalXp: p.totalXp,
      daily: p.daily,
    });
  }

  private persistState(): void {
    this.saveToLocal();
    this.scheduleCloudSync();
  }

  private saveToLocal(): void {
    try {
      const scopeKey = this.activeScopeKey || 'guest';
      localStorage.setItem(this.storageKeyFor(scopeKey), JSON.stringify(this.buildPayload()));
    } catch {
      // Ignore quota errors
    }
  }

  private scheduleCloudSync(): void {
    if (!this.supabase.isConfigured()) return;
    this.cloudDirty = true;
    if (this.cloudSyncTimer) clearTimeout(this.cloudSyncTimer);
    this.cloudSyncTimer = setTimeout(() => {
      this.cloudSyncTimer = null;
      this.flushCloudSync();
    }, 1200);
  }

  private flushCloudSync(): void {
    if (this.cloudSyncTimer) {
      clearTimeout(this.cloudSyncTimer);
      this.cloudSyncTimer = null;
    }
    if (!this.cloudDirty || !this.supabase.isConfigured()) return;
    const client = this.supabase.getClient();
    if (!client) return;

    const payload = this.buildPayload();
    const sig = this.buildPayloadSignature(payload);
    if (sig === this.lastSyncedSignature) {
      this.cloudDirty = false;
      return;
    }

    this.cloudDirty = false;
    this.lastSyncedSignature = sig;
    void client.auth.updateUser({
      data: {
        [CLOUD_METADATA_KEY]: payload,
      },
    });
  }
}
