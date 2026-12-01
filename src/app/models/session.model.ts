export interface StitchRange {
  /** Inclusive linear stitch index */
  start: number;
  /** Exclusive linear stitch index (end > start) */
  end: number;
}

export type SessionKind = 'timed' | 'daily';

export type SummaryVisualMode = 'strip' | 'full';

export interface StitchSession {
  id: string;
  projectId: string;
  kind: SessionKind;
  /** Local calendar date YYYY-MM-DD */
  date: string;
  startedAt: string;
  endedAt: string | null;
  /** Active stitching duration in ms (0 for untimed daily entries) */
  durationMs: number;
  /** Normalized, sorted, non-overlapping linear stitch ranges completed */
  ranges: StitchRange[];
  /** Total unique stitches in `ranges` */
  stitchCount: number;
  startCompletedCount: number;
  endCompletedCount: number;
  xpEarned?: number;
  peakMultiplier?: number;
  updatedAt: string;
}

export interface ActiveSessionState {
  sessionId: string;
  projectId: string;
  date: string;
  startedAt: string;
  /** Active ms accumulated before the current running interval */
  accumulatedMs: number;
  /** ISO timestamp when current running interval started, or null if paused */
  resumedAt: string | null;
  ranges: StitchRange[];
  startCompletedCount: number;
  endCompletedCount: number;
  xpEarned?: number;
  peakMultiplier?: number;
}

export type SessionBadgeIcon = 'streak' | 'milestone' | 'trophy' | 'bolt' | 'clock';

export interface SessionBadge {
  icon: SessionBadgeIcon;
  label: string;
  tone: 'accent' | 'gold' | 'neutral';
}

export interface SessionColorCount {
  colorId: string;
  name: string;
  symbol: string;
  hex: string;
  count: number;
}

export interface SessionSummaryData {
  title: string;
  subtitle: string;
  date: string;
  kind: SessionKind | 'day-combined';
  stitchCount: number;
  ranges: StitchRange[];
  minDisplayRow: number | null;
  maxDisplayRow: number | null;
  completedRowsCount: number;
  durationMs: number;
  stitchesPerHour: number | null;
  etaHours: number | null;
  progressBeforePct: number;
  progressAfterPct: number;
  progressDeltaPct: number;
  startCompletedCount: number;
  endCompletedCount: number;
  totalStitches: number;
  currentStreakDays: number;
  xpEarned: number;
  peakMultiplier: number;
  levelLabel: string | null;
  badges: SessionBadge[];
  colorBreakdown: SessionColorCount[];
}

export interface DayGroupSummary {
  date: string;
  totalStitches: number;
  totalDurationMs: number;
  totalXp: number;
  peakMultiplier: number;
  ranges: StitchRange[];
  sessions: StitchSession[];
  startCompletedCount: number;
  endCompletedCount: number;
}
