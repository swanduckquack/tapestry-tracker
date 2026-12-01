import { TestBed } from '@angular/core/testing';
import { TapestryProject } from '../models/tapestry.model';
import {
  addRange,
  countRanges,
  mergeRanges,
  SessionStoreService,
  subtractRange,
  toLocalDateString,
} from './session-store.service';
import {
  formatDuration,
  formatEta,
  SessionSummaryService,
} from './session-summary.service';

function makeProject(): TapestryProject {
  // 4x4 grid with 4 distinct colors
  const colors = [
    { id: 'c0', symbol: 'A', hex: '#dc2626', name: 'Red' },
    { id: 'c1', symbol: 'B', hex: '#2563eb', name: 'Blue' },
    { id: 'c2', symbol: 'C', hex: '#16a34a', name: 'Green' },
    { id: 'c3', symbol: 'D', hex: '#f4f4f5', name: 'White' },
  ];
  const grid = [
    0, 0, 1, 1,
    1, 2, 2, 1,
    3, 3, 2, 2,
    0, 1, 2, 3,
  ];
  return {
    id: 'proj-1',
    name: 'Test Tapestry',
    width: 4,
    height: 4,
    colors,
    grid,
    completedCount: 0,
    direction: 'bottom-up-serpentine',
    maxChunkStitches: 0,
    queueLength: 5,
    updatedAt: new Date().toISOString(),
  };
}

describe('Session tracking & summary utilities', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
  });

  it('merges, adds, and subtracts stitch ranges accurately', () => {
    let ranges = addRange([], 0, 5);
    ranges = addRange(ranges, 5, 10);
    expect(ranges).toEqual([{ start: 0, end: 10 }]);
    expect(countRanges(ranges)).toBe(10);

    ranges = subtractRange(ranges, 4, 7);
    expect(ranges).toEqual([
      { start: 0, end: 4 },
      { start: 7, end: 10 },
    ]);
    expect(countRanges(ranges)).toBe(7);

    expect(mergeRanges([{ start: 10, end: 15 }, { start: 2, end: 12 }])).toEqual([
      { start: 2, end: 15 },
    ]);
  });

  it('tracks automatic daily stitches and timed sessions without double-counting', () => {
    const store = TestBed.inject(SessionStoreService);

    // Untimed daily stitches
    store.recordStitchAdvance('proj-1', 0, 4);
    expect(store.getDayGroups('proj-1')[0].totalStitches).toBe(4);

    // Undo 2 stitches from daily
    store.recordStitchUndo('proj-1', 4, 2);
    expect(store.getDayGroups('proj-1')[0].totalStitches).toBe(2);

    // Start timed session and advance 4 more stitches
    store.startSession('proj-1', 2);
    store.recordStitchAdvance('proj-1', 2, 6);
    expect(store.activeStitchCount()).toBe(4);

    // Day total combines daily (0..2) + active timed (2..6) = 6
    expect(store.getDayGroups('proj-1')[0].totalStitches).toBe(6);

    const ended = store.endSession();
    expect(ended).not.toBeNull();
    expect(ended!.stitchCount).toBe(4);
    expect(store.getDayGroups('proj-1')[0].totalStitches).toBe(6);
  });

  it('computes summary stats, milestones, and ETA', () => {
    const summarySvc = TestBed.inject(SessionSummaryService);
    const project = makeProject();
    const today = toLocalDateString();

    const session = {
      id: 's1',
      projectId: project.id,
      kind: 'timed' as const,
      date: today,
      startedAt: new Date().toISOString(),
      endedAt: new Date().toISOString(),
      durationMs: 600_000, // 10 minutes
      ranges: [{ start: 0, end: 8 }], // 2 full rows = 50% of 16 stitches
      stitchCount: 8,
      startCompletedCount: 0,
      endCompletedCount: 8,
      updatedAt: new Date().toISOString(),
    };

    const dayGroups = [
      {
        date: today,
        totalStitches: 8,
        totalDurationMs: 600_000,
        totalXp: 0,
        peakMultiplier: 1,
        ranges: session.ranges,
        sessions: [session],
        startCompletedCount: 0,
        endCompletedCount: 8,
      },
    ];

    const summary = summarySvc.buildForSession(project, session, [session], dayGroups);
    expect(summary.stitchCount).toBe(8);
    expect(summary.minDisplayRow).toBe(1);
    expect(summary.maxDisplayRow).toBe(2);
    expect(summary.completedRowsCount).toBe(2);
    expect(summary.stitchesPerHour).toBe(48);
    expect(summary.progressAfterPct).toBeCloseTo(50, 1);
    expect(summary.etaHours).toBeCloseTo(8 / 48, 3);
    expect(summary.badges.some((b) => b.label === '50%')).toBe(true);
    expect(summary.colorBreakdown.reduce((s, c) => s + c.count, 0)).toBe(8);
    expect(summary.colorBreakdown[0].count).toBeGreaterThanOrEqual(summary.colorBreakdown[1].count);
  });

  it('formats durations and ETAs', () => {
    expect(formatDuration(65_000)).toBe('1m 05s');
    expect(formatEta(0.5)).toBe('~30m left');
    expect(formatEta(2.5)).toBe('~2h 30m left');
  });

  it('logs a manual batch session for a custom range with custom date and zero XP', () => {
    const store = TestBed.inject(SessionStoreService);
    const created = store.logBatchSession({
      projectId: 'proj-1',
      startIndex: 40,
      endIndex: 120,
      date: '2026-11-28',
      durationMs: 3_600_000,
    });

    expect(created).not.toBeNull();
    expect(created!.stitchCount).toBe(80);
    expect(created!.date).toBe('2026-11-28');
    expect(created!.xpEarned).toBe(0);
    expect(created!.durationMs).toBe(3_600_000);
    expect(store.getDayGroups('proj-1')[0].totalStitches).toBe(80);
  });
});
