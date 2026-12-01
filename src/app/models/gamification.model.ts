export type DailyGoalType = 'stitches' | 'rows';

export interface GamificationConfig {
  enabled: boolean;
  soundEnabled: boolean;
  dailyGoalType: DailyGoalType;
  /** Target stitches or rows per day; 0 means auto-scaled to active project */
  dailyGoalTarget: number;
}

export interface RowDifficultyInfo {
  stitchRowIndex: number;
  displayRow: number;
  switches: number;
  shortRuns: number;
  distinctColors: number;
  score: number;
  isBossRow: boolean;
}

export interface XpAwardResult {
  seq: number;
  totalXp: number;
  baseXp: number;
  confettiBonus: number;
  rowBonus: number;
  multiplier: number;
  confettiChain: number;
  isBossRow: boolean;
  completedRow: boolean;
  /** Short crisp tag like "CONFETTI ×3" or "BOSS ROW" when applicable */
  tag: string | null;
}

export interface DailyQuest {
  id: string;
  kind: 'stitches' | 'rows' | 'confetti';
  title: string;
  current: number;
  target: number;
  rewardXp: number;
  completed: boolean;
}

export interface CraftLevelInfo {
  level: number;
  title: string;
  totalXp: number;
  currentLevelXp: number;
  nextLevelXp: number;
  progressPct: number;
}

export interface GamificationToast {
  seq: number;
  kind: 'quest' | 'goal' | 'level';
  title: string;
  detail: string;
}

export interface DailyGamificationStats {
  date: string;
  stitches: number;
  rowsCompleted: number;
  confettiSwitches: number;
  xpEarned: number;
  goalAwarded: boolean;
  completedQuestIds: string[];
}
