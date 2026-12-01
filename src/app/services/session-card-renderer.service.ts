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

export interface PreviewCamera {
  /** 1 = default fit around worked stitches; > 1 zooms in */
  zoom: number;
  /** Pan offset in stitch columns from default center */
  panCol: number;
  /** Pan offset in stitch rows from default center */
  panRow: number;
}

@Injectable({ providedIn: 'root' })
export class SessionCardRendererService {
  private readonly engine = inject(SectionEngineService);

  /** Renders the exact-color dark summary card onto a canvas (2x HiDPI) and returns the canvas. */
  renderSummaryCardCanvas(
    project: TapestryProject,
    summary: SessionSummaryData,
    mode: SummaryVisualMode,
    camera?: PreviewCamera,
  ): HTMLCanvasElement {
    const scale = 2;
    const cardW = 680;
    const pad = 26;
    const innerW = cardW - pad * 2;
    const visualH = mode === 'strip' ? 248 : 290;
    const hasBadges = summary.badges.length > 0;
    const hasColors = summary.colorBreakdown.length > 0;
    const headerH = hasBadges ? 76 : 50;
    const statsH = 68;
    const colorsH = hasColors ? 34 : 0;
    const barH = 34;
    const cardH =
      pad + headerH + 14 + visualH + 16 + statsH + (hasColors ? 12 + colorsH : 0) + 14 + barH + pad;

    const canvas = document.createElement('canvas');
    canvas.width = cardW * scale;
    canvas.height = cardH * scale;
    const ctx = canvas.getContext('2d')!;
    ctx.scale(scale, scale);

    ctx.fillStyle = '#141210';
    ctx.fillRect(0, 0, cardW, cardH);

    this.roundRect(ctx, 1, 1, cardW - 2, cardH - 2, 14);
    ctx.fillStyle = '#1c1917';
    ctx.fill();
    ctx.strokeStyle = '#2e2925';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Header
    let y = pad;
    ctx.fillStyle = '#f2ede7';
    ctx.font = '700 20px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(this.truncateText(ctx, summary.title, innerW - 180), pad, y);

    ctx.textAlign = 'right';
    if (summary.xpEarned > 0) {
      ctx.fillStyle = '#c98a5b';
      ctx.font = '700 13px ui-monospace, SFMono-Regular, monospace';
      const xpText = `+${summary.xpEarned.toLocaleString()} XP${summary.peakMultiplier > 1 ? ` · ${summary.peakMultiplier}×` : ''}`;
      ctx.fillText(xpText, cardW - pad, y + 3);
      if (summary.levelLabel) {
        ctx.fillStyle = '#a89f94';
        ctx.font = '500 11px ui-monospace, SFMono-Regular, monospace';
        ctx.fillText(summary.levelLabel, cardW - pad, y + 22);
      }
    }
    ctx.textAlign = 'left';

    ctx.fillStyle = '#a89f94';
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
            ? 'rgba(212, 180, 131, 0.12)'
            : badge.tone === 'accent'
              ? 'rgba(201, 138, 91, 0.12)'
              : '#2e2925';
        ctx.fill();
        ctx.strokeStyle =
          badge.tone === 'gold'
            ? 'rgba(212, 180, 131, 0.38)'
            : badge.tone === 'accent'
              ? 'rgba(201, 138, 91, 0.38)'
              : '#443c35';
        ctx.lineWidth = 1;
        ctx.stroke();

        const fg =
          badge.tone === 'gold'
            ? '#d4b483'
            : badge.tone === 'accent'
              ? '#d9a679'
              : '#e7e1da';
        this.drawBadgeVectorIcon(ctx, badge.icon, bx + 11, by + 11, fg);
        ctx.fillStyle = fg;
        ctx.fillText(badge.label, bx + 21, by + 5.5);
        bx += bw + 7;
      }
    }

    // Visual Overview Frame
    y = pad + headerH + 14;
    this.roundRect(ctx, pad, y, innerW, visualH, 10);
    ctx.fillStyle = '#100e0d';
    ctx.fill();
    ctx.strokeStyle = '#2e2925';
    ctx.lineWidth = 1;
    ctx.stroke();

    if (mode === 'strip') {
      this.drawStripWithMinimap(
        ctx,
        project,
        summary,
        pad + 10,
        y + 10,
        innerW - 20,
        visualH - 20,
        camera,
      );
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
      ctx.fillStyle = '#24201d';
      ctx.fill();
      ctx.strokeStyle = '#2e2925';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#787067';
      ctx.font = '600 10px ui-monospace, SFMono-Regular, monospace';
      ctx.fillText(st.label, sx + 12, y + 10);

      ctx.fillStyle = '#f2ede7';
      ctx.font = '700 18px system-ui, -apple-system, Segoe UI, sans-serif';
      ctx.fillText(st.value, sx + 12, y + 27);

      if (st.sub) {
        ctx.fillStyle = '#c98a5b';
        ctx.font = '500 11px ui-monospace, SFMono-Regular, monospace';
        ctx.fillText(st.sub, sx + 12, y + 49);
      }
    });

    // Compact Yarn Color Breakdown Row
    if (hasColors) {
      y += statsH + 12;
      let cx = pad;
      const chipH = 24;
      ctx.font = '600 11px ui-monospace, SFMono-Regular, monospace';
      ctx.textBaseline = 'middle';

      for (let i = 0; i < summary.colorBreakdown.length; i++) {
        const item = summary.colorBreakdown[i];
        const countStr = item.count.toLocaleString();
        const textW = ctx.measureText(countStr).width;
        const chipW = 24 + textW + 10;
        const remaining = summary.colorBreakdown.length - i;

        // Reserve space for "+N" overflow pill if needed
        if (remaining > 1 && cx + chipW + 44 > cardW - pad) {
          const moreStr = `+${remaining}`;
          const moreW = ctx.measureText(moreStr).width + 16;
          this.roundRect(ctx, cx, y + 4, moreW, chipH, 7);
          ctx.fillStyle = '#24201d';
          ctx.fill();
          ctx.strokeStyle = '#2e2925';
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.fillStyle = '#a89f94';
          ctx.fillText(moreStr, cx + 8, y + 4 + chipH / 2 + 0.5);
          break;
        }
        if (cx + chipW > cardW - pad) break;

        this.roundRect(ctx, cx, y + 4, chipW, chipH, 7);
        ctx.fillStyle = '#24201d';
        ctx.fill();
        ctx.strokeStyle = '#2e2925';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Exact yarn swatch square
        this.roundRect(ctx, cx + 5, y + 8, 15, 15, 3.5);
        ctx.fillStyle = item.hex;
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.lineWidth = 0.8;
        ctx.stroke();

        ctx.fillStyle = '#e7e1da';
        ctx.fillText(countStr, cx + 25, y + 4 + chipH / 2 + 0.5);
        cx += chipW + 6;
      }

      ctx.textBaseline = 'top';
      y += colorsH + 14;
    } else {
      y += statsH + 14;
    }

    // Bottom Progress Bar
    ctx.fillStyle = '#a89f94';
    ctx.font = '500 11.5px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(
      `${summary.progressBeforePct.toFixed(1)}% → ${summary.progressAfterPct.toFixed(1)}% (+${summary.progressDeltaPct.toFixed(1)}%)`,
      pad,
      y,
    );
    ctx.textAlign = 'right';
    ctx.fillStyle = '#787067';
    ctx.fillText(
      `${summary.endCompletedCount.toLocaleString()} / ${summary.totalStitches.toLocaleString()}`,
      cardW - pad,
      y,
    );
    ctx.textAlign = 'left';

    const trackY = y + 18;
    const trackH = 9;
    this.roundRect(ctx, pad, trackY, innerW, trackH, 4.5);
    ctx.fillStyle = '#2e2925';
    ctx.fill();

    const beforeW = Math.max(0, Math.min(innerW, (summary.progressBeforePct / 100) * innerW));
    const afterW = Math.max(beforeW, Math.min(innerW, (summary.progressAfterPct / 100) * innerW));
    if (afterW > 0) {
      this.roundRect(ctx, pad, trackY, afterW, trackH, 4.5);
      ctx.fillStyle = '#c98a5b';
      ctx.fill();
    }
    if (beforeW > 0) {
      this.roundRect(ctx, pad, trackY, beforeW, trackH, 4.5);
      ctx.fillStyle = '#a89f94';
      ctx.fill();
    }

    return canvas;
  }

  /**
   * Renders a full-width Color Spotlight crop tightly framed around the worked stitches,
   * supporting interactive zoom & pan via `camera`. Returns the rendered `cellSize` in CSS px.
   */
  drawStripWithMinimap(
    ctx: CanvasRenderingContext2D,
    project: TapestryProject,
    summary: SessionSummaryData,
    x: number,
    y: number,
    w: number,
    h: number,
    camera?: PreviewCamera,
  ): number {
    const bounds = this.getSessionBounds(project, summary.ranges);
    if (!bounds) {
      ctx.fillStyle = '#787067';
      ctx.font = '500 12px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('No stitches', x + w / 2, y + h / 2 - 6);
      ctx.textAlign = 'left';
      return 1;
    }

    const colSpan = bounds.maxCol - bounds.minCol + 1;
    const rowSpan = bounds.maxVRow - bounds.minVRow + 1;

    // Base fit window around worked columns (~10% padding on each side, min 24 cols)
    const colPad = Math.max(6, Math.round(colSpan * 0.1));
    const baseCols = Math.min(project.width, Math.max(24, colSpan + colPad * 2));
    const baseCell = Math.min(w / baseCols, h / Math.max(rowSpan + 4, 1));

    const zoom = Math.max(1, Math.min(12, camera?.zoom ?? 1));
    const finalCell = baseCell * zoom;

    const baseCenterCol = (bounds.minCol + bounds.maxCol + 1) / 2;
    const baseCenterRow = (bounds.minVRow + bounds.maxVRow + 1) / 2;

    const halfVisCols = w / (2 * finalCell);
    const halfVisRows = h / (2 * finalCell);

    let centerCol = baseCenterCol + (camera?.panCol ?? 0);
    let centerRow = baseCenterRow + (camera?.panRow ?? 0);

    // Clamp center so we don't pan far past tapestry edges
    if (project.width <= halfVisCols * 2) {
      centerCol = project.width / 2;
    } else {
      centerCol = Math.max(halfVisCols, Math.min(project.width - halfVisCols, centerCol));
    }
    if (project.height <= halfVisRows * 2) {
      centerRow = project.height / 2;
    } else {
      centerRow = Math.max(halfVisRows, Math.min(project.height - halfVisRows, centerRow));
    }

    const ox = x + w / 2 - centerCol * finalCell;
    const oy = y + h / 2 - centerRow * finalCell;

    const colStart = Math.max(0, Math.floor((x - ox) / finalCell));
    const colEnd = Math.min(project.width - 1, Math.ceil((x + w - ox) / finalCell));
    const rowStart = Math.max(0, Math.floor((y - oy) / finalCell));
    const rowEnd = Math.min(project.height - 1, Math.ceil((y + h - oy) / finalCell));

    const colorCache = this.buildColorPaletteCache(project);

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();

    for (let vRow = rowStart; vRow <= rowEnd; vRow++) {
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
        const entry = colorCache[rawIdx] ?? { hex: '#5c534a', gray: '#5c534a' };

        const cx = ox + col * finalCell;
        const cy = oy + vRow * finalCell;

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

        if (finalCell >= 6 && inSession) {
          ctx.globalAlpha = 0.22;
          ctx.strokeStyle = '#100e0d';
          ctx.lineWidth = 0.6;
          ctx.strokeRect(cx, cy, finalCell, finalCell);
        }
      }
    }

    ctx.globalAlpha = 1;
    ctx.restore();
    return finalCell;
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
  ): void {
    const cellSize = Math.min(w / project.width, h / project.height);
    const gridW = cellSize * project.width;
    const gridH = cellSize * project.height;
    const ox = x + (w - gridW) / 2;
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
        const entry = colorCache[rawIdx] ?? { hex: '#5c534a', gray: '#5c534a' };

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

        if (cellSize >= 7 && inSession) {
          ctx.globalAlpha = 0.22;
          ctx.strokeStyle = '#100e0d';
          ctx.lineWidth = 0.6;
          ctx.strokeRect(cx, cy, cellSize, cellSize);
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  private buildColorPaletteCache(project: TapestryProject): Array<{ hex: string; gray: string }> {
    return project.colors.map((_, i) => {
      const effIdx = this.engine.resolveEffectiveColorIndex(project.colors, i);
      const hex = project.colors[effIdx]?.hex ?? '#5c534a';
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
    camera?: PreviewCamera,
  ): Promise<'copied' | 'downloaded'> {
    const canvas = this.renderSummaryCardCanvas(project, summary, mode, camera);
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
    camera?: PreviewCamera,
  ): Promise<void> {
    const canvas = this.renderSummaryCardCanvas(project, summary, mode, camera);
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
