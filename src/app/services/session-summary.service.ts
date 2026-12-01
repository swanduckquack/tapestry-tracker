import { inject, Injectable } from '@angular/core';
import {
  DayGroupSummary,
  SessionBadge,
  SessionSummaryData,
  StitchRange,
  StitchSession,
} from '../models/session.model';
import { TapestryProject } from '../models/tapestry.model';
import { SectionEngineService } from './section-engine.service';
import { countRanges, mergeRanges, toLocalDateString } from './session-store.service';

interface Rgb {
  r: number;
  g: number;
  b: number;
}

const EMOJI_PALETTE: Array<{ emoji: string; rgb: Rgb }> = [
  { emoji: '🟥', rgb: { r: 220, g: 38, b: 38 } },
  { emoji: '🟧', rgb: { r: 234, g: 88, b: 12 } },
  { emoji: '🟨', rgb: { r: 234, g: 179, b: 8 } },
  { emoji: '🟩', rgb: { r: 22, g: 163, b: 74 } },
  { emoji: '🟦', rgb: { r: 37, g: 99, b: 235 } },
  { emoji: '🟪', rgb: { r: 147, g: 51, b: 234 } },
  { emoji: '🟫', rgb: { r: 120, g: 53, b: 15 } },
  { emoji: '⬛', rgb: { r: 24, g: 24, b: 27 } },
  { emoji: '⬜', rgb: { r: 244, g: 244, b: 245 } },
];

export function hexToRgb(hex: string): Rgb {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return { r: 128, g: 128, b: 128 };
  return {
    r: parseInt(clean.slice(0, 2), 16) || 0,
    g: parseInt(clean.slice(2, 4), 16) || 0,
    b: parseInt(clean.slice(4, 6), 16) || 0,
  };
}

/** Perceptually-weighted RGB distance to nearest Unicode colored square emoji. */
export function hexToNearestSquareEmoji(hex: string): string {
  const c = hexToRgb(hex);
  let best = EMOJI_PALETTE[0].emoji;
  let bestDist = Infinity;

  for (const entry of EMOJI_PALETTE) {
    const rMean = (c.r + entry.rgb.r) / 2;
    const dr = c.r - entry.rgb.r;
    const dg = c.g - entry.rgb.g;
    const db = c.b - entry.rgb.b;
    const dist =
      (2 + rMean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rMean) / 256) * db * db;
    if (dist < bestDist) {
      bestDist = dist;
      best = entry.emoji;
    }
  }
  return best;
}

export function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

export function formatTimerClock(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatEta(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return 'Done!';
  if (hours < 1) {
    const mins = Math.max(1, Math.round(hours * 60));
    return `~${mins}m left`;
  }
  if (hours < 24) {
    const h = Math.floor(hours);
    const m = Math.round((hours - h) * 60);
    return m > 0 ? `~${h}h ${m}m left` : `~${h}h left`;
  }
  return `~${Math.round(hours)}h left`;
}

export function formatDateLabel(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(y, m - 1, d);
  const today = toLocalDateString();
  if (dateStr === today) return 'Today';
  const yesterdayDt = new Date();
  yesterdayDt.setDate(yesterdayDt.getDate() - 1);
  if (dateStr === toLocalDateString(yesterdayDt)) return 'Yesterday';
  return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function isIndexInRanges(index: number, ranges: StitchRange[]): boolean {
  let lo = 0;
  let hi = ranges.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const r = ranges[mid];
    if (index < r.start) {
      hi = mid - 1;
    } else if (index >= r.end) {
      lo = mid + 1;
    } else {
      return true;
    }
  }
  return false;
}

@Injectable({ providedIn: 'root' })
export class SessionSummaryService {
  private readonly engine = inject(SectionEngineService);

  /** Compute consecutive calendar days with >= 1 stitch, ending today or yesterday. */
  computeCurrentStreak(dayGroups: DayGroupSummary[]): number {
    const activeDates = new Set(dayGroups.filter((g) => g.totalStitches > 0).map((g) => g.date));
    if (activeDates.size === 0) return 0;

    const cursor = new Date();
    cursor.setHours(12, 0, 0, 0);
    if (!activeDates.has(toLocalDateString(cursor))) {
      cursor.setDate(cursor.getDate() - 1);
      if (!activeDates.has(toLocalDateString(cursor))) {
        return 0;
      }
    }

    let streak = 0;
    while (activeDates.has(toLocalDateString(cursor))) {
      streak++;
      cursor.setDate(cursor.getDate() - 1);
    }
    return streak;
  }

  /** Compute average stitches/hour across all timed sessions of a project. */
  computeAveragePace(sessions: StitchSession[]): number | null {
    let totalStitches = 0;
    let totalMs = 0;
    for (const s of sessions) {
      if (s.kind === 'timed' && s.durationMs >= 10_000 && s.stitchCount > 0) {
        totalStitches += s.stitchCount;
        totalMs += s.durationMs;
      }
    }
    if (totalMs < 10_000 || totalStitches === 0) return null;
    return Math.round(totalStitches / (totalMs / 3_600_000));
  }

  buildForSession(
    project: TapestryProject,
    session: StitchSession,
    allProjectSessions: StitchSession[],
    dayGroups: DayGroupSummary[],
    gamificationMeta?: { enabled: boolean; levelLabel?: string },
  ): SessionSummaryData {
    const timeLabel = new Date(session.startedAt).toLocaleTimeString(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    });
    const subtitle =
      session.kind === 'timed'
        ? `${formatDateLabel(session.date)} · ${timeLabel}`
        : `${formatDateLabel(session.date)} · Daily Progress`;

    return this.buildSummaryCore(
      project,
      {
        title: project.name,
        subtitle,
        date: session.date,
        kind: session.kind,
        ranges: mergeRanges(session.ranges),
        durationMs: session.durationMs,
        startCompletedCount: session.startCompletedCount,
        endCompletedCount: session.endCompletedCount,
        xpEarned: gamificationMeta?.enabled ? (session.xpEarned ?? 0) : 0,
        peakMultiplier: gamificationMeta?.enabled ? (session.peakMultiplier ?? 1) : 1,
        levelLabel: gamificationMeta?.enabled ? (gamificationMeta.levelLabel ?? null) : null,
        sessionId: session.id,
      },
      allProjectSessions,
      dayGroups,
    );
  }

  buildForDay(
    project: TapestryProject,
    day: DayGroupSummary,
    allProjectSessions: StitchSession[],
    dayGroups: DayGroupSummary[],
    gamificationMeta?: { enabled: boolean; levelLabel?: string },
  ): SessionSummaryData {
    const timedCount = day.sessions.filter((s) => s.kind === 'timed').length;
    const subtitle =
      timedCount > 0
        ? `${formatDateLabel(day.date)} · ${timedCount} timed ${timedCount === 1 ? 'session' : 'sessions'}`
        : `${formatDateLabel(day.date)} · Daily Summary`;

    return this.buildSummaryCore(
      project,
      {
        title: project.name,
        subtitle,
        date: day.date,
        kind: 'day-combined',
        ranges: mergeRanges(day.ranges),
        durationMs: day.totalDurationMs,
        startCompletedCount: day.startCompletedCount,
        endCompletedCount: day.endCompletedCount,
        xpEarned: gamificationMeta?.enabled ? (day.totalXp ?? 0) : 0,
        peakMultiplier: gamificationMeta?.enabled ? (day.peakMultiplier ?? 1) : 1,
        levelLabel: gamificationMeta?.enabled ? (gamificationMeta.levelLabel ?? null) : null,
        sessionId: null,
      },
      allProjectSessions,
      dayGroups,
    );
  }

  private buildSummaryCore(
    project: TapestryProject,
    input: {
      title: string;
      subtitle: string;
      date: string;
      kind: 'timed' | 'daily' | 'day-combined';
      ranges: StitchRange[];
      durationMs: number;
      startCompletedCount: number;
      endCompletedCount: number;
      xpEarned: number;
      peakMultiplier: number;
      levelLabel: string | null;
      sessionId: string | null;
    },
    allProjectSessions: StitchSession[],
    dayGroups: DayGroupSummary[],
  ): SessionSummaryData {
    const totalStitches = project.width * project.height;
    const stitchCount = countRanges(input.ranges);

    let minDisplayRow: number | null = null;
    let maxDisplayRow: number | null = null;
    const completedRows = new Set<number>();

    for (const r of input.ranges) {
      const startRow = Math.floor(r.start / project.width);
      const endRow = Math.floor((r.end - 1) / project.width);
      const dispMin = startRow + 1;
      const dispMax = endRow + 1;
      minDisplayRow = minDisplayRow === null ? dispMin : Math.min(minDisplayRow, dispMin);
      maxDisplayRow = maxDisplayRow === null ? dispMax : Math.max(maxDisplayRow, dispMax);

      for (let rowIdx = startRow; rowIdx <= endRow; rowIdx++) {
        const rowLastLinear = (rowIdx + 1) * project.width - 1;
        if (rowLastLinear >= r.start && rowLastLinear < r.end) {
          completedRows.add(rowIdx);
        }
      }
    }

    const beforeCount = Math.max(0, Math.min(input.startCompletedCount, totalStitches));
    const afterCount = Math.max(
      beforeCount,
      Math.min(Math.max(input.endCompletedCount, beforeCount + stitchCount), totalStitches),
    );
    const progressBeforePct = totalStitches > 0 ? (beforeCount / totalStitches) * 100 : 0;
    const progressAfterPct = totalStitches > 0 ? (afterCount / totalStitches) * 100 : 0;
    const progressDeltaPct = Math.max(0, progressAfterPct - progressBeforePct);

    const stitchesPerHour =
      input.durationMs >= 10_000 && stitchCount > 0
        ? Math.round(stitchCount / (input.durationMs / 3_600_000))
        : null;

    const paceForEta = stitchesPerHour ?? this.computeAveragePace(allProjectSessions);
    const remainingStitches = Math.max(0, totalStitches - afterCount);
    const etaHours =
      remainingStitches === 0
        ? 0
        : paceForEta && paceForEta > 0
          ? remainingStitches / paceForEta
          : null;

    const currentStreakDays = this.computeCurrentStreak(dayGroups);
    const badges: SessionBadge[] = [];

    if (currentStreakDays >= 2) {
      badges.push({
        icon: '🔥',
        label: `${currentStreakDays}-day streak`,
        tone: 'accent',
      });
    }

    const milestones = [100, 90, 75, 50, 25, 10];
    for (const m of milestones) {
      if (progressBeforePct < m && progressAfterPct >= m) {
        badges.push({
          icon: m === 100 ? '🎉' : '🎯',
          label: m === 100 ? 'Tapestry Complete!' : `Passed ${m}%!`,
          tone: 'gold',
        });
        break;
      }
    }

    if (input.kind === 'timed' && stitchCount > 0) {
      const otherTimed = allProjectSessions.filter(
        (s) => s.kind === 'timed' && s.id !== input.sessionId,
      );
      if (otherTimed.length > 0) {
        const maxOtherStitches = Math.max(...otherTimed.map((s) => s.stitchCount));
        if (stitchCount > maxOtherStitches) {
          badges.push({ icon: '🏆', label: 'Best session', tone: 'gold' });
        }
        const maxOtherDur = Math.max(...otherTimed.map((s) => s.durationMs));
        if (input.durationMs >= 60_000 && input.durationMs > maxOtherDur) {
          badges.push({ icon: '⏱️', label: 'Longest sitting', tone: 'neutral' });
        }
      }
    } else if (input.kind === 'day-combined' && stitchCount > 0) {
      const otherDays = dayGroups.filter((g) => g.date !== input.date);
      if (otherDays.length > 0) {
        const maxOtherDay = Math.max(...otherDays.map((g) => g.totalStitches));
        if (stitchCount > maxOtherDay) {
          badges.push({ icon: '⚡', label: 'Best day', tone: 'gold' });
        }
      }
    }

    return {
      title: input.title,
      subtitle: input.subtitle,
      date: input.date,
      kind: input.kind,
      stitchCount,
      ranges: input.ranges,
      minDisplayRow,
      maxDisplayRow,
      completedRowsCount: completedRows.size,
      durationMs: input.durationMs,
      stitchesPerHour,
      etaHours,
      progressBeforePct,
      progressAfterPct,
      progressDeltaPct,
      startCompletedCount: beforeCount,
      endCompletedCount: afterCount,
      totalStitches,
      currentStreakDays,
      xpEarned: input.xpEarned,
      peakMultiplier: input.peakMultiplier,
      levelLabel: input.levelLabel,
      badges,
    };
  }

  /** Generates a Wordle-style emoji grid + compact stats text for plain-text clipboard sharing. */
  generateEmojiText(project: TapestryProject, summary: SessionSummaryData): string {
    const lines: string[] = [];
    lines.push(`🧶 ${project.name} · ${formatDateLabel(summary.date)}`);

    const statParts: string[] = [`+${summary.stitchCount.toLocaleString()} stitches`];
    if (summary.minDisplayRow !== null && summary.maxDisplayRow !== null) {
      statParts.push(
        summary.minDisplayRow === summary.maxDisplayRow
          ? `R${summary.minDisplayRow}`
          : `R${summary.minDisplayRow}–R${summary.maxDisplayRow}`,
      );
    }
    if (summary.durationMs >= 1000) {
      const pace = summary.stitchesPerHour ? ` (${summary.stitchesPerHour} st/hr)` : '';
      statParts.push(`${formatDuration(summary.durationMs)}${pace}`);
    }
    if (summary.xpEarned > 0) {
      const peakStr = summary.peakMultiplier > 1 ? ` · ${summary.peakMultiplier}× peak` : '';
      statParts.push(`+${summary.xpEarned.toLocaleString()} XP${peakStr}`);
    }
    lines.push(statParts.join(' · '));

    const pctLine = `${summary.progressBeforePct.toFixed(1)}% → ${summary.progressAfterPct.toFixed(1)}% (+${summary.progressDeltaPct.toFixed(1)}%)`;
    const badgeStr =
      summary.badges.length > 0
        ? ' · ' + summary.badges.map((b) => `${b.icon} ${b.label}`).join(' · ')
        : '';
    lines.push(`${pctLine}${badgeStr}`);

    if (summary.ranges.length > 0) {
      const visualRowsSet = new Set<number>();
      for (const r of summary.ranges) {
        const startRow = Math.floor(r.start / project.width);
        const endRow = Math.floor((r.end - 1) / project.width);
        for (let sr = startRow; sr <= endRow; sr++) {
          const isBottomUp = project.direction.startsWith('bottom-up');
          const visualRow = isBottomUp ? project.height - 1 - sr : sr;
          if (visualRow >= 0 && visualRow < project.height) {
            visualRowsSet.add(visualRow);
          }
        }
      }

      const visualRows = Array.from(visualRowsSet).sort((a, b) => a - b);
      const maxCols = 24;
      const maxRows = 16;
      const colStep = Math.max(1, Math.ceil(project.width / maxCols));
      const rowStep = Math.max(1, Math.ceil(visualRows.length / maxRows));

      lines.push('');
      for (let ri = 0; ri < visualRows.length; ri += rowStep) {
        const vRow = visualRows[ri];
        let rowStr = '';
        for (let col = 0; col < project.width; col += colStep) {
          let matchedHex: string | null = null;
          for (let dc = 0; dc < colStep && col + dc < project.width; dc++) {
            const lin = this.engine.cellToLinear(
              vRow,
              col + dc,
              project.width,
              project.height,
              project.direction,
            );
            if (isIndexInRanges(lin, summary.ranges)) {
              const rawIdx = project.grid[vRow * project.width + (col + dc)] ?? 0;
              const effIdx = this.engine.resolveEffectiveColorIndex(project.colors, rawIdx);
              matchedHex = project.colors[effIdx]?.hex ?? '#888888';
              break;
            }
          }
          rowStr += matchedHex ? hexToNearestSquareEmoji(matchedHex) : '▫️';
        }
        lines.push(rowStr);
      }

      if (colStep > 1 || rowStep > 1) {
        lines.push(`(scaled ${colStep}×${rowStep} for text)`);
      }
    }

    return lines.join('\n');
  }
}
