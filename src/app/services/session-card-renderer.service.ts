import { inject, Injectable } from '@angular/core';
import {
  SessionSummaryData,
  StitchRange,
  SummaryVisualMode,
} from '../models/session.model';
import { TapestryProject } from '../models/tapestry.model';
import { SectionEngineService } from './section-engine.service';
import { formatDuration, formatEta, isIndexInRanges } from './session-summary.service';

@Injectable({ providedIn: 'root' })
export class SessionCardRendererService {
  private readonly engine = inject(SectionEngineService);

  /** Renders the exact-color dark summary card onto a canvas (2x HiDPI) and returns the canvas. */
  renderSummaryCardCanvas(
    project: TapestryProject,
    summary: SessionSummaryData,
    mode: SummaryVisualMode,
  ): HTMLCanvasElement {
    const scale = 2;
    const cardW = 680;
    const pad = 28;
    const innerW = cardW - pad * 2;
    const visualH = mode === 'strip' ? 230 : 280;
    const hasBadges = summary.badges.length > 0;
    const headerH = hasBadges ? 82 : 56;
    const statsH = 74;
    const barH = 38;
    const cardH = pad + headerH + 14 + visualH + 18 + statsH + 16 + barH + pad;

    const canvas = document.createElement('canvas');
    canvas.width = cardW * scale;
    canvas.height = cardH * scale;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(scale, scale);

    ctx.fillStyle = '#0d0d0f';
    ctx.fillRect(0, 0, cardW, cardH);

    this.roundRect(ctx, 1, 1, cardW - 2, cardH - 2, 16);
    ctx.fillStyle = '#141416';
    ctx.fill();
    ctx.strokeStyle = '#27272a';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Header
    let y = pad;
    ctx.fillStyle = '#f4f4f5';
    ctx.font = '700 20px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(this.truncateText(ctx, summary.title, innerW - 140), pad, y);

    ctx.textAlign = 'right';
    if (summary.xpEarned > 0) {
      ctx.fillStyle = '#4ade80';
      ctx.font = '700 13px ui-monospace, SFMono-Regular, monospace';
      const xpText = `+${summary.xpEarned.toLocaleString()} XP${summary.peakMultiplier > 1 ? ` · ${summary.peakMultiplier}×` : ''}`;
      ctx.fillText(xpText, cardW - pad, y + 3);
      if (summary.levelLabel) {
        ctx.fillStyle = '#a1a1aa';
        ctx.font = '500 11px ui-monospace, SFMono-Regular, monospace';
        ctx.fillText(summary.levelLabel, cardW - pad, y + 23);
      }
    } else {
      ctx.fillStyle = '#71717a';
      ctx.font = '600 11px ui-monospace, SFMono-Regular, monospace';
      ctx.fillText('TAPESTRY TRACKER', cardW - pad, y + 5);
    }
    ctx.textAlign = 'left';

    ctx.fillStyle = '#a1a1aa';
    ctx.font = '500 13px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.fillText(summary.subtitle, pad, y + 28);

    if (hasBadges) {
      let bx = pad;
      const by = y + 52;
      ctx.font = '600 11.5px system-ui, -apple-system, Segoe UI, sans-serif';
      for (const badge of summary.badges.slice(0, 4)) {
        const text = `${badge.icon} ${badge.label}`;
        const tw = ctx.measureText(text).width;
        const bw = tw + 18;
        if (bx + bw > cardW - pad) break;

        this.roundRect(ctx, bx, by, bw, 24, 12);
        ctx.fillStyle =
          badge.tone === 'gold'
            ? 'rgba(250, 204, 21, 0.14)'
            : badge.tone === 'accent'
              ? 'rgba(74, 222, 128, 0.14)'
              : '#27272a';
        ctx.fill();
        ctx.strokeStyle =
          badge.tone === 'gold'
            ? 'rgba(250, 204, 21, 0.4)'
            : badge.tone === 'accent'
              ? 'rgba(74, 222, 128, 0.4)'
              : '#3f3f46';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle =
          badge.tone === 'gold'
            ? '#fde047'
            : badge.tone === 'accent'
              ? '#86efac'
              : '#e4e4e7';
        ctx.fillText(text, bx + 9, by + 6);
        bx += bw + 8;
      }
    }

    // Visual Overview Box
    y = pad + headerH + 14;
    this.roundRect(ctx, pad, y, innerW, visualH, 12);
    ctx.fillStyle = '#09090b';
    ctx.fill();
    ctx.strokeStyle = '#27272a';
    ctx.lineWidth = 1;
    ctx.stroke();

    if (mode === 'strip') {
      this.drawStripWithMinimap(ctx, project, summary, pad + 12, y + 12, innerW - 24, visualH - 24);
    } else {
      this.drawFullTapestryHighlight(
        ctx,
        project,
        summary,
        pad + 12,
        y + 12,
        innerW - 24,
        visualH - 24,
      );
    }

    // Stats Row
    y += visualH + 18;
    const stats: Array<{ label: string; value: string; sub?: string }> = [
      {
        label: 'STITCHES',
        value: `+${summary.stitchCount.toLocaleString()}`,
        sub:
          summary.completedRowsCount > 0
            ? `${summary.completedRowsCount} ${summary.completedRowsCount === 1 ? 'row' : 'rows'} done`
            : undefined,
      },
      {
        label: 'ROWS WORKED',
        value:
          summary.minDisplayRow !== null && summary.maxDisplayRow !== null
            ? summary.minDisplayRow === summary.maxDisplayRow
              ? `R${summary.minDisplayRow}`
              : `R${summary.minDisplayRow}–R${summary.maxDisplayRow}`
            : '—',
      },
      {
        label: summary.durationMs >= 1000 ? 'TIME & PACE' : 'PACE',
        value: summary.durationMs >= 1000 ? formatDuration(summary.durationMs) : 'Untimed',
        sub: summary.stitchesPerHour ? `${summary.stitchesPerHour.toLocaleString()} st/hr` : undefined,
      },
      {
        label: 'OVERALL',
        value: `${summary.progressAfterPct.toFixed(1)}%`,
        sub:
          summary.etaHours !== null
            ? formatEta(summary.etaHours)
            : `+${summary.progressDeltaPct.toFixed(1)}%`,
      },
    ];

    const gap = 10;
    const colW = (innerW - gap * (stats.length - 1)) / stats.length;
    stats.forEach((st, idx) => {
      const sx = pad + idx * (colW + gap);
      this.roundRect(ctx, sx, y, colW, statsH, 10);
      ctx.fillStyle = '#18181b';
      ctx.fill();
      ctx.strokeStyle = '#27272a';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#71717a';
      ctx.font = '600 10px ui-monospace, SFMono-Regular, monospace';
      ctx.fillText(st.label, sx + 12, y + 11);

      ctx.fillStyle = '#f4f4f5';
      ctx.font = '700 18px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.fillText(st.value, sx + 12, y + 29);

      if (st.sub) {
        ctx.fillStyle = '#4ade80';
        ctx.font = '500 11px ui-monospace, SFMono-Regular, monospace';
        ctx.fillText(st.sub, sx + 12, y + 53);
      }
    });

    // Progress bar
    y += statsH + 16;
    ctx.fillStyle = '#a1a1aa';
    ctx.font = '500 11.5px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(
      `Progress: ${summary.progressBeforePct.toFixed(1)}% → ${summary.progressAfterPct.toFixed(1)}% (+${summary.progressDeltaPct.toFixed(1)}%)`,
      pad,
      y,
    );
    ctx.textAlign = 'right';
    ctx.fillStyle = '#71717a';
    ctx.fillText(
      `${summary.endCompletedCount.toLocaleString()} / ${summary.totalStitches.toLocaleString()} st`,
      cardW - pad,
      y,
    );
    ctx.textAlign = 'left';

    const trackY = y + 20;
    const trackH = 10;
    this.roundRect(ctx, pad, trackY, innerW, trackH, 5);
    ctx.fillStyle = '#27272a';
    ctx.fill();

    const beforeW = Math.max(0, Math.min(innerW, (summary.progressBeforePct / 100) * innerW));
    const afterW = Math.max(beforeW, Math.min(innerW, (summary.progressAfterPct / 100) * innerW));
    if (afterW > 0) {
      this.roundRect(ctx, pad, trackY, afterW, trackH, 5);
      ctx.fillStyle = '#4ade80';
      ctx.fill();
    }
    if (beforeW > 0) {
      this.roundRect(ctx, pad, trackY, beforeW, trackH, 5);
      ctx.fillStyle = '#a1a1aa';
      ctx.fill();
    }

    return canvas;
  }

  /** Renders the zoomed session rows strip + mini full-tapestry locator side by side. */
  drawStripWithMinimap(
    ctx: CanvasRenderingContext2D,
    project: TapestryProject,
    summary: SessionSummaryData,
    x: number,
    y: number,
    w: number,
    h: number,
  ): void {
    const miniW = Math.min(130, Math.floor(w * 0.24));
    const gap = 14;
    const stripW = w - miniW - gap;

    const visualRows = this.getTouchedVisualRows(project, summary.ranges);
    if (visualRows.length === 0) {
      ctx.fillStyle = '#71717a';
      ctx.font = '500 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('No stitches recorded in this session', x + stripW / 2, y + h / 2 - 6);
      ctx.textAlign = 'left';
    } else {
      const minVRow = visualRows[0];
      const maxVRow = visualRows[visualRows.length - 1];
      const rowSpan = maxVRow - minVRow + 1;

      const labelOffset = 18;
      const availH = h - labelOffset;
      const cellSize = Math.max(1, Math.min(stripW / project.width, availH / rowSpan));
      const gridW = cellSize * project.width;
      const gridH = cellSize * rowSpan;
      const ox = x + (stripW - gridW) / 2;
      const oy = y + labelOffset + (availH - gridH) / 2;

      ctx.fillStyle = '#71717a';
      ctx.font = '600 10px ui-monospace, SFMono-Regular, monospace';
      ctx.fillText(
        `SESSION STITCHES (${rowSpan} ${rowSpan === 1 ? 'ROW' : 'ROWS'})`,
        x,
        y + 2,
      );

      for (let vRow = minVRow; vRow <= maxVRow; vRow++) {
        for (let col = 0; col < project.width; col++) {
          const lin = this.engine.cellToLinear(
            vRow,
            col,
            project.width,
            project.height,
            project.direction,
          );
          const inSession = isIndexInRanges(lin, summary.ranges);
          const rawIdx = project.grid[vRow * project.width + col] ?? 0;
          const effIdx = this.engine.resolveEffectiveColorIndex(project.colors, rawIdx);
          const hex = project.colors[effIdx]?.hex ?? '#52525b';

          const cx = ox + col * cellSize;
          const cy = oy + (vRow - minVRow) * cellSize;

          ctx.globalAlpha = inSession ? 1 : 0.18;
          ctx.fillStyle = hex;
          ctx.fillRect(cx, cy, Math.ceil(cellSize), Math.ceil(cellSize));

          if (cellSize >= 6) {
            ctx.globalAlpha = inSession ? 0.25 : 0.08;
            ctx.strokeStyle = '#09090b';
            ctx.lineWidth = 0.75;
            ctx.strokeRect(cx, cy, cellSize, cellSize);
          }
        }
      }
      ctx.globalAlpha = 1;
    }

    const divX = x + stripW + Math.floor(gap / 2);
    ctx.strokeStyle = '#27272a';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(divX, y + 4);
    ctx.lineTo(divX, y + h - 4);
    ctx.stroke();

    const mx = x + stripW + gap;
    ctx.fillStyle = '#71717a';
    ctx.font = '600 10px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText('FULL MAP', mx, y + 2);

    this.drawFullTapestryHighlight(ctx, project, summary, mx, y + 18, miniW, h - 18, true);
  }

  /** Renders the full tapestry with prior stitches normal, session stitches bright/highlighted, unworked dimmed. */
  drawFullTapestryHighlight(
    ctx: CanvasRenderingContext2D,
    project: TapestryProject,
    summary: SessionSummaryData,
    x: number,
    y: number,
    w: number,
    h: number,
    compact = false,
  ): void {
    const cellSize = Math.min(w / project.width, h / project.height);
    const gridW = cellSize * project.width;
    const gridH = cellSize * project.height;
    const ox = x + (w - gridW) / 2;
    const oy = y + (h - gridH) / 2;

    ctx.fillStyle = '#18181b';
    ctx.fillRect(ox - 1, oy - 1, gridW + 2, gridH + 2);

    let minHighlightY = Infinity;
    let maxHighlightY = -Infinity;

    for (let vRow = 0; vRow < project.height; vRow++) {
      for (let col = 0; col < project.width; col++) {
        const lin = this.engine.cellToLinear(
          vRow,
          col,
          project.width,
          project.height,
          project.direction,
        );
        const inSession = isIndexInRanges(lin, summary.ranges);
        const isDone = lin < summary.endCompletedCount;
        const rawIdx = project.grid[vRow * project.width + col] ?? 0;
        const effIdx = this.engine.resolveEffectiveColorIndex(project.colors, rawIdx);
        const hex = project.colors[effIdx]?.hex ?? '#52525b';

        const cx = ox + col * cellSize;
        const cy = oy + vRow * cellSize;

        if (inSession) {
          ctx.globalAlpha = 1;
          minHighlightY = Math.min(minHighlightY, cy);
          maxHighlightY = Math.max(maxHighlightY, cy + cellSize);
        } else if (isDone) {
          ctx.globalAlpha = 0.55;
        } else {
          ctx.globalAlpha = 0.16;
        }

        ctx.fillStyle = hex;
        ctx.fillRect(cx, cy, Math.ceil(cellSize), Math.ceil(cellSize));

        if (!compact && cellSize >= 7 && inSession) {
          ctx.globalAlpha = 0.25;
          ctx.strokeStyle = '#09090b';
          ctx.lineWidth = 0.6;
          ctx.strokeRect(cx, cy, cellSize, cellSize);
        }
      }
    }
    ctx.globalAlpha = 1;

    if (minHighlightY < Infinity && maxHighlightY > -Infinity) {
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = compact ? 1.5 : 2;
      ctx.strokeRect(ox - 1, minHighlightY - 1, gridW + 2, maxHighlightY - minHighlightY + 2);
    }
  }

  /** Copies the rendered summary card PNG to the system clipboard. Returns 'copied' | 'downloaded'. */
  async copyCardImage(
    project: TapestryProject,
    summary: SessionSummaryData,
    mode: SummaryVisualMode,
  ): Promise<'copied' | 'downloaded'> {
    const canvas = this.renderSummaryCardCanvas(project, summary, mode);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('Failed to generate PNG');

    if (
      typeof navigator !== 'undefined' &&
      navigator.clipboard &&
      typeof navigator.clipboard.write === 'function' &&
      typeof ClipboardItem !== 'undefined'
    ) {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        return 'copied';
      } catch {
        // Fall back to download if browser denies image clipboard
      }
    }

    this.triggerDownload(blob, `${this.slugify(project.name)}-${summary.date}.png`);
    return 'downloaded';
  }

  /** Downloads the rendered summary card as a PNG file. */
  async downloadCardImage(
    project: TapestryProject,
    summary: SessionSummaryData,
    mode: SummaryVisualMode,
  ): Promise<void> {
    const canvas = this.renderSummaryCardCanvas(project, summary, mode);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) return;
    this.triggerDownload(blob, `${this.slugify(project.name)}-${summary.date}.png`);
  }

  private triggerDownload(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  private getTouchedVisualRows(project: TapestryProject, ranges: StitchRange[]): number[] {
    const set = new Set<number>();
    const isBottomUp = project.direction.startsWith('bottom-up');
    for (const r of ranges) {
      const startRow = Math.floor(r.start / project.width);
      const endRow = Math.floor((r.end - 1) / project.width);
      for (let sr = startRow; sr <= endRow; sr++) {
        const vRow = isBottomUp ? project.height - 1 - sr : sr;
        if (vRow >= 0 && vRow < project.height) {
          set.add(vRow);
        }
      }
    }
    return Array.from(set).sort((a, b) => a - b);
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number,
  ): void {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  private truncateText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
    if (ctx.measureText(text).width <= maxW) return text;
    let out = text;
    while (out.length > 1 && ctx.measureText(`${out}…`).width > maxW) {
      out = out.slice(0, -1);
    }
    return `${out}…`;
  }

  private slugify(name: string): string {
    return (
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'tapestry-session'
    );
  }
}
