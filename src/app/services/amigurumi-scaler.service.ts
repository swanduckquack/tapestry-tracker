import { Injectable } from '@angular/core';
import {
  LoopModifier,
  ParsedPart,
  ParsedRound,
  ParsedStitchOp,
  StitchKind,
} from '../models/amigurumi.model';

@Injectable({ providedIn: 'root' })
export class AmigurumiScalerService {
  /**
   * Scales an amigurumi part using the SAME yarn & hook size by independently
   * adjusting thickness/circumference (widthScale) and overall length/rounds (lengthScale),
   * generating valid, crochetable instructions for every round.
   */
  scalePart(part: ParsedPart, widthScale: number, lengthScale: number = widthScale): ParsedPart {
    const wScale = Math.max(0.25, Math.min(2.5, widthScale));
    const lScale = Math.max(0.25, Math.min(3.0, lengthScale));
    if (
      (Math.abs(wScale - 1) < 0.005 && Math.abs(lScale - 1) < 0.005) ||
      part.rounds.length === 0
    ) {
      return part;
    }

    // Never turn 1-step spiked/branched accessories (like 3-toed Claws) into a magic ring
    if (
      part.rounds.length === 1 &&
      part.rounds[0].stitches.some((s) => s.kind === 'ch') &&
      part.rounds[0].stitches.some((s) => s.kind === 'slst')
    ) {
      return part;
    }

    const scaledRounds =
      part.mode === 'row'
        ? this.scaleFlatRows(part, wScale, lScale)
        : this.scaleRounds(part, wScale, lScale);

    return {
      ...part,
      rounds: scaledRounds,
      warnings: [],
    };
  }

  /**
   * Formats scaled parts back into a readable, copyable crochet pattern text.
   */
  formatPatternText(parts: ParsedPart[]): string {
    return parts
      .map((part) => {
        const meta: string[] = [];
        if (part.quantity > 1) meta.push(`make ${part.quantity}`);
        if (part.yarnStyle === 'fuzzy') meta.push('fuzzy');
        meta.push(`color: ${part.defaultColor}`);
        const header = `# ${part.name} (${meta.join(', ')})`;

        // Collapse consecutive identical plain rounds (e.g. Round 4-23: Sc in each st around – 8 sc)
        const lines: string[] = [header];
        let i = 0;
        while (i < part.rounds.length) {
          const r = part.rounds[i];
          const body = this.stripPrefix(r.rawText);
          let j = i;
          while (
            j + 1 < part.rounds.length &&
            part.rounds[j + 1].mode === r.mode &&
            part.rounds[j + 1].roundNumber === part.rounds[j].roundNumber + 1 &&
            this.stripPrefix(part.rounds[j + 1].rawText) === body &&
            part.rounds[j + 1].color === r.color &&
            r.roundNumber > 0
          ) {
            j++;
          }

          const colorTag =
            r.color && r.color !== part.defaultColor ? `[color: ${r.color}] ` : '';

          if (j > i) {
            const prefix = r.mode === 'row' ? 'Row' : 'Round';
            lines.push(`${prefix} ${r.roundNumber}-${part.rounds[j].roundNumber}: ${colorTag}${body}`);
          } else {
            lines.push(`${r.label}: ${colorTag}${body}`);
          }
          i = j + 1;
        }
        return lines.join('\n');
      })
      .join('\n\n');
  }

  private scaleRounds(part: ParsedPart, widthScale: number, lengthScale: number): ParsedRound[] {
    const orig = part.rounds;
    const origLen = orig.length;
    const newLen = origLen === 1 ? 1 : Math.max(2, Math.round(origLen * lengthScale));
    const result: ParsedRound[] = [];

    let prevCount = 0;

    for (let i = 0; i < newLen; i++) {
      const t = newLen > 1 ? (i / (newLen - 1)) * (origLen - 1) : 0;
      const loIdx = Math.floor(t);
      const hiIdx = Math.min(origLen - 1, Math.ceil(t));
      const frac = t - loIdx;
      const nearest = orig[Math.round(t)];

      const interpOrigCount =
        orig[loIdx].actualCount * (1 - frac) + orig[hiIdx].actualCount * frac;
      let targetCount = Math.max(4, Math.round(interpOrigCount * widthScale));

      const color = nearest.color ?? part.defaultColor;
      const loop: LoopModifier = nearest.stitches[0]?.loop ?? 'both';
      const baseKind = this.dominantPlainKind(nearest.stitches);

      if (i === 0) {
        // Magic ring start: keep realistic (4..8 sts) so it closes cleanly
        const mrCount = Math.max(4, Math.min(8, targetCount));
        const stitches: ParsedStitchOp[] = Array.from({ length: mrCount }, () => ({
          kind: baseKind,
          loop,
          color,
        }));
        const rawText = `Round 1: ${mrCount} ${baseKind} into magic ring – ${mrCount} ${baseKind}`;
        result.push({
          roundNumber: 1,
          label: 'Round 1',
          rawText,
          mode: 'round',
          stitches,
          expectedCount: mrCount,
          actualCount: mrCount,
          color,
        });
        prevCount = mrCount;
        continue;
      }

      // Clamp targetCount to what is physically crochetable in one round from prevCount
      const maxReachable = prevCount * 2;
      const minReachable = Math.max(4, Math.ceil(prevCount / 2));
      targetCount = Math.max(minReachable, Math.min(maxReachable, targetCount));

      // Keep final closed round small if original ended closed (<= 6 sts)
      if (i === newLen - 1 && orig[origLen - 1].actualCount <= 6) {
        targetCount = Math.max(4, Math.min(6, Math.max(minReachable, targetCount)));
      }

      const { stitches, instruction } = this.buildTransitionRound(
        prevCount,
        targetCount,
        baseKind,
        loop,
        color,
      );

      const roundNum = i + 1;
      const loopTag = loop !== 'both' ? `${loop.toUpperCase()} ` : '';
      result.push({
        roundNumber: roundNum,
        label: `Round ${roundNum}`,
        rawText: `Round ${roundNum}: ${loopTag}${instruction} – ${targetCount} ${baseKind}`,
        mode: 'round',
        stitches,
        expectedCount: targetCount,
        actualCount: targetCount,
        color,
      });
      prevCount = targetCount;
    }

    return result;
  }

  private scaleFlatRows(part: ParsedPart, widthScale: number, lengthScale: number): ParsedRound[] {
    const orig = part.rounds;
    // Keep 1-row spiked/branched accessories (like 3-toed claws) intact
    if (
      orig.length === 1 &&
      orig[0].stitches.some((s) => s.kind === 'ch') &&
      orig[0].stitches.some((s) => s.kind === 'slst')
    ) {
      return orig;
    }
    const hasFoundation = orig[0]?.label === 'Foundation';
    const contentRows = hasFoundation ? orig.slice(1) : orig;
    const newRowCount = Math.max(1, Math.round(contentRows.length * widthScale));
    const result: ParsedRound[] = [];

    if (hasFoundation) {
      const baseRowCount = contentRows[0]?.actualCount ?? Math.max(4, orig[0].actualCount - 1);
      const scaledRowSts = Math.max(4, Math.round(baseRowCount * lengthScale));
      const chCount = scaledRowSts + 1;
      const color = orig[0].color ?? part.defaultColor;
      result.push({
        roundNumber: 0,
        label: 'Foundation',
        rawText: `Foundation: Ch ${chCount}`,
        mode: 'row',
        stitches: Array.from({ length: chCount }, () => ({
          kind: 'ch' as StitchKind,
          loop: 'both' as LoopModifier,
          color,
        })),
        expectedCount: chCount,
        actualCount: chCount,
        color,
      });
    }

    if (contentRows.length === 0) {
      return result;
    }

    for (let i = 0; i < newRowCount; i++) {
      const t =
        newRowCount > 1 ? (i / (newRowCount - 1)) * (contentRows.length - 1) : 0;
      const nearestIdx = Math.min(contentRows.length - 1, Math.max(0, Math.round(t)));
      const nearest = contentRows[nearestIdx];
      if (!nearest) continue;
      const color = nearest.color ?? part.defaultColor;
      const loop: LoopModifier = nearest.stitches[0]?.loop ?? 'both';
      const scaledSts = Math.max(4, Math.round(nearest.actualCount * lengthScale));

      // Preserve ruffled inc3 rows (like curly tentacles)
      const isInc3Row =
        nearest.stitches.length > 0 &&
        nearest.stitches.every((s) => s.kind === 'inc3');

      const rowNum = i + 1;
      if (isInc3Row) {
        const opsCount = Math.max(3, Math.round(nearest.stitches.length * lengthScale));
        const stitches: ParsedStitchOp[] = Array.from({ length: opsCount }, () => ({
          kind: 'inc3' as StitchKind,
          loop,
          color,
        }));
        result.push({
          roundNumber: rowNum,
          label: `Row ${rowNum}`,
          rawText: `Row ${rowNum}: ${opsCount} inc3`,
          mode: 'row',
          stitches,
          expectedCount: opsCount * 3,
          actualCount: opsCount * 3,
          color,
        });
      } else {
        const kind = this.dominantPlainKind(nearest.stitches);
        const stitches: ParsedStitchOp[] = Array.from({ length: scaledSts }, () => ({
          kind,
          loop,
          color,
        }));
        const instr =
          rowNum === 1 && hasFoundation
            ? `${kind} in each ch across – ${scaledSts} ${kind}`
            : `Ch 1, turn, ${kind} in each st across – ${scaledSts} ${kind}`;
        result.push({
          roundNumber: rowNum,
          label: `Row ${rowNum}`,
          rawText: `Row ${rowNum}: ${instr}`,
          mode: 'row',
          stitches,
          expectedCount: scaledSts,
          actualCount: scaledSts,
          color,
        });
      }
    }

    return result;
  }

  private buildTransitionRound(
    prevCount: number,
    targetCount: number,
    plainKind: StitchKind,
    loop: LoopModifier,
    color: string,
  ): { stitches: ParsedStitchOp[]; instruction: string } {
    if (targetCount === prevCount) {
      return {
        stitches: Array.from({ length: targetCount }, () => ({ kind: plainKind, loop, color })),
        instruction: `${plainKind} in each st around`,
      };
    }

    if (targetCount > prevCount) {
      const incCount = targetCount - prevCount;
      if (incCount === prevCount) {
        return {
          stitches: Array.from({ length: incCount }, () => ({ kind: 'inc', loop, color })),
          instruction: `${incCount} inc`,
        };
      }

      const plainTotal = prevCount - incCount;
      const basePlain = Math.floor(plainTotal / incCount);
      const remainder = plainTotal % incCount;

      const stitches: ParsedStitchOp[] = [];
      for (let i = 0; i < incCount; i++) {
        const nPlain = basePlain + (i < remainder ? 1 : 0);
        for (let p = 0; p < nPlain; p++) {
          stitches.push({ kind: plainKind, loop, color });
        }
        stitches.push({ kind: 'inc', loop, color });
      }

      const instruction =
        remainder === 0
          ? basePlain === 0
            ? `${incCount} inc`
            : `(${basePlain} ${plainKind}, inc) x ${incCount}`
          : basePlain === 0
            ? `(${plainKind}, inc) x ${remainder}, ${incCount - remainder} inc`
            : `(${basePlain + 1} ${plainKind}, inc) x ${remainder}, (${basePlain} ${plainKind}, inc) x ${incCount - remainder}`;

      return { stitches, instruction };
    }

    // Decrease round (targetCount < prevCount)
    const decCount = prevCount - targetCount;
    const plainTotal = prevCount - decCount * 2;

    if (plainTotal <= 0) {
      return {
        stitches: Array.from({ length: decCount }, () => ({ kind: 'dec', loop, color })),
        instruction: `${decCount} dec`,
      };
    }

    const basePlain = Math.floor(plainTotal / decCount);
    const remainder = plainTotal % decCount;
    const stitches: ParsedStitchOp[] = [];
    for (let i = 0; i < decCount; i++) {
      const nPlain = basePlain + (i < remainder ? 1 : 0);
      for (let p = 0; p < nPlain; p++) {
        stitches.push({ kind: plainKind, loop, color });
      }
      stitches.push({ kind: 'dec', loop, color });
    }

    const instruction =
      remainder === 0
        ? `(${basePlain} ${plainKind}, dec) x ${decCount}`
        : basePlain === 0
          ? `(${plainKind}, dec) x ${remainder}, ${decCount - remainder} dec`
          : `(${basePlain + 1} ${plainKind}, dec) x ${remainder}, (${basePlain} ${plainKind}, dec) x ${decCount - remainder}`;

    return { stitches, instruction };
  }

  private dominantPlainKind(ops: ParsedStitchOp[]): StitchKind {
    for (const op of ops) {
      if (op.kind === 'hdc' || op.kind === 'dc' || op.kind === 'tr') {
        return op.kind;
      }
    }
    return 'sc';
  }

  private stripPrefix(rawText: string): string {
    return rawText
      .replace(/^(?:rounds?|rows?|r|foundation)\s*\d*(?:\s*[-–—to]+\s*\d+)?\s*[:.]\s*/i, '')
      .replace(/\[color\s*:\s*[^\]]+\]/gi, '')
      .trim();
  }
}
