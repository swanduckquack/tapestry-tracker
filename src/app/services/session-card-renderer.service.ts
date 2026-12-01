import { inject, Injectable } from '@angular/core';
import {
  SessionBadgeIcon,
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
    const pad = 26;
    const innerW = cardW - pad * 2;
    const visualH = mode === 'strip' ? 248 : 290;
    const hasBadges = summary.badges.length > 0;
    const headerH = hasBadges ? 76 : 50;
    const statsH = 68;
    const barH = 34;
    const cardH = pad + headerH + 14 + visualH + 16 + statsH + 16 + barH + pad;

    const canvas = document.createElement('canvas');
    canvas.width = cardW * scale;
    canvas.height = cardH * scale;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(scale, scale);

    ctx.fillStyle = '#0d0d0f';
    ctx.fillRect(0, 0, cardW, cardH);

    this.roundRect(ctx, 1, 1, cardW - 2, cardH - 2, 14);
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
    ctx.fillText(this.truncateText(ctx, summary.title, innerW - 180), pad, y);

    ctx.textAlign = 'right';
    if (summary.xpEarned > 0) {
      ctx.fillStyle = '#4ade80';
      ctx.font = '700 13px ui-monospace, SFMono-Regular, monospace';
      const xpText = `+${summary.xpEarned.toLocaleString()} XP${summary.peakMultiplier > 1 ? ` · ${summary.peakMultiplier}×` : ''}`;
      ctx.fillText(xpText, cardW - pad, y + 3);
      if (summary.levelLabel) {
        ctx.fillStyle = '#a1a1aa';
        ctx.font = '500 11px ui-monospace, SFMono-Regular, monospace';
        ctx.fillText(summary.levelLabel, cardW - pad, y + 22);
      }
    }
    ctx.textAlign = 'left';

    ctx.fillStyle = '#a1a1aa';
    ctx.font = '500 12.5px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(summary.subtitle, pad, y + 27);

    // Vector-icon badges (zero emojis)
    if (hasBadges) {
      let bx = pad;
      const by = y + 50;
      ctx.font = '600 11px ui-monospace, SFMono-Regular, monospace';
      for (const badge of summary.badges.slice(0, 4)) {
        const tw = ctx.measureText(badge.label).width;
        const bw = tw + 30;
        if (bx + bw > cardW - pad) break;

        this.roundRect(ctx, bx, by, bw, 22, 11);
        ctx.fillStyle =
          badge.tone === 'gold'
            ? 'rgba(250, 204, 21, 0.12)'
            : badge.tone === 'accent'
              ? 'rgba(74, 222, 128, 0.12)'
              : '#27272a';
        ctx.fill();
        ctx.strokeStyle =
          badge.tone === 'gold'
            ? 'rgba(250, 204, 21, 0.38)'
            : badge.tone === 'accent'
              ? 'rgba(74, 222, 128, 0.38)'
              : '#3f3f46';
        ctx.lineWidth = 1;
        ctx.stroke();

        const fg =
          badge.tone === 'gold'
            ? '#fde047'
            : badge.tone === 'accent'
              ? '#86efac'
              : '#e4e4e7';
        this.drawBadgeVectorIcon(ctx, badge.icon, bx + 11, by + 11, fg);
        ctx.fillStyle = fg;
        ctx.fillText(badge.label, bx + 21, by + 5.5);
        bx += bw + 7;
      }
    }

    // Visual Overview Frame
    y = pad + headerH + 14;
    this.roundRect(ctx, pad, y, innerW, visualH, 10);
    ctx.fillStyle = '#09090b';
    ctx.fill();
    ctx.strokeStyle = '#27272a';
    ctx.lineWidth = 1;
    ctx.stroke();

    if (mode === 'strip') {
      this.drawStripWithMinimap(ctx, project, summary, pad + 10, y + 10, innerW - 20, visualH - 20);
    } else {
      this.drawFullTapestryHighlight(
        ctx,
        project,
        summary,
        pad + 10,
        y + 10,
        innerW - 20,
        visualH - 20,
      );
    }

    // Compact Stats Row (omit Time tile when untimed)
    y += visualH + 16;
    const stats: Array<{ label: string; value: string; sub?: string }> = [
      {
        label: 'STITCHES',
        value: `+${summary.stitchCount.toLocaleString()}`,
        sub:
          summary.completedRowsCount > 0
            ? `${summary.completedRowsCount} ${summary.completedRowsCount === 1 ? 'row' : 'rows'}`
            : undefined,
      },
      {
        label: 'ROWS',
        value:
          summary.minDisplayRow !== null && summary.maxDisplayRow !== null
            ? summary.minDisplayRow === summary.maxDisplayRow
              ? `R${summary.minDisplayRow}`
              : `R${summary.minDisplayRow}–R${summary.maxDisplayRow}`
            : '—',
      },
    ];

    if (summary.durationMs >= 1000) {
      stats.push({
        label: 'TIME',
        value: formatDuration(summary.durationMs),
        sub: summary.stitchesPerHour ? `${summary.stitchesPerHour.toLocaleString()}/h` : undefined,
      });
    }

    stats.push({
      label: 'DONE',
      value: `${summary.progressAfterPct.toFixed(1)}%`,
      sub:
        summary.etaHours !== null
          ? formatEta(summary.etaHours)
          : `+${summary.progressDeltaPct.toFixed(1)}%`,
    });

    const gap = 10;
    const colW = (innerW - gap * (stats.length - 1)) / stats.length;
    stats.forEach((st, idx) => {
      const sx = pad + idx * (colW + gap);
      this.roundRect(ctx, sx, y, colW, statsH, 9);
      ctx.fillStyle = '#18181b';
      ctx.fill();
      ctx.strokeStyle = '#27272a';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#71717a';
      ctx.font = '600 10px ui-monospace, SFMono-Regular, monospace';
      ctx.fillText(st.label, sx + 12, y + 10);

      ctx.fillStyle = '#f4f4f5';
      ctx.font = '700 18px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.fillText(st.value, sx + 12, y + 27);

      if (st.sub) {
        ctx.fillStyle = '#4ade80';
        ctx.font = '500 11px ui-monospace, SFMono-Regular, monospace';
        ctx.fillText(st.sub, sx + 12, y + 49);
      }
    });

    // Bottom Progress Bar
    y += statsH + 16;
    ctx.fillStyle = '#a1a1aa';
    ctx.font = '500 11.5px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(
      `${summary.progressBeforePct.toFixed(1)}% → ${summary.progressAfterPct.toFixed(1)}% (+${summary.progressDeltaPct.toFixed(1)}%)`,
      pad,
      y,
    );
    ctx.textAlign = 'right';
    ctx.fillStyle = '#71717a';
    ctx.fillText(
      `${summary.endCompletedCount.toLocaleString()} / ${summary.totalStitches.toLocaleString()}`,
      cardW - pad,
      y,
    );
    ctx.textAlign = 'left';

    const trackY = y + 18;
    const trackH = 9;
    this.roundRect(ctx, pad, trackY, innerW, trackH, 4.5);
    ctx.fillStyle = '#27272a';
    ctx.fill();

    const beforeW = Math.max(0, Math.min(innerW, (summary.progressBeforePct / 100) * innerW));
    const afterW = Math.max(beforeW, Math.min(innerW, (summary.progressAfterPct / 100) * innerW));
    if (afterW > 0) {
      this.roundRect(ctx, pad, trackY, afterW, trackH, 4.5);
      ctx.fillStyle = '#4ade80';
      ctx.fill();
    }
    if (beforeW > 0) {
      this.roundRect(ctx, pad, trackY, beforeW, trackH, 4.5);
      ctx.fillStyle = '#a1a1aa';
      ctx.fill();
    }

    return canvas;
  }

  /**
   * Renders a full-width Color Spotlight crop tightly framed around the worked stitches:
   * - ONLY session stitches render in 100% full color
   * - Earlier completed stitches render in muted grayscale; unworked stitches in faint grayscale
   * - Crisp row ticks (e.g. R40 / R32) sit in the left margin, never covering any stitches
   */
  drawStripWithMinimap(
    ctx: CanvasRenderingContext2D,
    project: TapestryProject,
    summary: SessionSummaryData,
    x: number,
    y: number,
    w: number,
    h: number,
  ): void {
    const bounds = this.getSessionBounds(project, summary.ranges);
    if (!bounds) {
      ctx.fillStyle = '#71717a';
      ctx.font = '500 12px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('No stitches', x + w / 2, y + h / 2 - 6);
      ctx.textAlign = 'left';
      return;
    }

    const marginL = 38;
    const cropX = x + marginL;
    const cropW = Math.max(40, w - marginL - 6);

    const colSpan = bounds.maxCol - bounds.minCol + 1;
    const rowSpan = bounds.maxVRow - bounds.minVRow + 1;

    // Tight horizontal window around worked columns (~10% padding on each side, min 6 cols)
    const colPad = Math.max(6, Math.round(colSpan * 0.1));
    let colStart = Math.max(0, bounds.minCol - colPad);
    let colEnd = Math.min(project.width - 1, bounds.maxCol + colPad);
    const targetCols = Math.min(project.width, Math.max(24, colEnd - colStart + 1));
    if (colEnd - colStart + 1 < targetCols) {
      const centerCol = (bounds.minCol + bounds.maxCol) / 2;
      colStart = Math.max(
        0,
        Math.min(project.width - targetCols, Math.round(centerCol - targetCols / 2)),
      );
      colEnd = Math.min(project.width - 1, colStart + targetCols - 1);
    }
    const visibleCols = colEnd - colStart + 1;

    // Square stitch cells filling the full crop width; expand vertical context to fill height
    const cellSize = Math.min(cropW / visibleCols, h / Math.max(rowSpan + 4, 1));
    const desiredRows = Math.min(
      project.height,
      Math.max(rowSpan + 4, Math.floor(h / Math.max(cellSize, 0.5))),
    );

    const centerRow = (bounds.minVRow + bounds.maxVRow) / 2;
    let winStart = Math.round(centerRow - desiredRows / 2);
    winStart = Math.max(0, Math.min(project.height - desiredRows, winStart));
    const winEnd = Math.min(project.height - 1, winStart + desiredRows - 1);
    const visibleRows = winEnd - winStart + 1;

    const finalCell = Math.min(cropW / visibleCols, h / visibleRows);
    const gridW = finalCell * visibleCols;
    const gridH = finalCell * visibleRows;
    const ox = cropX + (cropW - gridW) / 2;
    const oy = y + (h - gridH) / 2;

    const colorCache = this.buildColorPaletteCache(project);

    for (let vRow = winStart; vRow <= winEnd; vRow++) {
      for (let col = colStart; col <= colEnd; col++) {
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
        const entry = colorCache[rawIdx] ?? { hex: '#52525b', gray: '#52525b' };

        const cx = ox + (col - colStart) * finalCell;
        const cy = oy + (vRow - winStart) * finalCell;

        if (inSession) {
          ctx.globalAlpha = 1;
          ctx.fillStyle = entry.hex;
        } else if (isDone) {
          ctx.globalAlpha = 0.28;
          ctx.fillStyle = entry.gray;
        } else {
          ctx.globalAlpha = 0.13;
          ctx.fillStyle = entry.gray;
        }

        ctx.fillRect(cx, cy, Math.ceil(finalCell), Math.ceil(finalCell));

        if (finalCell >= 5 && inSession) {
          ctx.globalAlpha = 0.22;
          ctx.strokeStyle = '#09090b';
          ctx.lineWidth = 0.6;
          ctx.strokeRect(cx, cy, finalCell, finalCell);
        }
      }
    }
    ctx.globalAlpha = 1;

    // Subtle margin row ticks outside the left edge (never overlapping stitches)
    const hlTopY = oy + (bounds.minVRow - winStart) * finalCell;
    const hlBotY = oy + (bounds.maxVRow - winStart + 1) * finalCell;
    this.drawRowMarginTicks(ctx, ox, hlTopY, hlBotY, project, bounds);
  }

  /** Renders the full tapestry with Color Spotlight (session full color, rest muted grayscale). */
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
    const marginL = compact ? 0 : 38;
    const availW = Math.max(20, w - marginL);
    const cellSize = Math.min(availW / project.width, h / project.height);
    const gridW = cellSize * project.width;
    const gridH = cellSize * project.height;
    const ox = x + marginL + (availW - gridW) / 2;
    const oy = y + (h - gridH) / 2;

    const colorCache = this.buildColorPaletteCache(project);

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
        const entry = colorCache[rawIdx] ?? { hex: '#52525b', gray: '#52525b' };

        const cx = ox + col * cellSize;
        const cy = oy + vRow * cellSize;

        if (inSession) {
          ctx.globalAlpha = 1;
          ctx.fillStyle = entry.hex;
        } else if (isDone) {
          ctx.globalAlpha = 0.34;
          ctx.fillStyle = entry.gray;
        } else {
          ctx.globalAlpha = 0.12;
          ctx.fillStyle = entry.gray;
        }

        ctx.fillRect(cx, cy, Math.ceil(cellSize), Math.ceil(cellSize));

        if (!compact && cellSize >= 7 && inSession) {
          ctx.globalAlpha = 0.22;
          ctx.strokeStyle = '#09090b';
          ctx.lineWidth = 0.6;
          ctx.strokeRect(cx, cy, cellSize, cellSize);
        }
      }
    }
    ctx.globalAlpha = 1;

    if (!compact) {
      const bounds = this.getSessionBounds(project, summary.ranges);
      if (bounds) {
        const hlTopY = oy + bounds.minVRow * cellSize;
        const hlBotY = oy + (bounds.maxVRow + 1) * cellSize;
        this.drawRowMarginTicks(ctx, ox, hlTopY, hlBotY, project, bounds);
      }
    }
  }

  private drawRowMarginTicks(
    ctx: CanvasRenderingContext2D,
    gridLeftX: number,
    topY: number,
    botY: number,
    project: TapestryProject,
    bounds: { minVRow: number; maxVRow: number },
  ): void {
    const isBottomUp = project.direction.startsWith('bottom-up');
    const topDisplayRow = isBottomUp ? project.height - bounds.minVRow : bounds.minVRow + 1;
    const botDisplayRow = isBottomUp ? project.height - bounds.maxVRow : bounds.maxVRow + 1;
    const spanH = Math.max(2, botY - topY);

    ctx.save();
    // Thin vertical bracket just outside the left edge of the artwork
    const bracketX = gridLeftX - 5;
    ctx.strokeStyle = '#a1a1aa';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(bracketX + 2.5, topY);
    ctx.lineTo(bracketX, topY);
    ctx.lineTo(bracketX, botY);
    ctx.lineTo(bracketX + 2.5, botY);
    ctx.stroke();

    ctx.fillStyle = '#d4d4d8';
    ctx.font = '600 9.5px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    if (topDisplayRow === botDisplayRow || spanH < 16) {
      const label =
        topDisplayRow === botDisplayRow
          ? `R${topDisplayRow}`
          : `R${Math.min(topDisplayRow, botDisplayRow)}–${Math.max(topDisplayRow, botDisplayRow)}`;
      ctx.fillText(label, bracketX - 3, (topY + botY) / 2);
    } else {
      ctx.fillText(`R${topDisplayRow}`, bracketX - 3, topY + 2);
      ctx.fillText(`R${botDisplayRow}`, bracketX - 3, botY - 2);
    }
    ctx.restore();
  }

  private buildColorPaletteCache(project: TapestryProject): Array<{ hex: string; gray: string }> {
    return project.colors.map((_, i) => {
      const effIdx = this.engine.resolveEffectiveColorIndex(project.colors, i);
      const hex = project.colors[effIdx]?.hex ?? '#52525b';
      const clean = hex.replace('#', '');
      const r = parseInt(clean.slice(0, 2), 16) || 0;
      const g = parseInt(clean.slice(2, 4), 16) || 0;
      const b = parseInt(clean.slice(4, 6), 16) || 0;
      const lum = Math.round(r * 0.299 + g * 0.587 + b * 0.114);
      const v = Math.max(0, Math.min(255, lum)).toString(16).padStart(2, '0');
      return { hex, gray: `#${v}${v}${v}` };
    });
  }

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

  private drawBadgeVectorIcon(
    ctx: CanvasRenderingContext2D,
    icon: SessionBadgeIcon,
    cx: number,
    cy: number,
    color: string,
  ): void {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (icon === 'milestone') {
      ctx.beginPath();
      ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, 1.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (icon === 'streak' || icon === 'bolt') {
      ctx.beginPath();
      ctx.moveTo(cx + 0.5, cy - 4.5);
      ctx.lineTo(cx - 3, cy + 0.5);
      ctx.lineTo(cx, cy + 0.5);
      ctx.lineTo(cx - 0.5, cy + 4.5);
      ctx.lineTo(cx + 3, cy - 0.5);
      ctx.lineTo(cx, cy - 0.5);
      ctx.closePath();
      ctx.stroke();
    } else if (icon === 'trophy') {
      ctx.beginPath();
      ctx.moveTo(cx - 3.5, cy - 3.5);
      ctx.lineTo(cx + 3.5, cy - 3.5);
      ctx.lineTo(cx + 2, cy + 1);
      ctx.lineTo(cx - 2, cy + 1);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, cy + 1);
      ctx.lineTo(cx, cy + 4);
      ctx.moveTo(cx - 2.5, cy + 4);
      ctx.lineTo(cx + 2.5, cy + 4);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(cx, cy, 4.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, cy - 2.2);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx + 1.8, cy + 1);
      ctx.stroke();
    }
    ctx.restore();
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

  private getSessionBounds(
    project: TapestryProject,
    ranges: StitchRange[],
  ): { minCol: number; maxCol: number; minVRow: number; maxVRow: number } | null {
    if (ranges.length === 0) return null;
    let minCol = project.width - 1;
    let maxCol = 0;
    let minVRow = project.height - 1;
    let maxVRow = 0;
    let found = false;

    for (const r of ranges) {
      const startRow = Math.floor(r.start / project.width);
      const endRow = Math.floor((r.end - 1) / project.width);
      for (let sr = startRow; sr <= endRow; sr++) {
        const rowStartLin = Math.max(r.start, sr * project.width);
        const rowEndLin = Math.min(r.end - 1, (sr + 1) * project.width - 1);
        const c1 = this.engine.linearToCell(rowStartLin, project.width, project.height, project.direction);
        const c2 = this.engine.linearToCell(rowEndLin, project.width, project.height, project.direction);
        minCol = Math.min(minCol, c1.col, c2.col);
        maxCol = Math.max(maxCol, c1.col, c2.col);
        minVRow = Math.min(minVRow, c1.row);
        maxVRow = Math.max(maxVRow, c1.row);
        found = true;
      }
    }

    return found ? { minCol, maxCol, minVRow, maxVRow } : null;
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
