import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import {
  CraftMode,
  StitchDirection,
  StitchSection,
  TapestryProject,
  TrackingMode,
} from '../../models/tapestry.model';
import { ActiveSectionCardComponent } from './active-section-card.component';
import { ProjectSettingsPanelComponent } from './project-settings-panel.component';
import { RowProgressStripComponent } from './row-progress-strip.component';
import { RowStripTrackerComponent } from './row-strip-tracker.component';

@Component({
  selector: 'app-section-queue',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RowProgressStripComponent,
    ActiveSectionCardComponent,
    RowStripTrackerComponent,
    ProjectSettingsPanelComponent,
  ],
  template: `
    <div class="queue-panel">
      <app-row-progress-strip
        [project]="project()"
        [activeSection]="sections()[0] ?? null"
        [cmPerStitch]="cmPerStitch()"
        (stripSegmentClicked)="stripSegmentClicked.emit($event)"
      />

      @if (project().trackingMode === 'row-strip') {
        <app-row-strip-tracker
          [project]="project()"
          [activeSection]="sections()[0] ?? null"
          [canUndo]="canUndo()"
          (advanceOneClicked)="advanceStitchesClicked.emit(1)"
          (advanceToCountClicked)="advanceToCountClicked.emit($event)"
          (completeSectionClicked)="completeClicked.emit()"
          (undoClicked)="undoClicked.emit()"
        />
      } @else {
        <app-active-section-card
          [project]="project()"
          [active]="sections()[0] ?? null"
          [nextSections]="sections().slice(1, 3)"
          [canUndo]="canUndo()"
          [cmPerStitch]="cmPerStitch()"
          (completeClicked)="completeClicked.emit()"
          (advanceStitchesClicked)="advanceStitchesClicked.emit($event)"
          (undoClicked)="undoClicked.emit()"
        />
      }

      <div class="panel-tabs">
        <button
          type="button"
          class="tab-btn"
          [class.active]="activeTab() === 'queue'"
          (click)="activeTab.set('queue')"
          title="Upcoming sections"
          aria-label="Upcoming sections"
        >
          <svg class="tab-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
            <path d="M3 4.5h10M3 8h10M3 11.5h6.5" stroke-linecap="round" />
          </svg>
          <span class="tab-count">{{ Math.max(0, sections().length - 3) }}</span>
        </button>
        <button
          type="button"
          class="tab-btn"
          [class.active]="activeTab() === 'settings'"
          (click)="activeTab.set('settings')"
          title="Settings & Jump to row"
          aria-label="Settings"
        >
          <svg class="tab-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5">
            <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" stroke-linecap="round" />
            <circle cx="5.5" cy="4.5" r="1.4" fill="#1c1917" />
            <circle cx="10.5" cy="8" r="1.4" fill="#1c1917" />
            <circle cx="6.5" cy="11.5" r="1.4" fill="#1c1917" />
          </svg>
        </button>
      </div>

      @if (activeTab() === 'queue') {
        <div class="tab-body">
          @if (sections().length > 3) {
            <div class="up-next-list">
              @for (sec of sections().slice(3); track sec.startIndex) {
                @let c = getColor(sec.colorIndex);
                <div class="next-item">
                  <div
                    class="mini-swatch"
                    [style.background]="c.hex"
                    [style.color]="isLightHex(c.hex) ? '#24201d' : '#ffffff'"
                  >
                    {{ c.symbol }}
                  </div>
                  <div class="next-info">
                    <div class="next-primary">
                      <strong>{{ sec.count }}</strong>
                      <span class="next-color">{{ c.name }}</span>
                    </div>
                    <div class="next-meta">
                      R{{ sec.displayRow }} · {{ sec.startCol }}–{{ sec.endCol }}
                      {{ sec.rowDirection === 'rtl' ? '←' : '→' }}
                    </div>
                  </div>
                </div>
              }
            </div>
          }
        </div>
      }

      @if (activeTab() === 'settings') {
        <div class="tab-body">
          <app-project-settings-panel
            [project]="project()"
            [cmPerStitch]="cmPerStitch()"
            [rowCelebration]="rowCelebration()"
            [startupMode]="startupMode()"
            (jumpToCountClicked)="jumpToCountClicked.emit($event)"
            (cmPerStitchChanged)="cmPerStitchChanged.emit($event)"
            (rowCelebrationChanged)="rowCelebrationChanged.emit($event)"
            (startupModeChanged)="startupModeChanged.emit($event)"
            (settingsChanged)="settingsChanged.emit($event)"
          />
        </div>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
      height: 100%;
      min-height: 0;
    }

    .queue-panel {
      display: flex;
      flex-direction: column;
      gap: 8px;
      height: 100%;
      width: 100%;
      min-width: 0;
      overflow: hidden;
    }

    .panel-tabs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
      flex-shrink: 0;
    }

    .tab-btn {
      height: 32px;
      background: #1c1917;
      color: #a89f94;
      border: 1px solid #2e2925;
      border-radius: 8px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      font-size: 0.76rem;
      font-weight: 600;
      cursor: pointer;
    }

    .tab-btn:hover {
      background: #24201d;
      color: #e7e1da;
    }

    .tab-btn.active {
      background: #2e2925;
      border-color: #443c35;
      color: #f2ede7;
    }

    .tab-icon {
      width: 15px;
      height: 15px;
      display: block;
    }

    .tab-count {
      font-family: ui-monospace, monospace;
      font-size: 0.72rem;
    }

    .tab-body {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
    }

    .up-next-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .next-item {
      display: flex;
      align-items: center;
      gap: 10px;
      background: #1c1917;
      border: 1px solid #2e2925;
      border-radius: 9px;
      padding: 8px 10px;
    }

    .mini-swatch {
      width: 30px;
      height: 30px;
      border-radius: 7px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 0.85rem;
      font-weight: 700;
      border: 1px solid rgba(255, 255, 255, 0.14);
      flex-shrink: 0;
    }

    .next-info {
      min-width: 0;
      flex: 1;
    }

    .next-primary {
      display: flex;
      align-items: baseline;
      gap: 6px;
      font-size: 0.86rem;
      color: #f2ede7;
    }

    .next-color {
      color: #a89f94;
      font-size: 0.8rem;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .next-meta {
      font-size: 0.72rem;
      color: #787067;
      font-family: ui-monospace, monospace;
      margin-top: 1px;
    }

    @media (max-width: 960px) and (orientation: portrait), (max-width: 600px) {
      .queue-panel {
        gap: 6px;
        overflow-y: auto;
        overflow-x: hidden;
        -webkit-overflow-scrolling: touch;
      }

      .tab-body {
        flex: none;
        overflow-y: visible;
      }
    }

    @media (max-height: 520px) and (orientation: landscape) {
      .queue-panel {
        gap: 5px;
        overflow-y: auto;
        overflow-x: hidden;
        -webkit-overflow-scrolling: touch;
      }

      .tab-btn {
        height: 28px;
      }

      .tab-body {
        flex: none;
        overflow-y: visible;
      }
    }
  `,
})
export class SectionQueueComponent {
  readonly project = input.required<TapestryProject>();
  readonly sections = input<StitchSection[]>([]);
  readonly canUndo = input(false);
  readonly cmPerStitch = input(0);
  readonly rowCelebration = input(true);
  readonly startupMode = input<'tapestry' | 'last' | 'amigurumi'>('tapestry');

  readonly completeClicked = output<void>();
  readonly advanceStitchesClicked = output<number>();
  readonly advanceToCountClicked = output<number>();
  readonly undoClicked = output<void>();
  readonly jumpToCountClicked = output<number>();
  readonly cmPerStitchChanged = output<number>();
  readonly rowCelebrationChanged = output<boolean>();
  readonly startupModeChanged = output<'tapestry' | 'last' | 'amigurumi'>();
  readonly stripSegmentClicked = output<{ row: number; col: number }>();
  readonly settingsChanged = output<{
    direction?: StitchDirection;
    maxChunkStitches?: number;
    queueLength?: number;
    craftMode?: CraftMode;
    trackingMode?: TrackingMode;
  }>();

  readonly activeTab = signal<'queue' | 'settings'>('queue');
  protected readonly Math = Math;

  getColor(index: number) {
    return (
      this.project().colors[index] ?? {
        id: 'unknown',
        symbol: '?',
        hex: '#a89f94',
        name: 'Unknown',
      }
    );
  }

  isLightHex(hex: string): boolean {
    const r = parseInt(hex.slice(1, 3), 16) || 0;
    const g = parseInt(hex.slice(3, 5), 16) || 0;
    const b = parseInt(hex.slice(5, 7), 16) || 0;
    return (r * 299 + g * 587 + b * 114) / 1000 > 145;
  }
}
