import { TestBed } from '@angular/core/testing';
import { TapestryProject } from '../models/tapestry.model';
import {
  computeLevelInfo,
  GamificationService,
  getShortRunBonus,
} from './gamification.service';
import { SessionStoreService } from './session-store.service';
import { SupabaseService } from './supabase.service';

function makeMixedProject(): TapestryProject {
  // 10 wide x 6 tall:
  // Row 0 (visual row 5, bottom-up): solid color 0 (easy)
  // Row 1 (visual row 4): 2 colors, 5+5 (easy)
  // Row 2 (visual row 3): alternating 1-stitch confetti! (hardest -> Boss Row)
  // Rows 3-5 (visual rows 2,1,0): solid colors (easy)
  const colors = [
    { id: 'c0', symbol: 'A', hex: '#dc2626', name: 'Red' },
    { id: 'c1', symbol: 'B', hex: '#2563eb', name: 'Blue' },
    { id: 'c2', symbol: 'C', hex: '#16a34a', name: 'Green' },
    { id: 'c3', symbol: 'D', hex: '#eab308', name: 'Yellow' },
  ];
  const grid = [
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, // visual 0 (stitchRow 5)
    1, 1, 1, 1, 1, 1, 1, 1, 1, 1, // visual 1 (stitchRow 4)
    2, 2, 2, 2, 2, 2, 2, 2, 2, 2, // visual 2 (stitchRow 3)
    0, 1, 2, 3, 0, 1, 2, 3, 0, 1, // visual 3 (stitchRow 2 - confetti Boss Row!)
    0, 0, 0, 0, 0, 1, 1, 1, 1, 1, // visual 4 (stitchRow 1)
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, // visual 5 (stitchRow 0)
  ];
  return {
    id: 'game-proj-1',
    name: 'Mixed Tapestry',
    width: 10,
    height: 6,
    colors,
    grid,
    completedCount: 0,
    direction: 'bottom-up-ltr',
    maxChunkStitches: 0,
    queueLength: 5,
    updatedAt: new Date().toISOString(),
  };
}

describe('GamificationService', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
  });

  it('gives higher confetti bonus for shorter color runs', () => {
    expect(getShortRunBonus(1)).toBeGreaterThan(getShortRunBonus(2));
    expect(getShortRunBonus(2)).toBeGreaterThan(getShortRunBonus(3));
    expect(getShortRunBonus(3)).toBeGreaterThan(getShortRunBonus(5));
    expect(getShortRunBonus(5)).toBeGreaterThan(getShortRunBonus(10));
  });

  it('identifies relative Boss Rows by complexity rather than hardcoded thresholds', () => {
    const svc = TestBed.inject(GamificationService);
    const project = makeMixedProject();

    expect(svc.getRowDifficulty(project, 0).isBossRow).toBe(false);
    expect(svc.getRowDifficulty(project, 1).isBossRow).toBe(false);
    expect(svc.getRowDifficulty(project, 2).isBossRow).toBe(true);
  });

  it('builds a Confetti Chain and awards more XP on consecutive 1-stitch color switches', () => {
    const svc = TestBed.inject(GamificationService);
    const project = makeMixedProject();

    // Advance through the confetti Boss Row (stitchRow 2 => indices 20..25)
    project.completedCount = 20;
    const a1 = svc.awardForAdvance(project, 20, 21)!; // 1st stitch of row
    project.completedCount = 21;
    const a2 = svc.awardForAdvance(project, 21, 22)!; // 1st switch (chain 1)
    project.completedCount = 22;
    const a3 = svc.awardForAdvance(project, 22, 23)!; // 2nd consecutive switch (chain 2)
    project.completedCount = 23;
    const a4 = svc.awardForAdvance(project, 23, 24)!; // 3rd consecutive switch (chain 3)

    expect(a2.isBossRow).toBe(true);
    expect(a2.multiplier).toBe(1.5);
    expect(a3.confettiChain).toBe(2);
    expect(a4.confettiChain).toBe(3);
    expect(a4.confettiBonus).toBeGreaterThan(a3.confettiBonus);
    expect(a3.confettiBonus).toBeGreaterThan(a2.confettiBonus);
    expect(a2.totalXp).toBeGreaterThan(a1.totalXp);

    // Undo cleanly reverts XP
    const xpBeforeUndo = svc.totalXp();
    const reverted = svc.undoLastAward();
    expect(reverted).toBe(a4.totalXp);
    expect(svc.totalXp()).toBe(xpBeforeUndo - a4.totalXp);
  });

  it('auto-scales daily goals and quests to pattern width and respects On/Off toggle', () => {
    const svc = TestBed.inject(GamificationService);
    const smallProj = makeMixedProject(); // width 10
    const largeProj = { ...smallProj, id: 'big', width: 400, height: 400 };

    const smallGoal = svc.getEffectiveDailyGoal(smallProj);
    const largeGoal = svc.getEffectiveDailyGoal(largeProj);
    expect(largeGoal.target).toBeGreaterThan(smallGoal.target);

    const smallQuests = svc.getDailyQuests(smallProj);
    const largeQuests = svc.getDailyQuests(largeProj);
    expect(smallQuests.length).toBe(3);
    expect(largeQuests[0].target).toBeGreaterThan(smallQuests[0].target);
    expect(largeQuests[1].target).toBeLessThan(smallQuests[1].target); // fewer rows needed on 400-wide

    // Turning gamification off suppresses awards
    svc.setEnabled(false);
    expect(svc.awardForAdvance(smallProj, 0, 5)).toBeNull();
  });

  it('computes craft levels smoothly', () => {
    expect(computeLevelInfo(0).level).toBe(1);
    expect(computeLevelInfo(250).level).toBe(2);
    expect(computeLevelInfo(1000).level).toBe(3);
  });

  it('scopes XP per account, loads cloud metadata on sign-in, and recovers XP from synced sessions', () => {
    const supabase = TestBed.inject(SupabaseService);
    const sessions = TestBed.inject(SessionStoreService);
    const svc = TestBed.inject(GamificationService);

    // Account A signs in with 4500 XP saved in Supabase user_metadata
    supabase.user.set({
      id: 'acct-a',
      user_metadata: {
        tapestry_gamification: {
          totalXp: 4500,
        },
      },
    } as never);
    TestBed.flushEffects();
    expect(svc.totalXp()).toBe(4500);
    expect(svc.levelInfo().level).toBe(computeLevelInfo(4500).level);

    // Switching to Account B isolates XP cleanly (does not inherit Account A's 4500 XP)
    supabase.user.set({
      id: 'acct-b',
      user_metadata: {},
    } as never);
    TestBed.flushEffects();
    expect(svc.totalXp()).toBe(0);

    // When Account B's synced tapestry_sessions load with 1800 XP, XP is automatically recovered
    sessions.sessions.set([
      {
        id: 's1',
        projectId: 'p1',
        kind: 'daily',
        date: '2026-12-20',
        startedAt: '2026-12-20T01:00:00.000Z',
        endedAt: '2026-12-20T02:00:00.000Z',
        durationMs: 0,
        ranges: [{ start: 0, end: 100 }],
        stitchCount: 100,
        startCompletedCount: 0,
        endCompletedCount: 100,
        xpEarned: 1800,
        updatedAt: '2026-12-20T02:00:00.000Z',
      },
    ]);
    TestBed.flushEffects();
    expect(svc.totalXp()).toBe(1800);
    expect(svc.levelInfo().level).toBe(computeLevelInfo(1800).level);
  });
});
