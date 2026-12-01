import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { DayGroupSummary } from '../../models/session.model';
import { toLocalDateString } from '../../services/session-store.service';

interface HeatmapCell {
  date: string;
  stitches: number;
  level: 0 | 1 | 2 | 3 | 4;
  dayGroup: DayGroupSummary | null;
}

@Component({
  selector: 'app-activity-heatmap',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="heatmap-section">
      <div class="section-head">
        <span class="section-label">Last {{ weeks() }} Weeks</span>
        <div class="legend">
          <span>Less</span>
          <span class="hm-cell lv0"></span>
          <span class="hm-cell lv1"></span>
          <span class="hm-cell lv2"></span>
          <span class="hm-cell lv3"></span>
          <span class="hm-cell lv4"></span>
          <span>More</span>
        </div>
      </div>
      <div class="heatmap-grid" role="grid" aria-label="Daily stitching activity">
        @for (cell of cells(); track cell.date) {
          <button
            type="button"
            class="hm-cell"
            [class]="'hm-cell lv' + cell.level"
            [class.clickable]="!!cell.dayGroup"
            [disabled]="!cell.dayGroup"
            [title]="cell.date + ': ' + cell.stitches.toLocaleString() + ' stitches'"
            (click)="cell.dayGroup && daySelected.emit(cell.dayGroup)"
          ></button>
        }
      </div>
    </div>
  `,
  styles: `
    .heatmap-section {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .section-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    .section-label {
      font-size: 0.72rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #71717a;
      font-family: ui-monospace, monospace;
    }

    .legend {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 0.68rem;
      color: #71717a;
    }

    .heatmap-grid {
      display: grid;
      grid-template-rows: repeat(7, 1fr);
      grid-auto-flow: column;
      gap: 4px;
      background: #0d0d0f;
      border: 1px solid #27272a;
      border-radius: 10px;
      padding: 10px;
      overflow-x: auto;
    }

    .hm-cell {
      width: 12px;
      height: 12px;
      border-radius: 3px;
      border: none;
      padding: 0;
      background: #1c1c20;
    }

    .hm-cell.clickable {
      cursor: pointer;
    }

    .hm-cell.clickable:hover {
      outline: 1.5px solid #f4f4f5;
    }

    .hm-cell.lv1 {
      background: #14532d;
    }

    .hm-cell.lv2 {
      background: #15803d;
    }

    .hm-cell.lv3 {
      background: #22c55e;
    }

    .hm-cell.lv4 {
      background: #4ade80;
    }
  `,
})
export class ActivityHeatmapComponent {
  readonly dayGroups = input.required<DayGroupSummary[]>();
  readonly weeks = input(12);
  readonly daySelected = output<DayGroupSummary>();

  readonly cells = computed<HeatmapCell[]>(() => {
    const groups = this.dayGroups();
    const byDate = new Map(groups.map((g) => [g.date, g]));
    const maxStitches = Math.max(1, ...groups.map((g) => g.totalStitches));

    const today = new Date();
    today.setHours(12, 0, 0, 0);
    const totalDays = this.weeks() * 7;
    const start = new Date(today);
    start.setDate(start.getDate() - (totalDays - 1));

    const out: HeatmapCell[] = [];
    for (let i = 0; i < totalDays; i++) {
      const dt = new Date(start);
      dt.setDate(start.getDate() + i);
      const dateStr = toLocalDateString(dt);
      const group = byDate.get(dateStr) ?? null;
      const stitches = group?.totalStitches ?? 0;

      let level: 0 | 1 | 2 | 3 | 4 = 0;
      if (stitches > 0) {
        const ratio = stitches / maxStitches;
        if (ratio <= 0.25) level = 1;
        else if (ratio <= 0.5) level = 2;
        else if (ratio <= 0.75) level = 3;
        else level = 4;
      }

      out.push({ date: dateStr, stitches, level, dayGroup: group });
    }
    return out;
  });
}
