import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  CraftMode,
  StitchDirection,
  TapestryProject,
  TrackingMode,
} from '../../models/tapestry.model';
import { WakeLockService } from '../../services/wake-lock.service';
import {
  SelectDropdownComponent,
  SelectDropdownOption,
} from '../shared/select-dropdown.component';

@Component({
  selector: 'app-project-settings-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, SelectDropdownComponent],
  template: `
    <div class="controls-card">
      <div class="control-row">
        <span class="ctrl-label">
          <svg class="ctrl-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
            <rect x="2.5" y="2.5" width="11" height="11" rx="2" />
            <path d="M2.5 8h11M8 2.5v11" />
          </svg>
          Craft
        </span>
        <div class="chip-group">
          <button
            type="button"
            class="chip"
            [class.active]="(project().craftMode ?? 'tapestry') === 'tapestry'"
            (click)="selectCraft('tapestry')"
          >
            Tapestry
          </button>
          <button
            type="button"
            class="chip"
            [class.active]="project().craftMode === 'alpha'"
            (click)="selectCraft('alpha')"
          >
            Alpha
          </button>
        </div>
      </div>

      <div class="control-row">
        <span class="ctrl-label">
          <svg class="ctrl-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
            <path d="M3 5h10M3 8h6M3 11h10" stroke-linecap="round" />
          </svg>
          Track
        </span>
        <div class="chip-group">
          <button
            type="button"
            class="chip"
            [class.active]="(project().trackingMode ?? 'sections') === 'sections'"
            (click)="settingsChanged.emit({ trackingMode: 'sections' })"
          >
            Runs
          </button>
          <button
            type="button"
            class="chip"
            [class.active]="project().trackingMode === 'row-strip'"
            (click)="settingsChanged.emit({ trackingMode: 'row-strip' })"
          >
            Row Strip
          </button>
        </div>
      </div>

      <div class="control-row">
        <label for="jumpRow" class="ctrl-label">
          <svg class="ctrl-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
            <path d="M3 4.5l4.5 3.5L3 11.5V4.5ZM8.5 4.5L13 8l-4.5 3.5V4.5Z" stroke-linejoin="round" />
          </svg>
          Row (1–{{ project().height }})
        </label>
        <div class="jump-row-group">
          <input
            id="jumpRow"
            type="number"
            min="1"
            [max]="project().height"
            class="num-input wide"
            placeholder="#"
            [ngModel]="jumpRowInput()"
            (ngModelChange)="jumpRowInput.set($event)"
            (keydown.enter)="jumpToRow()"
          />
          <button type="button" class="chip" (click)="jumpToRow()" title="Jump to row" aria-label="Jump">
            <svg class="mini-icon" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.7">
              <path d="M3 7h8M8 4l3 3-3 3" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
        </div>
      </div>

      <div class="control-row">
        <label for="maxChunk" class="ctrl-label">
          <svg class="ctrl-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
            <rect x="2.5" y="4" width="4.5" height="8" rx="1" />
            <rect x="9" y="4" width="4.5" height="8" rx="1" />
          </svg>
          Chunk
        </label>
        <div class="chip-group">
          @for (preset of [0, 10, 15, 20]; track preset) {
            <button
              type="button"
              class="chip"
              [class.active]="project().maxChunkStitches === preset"
              (click)="settingsChanged.emit({ maxChunkStitches: preset })"
            >
              {{ preset === 0 ? '∞' : preset }}
            </button>
          }
          <input
            id="maxChunk"
            type="number"
            min="0"
            max="500"
            class="num-input"
            [ngModel]="project().maxChunkStitches"
            (ngModelChange)="settingsChanged.emit({ maxChunkStitches: +$event || 0 })"
            title="Custom max stitches per card (0 = full run)"
          />
        </div>
      </div>

      <div class="control-row">
        <span class="ctrl-label">
          <svg class="ctrl-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
            <path d="M3 4.5h10M3 8h10M3 11.5h6" stroke-linecap="round" />
          </svg>
          Queue
        </span>
        <div class="chip-group">
          @for (q of [3, 5, 8, 12]; track q) {
            <button
              type="button"
              class="chip"
              [class.active]="project().queueLength === q"
              (click)="settingsChanged.emit({ queueLength: q })"
            >
              {{ q }}
            </button>
          }
        </div>
      </div>

      <div class="control-row">
        <label for="dirSelect" class="ctrl-label">
          <svg class="ctrl-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
            <path d="M4 12V4m0 0L2 6m2-2l2 2M12 4v8m0 0l-2-2m2 2l2-2" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
          Order
        </label>
        <app-select-dropdown
          class="select-input"
          size="sm"
          ariaLabel="Stitch reading order"
          [options]="directionOptions"
          [value]="project().direction"
          (valueChange)="settingsChanged.emit({ direction: $any($event) })"
        />
      </div>

      <div class="control-row">
        <label for="cmStitch" class="ctrl-label">
          <svg class="ctrl-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
            <path d="M2.5 10.5L10.5 2.5l3 3-8 8-3-3Z" stroke-linejoin="round" />
            <path d="M6.5 6.5l1.5 1.5M9 4l1.5 1.5" stroke-linecap="round" />
          </svg>
          cm / st
        </label>
        <input
          id="cmStitch"
          type="number"
          min="0"
          max="50"
          step="0.5"
          class="num-input wide"
          placeholder="0"
          [ngModel]="cmPerStitch()"
          (ngModelChange)="cmPerStitchChanged.emit(+$event || 0)"
        />
      </div>

      <div class="control-row">
        <label for="rowGlowToggle" class="ctrl-label">
          <svg class="ctrl-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
            <path d="M8 2l1.4 3.6L13 7l-3.6 1.4L8 12l-1.4-3.6L3 7l3.6-1.4L8 2Z" stroke-linejoin="round" />
          </svg>
          Row glow
        </label>
        <button
          id="rowGlowToggle"
          type="button"
          class="chip"
          [class.active]="rowCelebration()"
          (click)="rowCelebrationChanged.emit(!rowCelebration())"
        >
          {{ rowCelebration() ? 'On' : 'Off' }}
        </button>
      </div>

      @if (wakeLock.isSupported) {
        <div class="control-row">
          <label for="wakeLockToggle" class="ctrl-label">
            <svg class="ctrl-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
              <circle cx="8" cy="8" r="3" />
              <path d="M8 2v1.5M8 12.5V14M2 8h1.5M12.5 8H14M3.8 3.8l1 1M11.2 11.2l1 1M12.2 3.8l-1 1M4.8 11.2l-1 1" stroke-linecap="round" />
            </svg>
            Screen awake
          </label>
          <button
            id="wakeLockToggle"
            type="button"
            class="chip"
            [class.active]="wakeLock.enabled()"
            (click)="wakeLock.toggle()"
          >
            {{ wakeLock.enabled() ? 'On' : 'Off' }}
          </button>
        </div>
      }

      <div class="control-row">
        <span class="ctrl-label">
          <svg class="ctrl-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
            <path d="M3 7.5L8 3l5 4.5V13a.8.8 0 0 1-.8.8H3.8A.8.8 0 0 1 3 13V7.5Z" stroke-linejoin="round" />
          </svg>
          Start in
        </span>
        <div class="chip-group">
          <button
            type="button"
            class="chip"
            [class.active]="startupMode() === 'tapestry'"
            (click)="startupModeChanged.emit('tapestry')"
            title="Always open to active Tapestry"
          >
            Tapestry
          </button>
          <button
            type="button"
            class="chip"
            [class.active]="startupMode() === 'last'"
            (click)="startupModeChanged.emit('last')"
            title="Reopen whichever mode you last tracked"
          >
            Last
          </button>
          <button
            type="button"
            class="chip"
            [class.active]="startupMode() === 'amigurumi'"
            (click)="startupModeChanged.emit('amigurumi')"
            title="Always open to 3D Crochet"
          >
            3D
          </button>
        </div>
      </div>
    </div>
  `,
  styles: `
    .controls-card {
      background: #1c1917;
      border: 1px solid #2e2925;
      border-radius: 10px;
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 9px;
      overflow-y: auto;
      height: 100%;
    }

    .control-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      min-height: 28px;
    }

    .ctrl-label {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 0.78rem;
      color: #a89f94;
      flex-shrink: 0;
    }

    .ctrl-icon {
      width: 14px;
      height: 14px;
      color: #787067;
      display: block;
    }

    .mini-icon {
      width: 13px;
      height: 13px;
      display: block;
    }

    .jump-row-group,
    .chip-group {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-wrap: wrap;
      justify-content: flex-end;
    }

    .chip {
      background: #24201d;
      color: #d6cfc7;
      border: 1px solid #2e2925;
      border-radius: 6px;
      height: 26px;
      padding: 0 8px;
      font-size: 0.74rem;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    .chip:hover {
      background: #2e2925;
    }

    .chip.active {
      background: #f2ede7;
      border-color: #f2ede7;
      color: #100e0d;
    }

    .num-input {
      background: #141210;
      color: #f2ede7;
      border: 1px solid #2e2925;
      border-radius: 6px;
      height: 26px;
      padding: 0 7px;
      font-size: 0.76rem;
      width: 48px;
      font-family: ui-monospace, monospace;
    }

    .num-input.wide {
      width: 66px;
    }

    .select-input {
      width: 185px;
      max-width: 195px;
    }

    @media (max-width: 960px) and (orientation: portrait),
      (max-width: 600px),
      (max-height: 520px) and (orientation: landscape) {
      .controls-card {
        height: auto;
        overflow-y: visible;
      }
    }
  `,
})
export class ProjectSettingsPanelComponent {
  readonly wakeLock = inject(WakeLockService);

  readonly project = input.required<TapestryProject>();
  readonly cmPerStitch = input(0);
  readonly rowCelebration = input(true);
  readonly startupMode = input<'tapestry' | 'last' | 'amigurumi'>('tapestry');

  readonly jumpToCountClicked = output<number>();
  readonly cmPerStitchChanged = output<number>();
  readonly rowCelebrationChanged = output<boolean>();
  readonly startupModeChanged = output<'tapestry' | 'last' | 'amigurumi'>();
  readonly settingsChanged = output<{
    direction?: StitchDirection;
    maxChunkStitches?: number;
    queueLength?: number;
    craftMode?: CraftMode;
    trackingMode?: TrackingMode;
  }>();

  readonly jumpRowInput = signal<number | null>(null);
  readonly directionOptions: SelectDropdownOption[] = [
    { value: 'bottom-up-serpentine', label: 'Bottom-Up · Alternating' },
    { value: 'bottom-up-ltr', label: 'Bottom-Up · L → R' },
    { value: 'top-down-serpentine', label: 'Top-Down · Alternating' },
    { value: 'top-down-ltr', label: 'Top-Down · L → R' },
  ];

  selectCraft(craft: CraftMode): void {
    if (craft === 'alpha') {
      this.settingsChanged.emit({
        craftMode: 'alpha',
        direction: 'top-down-serpentine',
        trackingMode: 'row-strip',
      });
    } else {
      this.settingsChanged.emit({
        craftMode: 'tapestry',
        direction: 'bottom-up-serpentine',
        trackingMode: 'sections',
      });
    }
  }

  jumpToRow(): void {
    const rowNum = this.jumpRowInput();
    const proj = this.project();
    if (!rowNum || rowNum < 1 || rowNum > proj.height) return;
    this.jumpToCountClicked.emit((rowNum - 1) * proj.width);
  }
}
