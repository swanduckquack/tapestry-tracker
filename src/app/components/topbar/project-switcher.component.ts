import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TapestryProject } from '../../models/tapestry.model';
import { ProjectStoreService } from '../../services/project-store.service';
import { SectionEngineService } from '../../services/section-engine.service';

@Component({
  selector: 'app-project-switcher',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
  host: {
    '(document:keydown.escape)': 'onEscape()',
  },
  template: `
    @if (store.activeProject(); as active) {
      <button
        #triggerBtn
        type="button"
        class="switcher-trigger"
        [class.open]="open()"
        (click)="toggle($event)"
        aria-haspopup="listbox"
        [attr.aria-expanded]="open()"
        aria-label="Switch pattern project"
      >
        <img
          class="trigger-thumb"
          [src]="getThumb(active)"
          [alt]="active.name"
        />
        <span class="trigger-name">{{ active.name }}</span>
        <span class="trigger-dim">{{ active.width }}×{{ active.height }}</span>
        <svg class="chevron" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.6">
          <path d="M3.5 5.25L7 8.75l3.5-3.5" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
    }

    @if (open()) {
      <div class="menu-backdrop" (click)="close()"></div>
      <div
        class="menu-popover"
        role="listbox"
        [style.left.px]="popLeft()"
        [style.top.px]="popTop()"
        (click)="$event.stopPropagation()"
      >
        <div class="menu-list">
          @for (p of store.projects(); track p.id) {
            @let isActive = p.id === store.activeProjectId();
            @let isRenaming = renamingId() === p.id;
            @let isDeleting = deletingId() === p.id;
            <div
              class="menu-item"
              [class.active]="isActive"
              (click)="!isRenaming && !isDeleting && select(p.id)"
            >
              <div class="thumb-frame">
                <img class="item-thumb" [src]="getThumb(p)" [alt]="p.name" />
              </div>

              <div class="item-body">
                @if (isRenaming) {
                  <div class="inline-edit" (click)="$event.stopPropagation()">
                    <input
                      #renameInput
                      type="text"
                      class="rename-input"
                      [ngModel]="renameDraft()"
                      (ngModelChange)="renameDraft.set($event)"
                      (keydown.enter)="saveRename(p.id)"
                      (keydown.escape)="renamingId.set(null)"
                      aria-label="Rename project"
                    />
                    <button type="button" class="mini-pill save" (click)="saveRename(p.id)">
                      Save
                    </button>
                  </div>
                } @else {
                  <div class="item-name">{{ p.name }}</div>
                  <div class="item-meta">
                    <span>{{ p.width }}×{{ p.height }}</span>
                    <span>·</span>
                    <span>{{ p.craftMode === 'alpha' ? 'Alpha' : 'Tapestry' }}</span>
                    <span>·</span>
                    <span>{{ getProgressPct(p) }}%</span>
                  </div>
                }
              </div>

              @if (!isRenaming) {
                <div class="item-actions" (click)="$event.stopPropagation()">
                  @if (isDeleting) {
                    <button type="button" class="mini-pill danger" (click)="confirmDelete(p.id)">
                      Delete
                    </button>
                    <button type="button" class="mini-pill" (click)="deletingId.set(null)">
                      No
                    </button>
                  } @else {
                    <button
                      type="button"
                      class="row-icon-btn"
                      title="Rename"
                      aria-label="Rename project"
                      (click)="startRename(p)"
                    >
                      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
                        <path d="M11.3 2.5a1.5 1.5 0 0 1 2.1 2.1L5.7 12.3l-3 .7.7-3 7.9-7.5z" stroke-linejoin="round" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      class="row-icon-btn danger-icon"
                      title="Delete"
                      aria-label="Delete project"
                      (click)="deletingId.set(p.id)"
                    >
                      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
                        <path d="M3 4.5h10M6 4.5V3.2a.8.8 0 0 1 .8-.8h2.4a.8.8 0 0 1 .8.8v1.3M4.5 4.5l.6 8.3a1 1 0 0 0 1 .9h3.8a1 1 0 0 0 1-.9l.6-8.3" stroke-linecap="round" stroke-linejoin="round" />
                      </svg>
                    </button>
                  }
                </div>
              }
            </div>
          }
        </div>

        <button type="button" class="new-pattern-btn" (click)="onNewPattern()">
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7">
            <path d="M8 3.2v9.6M3.2 8h9.6" stroke-linecap="round" />
          </svg>
          <span>New Pattern</span>
        </button>
      </div>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      min-width: 0;
    }

    .switcher-trigger {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      height: 32px;
      max-width: 260px;
      min-width: 0;
      padding: 0 9px 0 6px;
      border-radius: 8px;
      background: #24201d;
      border: 1px solid #2e2925;
      color: #f2ede7;
      font-size: 0.8rem;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.12s ease, border-color 0.12s ease;
    }

    .switcher-trigger:hover,
    .switcher-trigger.open {
      background: #2e2925;
      border-color: #443c35;
    }

    .trigger-thumb {
      width: 20px;
      height: 20px;
      border-radius: 4px;
      background: #100e0d;
      border: 1px solid #3a332d;
      object-fit: contain;
      image-rendering: pixelated;
      flex-shrink: 0;
    }

    .trigger-name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      min-width: 0;
    }

    .trigger-dim {
      font-size: 0.68rem;
      font-family: ui-monospace, monospace;
      color: #a89f94;
      flex-shrink: 0;
    }

    .chevron {
      width: 13px;
      height: 13px;
      color: #a89f94;
      flex-shrink: 0;
      transition: transform 0.14s ease;
    }

    .switcher-trigger.open .chevron {
      transform: rotate(180deg);
    }

    .menu-backdrop {
      position: fixed;
      inset: 0;
      z-index: 990;
    }

    .menu-popover {
      position: fixed;
      z-index: 991;
      width: 312px;
      max-width: calc(100vw - 16px);
      background: #1c1917;
      border: 1px solid #3a332d;
      border-radius: 11px;
      padding: 6px;
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.6);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .menu-list {
      display: flex;
      flex-direction: column;
      gap: 3px;
      max-height: 320px;
      overflow-y: auto;
    }

    .menu-item {
      display: flex;
      align-items: center;
      gap: 9px;
      padding: 6px 7px;
      border-radius: 8px;
      border: 1px solid transparent;
      cursor: pointer;
      transition: background 0.12s ease, border-color 0.12s ease;
    }

    .menu-item:hover {
      background: #24201d;
    }

    .menu-item.active {
      background: #28221e;
      border-color: rgba(201, 138, 91, 0.36);
    }

    .thumb-frame {
      width: 38px;
      height: 38px;
      border-radius: 6px;
      background: #100e0d;
      border: 1px solid #2e2925;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 2px;
      flex-shrink: 0;
      overflow: hidden;
    }

    .item-thumb {
      max-width: 100%;
      max-height: 100%;
      image-rendering: pixelated;
      display: block;
    }

    .item-body {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .item-name {
      font-size: 0.8rem;
      font-weight: 600;
      color: #f2ede7;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .menu-item.active .item-name {
      color: #e7c29e;
    }

    .item-meta {
      display: flex;
      align-items: center;
      gap: 4px;
      font-size: 0.68rem;
      font-family: ui-monospace, monospace;
      color: #8f867c;
    }

    .item-actions {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      flex-shrink: 0;
    }

    .row-icon-btn {
      width: 24px;
      height: 24px;
      border-radius: 6px;
      background: transparent;
      border: 1px solid transparent;
      color: #787067;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      padding: 4px;
    }

    .row-icon-btn:hover {
      background: #2e2925;
      color: #f2ede7;
    }

    .row-icon-btn.danger-icon:hover {
      color: #e09191;
      border-color: rgba(201, 107, 107, 0.35);
    }

    .inline-edit {
      display: flex;
      align-items: center;
      gap: 5px;
    }

    .rename-input {
      flex: 1;
      min-width: 0;
      height: 26px;
      background: #141210;
      color: #f2ede7;
      border: 1px solid #c98a5b;
      border-radius: 6px;
      padding: 0 7px;
      font-size: 0.76rem;
    }

    .rename-input:focus {
      outline: none;
    }

    .mini-pill {
      height: 24px;
      padding: 0 8px;
      border-radius: 5px;
      background: #24201d;
      border: 1px solid #3a332d;
      color: #a89f94;
      font-size: 0.68rem;
      font-weight: 600;
      cursor: pointer;
    }

    .mini-pill.save {
      color: #d9a679;
      border-color: rgba(201, 138, 91, 0.45);
    }

    .mini-pill.danger {
      background: rgba(201, 107, 107, 0.18);
      border-color: rgba(201, 107, 107, 0.5);
      color: #f0a8a8;
    }

    .new-pattern-btn {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      height: 32px;
      border-radius: 7px;
      background: #24201d;
      border: 1px dashed #3a332d;
      color: #d6cfc7;
      font-size: 0.76rem;
      font-weight: 600;
      cursor: pointer;
    }

    .new-pattern-btn svg {
      width: 13px;
      height: 13px;
    }

    .new-pattern-btn:hover {
      background: #2e2925;
      border-color: #c98a5b;
      color: #f2ede7;
    }

    @media (max-width: 600px) {
      .trigger-dim {
        display: none;
      }

      .switcher-trigger {
        max-width: 170px;
      }
    }
  `,
})
export class ProjectSwitcherComponent {
  readonly store = inject(ProjectStoreService);
  private readonly engine = inject(SectionEngineService);

  readonly importClicked = output<void>();

  readonly open = signal(false);
  readonly popLeft = signal(8);
  readonly popTop = signal(50);
  readonly renamingId = signal<string | null>(null);
  readonly renameDraft = signal('');
  readonly deletingId = signal<string | null>(null);

  private readonly triggerBtn = viewChild<ElementRef<HTMLButtonElement>>('triggerBtn');
  private readonly renameInput = viewChild<ElementRef<HTMLInputElement>>('renameInput');
  private readonly thumbCache = new Map<string, { sig: string; url: string }>();

  readonly projectCount = computed(() => this.store.projects().length);

  toggle(event: MouseEvent): void {
    event.stopPropagation();
    if (this.open()) {
      this.close();
      return;
    }
    const btn = this.triggerBtn()?.nativeElement;
    if (btn) {
      const rect = btn.getBoundingClientRect();
      const popW = Math.min(312, window.innerWidth - 16);
      this.popLeft.set(Math.max(8, Math.min(rect.left, window.innerWidth - popW - 8)));
      this.popTop.set(rect.bottom + 6);
    }
    this.renamingId.set(null);
    this.deletingId.set(null);
    this.open.set(true);
  }

  close(): void {
    this.open.set(false);
    this.renamingId.set(null);
    this.deletingId.set(null);
  }

  onEscape(): void {
    if (this.renamingId()) {
      this.renamingId.set(null);
    } else if (this.deletingId()) {
      this.deletingId.set(null);
    } else if (this.open()) {
      this.close();
    }
  }

  select(id: string): void {
    this.store.selectProject(id);
    this.close();
  }

  startRename(project: TapestryProject): void {
    this.deletingId.set(null);
    this.renamingId.set(project.id);
    this.renameDraft.set(project.name);
    setTimeout(() => {
      const el = this.renameInput()?.nativeElement;
      el?.focus();
      el?.select();
    });
  }

  saveRename(id: string): void {
    const next = this.renameDraft().trim();
    if (next) {
      this.store.renameProject(id, next);
    }
    this.renamingId.set(null);
  }

  confirmDelete(id: string): void {
    this.deletingId.set(null);
    this.store.deleteProject(id);
    if (this.store.projects().length === 0) {
      this.close();
    }
  }

  onNewPattern(): void {
    this.close();
    this.importClicked.emit();
  }

  getProgressPct(p: TapestryProject): number {
    const total = p.width * p.height;
    if (total <= 0) return 0;
    return Math.min(100, Math.round((p.completedCount / total) * 100));
  }

  getThumb(p: TapestryProject): string {
    const colorSig = p.colors.map((c) => `${c.hex}:${c.mergedIntoId ?? ''}`).join(',');
    const sig = `${p.width}x${p.height}:${colorSig}`;
    const cached = this.thumbCache.get(p.id);
    if (cached && cached.sig === sig) return cached.url;

    const canvas = document.createElement('canvas');
    canvas.width = p.width;
    canvas.height = p.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    const imgData = ctx.createImageData(p.width, p.height);
    const data = imgData.data;
    const rgbPalette = p.colors.map((_, i) => {
      const eff = this.engine.resolveEffectiveColorIndex(p.colors, i);
      const hex = p.colors[eff]?.hex ?? '#787067';
      return [
        parseInt(hex.slice(1, 3), 16) || 0,
        parseInt(hex.slice(3, 5), 16) || 0,
        parseInt(hex.slice(5, 7), 16) || 0,
      ];
    });

    for (let i = 0; i < p.grid.length; i++) {
      const rgb = rgbPalette[p.grid[i]] ?? [120, 120, 120];
      const off = i * 4;
      data[off] = rgb[0];
      data[off + 1] = rgb[1];
      data[off + 2] = rgb[2];
      data[off + 3] = 255;
    }

    ctx.putImageData(imgData, 0, 0);
    const url = canvas.toDataURL();
    this.thumbCache.set(p.id, { sig, url });
    return url;
  }
}
