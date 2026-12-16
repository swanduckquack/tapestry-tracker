import { computed, effect, inject, Injectable, signal } from '@angular/core';
import { RealtimeChannel } from '@supabase/supabase-js';
import {
  CraftMode,
  StitchColor,
  StitchDirection,
  TapestryProject,
  TrackingMode,
} from '../models/tapestry.model';
import { GamificationService } from './gamification.service';
import { SectionEngineService } from './section-engine.service';
import { SessionStoreService } from './session-store.service';
import { SupabaseService } from './supabase.service';

const LOCAL_PROJECTS_KEY = 'tapestry_projects_v1';
const ACTIVE_PROJECT_KEY = 'tapestry_active_project_id';
const DIRTY_PROJECTS_KEY = 'tapestry_dirty_projects_v1';
const CM_PER_STITCH_KEY = 'tapestry_cm_per_stitch';
const ROW_CELEBRATION_KEY = 'tapestry_row_celebration';

interface StoredProjectDto {
  id: string;
  name: string;
  width: number;
  height: number;
  colors: StitchColor[];
  gridRle: number[];
  completedCount: number;
  direction: StitchDirection;
  maxChunkStitches: number;
  queueLength: number;
  craftMode?: CraftMode;
  trackingMode?: TrackingMode;
  updatedAt: string;
}

interface SupabaseRow {
  id: string;
  user_id?: string;
  name: string;
  width: number;
  height: number;
  colors: StitchColor[];
  grid_rle: number[];
  completed_count: number;
  direction: StitchDirection;
  max_chunk_stitches: number;
  queue_length: number;
  craft_mode?: CraftMode;
  tracking_mode?: TrackingMode;
  updated_at: string;
}

@Injectable({ providedIn: 'root' })
export class ProjectStoreService {
  private readonly engine = inject(SectionEngineService);
  private readonly supabase = inject(SupabaseService);
  private readonly sessionStore = inject(SessionStoreService);
  private readonly gamification = inject(GamificationService);

  readonly projects = signal<TapestryProject[]>([]);
  readonly activeProjectId = signal<string | null>(null);
  readonly undoStack = signal<Array<{ count: number; isJump: boolean }>>([]);
  readonly syncStatus = signal<'local' | 'syncing' | 'synced' | 'error'>('local');
  readonly syncError = signal<string | null>(null);
  readonly cmPerStitch = signal<number>(this.loadCmPerStitch());
  readonly rowCelebrationEnabled = signal<boolean>(this.loadRowCelebrationEnabled());
  readonly rowCompletedEvent = signal<{
    completedRow: number;
    completedVisualRow: number;
    nextRow: number | null;
    nextDir: 'rtl' | 'ltr' | null;
    seq: number;
  } | null>(null);
  private rowEventSeq = 0;

  readonly activeProject = computed(() => {
    const id = this.activeProjectId();
    return this.projects().find((p) => p.id === id) ?? null;
  });

  readonly upcomingSections = computed(() => {
    const project = this.activeProject();
    if (!project) return [];
    return this.engine.getUpcomingSections(project);
  });

  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private realtimeChannel: RealtimeChannel | null = null;
  private currentScope = 'guest';

  constructor() {
    this.loadFromLocal('guest');

    effect(() => {
      if (!this.supabase.authReady()) return;

      const userId = this.supabase.user()?.id ?? null;
      const expired = this.supabase.sessionExpired();
      // If a session expired unexpectedly, keep that user's workspace on screen so
      // their edits keep saving into their account's local cache until they sign back in.
      const nextScope = userId
        ? `user_${userId}`
        : expired
          ? `user_${expired.userId}`
          : 'guest';

      if (this.saveTimer) {
        clearTimeout(this.saveTimer);
        this.saveTimer = null;
      }

      if (nextScope !== this.currentScope) {
        this.currentScope = nextScope;
        this.undoStack.set([]);
        this.loadFromLocal(nextScope);
      }

      if (this.supabase.isConfigured() && userId) {
        void this.loadFromSupabase(userId);
        this.subscribeRealtime(userId);
      } else {
        this.unsubscribeRealtime();
        if (expired) {
          this.syncStatus.set('error');
          this.syncError.set('Session expired — sign in to sync local changes.');
        } else {
          this.syncError.set(null);
          this.syncStatus.set('local');
        }
      }
    });

    // Retry unsynced local changes automatically when connection returns
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        const userId = this.supabase.getUserId();
        if (userId && this.supabase.isConfigured()) {
          void this.flushDirtyProjects(userId);
        }
      });
    }
  }

  addProject(project: TapestryProject): void {
    this.projects.update((list) => [project, ...list]);
    this.activeProjectId.set(project.id);
    this.undoStack.set([]);
    this.persistAll(project, true);
  }

  selectProject(id: string): void {
    this.activeProjectId.set(id);
    this.undoStack.set([]);
    localStorage.setItem(this.activeProjectKey(this.currentScope), id);
  }

  renameProject(id: string, name: string): void {
    const clean = name.trim();
    if (!clean) return;
    const target = this.projects().find((p) => p.id === id);
    if (!target) return;
    const updated: TapestryProject = {
      ...target,
      name: clean,
      updatedAt: new Date().toISOString(),
    };
    this.projects.update((list) => list.map((p) => (p.id === id ? updated : p)));
    this.persistAll(updated, true);
  }

  renameActiveProject(name: string): void {
    const active = this.activeProject();
    if (active) this.renameProject(active.id, name);
  }

  /** Replaces the active project's grid, dimensions, and colors while preserving progress & sessions. */
  replaceActivePattern(next: Pick<TapestryProject, 'width' | 'height' | 'colors' | 'grid'>): void {
    const current = this.activeProject();
    if (!current) return;
    const total = next.width * next.height;
    const updated: TapestryProject = {
      ...current,
      width: next.width,
      height: next.height,
      colors: next.colors,
      grid: next.grid,
      completedCount: Math.min(current.completedCount, total),
      updatedAt: new Date().toISOString(),
    };
    this.undoStack.set([]);
    this.projects.update((list) => list.map((p) => (p.id === updated.id ? updated : p)));
    this.persistAll(updated, true);
  }

  deleteProject(id: string): void {
    this.projects.update((list) => list.filter((p) => p.id !== id));
    this.sessionStore.deleteProjectSessions(id);
    if (this.activeProjectId() === id) {
      const next = this.projects()[0]?.id ?? null;
      this.activeProjectId.set(next);
      if (next) {
        localStorage.setItem(this.activeProjectKey(this.currentScope), next);
      } else {
        localStorage.removeItem(this.activeProjectKey(this.currentScope));
      }
    }
    this.undoStack.set([]);
    this.saveToLocal();

    const client = this.supabase.getClient();
    const userId = this.supabase.getUserId();
    if (client && this.supabase.isConfigured() && userId) {
      client
        .from('tapestry_projects')
        .delete()
        .eq('id', id)
        .eq('user_id', userId)
        .then(({ error }) => {
          if (error) {
            this.syncError.set(error.message);
            this.syncStatus.set('error');
          }
        });
    }
  }

  completeCurrentSection(): void {
    const project = this.activeProject();
    const sections = this.upcomingSections();
    if (!project || sections.length === 0) return;

    const current = sections[0];
    const prevCount = project.completedCount;
    this.undoStack.update((stack) => [...stack.slice(-49), { count: prevCount, isJump: false }]);
    this.patchActiveProject({ completedCount: current.endIndex });
    const award = this.gamification.awardForAdvance(project, prevCount, current.endIndex);
    this.sessionStore.recordStitchAdvance(
      project.id,
      prevCount,
      current.endIndex,
      award?.totalXp ?? 0,
      award?.multiplier ?? 1,
    );
    this.checkRowCompletion(project, prevCount, current.endIndex);
  }

  completeCurrentRow(): void {
    const project = this.activeProject();
    if (!project) return;
    const total = project.width * project.height;
    if (project.completedCount >= total || project.width <= 0) return;
    const nextRowEnd = Math.min(
      total,
      (Math.floor(project.completedCount / project.width) + 1) * project.width,
    );
    this.advanceToCount(nextRowEnd);
  }

  advanceStitches(count: number): void {
    const project = this.activeProject();
    const sections = this.upcomingSections();
    if (!project || sections.length === 0 || count <= 0) return;

    const current = sections[0];
    const prevCount = project.completedCount;
    const target = Math.min(current.endIndex, prevCount + count);
    if (target === prevCount) return;

    this.undoStack.update((stack) => [...stack.slice(-49), { count: prevCount, isJump: false }]);
    this.patchActiveProject({ completedCount: target });
    const award = this.gamification.awardForAdvance(project, prevCount, target);
    this.sessionStore.recordStitchAdvance(
      project.id,
      prevCount,
      target,
      award?.totalXp ?? 0,
      award?.multiplier ?? 1,
    );
    this.checkRowCompletion(project, prevCount, target);
  }

  advanceToCount(targetCount: number): void {
    const project = this.activeProject();
    if (!project) return;
    const total = project.width * project.height;
    const prevCount = project.completedCount;
    const clamped = Math.max(prevCount, Math.min(total, targetCount));
    if (clamped <= prevCount) return;

    this.undoStack.update((stack) => [...stack.slice(-49), { count: prevCount, isJump: false }]);
    this.patchActiveProject({ completedCount: clamped });
    const award = this.gamification.awardForAdvance(project, prevCount, clamped);
    this.sessionStore.recordStitchAdvance(
      project.id,
      prevCount,
      clamped,
      award?.totalXp ?? 0,
      award?.multiplier ?? 1,
    );
    this.checkRowCompletion(project, prevCount, clamped);
  }

  private checkRowCompletion(project: TapestryProject, prevCount: number, newCount: number): void {
    if (!this.rowCelebrationEnabled()) return;

    const prevRowIdx = Math.floor(prevCount / project.width);
    const nextRowIdx = Math.floor(newCount / project.width);
    if (nextRowIdx <= prevRowIdx) return;

    const total = project.width * project.height;
    const completedRow = prevRowIdx + 1;
    const isBottomUp = project.direction.startsWith('bottom-up');
    const completedVisualRow = isBottomUp ? project.height - 1 - prevRowIdx : prevRowIdx;

    let nextRow: number | null = null;
    let nextDir: 'rtl' | 'ltr' | null = null;

    if (newCount < total) {
      const nextCell = this.engine.linearToCell(
        newCount,
        project.width,
        project.height,
        project.direction,
      );
      nextRow = nextRowIdx + 1;
      nextDir = nextCell.rowDirection;
    }

    this.rowCompletedEvent.set({
      completedRow,
      completedVisualRow,
      nextRow,
      nextDir,
      seq: ++this.rowEventSeq,
    });

    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      // Rhythmic triple cascade pulse matching the downward glow wave
      navigator.vibrate([14, 28, 20, 28, 34]);
    }
  }

  undo(): void {
    const project = this.activeProject();
    const stack = this.undoStack();
    if (!project || stack.length === 0) return;

    const entry = stack[stack.length - 1];
    const currentCount = project.completedCount;
    this.undoStack.set(stack.slice(0, -1));
    this.patchActiveProject({ completedCount: entry.count });
    if (!entry.isJump && entry.count < currentCount) {
      const revertedXp = this.gamification.undoLastAward();
      this.sessionStore.recordStitchUndo(project.id, currentCount, entry.count, revertedXp);
    }
  }

  jumpToCount(targetCount: number): void {
    const project = this.activeProject();
    if (!project) return;
    const clamped = Math.max(0, Math.min(targetCount, project.width * project.height));
    this.undoStack.update((stack) => [
      ...stack.slice(-49),
      { count: project.completedCount, isJump: true },
    ]);
    this.patchActiveProject({ completedCount: clamped });
  }

  /** Advances progress only if targetCount is ahead of current completedCount (for batch logging). */
  advanceProgressIfAhead(targetCount: number): void {
    const project = this.activeProject();
    if (!project) return;
    const clamped = Math.max(0, Math.min(targetCount, project.width * project.height));
    if (clamped <= project.completedCount) return;
    this.jumpToCount(clamped);
  }

  updateProjectSettings(patch: {
    direction?: StitchDirection;
    maxChunkStitches?: number;
    queueLength?: number;
    craftMode?: CraftMode;
    trackingMode?: TrackingMode;
    name?: string;
  }): void {
    this.patchActiveProject(patch);
  }

  setCmPerStitch(cm: number): void {
    const clean = Math.max(0, Math.min(50, Number.isFinite(cm) ? cm : 0));
    this.cmPerStitch.set(clean);
    localStorage.setItem(CM_PER_STITCH_KEY, String(clean));
  }

  setRowCelebrationEnabled(enabled: boolean): void {
    this.rowCelebrationEnabled.set(enabled);
    localStorage.setItem(ROW_CELEBRATION_KEY, String(enabled));
  }

  private loadCmPerStitch(): number {
    const raw = Number(localStorage.getItem(CM_PER_STITCH_KEY));
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  }

  private loadRowCelebrationEnabled(): boolean {
    const raw = localStorage.getItem(ROW_CELEBRATION_KEY);
    return raw === null ? true : raw === 'true';
  }

  renameColor(colorId: string, newName: string): void {
    const project = this.activeProject();
    if (!project) return;
    const colors = project.colors.map((c) => (c.id === colorId ? { ...c, name: newName } : c));
    this.patchActiveProject({ colors });
  }

  updateColorHex(colorId: string, hex: string): void {
    const project = this.activeProject();
    if (!project) return;
    const normalized = hex.startsWith('#') ? hex.toLowerCase() : `#${hex.toLowerCase()}`;
    if (!/^#[0-9a-f]{6}$/.test(normalized)) return;
    const colors = project.colors.map((c) =>
      c.id === colorId
        ? { ...c, originalHex: c.originalHex ?? c.hex, hex: normalized }
        : c,
    );
    this.patchActiveProject({ colors });
  }

  resetColorHex(colorId: string): void {
    const project = this.activeProject();
    if (!project) return;
    const colors = project.colors.map((c) =>
      c.id === colorId && c.originalHex ? { ...c, hex: c.originalHex } : c,
    );
    this.patchActiveProject({ colors });
  }

  resetAllColors(): void {
    const project = this.activeProject();
    if (!project) return;
    const colors = project.colors.map((c) =>
      c.originalHex ? { ...c, hex: c.originalHex } : c,
    );
    this.patchActiveProject({ colors });
  }

  mergeColors(sourceColorId: string, targetColorId: string | undefined): void {
    const project = this.activeProject();
    if (!project || sourceColorId === targetColorId) return;
    const colors = project.colors.map((c) =>
      c.id === sourceColorId ? { ...c, mergedIntoId: targetColorId || undefined } : c,
    );
    this.patchActiveProject({ colors });
  }

  private patchActiveProject(patch: Partial<TapestryProject>): void {
    const current = this.activeProject();
    if (!current) return;

    const updated: TapestryProject = {
      ...current,
      ...patch,
      updatedAt: new Date().toISOString(),
    };

    this.projects.update((list) => list.map((p) => (p.id === updated.id ? updated : p)));
    this.persistAll(updated);
  }

  private persistAll(changedProject: TapestryProject, immediate = false): void {
    this.saveToLocal();
    if (this.currentScope !== 'guest') {
      this.markDirty(changedProject.id, this.currentScope);
    }

    const client = this.supabase.getClient();
    const userId = this.supabase.getUserId();
    if (!client || !this.supabase.isConfigured() || !userId) return;

    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.syncStatus.set('syncing');
    this.syncError.set(null);

    const scope = `user_${userId}`;
    const runUpsert = async () => {
      const errorMsg = await this.upsertProjectRow(changedProject, userId);
      if (!errorMsg) {
        this.clearDirty(changedProject.id, scope);
      }
      this.syncError.set(errorMsg);
      this.syncStatus.set(errorMsg ? 'error' : 'synced');
    };

    if (immediate) {
      void runUpsert();
    } else {
      this.saveTimer = setTimeout(() => void runUpsert(), 450);
    }
  }

  private async upsertProjectRow(
    project: TapestryProject,
    userId: string,
    allowAuthRetry = true,
  ): Promise<string | null> {
    const client = this.supabase.getClient();
    if (!client) return null;

    const row = this.toSupabaseRow(project, userId);
    const { error } = await client.from('tapestry_projects').upsert(row, { onConflict: 'id' });
    if (!error) return null;

    const msg = error.message ?? '';
    // If JWT expired, try refreshing session once and retry
    if (
      allowAuthRetry &&
      (error.code === 'PGRST301' ||
        msg.toLowerCase().includes('jwt') ||
        msg.toLowerCase().includes('unauthorized') ||
        msg.toLowerCase().includes('row-level security'))
    ) {
      const refreshed = await this.supabase.refreshSession();
      if (refreshed) {
        return this.upsertProjectRow(project, userId, false);
      }
      return 'Session expired — sign in to sync local changes.';
    }

    // Fallback if Supabase table hasn't had craft_mode / tracking_mode columns added yet
    if (msg.includes('craft_mode') || msg.includes('tracking_mode') || error.code === 'PGRST204') {
      const { craft_mode: _cm, tracking_mode: _tm, ...legacyRow } = row;
      const retry = await client.from('tapestry_projects').upsert(legacyRow, { onConflict: 'id' });
      return retry.error ? retry.error.message : null;
    }

    return error.message;
  }

  private projectsKey(scope: string): string {
    return scope === 'guest' ? LOCAL_PROJECTS_KEY : `${LOCAL_PROJECTS_KEY}_${scope}`;
  }

  private activeProjectKey(scope: string): string {
    return scope === 'guest' ? ACTIVE_PROJECT_KEY : `${ACTIVE_PROJECT_KEY}_${scope}`;
  }

  private dirtyKey(scope: string): string {
    return `${DIRTY_PROJECTS_KEY}_${scope}`;
  }

  private getDirtySet(scope: string): Set<string> {
    try {
      const raw = localStorage.getItem(this.dirtyKey(scope));
      if (!raw) return new Set();
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? new Set(parsed.filter((x) => typeof x === 'string')) : new Set();
    } catch {
      return new Set();
    }
  }

  private markDirty(id: string, scope: string): void {
    try {
      const set = this.getDirtySet(scope);
      set.add(id);
      localStorage.setItem(this.dirtyKey(scope), JSON.stringify([...set]));
    } catch {
      // Ignore storage errors
    }
  }

  private clearDirty(id: string, scope: string): void {
    try {
      const set = this.getDirtySet(scope);
      if (set.delete(id)) {
        localStorage.setItem(this.dirtyKey(scope), JSON.stringify([...set]));
      }
    } catch {
      // Ignore storage errors
    }
  }

  private async flushDirtyProjects(userId: string): Promise<void> {
    const scope = `user_${userId}`;
    const dirty = this.getDirtySet(scope);
    if (dirty.size === 0) return;

    this.syncStatus.set('syncing');
    let lastError: string | null = null;
    for (const proj of this.projects()) {
      if (!dirty.has(proj.id)) continue;
      const err = await this.upsertProjectRow(proj, userId);
      if (!err) {
        this.clearDirty(proj.id, scope);
      } else {
        lastError = err;
      }
    }
    this.syncError.set(lastError);
    this.syncStatus.set(lastError ? 'error' : 'synced');
  }

  private saveToLocal(scope = this.currentScope): void {
    try {
      const dtos: StoredProjectDto[] = this.projects().map((p) => ({
        id: p.id,
        name: p.name,
        width: p.width,
        height: p.height,
        colors: p.colors,
        gridRle: this.engine.encodeGridRle(p.grid),
        completedCount: p.completedCount,
        direction: p.direction,
        maxChunkStitches: p.maxChunkStitches,
        queueLength: p.queueLength,
        craftMode: p.craftMode ?? 'tapestry',
        trackingMode: p.trackingMode ?? 'sections',
        updatedAt: p.updatedAt,
      }));
      localStorage.setItem(this.projectsKey(scope), JSON.stringify(dtos));
      const activeId = this.activeProjectId();
      if (activeId) {
        localStorage.setItem(this.activeProjectKey(scope), activeId);
      } else {
        localStorage.removeItem(this.activeProjectKey(scope));
      }
    } catch {
      // Storage quota exceeded — ignore gracefully
    }
  }

  private loadFromLocal(scope = this.currentScope): void {
    try {
      const raw = localStorage.getItem(this.projectsKey(scope));
      if (!raw) {
        this.projects.set([]);
        this.activeProjectId.set(null);
        return;
      }
      const dtos = JSON.parse(raw) as StoredProjectDto[];
      const loaded = dtos.map((d) => ({
        id: d.id,
        name: d.name,
        width: d.width,
        height: d.height,
        colors: d.colors,
        grid: this.engine.decodeGridRle(d.gridRle, d.width * d.height),
        completedCount: d.completedCount,
        direction: d.direction,
        maxChunkStitches: d.maxChunkStitches,
        queueLength: d.queueLength,
        craftMode: d.craftMode ?? 'tapestry',
        trackingMode: d.trackingMode ?? 'sections',
        updatedAt: d.updatedAt,
      }));
      this.projects.set(loaded);

      const savedActive = localStorage.getItem(this.activeProjectKey(scope));
      if (savedActive && loaded.some((p) => p.id === savedActive)) {
        this.activeProjectId.set(savedActive);
      } else if (loaded.length > 0) {
        this.activeProjectId.set(loaded[0].id);
      } else {
        this.activeProjectId.set(null);
      }
    } catch {
      this.projects.set([]);
      this.activeProjectId.set(null);
    }
  }

  private async loadFromSupabase(userId: string): Promise<void> {
    const client = this.supabase.getClient();
    if (!client || !this.supabase.isConfigured()) return;

    const scope = `user_${userId}`;
    this.syncStatus.set('syncing');
    this.syncError.set(null);
    const { data, error } = await client
      .from('tapestry_projects')
      .select('*')
      .eq('user_id', userId)
      .order('updated_at', { ascending: false });

    // Ignore stale response if user switched accounts while request was in flight
    if (this.currentScope !== scope) return;

    if (error) {
      this.syncError.set(error.message);
      this.syncStatus.set('error');
      return;
    }

    const remoteProjects = ((data ?? []) as SupabaseRow[]).map((r) => this.fromSupabaseRow(r));
    const localProjects = this.projects();
    const localById = new Map(localProjects.map((p) => [p.id, p]));
    const dirtyIds = this.getDirtySet(scope);

    // Merge remote with this account's local cache so newer local progress is NEVER lost
    const mergedMap = new Map<string, TapestryProject>();
    const toUpload: TapestryProject[] = [];

    for (const remote of remoteProjects) {
      const local = localById.get(remote.id);
      if (local && (dirtyIds.has(local.id) || local.updatedAt > remote.updatedAt)) {
        mergedMap.set(local.id, local);
        toUpload.push(local);
      } else {
        mergedMap.set(remote.id, remote);
        this.clearDirty(remote.id, scope);
      }
    }

    // Preserve any locally created projects that haven't finished uploading yet
    for (const local of localProjects) {
      if (!mergedMap.has(local.id) && dirtyIds.has(local.id)) {
        mergedMap.set(local.id, local);
        toUpload.push(local);
      }
    }

    const merged = Array.from(mergedMap.values()).sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt),
    );
    this.projects.set(merged);

    const savedActive = localStorage.getItem(this.activeProjectKey(scope));
    if (savedActive && merged.some((p) => p.id === savedActive)) {
      this.activeProjectId.set(savedActive);
    } else if (merged.length > 0) {
      this.activeProjectId.set(merged[0].id);
    } else {
      this.activeProjectId.set(null);
    }

    this.saveToLocal(scope);

    // Push any locally newer / unsynced projects back up to Supabase
    let uploadError: string | null = null;
    for (const proj of toUpload) {
      const err = await this.upsertProjectRow(proj, userId);
      if (!err) {
        this.clearDirty(proj.id, scope);
      } else {
        uploadError = err;
      }
    }

    this.syncError.set(uploadError);
    this.syncStatus.set(uploadError ? 'error' : 'synced');
  }

  private subscribeRealtime(userId: string): void {
    const client = this.supabase.getClient();
    if (!client) return;
    this.unsubscribeRealtime();

    this.realtimeChannel = client
      .channel(`tapestry_projects:${userId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'tapestry_projects',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const deletedId = (payload.old as { id?: string })?.id;
            if (deletedId) {
              this.projects.update((list) => list.filter((p) => p.id !== deletedId));
            }
          } else if (payload.new) {
            const incoming = this.fromSupabaseRow(payload.new as SupabaseRow);
            this.projects.update((list) => {
              const exists = list.some((p) => p.id === incoming.id);
              if (!exists) return [incoming, ...list];
              return list.map((p) =>
                p.id === incoming.id && incoming.updatedAt > p.updatedAt ? incoming : p,
              );
            });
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

  private toSupabaseRow(project: TapestryProject, userId = this.supabase.getUserId()): SupabaseRow {
    return {
      id: project.id,
      ...(userId ? { user_id: userId } : {}),
      name: project.name,
      width: project.width,
      height: project.height,
      colors: project.colors,
      grid_rle: this.engine.encodeGridRle(project.grid),
      completed_count: project.completedCount,
      direction: project.direction,
      max_chunk_stitches: project.maxChunkStitches,
      queue_length: project.queueLength,
      craft_mode: project.craftMode ?? 'tapestry',
      tracking_mode: project.trackingMode ?? 'sections',
      updated_at: project.updatedAt,
    };
  }

  private fromSupabaseRow(row: SupabaseRow): TapestryProject {
    return {
      id: row.id,
      name: row.name,
      width: row.width,
      height: row.height,
      colors: row.colors,
      grid: this.engine.decodeGridRle(row.grid_rle, row.width * row.height),
      completedCount: row.completed_count,
      direction: row.direction,
      maxChunkStitches: row.max_chunk_stitches,
      queueLength: row.queue_length,
      craftMode: row.craft_mode ?? 'tapestry',
      trackingMode: row.tracking_mode ?? 'sections',
      updatedAt: row.updated_at,
    };
  }
}
