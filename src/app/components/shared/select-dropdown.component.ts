import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

export interface SelectDropdownOption {
  value: string;
  label: string;
  meta?: string;
  swatch?: string;
  group?: string;
  renamable?: boolean;
  deletable?: boolean;
}

interface OptionGroup {
  label: string | null;
  items: SelectDropdownOption[];
}

@Component({
  selector: 'app-select-dropdown',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
  host: {
    '(document:keydown.escape)': 'close()',
  },
  template: `
    <button
      #triggerBtn
      type="button"
      class="select-trigger"
      [class.sm]="size() === 'sm'"
      [class.open]="open()"
      (click)="toggle($event)"
      (keydown)="onTriggerKeydown($event)"
      aria-haspopup="listbox"
      [attr.aria-expanded]="open()"
      [attr.aria-label]="ariaLabel()"
    >
      @if (selectedOption()?.swatch; as sw) {
        <span class="swatch-dot" [style.background]="sw"></span>
      }
      <span class="trigger-label" [class.placeholder]="!selectedOption()">
        {{ selectedOption()?.label ?? placeholder() }}
      </span>
      <svg class="chevron" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.6">
        <path d="M3.5 5.25L7 8.75l3.5-3.5" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    </button>

    @if (open()) {
      <div class="menu-backdrop" (click)="close()"></div>
      <div
        class="menu-popover"
        role="listbox"
        [attr.aria-label]="ariaLabel()"
        [style.left.px]="popLeft()"
        [style.top.px]="popTop()"
        [style.minWidth.px]="popWidth()"
        (click)="$event.stopPropagation()"
      >
        <div class="menu-list">
          @for (grp of groupedOptions(); track grp.label ?? '__default__') {
            @if (grp.label) {
              <div class="group-heading">{{ grp.label }}</div>
            }
            @for (opt of grp.items; track opt.value) {
              @let isSelected = opt.value === value();
              @let isRenaming = renamingValue() === opt.value;
              @let isDeleting = deletingValue() === opt.value;
              <div
                class="menu-item"
                role="option"
                [attr.aria-selected]="isSelected"
                [class.active]="isSelected"
                (click)="!isRenaming && !isDeleting && select(opt.value)"
              >
                @if (opt.swatch) {
                  <span class="swatch-dot" [style.background]="opt.swatch"></span>
                }

                @if (isRenaming) {
                  <div class="inline-edit" (click)="$event.stopPropagation()">
                    <input
                      #renameInput
                      type="text"
                      class="rename-input"
                      [ngModel]="renameDraft()"
                      (ngModelChange)="renameDraft.set($event)"
                      (keydown.enter)="saveRename(opt.value)"
                      (keydown.escape)="renamingValue.set(null)"
                      aria-label="Rename item"
                    />
                    <button type="button" class="mini-pill save" (click)="saveRename(opt.value)">
                      Save
                    </button>
                  </div>
                } @else {
                  <span class="item-label">{{ opt.label }}</span>
                  @if (opt.meta) {
                    <span class="item-meta">{{ opt.meta }}</span>
                  }
                }

                @if (!isRenaming && (opt.renamable || opt.deletable)) {
                  <div class="item-actions" (click)="$event.stopPropagation()">
                    @if (isDeleting) {
                      <button
                        type="button"
                        class="mini-pill danger"
                        (click)="confirmDelete(opt.value)"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        class="mini-pill"
                        (click)="deletingValue.set(null)"
                      >
                        No
                      </button>
                    } @else {
                      @if (opt.renamable) {
                        <button
                          type="button"
                          class="item-icon-btn"
                          title="Rename"
                          aria-label="Rename"
                          (click)="startRename(opt)"
                        >
                          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
                            <path
                              d="M11.3 2.5a1.5 1.5 0 0 1 2.1 2.1L5.7 12.3l-3 .7.7-3 7.9-7.5z"
                              stroke-linejoin="round"
                            />
                          </svg>
                        </button>
                      }
                      @if (opt.deletable) {
                        <button
                          type="button"
                          class="item-icon-btn danger-icon"
                          title="Delete"
                          aria-label="Delete"
                          (click)="deletingValue.set(opt.value)"
                        >
                          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
                            <path
                              d="M3 4.5h10M6 4.5V3.2a.8.8 0 0 1 .8-.8h2.4a.8.8 0 0 1 .8.8v1.3M4.5 4.5l.6 8.3a1 1 0 0 0 1 .9h3.8a1 1 0 0 0 1-.9l.6-8.3"
                              stroke-linecap="round"
                              stroke-linejoin="round"
                            />
                          </svg>
                        </button>
                      }
                    }
                  </div>
                } @else if (!isRenaming && isSelected) {
                  <svg
                    class="check-icon"
                    viewBox="0 0 14 14"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.8"
                  >
                    <path d="M2.8 7.3 5.6 10l5.6-6" stroke-linecap="round" stroke-linejoin="round" />
                  </svg>
                }
              </div>
            }
          }
        </div>

        @if (actionLabel(); as actLabel) {
          <button type="button" class="action-footer-btn" (click)="onAction()">
            <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7">
              <path d="M8 3.2v9.6M3.2 8h9.6" stroke-linecap="round" />
            </svg>
            <span>{{ actLabel }}</span>
          </button>
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
      width: 100%;
    }

    .select-trigger {
      width: 100%;
      min-width: 0;
      height: 32px;
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 0 9px 0 10px;
      border-radius: 8px;
      background: var(--bg-elevated, #24201d);
      border: 1px solid var(--border-subtle, #2e2925);
      color: var(--text-primary, #f2ede7);
      font-size: 0.78rem;
      font-weight: 600;
      cursor: pointer;
      text-align: left;
      transition: background 0.12s ease, border-color 0.12s ease;
    }

    .select-trigger.sm {
      height: 28px;
      padding: 0 7px 0 8px;
      border-radius: 6px;
      font-size: 0.73rem;
      font-weight: 500;
      background: var(--bg-app, #141210);
      border-color: var(--border-strong, #3f3832);
    }

    .select-trigger:hover,
    .select-trigger.open {
      background: var(--bg-hover, #2e2925);
      border-color: var(--accent-border, rgba(201, 138, 91, 0.45));
    }

    .trigger-label {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .trigger-label.placeholder {
      color: var(--text-muted, #787067);
    }

    .swatch-dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      border: 1px solid rgba(255, 255, 255, 0.2);
      flex-shrink: 0;
    }

    .chevron {
      width: 13px;
      height: 13px;
      color: var(--text-secondary, #a89f94);
      flex-shrink: 0;
      transition: transform 0.14s ease;
    }

    .select-trigger.open .chevron {
      transform: rotate(180deg);
      color: var(--accent-soft, #d9a679);
    }

    .menu-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1090;
    }

    .menu-popover {
      position: fixed;
      z-index: 1091;
      max-width: min(320px, calc(100vw - 16px));
      background: var(--bg-surface, #1c1917);
      border: 1px solid var(--border-strong, #3f3832);
      border-radius: 10px;
      padding: 5px;
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.62);
      display: flex;
      flex-direction: column;
      gap: 5px;
    }

    .menu-list {
      display: flex;
      flex-direction: column;
      gap: 2px;
      max-height: 290px;
      overflow-y: auto;
    }

    .group-heading {
      padding: 6px 8px 3px;
      font-size: 0.63rem;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--text-muted, #787067);
      user-select: none;
    }

    .group-heading:not(:first-child) {
      margin-top: 4px;
      padding-top: 7px;
      border-top: 1px solid var(--border-subtle, #2e2925);
    }

    .menu-item {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 7px 8px;
      border-radius: 7px;
      border: 1px solid transparent;
      color: var(--text-primary, #f2ede7);
      font-size: 0.77rem;
      font-weight: 500;
      cursor: pointer;
      transition: background 0.1s ease, border-color 0.1s ease, color 0.1s ease;
    }

    .menu-item:hover {
      background: var(--bg-elevated, #24201d);
    }

    .menu-item.active {
      background: #28221e;
      border-color: var(--accent-border, rgba(201, 138, 91, 0.36));
      color: var(--accent-soft, #d9a679);
      font-weight: 600;
    }

    .item-label {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .item-meta {
      font-size: 0.67rem;
      font-family: ui-monospace, monospace;
      color: var(--text-muted, #787067);
      flex-shrink: 0;
    }

    .check-icon {
      width: 13px;
      height: 13px;
      color: var(--accent, #c98a5b);
      flex-shrink: 0;
    }

    .item-actions {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      flex-shrink: 0;
    }

    .item-icon-btn {
      width: 22px;
      height: 22px;
      border-radius: 5px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--text-muted, #787067);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0;
      cursor: pointer;
      flex-shrink: 0;
      transition: color 0.12s ease, background 0.12s ease, border-color 0.12s ease;
    }

    .item-icon-btn svg {
      width: 12px;
      height: 12px;
    }

    .item-icon-btn:hover {
      color: var(--text-primary, #f2ede7);
      background: var(--bg-hover, #2e2925);
      border-color: var(--border-strong, #3f3832);
    }

    .item-icon-btn.danger-icon:hover {
      color: var(--danger, #c96b6b);
      background: rgba(201, 107, 107, 0.14);
      border-color: rgba(201, 107, 107, 0.35);
    }

    .inline-edit {
      flex: 1;
      min-width: 0;
      display: flex;
      align-items: center;
      gap: 5px;
    }

    .rename-input {
      flex: 1;
      min-width: 0;
      height: 24px;
      padding: 0 7px;
      border-radius: 5px;
      border: 1px solid var(--accent-border, rgba(201, 138, 91, 0.48));
      background: var(--bg-app, #141210);
      color: var(--text-primary, #f2ede7);
      font-size: 0.74rem;
      outline: none;
    }

    .mini-pill {
      height: 22px;
      padding: 0 7px;
      border-radius: 5px;
      border: 1px solid var(--border-strong, #3f3832);
      background: var(--bg-elevated, #24201d);
      color: var(--text-secondary, #a89f94);
      font-size: 0.68rem;
      font-weight: 600;
      cursor: pointer;
    }

    .mini-pill.save {
      background: var(--accent-bg, rgba(201, 138, 91, 0.18));
      border-color: var(--accent-border, rgba(201, 138, 91, 0.45));
      color: var(--accent-soft, #d9a679);
    }

    .mini-pill.danger {
      background: rgba(201, 107, 107, 0.18);
      border-color: rgba(201, 107, 107, 0.45);
      color: #e89b9b;
    }

    .action-footer-btn {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 7px 10px;
      border-radius: 7px;
      border: 1px solid var(--accent-border, rgba(201, 138, 91, 0.36));
      background: var(--accent-bg, rgba(201, 138, 91, 0.13));
      color: var(--accent-soft, #d9a679);
      font-size: 0.75rem;
      font-weight: 600;
      cursor: pointer;
      transition: background 0.12s ease, border-color 0.12s ease;
    }

    .action-footer-btn svg {
      width: 13px;
      height: 13px;
    }

    .action-footer-btn:hover {
      background: rgba(201, 138, 91, 0.22);
      border-color: rgba(201, 138, 91, 0.58);
    }
  `,
})
export class SelectDropdownComponent {
  readonly options = input.required<SelectDropdownOption[]>();
  readonly value = input.required<string>();
  readonly placeholder = input<string>('Select…');
  readonly ariaLabel = input<string>('Select option');
  readonly size = input<'sm' | 'md'>('md');
  readonly actionLabel = input<string | null>(null);

  readonly valueChange = output<string>();
  readonly renameOption = output<{ value: string; name: string }>();
  readonly deleteOption = output<string>();
  readonly actionClick = output<void>();

  readonly triggerBtn = viewChild<ElementRef<HTMLButtonElement>>('triggerBtn');
  readonly renameInput = viewChild<ElementRef<HTMLInputElement>>('renameInput');

  readonly open = signal<boolean>(false);
  readonly popLeft = signal<number>(12);
  readonly popTop = signal<number>(52);
  readonly popWidth = signal<number>(200);
  readonly renamingValue = signal<string | null>(null);
  readonly renameDraft = signal<string>('');
  readonly deletingValue = signal<string | null>(null);

  readonly selectedOption = computed(
    () => this.options().find((o) => o.value === this.value()) ?? null,
  );

  readonly groupedOptions = computed<OptionGroup[]>(() => {
    const groups: OptionGroup[] = [];
    const byName = new Map<string, OptionGroup>();
    for (const opt of this.options()) {
      const key = opt.group ?? '';
      let grp = byName.get(key);
      if (!grp) {
        grp = { label: opt.group ?? null, items: [] };
        byName.set(key, grp);
        groups.push(grp);
      }
      grp.items.push(opt);
    }
    return groups;
  });

  toggle(ev: MouseEvent): void {
    ev.stopPropagation();
    if (this.open()) {
      this.close();
      return;
    }
    const el = this.triggerBtn()?.nativeElement;
    if (el) {
      const rect = el.getBoundingClientRect();
      const width = Math.max(rect.width, 180);
      const maxLeft = Math.max(8, window.innerWidth - Math.min(320, width) - 8);
      this.popLeft.set(Math.max(8, Math.min(rect.left, maxLeft)));
      this.popWidth.set(Math.min(320, width));

      const estHeight = Math.min(320, this.options().length * 36 + 52);
      const spaceBelow = window.innerHeight - rect.bottom - 8;
      if (spaceBelow < estHeight && rect.top > estHeight) {
        this.popTop.set(Math.max(8, rect.top - estHeight - 6));
      } else {
        this.popTop.set(rect.bottom + 6);
      }
    }
    this.open.set(true);
  }

  close(): void {
    this.open.set(false);
    this.renamingValue.set(null);
    this.deletingValue.set(null);
  }

  select(val: string): void {
    this.valueChange.emit(val);
    this.close();
  }

  startRename(opt: SelectDropdownOption): void {
    this.deletingValue.set(null);
    this.renamingValue.set(opt.value);
    this.renameDraft.set(opt.label);
    setTimeout(() => {
      const inp = this.renameInput()?.nativeElement;
      inp?.focus();
      inp?.select();
    });
  }

  saveRename(val: string): void {
    const trimmed = this.renameDraft().trim();
    if (trimmed) {
      this.renameOption.emit({ value: val, name: trimmed });
    }
    this.renamingValue.set(null);
  }

  confirmDelete(val: string): void {
    this.deletingValue.set(null);
    this.deleteOption.emit(val);
  }

  onAction(): void {
    this.close();
    this.actionClick.emit();
  }

  onTriggerKeydown(ev: KeyboardEvent): void {
    const opts = this.options();
    if (opts.length === 0) return;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      const idx = opts.findIndex((o) => o.value === this.value());
      const next =
        ev.key === 'ArrowDown'
          ? (idx + 1) % opts.length
          : (idx - 1 + opts.length) % opts.length;
      this.valueChange.emit(opts[next].value);
    }
  }
}
