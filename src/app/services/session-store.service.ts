import { computed, effect, inject, Injectable, signal } from '@angular/core';
import { RealtimeChannel } from '@supabase/supabase-js';
import {
  ActiveSessionState,
  DayGroupSummary,
  SessionKind,
  StitchRange,
  StitchSession,
} from '../models/session.model';
import { SupabaseService } from './supabase.service';

const LOCAL_SESSIONS_KEY = 'tapestry_sessions_v1';
const ACTIVE_SESSION_KEY = 'tapestry_active_session_v1';

interface SupabaseSessionRow {
  id: string;
  user_id?: string;
  project_id: string;
  kind: SessionKind;
  date: string;
  started_at: string;
  ended_at: string | null;
  duration_ms: number;
  ranges: StitchRange[];
  stitch_count: number;
  start_completed_count: number;
  end_completed_count: number;
  updated_at: string;
}

export function toLocalDateString(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function mergeRanges(ranges: StitchRange[]): StitchRange[] {
  const valid = ranges
    .filter((r) => Number.isFinite(r.start) && Number.isFinite(r.end) && r.end > r.start)
    .map((r) => ({ start: Math.floor(r.start), end: Math.floor(r.end) }))
    .sort((a, b) => a.start - b.start || a.end - b.end);

  if (valid.length === 0) return [];
  const merged: StitchRange[] = [{ ...valid[0] }];

  for (let i = 1; i < valid.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = valid[i];
    if (curr.start <= prev.end) {
      prev.end = Math.max(prev.end, curr.end);
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
}

export function addRange(ranges: StitchRange[], start: number, end: number): StitchRange[] {
  if (end <= start) return ranges;
  return mergeRanges([...ranges, { start, end }]);
}

export function subtractRange(ranges: StitchRange[], start: number, end: number): StitchRange[] {
  if (end <= start || ranges.length === 0) return ranges;
  const result: StitchRange[] = [];
  for (const r of ranges) {
    if (r.end <= start || r.start >= end) {
      result.push(r);
    } else {
      if (r.start < start) {
        result.push({ start: r.start, end: start });
      }
      if (r.end > end) {
        result.push({ start: end, end: r.end });
      }
    }
  }
  return result;
}

export function countRanges(ranges: StitchRange[]): number {
  let sum = 0;
  for (const r of ranges) {
    sum += Math.max(0, r.end - r.start);
  }
  return sum;
}

export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

@Injectable({ providedIn: 'root' })
export class SessionStoreService {
  private readonly supabase = inject(SupabaseService);

  readonly sessions = signal<StitchSession[]>([]);
  readonly activeSession = signal<ActiveSessionState | null>(null);
  readonly nowTick = signal<number>(Date.now());
  readonly remoteAvailable = signal<boolean>(true);

  readonly activeElapsedMs = computed(() => {
    const active = this.activeSession();
    if (!active) return 0;
    const now = this.nowTick();
    if (!active.resumedAt) return active.accumulatedMs;
    const delta = Math.max(0, now - new Date(active.resumedAt).getTime());
    return active.accumulatedMs + delta;
  });

  readonly activeStitchCount = computed(() => {
    const active = this.activeSession();
    return active ? countRanges(active.ranges) : 0;
  });

  readonly isActiveRunning = computed(() => {
    const active = this.activeSession();
    return !!active && active.resumedAt !== null;
  });

  private tickInterval: ReturnType<typeof setInterval> | null = null;
  private realtimeChannel: RealtimeChannel | null = null;
  private saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private currentScope = 'guest';

  constructor() {
    this.loadFromLocal('guest');

    effect(() => {
      if (this.isActiveRunning()) {
        this.startTicker();
      } else {
        this.stopTicker();
      }
    });

    effect(() => {
      if (!this.supabase.authReady()) return;

      const userId = this.supabase.user()?.id ?? null;
      const expired = this.supabase.sessionExpired();
      const nextScope = userId
        ? `user_${userId}`
        : expired
          ? `user_${expired.userId}`
          : 'guest';

      for (const timer of this.saveTimers.values()) clearTimeout(timer);
      this.saveTimers.clear();

      if (nextScope !== this.currentScope) {
        this.currentScope = nextScope;
        this.loadFromLocal(nextScope);
      }

      if (this.supabase.isConfigured() && userId) {
        this.remoteAvailable.set(true);
        void this.loadFromSupabase(userId);
        this.subscribeRealtime(userId);
      } else {
        this.unsubscribeRealtime();
      }
    });
  }

  /** Start a timed session for the given project. */
  startSession(projectId: string, currentCompletedCount: number): void {
    const existing = this.activeSession();
    if (existing && existing.projectId === projectId) {
      if (!existing.resumedAt) {
        this.resumeSession();
      }
      return;
    }
    if (existing && existing.projectId !== projectId) {
      this.endSession();
    }

    const now = new Date();
    const state: ActiveSessionState = {
      sessionId: generateUuid(),
      projectId,
      date: toLocalDateString(now),
      startedAt: now.toISOString(),
      accumulatedMs: 0,
      resumedAt: now.toISOString(),
      ranges: [],
      startCompletedCount: currentCompletedCount,
      endCompletedCount: currentCompletedCount,
      xpEarned: 0,
      peakMultiplier: 1,
    };
    this.activeSession.set(state);
    this.nowTick.set(now.getTime());
    this.saveActiveToLocal();
  }

  pauseSession(): void {
    const active = this.activeSession();
    if (!active || !active.resumedAt) return;
    const now = Date.now();
    const delta = Math.max(0, now - new Date(active.resumedAt).getTime());
    this.activeSession.set({
      ...active,
      accumulatedMs: active.accumulatedMs + delta,
      resumedAt: null,
    });
    this.nowTick.set(now);
    this.saveActiveToLocal();
  }

  resumeSession(): void {
    const active = this.activeSession();
    if (!active || active.resumedAt) return;
    const now = new Date();
    this.activeSession.set({
      ...active,
      resumedAt: now.toISOString(),
    });
    this.nowTick.set(now.getTime());
    this.saveActiveToLocal();
  }

  /** Ends the active timed session, persists it if any stitches or >= 5s elapsed, and returns it. */
  endSession(): StitchSession | null {
    const active = this.activeSession();
    if (!active) return null;

    const now = new Date();
    let durationMs = active.accumulatedMs;
    if (active.resumedAt) {
      durationMs += Math.max(0, now.getTime() - new Date(active.resumedAt).getTime());
    }

    const ranges = mergeRanges(active.ranges);
    const stitchCount = countRanges(ranges);

    this.activeSession.set(null);
    this.saveActiveToLocal();

    // Discard accidental empty instant start/stop clicks
    if (stitchCount === 0 && durationMs < 5000) {
      return null;
    }

    const session: StitchSession = {
      id: active.sessionId,
      projectId: active.projectId,
      kind: 'timed',
      date: active.date,
      startedAt: active.startedAt,
      endedAt: now.toISOString(),
      durationMs: Math.round(durationMs),
      ranges,
      stitchCount,
      startCompletedCount: active.startCompletedCount,
      endCompletedCount: active.endCompletedCount,
      xpEarned: active.xpEarned ?? 0,
      peakMultiplier: active.peakMultiplier ?? 1,
      updatedAt: now.toISOString(),
    };

    this.sessions.update((list) => [session, ...list]);
    this.saveSessionsToLocal();
    this.syncSessionToSupabase(session);
    return session;
  }

  /** Logs a manual batch session for an arbitrary stitch range [startIndex, endIndex) with zero XP. */
  logBatchSession(params: {
    projectId: string;
    startIndex: number;
    endIndex: number;
    date?: string;
    durationMs?: number;
  }): StitchSession | null {
    const start = Math.max(0, Math.floor(Math.min(params.startIndex, params.endIndex)));
    const end = Math.max(0, Math.floor(Math.max(params.startIndex, params.endIndex)));
    if (end <= start) return null;

    const today = toLocalDateString();
    const date = params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : today;
    const durationMs = Math.max(0, Math.round(params.durationMs ?? 0));

    const now = new Date();
    let endedAtDate = now;
    if (date !== today) {
      const [y, m, d] = date.split('-').map(Number);
      endedAtDate = new Date(y, m - 1, d, 12, 0, 0);
    }
    const startedAtDate = new Date(endedAtDate.getTime() - durationMs);

    const ranges = mergeRanges([{ start, end }]);
    const session: StitchSession = {
      id: generateUuid(),
      projectId: params.projectId,
      kind: 'timed',
      date,
      startedAt: startedAtDate.toISOString(),
      endedAt: endedAtDate.toISOString(),
      durationMs,
      ranges,
      stitchCount: countRanges(ranges),
      startCompletedCount: start,
      endCompletedCount: end,
      xpEarned: 0,
      peakMultiplier: 1,
      updatedAt: now.toISOString(),
    };

    this.sessions.update((list) => [session, ...list]);
    this.saveSessionsToLocal();
    this.syncSessionToSupabase(session);
    return session;
  }

  /** Discard active session without saving a timed record (moves any stitches to today's daily log). */
  discardActiveSession(): void {
    const active = this.activeSession();
    if (!active) return;

    if (active.ranges.length > 0) {
      for (const r of active.ranges) {
        this.recordToDaily(active.projectId, r.start, r.end, active.date);
      }
    }

    this.activeSession.set(null);
    this.saveActiveToLocal();
  }

  /** Called when user advances stitches normally (not via canvas jump). */
  recordStitchAdvance(
    projectId: string,
    prevCount: number,
    newCount: number,
    xpDelta = 0,
    multiplier = 1,
  ): void {
    if (newCount <= prevCount) return;

    const active = this.activeSession();
    if (active && active.projectId === projectId && active.resumedAt !== null) {
      const updatedRanges = addRange(active.ranges, prevCount, newCount);
      this.activeSession.set({
        ...active,
        ranges: updatedRanges,
        endCompletedCount: newCount,
        xpEarned: (active.xpEarned ?? 0) + xpDelta,
        peakMultiplier: Math.max(active.peakMultiplier ?? 1, multiplier),
      });
      this.saveActiveToLocal();
      return;
    }

    this.recordToDaily(projectId, prevCount, newCount, toLocalDateString(), xpDelta, multiplier);
  }

  /** Called when user undoes a normal stitch advance (not a canvas jump). */
  recordStitchUndo(
    projectId: string,
    fromCount: number,
    toCount: number,
    xpRevert = 0,
  ): void {
    if (toCount >= fromCount) return;

    const active = this.activeSession();
    if (active && active.projectId === projectId) {
      const nextRanges = subtractRange(active.ranges, toCount, fromCount);
      if (countRanges(nextRanges) !== countRanges(active.ranges)) {
        this.activeSession.set({
          ...active,
          ranges: nextRanges,
          endCompletedCount: toCount,
          xpEarned: Math.max(0, (active.xpEarned ?? 0) - xpRevert),
        });
        this.saveActiveToLocal();
        return;
      }
    }

    // Otherwise subtract from today's daily entry if present
    const today = toLocalDateString();
    const daily = this.sessions().find(
      (s) => s.projectId === projectId && s.kind === 'daily' && s.date === today,
    );
    if (!daily) return;

    const nextRanges = subtractRange(daily.ranges, toCount, fromCount);
    const nextCount = countRanges(nextRanges);
    if (nextCount === daily.stitchCount) return;

    const nowIso = new Date().toISOString();
    if (nextCount === 0) {
      this.deleteSession(daily.id);
    } else {
      const updated: StitchSession = {
        ...daily,
        ranges: nextRanges,
        stitchCount: nextCount,
        endCompletedCount: toCount,
        xpEarned: Math.max(0, (daily.xpEarned ?? 0) - xpRevert),
        endedAt: nowIso,
        updatedAt: nowIso,
      };
      this.sessions.update((list) => list.map((s) => (s.id === updated.id ? updated : s)));
      this.saveSessionsToLocal();
      this.syncSessionToSupabase(updated);
    }
  }

  deleteSession(sessionId: string): void {
    this.sessions.update((list) => list.filter((s) => s.id !== sessionId));
    this.saveSessionsToLocal();

    const client = this.supabase.getClient();
    if (client && this.supabase.isConfigured() && this.remoteAvailable()) {
      client
        .from('tapestry_sessions')
        .delete()
        .eq('id', sessionId)
        .then(({ error }) => {
          if (error && this.isMissingTableError(error)) {
            this.remoteAvailable.set(false);
          }
        });
    }
  }

  deleteProjectSessions(projectId: string): void {
    const active = this.activeSession();
    if (active && active.projectId === projectId) {
      this.activeSession.set(null);
      this.saveActiveToLocal();
    }
    this.sessions.update((list) => list.filter((s) => s.projectId !== projectId));
    this.saveSessionsToLocal();
  }

  /** Returns all saved sessions for a project (excluding the still-running active session). */
  getProjectSessions(projectId: string): StitchSession[] {
    return this.sessions()
      .filter((s) => s.projectId === projectId)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }

  /** Groups all sessions (including live active session if it has stitches) by local calendar date. */
  getDayGroups(projectId: string): DayGroupSummary[] {
    const list = this.getProjectSessions(projectId);
    const active = this.activeSession();
    const byDate = new Map<string, StitchSession[]>();

    for (const s of list) {
      const arr = byDate.get(s.date) ?? [];
      arr.push(s);
      byDate.set(s.date, arr);
    }

    // Include active session stitches in today's group preview if it belongs to this project
    let activePseudo: StitchSession | null = null;
    if (active && active.projectId === projectId && active.ranges.length > 0) {
      activePseudo = {
        id: active.sessionId,
        projectId: active.projectId,
        kind: 'timed',
        date: active.date,
        startedAt: active.startedAt,
        endedAt: null,
        durationMs: this.activeElapsedMs(),
        ranges: mergeRanges(active.ranges),
        stitchCount: countRanges(active.ranges),
        startCompletedCount: active.startCompletedCount,
        endCompletedCount: active.endCompletedCount,
        xpEarned: active.xpEarned ?? 0,
        peakMultiplier: active.peakMultiplier ?? 1,
        updatedAt: new Date().toISOString(),
      };
      const arr = byDate.get(active.date) ?? [];
      arr.unshift(activePseudo);
      byDate.set(active.date, arr);
    }

    const groups: DayGroupSummary[] = [];
    for (const [date, items] of byDate.entries()) {
      const allRanges = mergeRanges(items.flatMap((i) => i.ranges));
      const totalStitches = countRanges(allRanges);
      if (totalStitches === 0 && items.every((i) => i.durationMs === 0)) continue;

      const totalDurationMs = items.reduce((acc, i) => acc + i.durationMs, 0);
      const totalXp = items.reduce((acc, i) => acc + (i.xpEarned ?? 0), 0);
      const peakMultiplier = Math.max(1, ...items.map((i) => i.peakMultiplier ?? 1));
      const sortedAsc = [...items].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
      const startCompletedCount = sortedAsc[0]?.startCompletedCount ?? 0;
      const endCompletedCount = sortedAsc[sortedAsc.length - 1]?.endCompletedCount ?? 0;

      groups.push({
        date,
        totalStitches,
        totalDurationMs,
        totalXp,
        peakMultiplier,
        ranges: allRanges,
        sessions: items,
        startCompletedCount,
        endCompletedCount,
      });
    }

    return groups.sort((a, b) => b.date.localeCompare(a.date));
  }

  private recordToDaily(
    projectId: string,
    prevCount: number,
    newCount: number,
    date: string,
    xpDelta = 0,
    multiplier = 1,
  ): void {
    const nowIso = new Date().toISOString();
    const existing = this.sessions().find(
      (s) => s.projectId === projectId && s.kind === 'daily' && s.date === date,
    );

    if (existing) {
      const ranges = addRange(existing.ranges, prevCount, newCount);
      const updated: StitchSession = {
        ...existing,
        ranges,
        stitchCount: countRanges(ranges),
        endCompletedCount: newCount,
        xpEarned: (existing.xpEarned ?? 0) + xpDelta,
        peakMultiplier: Math.max(existing.peakMultiplier ?? 1, multiplier),
        endedAt: nowIso,
        updatedAt: nowIso,
      };
      this.sessions.update((list) => list.map((s) => (s.id === updated.id ? updated : s)));
      this.saveSessionsToLocal();
      this.syncSessionToSupabase(updated);
    } else {
      const ranges = addRange([], prevCount, newCount);
      const created: StitchSession = {
        id: generateUuid(),
        projectId,
        kind: 'daily',
        date,
        startedAt: nowIso,
        endedAt: nowIso,
        durationMs: 0,
        ranges,
        stitchCount: countRanges(ranges),
        startCompletedCount: prevCount,
        endCompletedCount: newCount,
        xpEarned: xpDelta,
        peakMultiplier: multiplier,
        updatedAt: nowIso,
      };
      this.sessions.update((list) => [created, ...list]);
      this.saveSessionsToLocal();
      this.syncSessionToSupabase(created);
    }
  }

  private startTicker(): void {
    if (this.tickInterval) return;
    this.tickInterval = setInterval(() => {
      this.nowTick.set(Date.now());
    }, 1000);
  }

  private stopTicker(): void {
    if (this.tickInterval) {
      clearInterval(this.tickInterval);
      this.tickInterval = null;
    }
  }

  private sessionsKey(scope: string): string {
    return scope === 'guest' ? LOCAL_SESSIONS_KEY : `${LOCAL_SESSIONS_KEY}_${scope}`;
  }

  private activeSessionKey(scope: string): string {
    return scope === 'guest' ? ACTIVE_SESSION_KEY : `${ACTIVE_SESSION_KEY}_${scope}`;
  }

  private saveSessionsToLocal(scope = this.currentScope): void {
    try {
      localStorage.setItem(this.sessionsKey(scope), JSON.stringify(this.sessions()));
    } catch {
      // Storage quota exceeded — ignore gracefully
    }
  }

  private saveActiveToLocal(scope = this.currentScope): void {
    try {
      const active = this.activeSession();
      if (active) {
        localStorage.setItem(this.activeSessionKey(scope), JSON.stringify(active));
      } else {
        localStorage.removeItem(this.activeSessionKey(scope));
      }
    } catch {
      // Ignore storage errors
    }
  }

  private loadFromLocal(scope = this.currentScope): void {
    try {
      const raw = localStorage.getItem(this.sessionsKey(scope));
      if (raw) {
        const parsed = JSON.parse(raw) as StitchSession[];
        this.sessions.set(Array.isArray(parsed) ? parsed : []);
      } else {
        this.sessions.set([]);
      }
    } catch {
      this.sessions.set([]);
    }

    try {
      const rawActive = localStorage.getItem(this.activeSessionKey(scope));
      if (rawActive) {
        const parsed = JSON.parse(rawActive) as ActiveSessionState;
        this.activeSession.set(parsed && parsed.sessionId && parsed.projectId ? parsed : null);
      } else {
        this.activeSession.set(null);
      }
    } catch {
      this.activeSession.set(null);
    }
  }

  private syncSessionToSupabase(session: StitchSession): void {
    const client = this.supabase.getClient();
    if (!client || !this.supabase.isConfigured() || !this.remoteAvailable()) return;

    const existingTimer = this.saveTimers.get(session.id);
    if (existingTimer) clearTimeout(existingTimer);

    const timer = setTimeout(async () => {
      this.saveTimers.delete(session.id);
      const { error } = await client
        .from('tapestry_sessions')
        .upsert(this.toSupabaseRow(session), { onConflict: 'id' });
      if (error && this.isMissingTableError(error)) {
        this.remoteAvailable.set(false);
      }
    }, 500);

    this.saveTimers.set(session.id, timer);
  }

  private async loadFromSupabase(userId: string): Promise<void> {
    const client = this.supabase.getClient();
    if (!client || !this.supabase.isConfigured()) return;

    const scope = `user_${userId}`;
    const { data, error } = await client
      .from('tapestry_sessions')
      .select('*')
      .eq('user_id', userId)
      .order('started_at', { ascending: false });

    if (this.currentScope !== scope) return;

    if (error) {
      if (this.isMissingTableError(error)) {
        this.remoteAvailable.set(false);
      }
      return;
    }

    const remote = ((data ?? []) as SupabaseSessionRow[]).map((r) => this.fromSupabaseRow(r));
    const localSessions = this.sessions();
    const localById = new Map(localSessions.map((s) => [s.id, s]));
    const mergedMap = new Map<string, StitchSession>();

    for (const r of remote) {
      const local = localById.get(r.id);
      if (local && local.updatedAt > r.updatedAt) {
        mergedMap.set(local.id, local);
        this.syncSessionToSupabase(local);
      } else {
        mergedMap.set(r.id, r);
      }
    }
    for (const local of localSessions) {
      if (!mergedMap.has(local.id)) {
        mergedMap.set(local.id, local);
        this.syncSessionToSupabase(local);
      }
    }

    this.sessions.set(
      Array.from(mergedMap.values()).sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
    );
    this.saveSessionsToLocal(scope);
  }

  private subscribeRealtime(userId: string): void {
    const client = this.supabase.getClient();
    if (!client) return;
    this.unsubscribeRealtime();

    this.realtimeChannel = client
      .channel(`tapestry_sessions:${userId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'tapestry_sessions',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const deletedId = (payload.old as { id?: string })?.id;
            if (deletedId) {
              this.sessions.update((list) => list.filter((s) => s.id !== deletedId));
              this.saveSessionsToLocal();
            }
          } else if (payload.new) {
            const incoming = this.fromSupabaseRow(payload.new as SupabaseSessionRow);
            this.sessions.update((list) => {
              const exists = list.some((s) => s.id === incoming.id);
              if (!exists) return [incoming, ...list];
              return list.map((s) =>
                s.id === incoming.id && incoming.updatedAt > s.updatedAt ? incoming : s,
              );
            });
            this.saveSessionsToLocal();
          }
        },
      )
      .subscribe();
  }

  private unsubscribeRealtime(): void {
    const client = this.supabase.getClient();
    if (client && this.realtimeChannel) {
      client.removeChannel(this.realtimeChannel);
      this.realtimeChannel = null;
    }
  }

  private isMissingTableError(error: { code?: string; message?: string }): boolean {
    return (
      error.code === '42P01' ||
      error.code === 'PGRST205' ||
      (error.message?.toLowerCase().includes('tapestry_sessions') ?? false)
    );
  }

  private toSupabaseRow(s: StitchSession): SupabaseSessionRow {
    const userId = this.supabase.getUserId();
    return {
      id: s.id,
      ...(userId ? { user_id: userId } : {}),
      project_id: s.projectId,
      kind: s.kind,
      date: s.date,
      started_at: s.startedAt,
      ended_at: s.endedAt,
      duration_ms: s.durationMs,
      ranges: s.ranges,
      stitch_count: s.stitchCount,
      start_completed_count: s.startCompletedCount,
      end_completed_count: s.endCompletedCount,
      updated_at: s.updatedAt,
    };
  }

  private fromSupabaseRow(r: SupabaseSessionRow): StitchSession {
    return {
      id: r.id,
      projectId: r.project_id,
      kind: r.kind,
      date: r.date,
      startedAt: r.started_at,
      endedAt: r.ended_at,
      durationMs: Number(r.duration_ms) || 0,
      ranges: Array.isArray(r.ranges) ? mergeRanges(r.ranges) : [],
      stitchCount: Number(r.stitch_count) || 0,
      startCompletedCount: Number(r.start_completed_count) || 0,
      endCompletedCount: Number(r.end_completed_count) || 0,
      updatedAt: r.updated_at,
    };
  }
}
