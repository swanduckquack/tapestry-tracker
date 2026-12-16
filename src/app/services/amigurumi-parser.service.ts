import { Injectable } from '@angular/core';
import {
  LoopModifier,
  ParsedPart,
  ParsedPattern,
  ParsedRound,
  ParsedStitchOp,
  StitchGraph,
  StitchKind,
  StitchNode,
  YarnStyle,
} from '../models/amigurumi.model';

const NAMED_COLORS: Record<string, string> = {
  white: '#f6f3ee',
  cream: '#efe5d6',
  ivory: '#f4ede1',
  beige: '#dccab4',
  tan: '#c8a986',
  brown: '#8b5e3c',
  darkbrown: '#523624',
  black: '#242222',
  charcoal: '#3a383a',
  gray: '#8d8b8a',
  grey: '#8d8b8a',
  red: '#c95454',
  pink: '#e5a3b0',
  peach: '#e8b498',
  orange: '#d87d4a',
  yellow: '#e6c667',
  gold: '#c98a5b',
  green: '#6f9c74',
  sage: '#8fa889',
  teal: '#558b8e',
  blue: '#5d84b3',
  navy: '#2c3554',
  purple: '#7a639c',
  lightpurple: '#b89ad4',
  darkpurple: '#5b3c7d',
  lavender: '#c7b2e0',
  lilac: '#c7b2e0',
  mint: '#9fd4be',
  coral: '#e07a68',
  indigo: '#2c2a3e',
  mulberry: '#8c3b4a',
  burgundy: '#6e2836',
  maroon: '#6b2733',
  wine: '#722b39',
  berry: '#943a54',
  plum: '#6c3c68',
  mauve: '#b38b9c',
  rose: '#cf7d8d',
  blush: '#ecc1c6',
  mustard: '#c99b38',
  ochre: '#c48f36',
  olive: '#707845',
  forest: '#3b6144',
  emerald: '#3d825b',
  aqua: '#77c2c4',
  turquoise: '#55b0b5',
  sky: '#8db9dc',
  royal: '#3a5ca8',
  rust: '#a84f32',
  terracotta: '#c26b4e',
  cinnamon: '#9e5a38',
  caramel: '#b87a4b',
  taupe: '#998b7d',
  oatmeal: '#dfd3c1',
  ecru: '#e6dcc8',
  sand: '#d9c5a3',
  chocolate: '#5c3b28',
  espresso: '#3d281c',
  magenta: '#b8427d',
  crimson: '#a82c38',
};

const DEFAULT_PART_PALETTE = [
  '#f2ede7',
  '#c98a5b',
  '#8fa889',
  '#d4b483',
  '#d97c6c',
  '#7e9bb8',
  '#9c82b5',
];

interface RawPartBlock {
  name: string;
  quantity: number;
  defaultColor: string;
  yarnStyle: YarnStyle;
  lines: string[];
}

@Injectable({ providedIn: 'root' })
export class AmigurumiParserService {
  parsePattern(input: string): ParsedPattern {
    const blocks = this.splitIntoPartBlocks(input);
    const warnings: string[] = [];
    const parts: ParsedPart[] = [];

    for (let i = 0; i < blocks.length; i++) {
      const parsed = this.parsePartBlock(blocks[i], i);
      if (parsed.rounds.length > 0) {
        parts.push(parsed);
        warnings.push(...parsed.warnings.map((w) => `${parsed.name}: ${w}`));
      }
    }

    if (parts.length === 0) {
      warnings.push('No crochet rounds or rows could be parsed from the pattern text.');
    }

    return { parts, warnings };
  }

  buildStitchGraph(part: ParsedPart): StitchGraph {
    const nodes: StitchNode[] = [];
    const triangles: [number, number, number][] = [];
    const roundNodeIds: number[][] = [];

    for (let rIdx = 0; rIdx < part.rounds.length; rIdx++) {
      const round = part.rounds[rIdx];
      const prevIds = rIdx > 0 ? roundNodeIds[rIdx - 1] : [];
      const curIds: number[] = [];

      let parentCursor = 0;

      for (const op of round.stitches) {
        const color = op.color ?? round.color ?? part.defaultColor;

        if (rIdx === 0 || prevIds.length === 0) {
          const produced = this.producedCount(op.kind);
          for (let k = 0; k < produced; k++) {
            const id = nodes.length;
            nodes.push(this.createNode(id, rIdx, curIds.length, op.kind, op.loop, color, []));
            curIds.push(id);
          }
          continue;
        }

        const consumed = this.consumedCount(op.kind);
        const produced = this.producedCount(op.kind);
        const parents: number[] = [];

        for (let c = 0; c < consumed; c++) {
          const pIdx = Math.min(parentCursor, prevIds.length - 1);
          parents.push(prevIds[pIdx]);
          if (parentCursor < prevIds.length - 1) {
            parentCursor++;
          } else {
            parentCursor = prevIds.length;
          }
        }

        for (let k = 0; k < produced; k++) {
          const id = nodes.length;
          nodes.push(this.createNode(id, rIdx, curIds.length, op.kind, op.loop, color, parents));
          curIds.push(id);
        }
      }

      for (let i = 0; i < curIds.length; i++) {
        const node = nodes[curIds[i]];
        node.stitchInRound = i;
        if (round.mode === 'round' && curIds.length > 1) {
          node.prevInRound = curIds[(i - 1 + curIds.length) % curIds.length];
          node.nextInRound = curIds[(i + 1) % curIds.length];
        } else {
          node.prevInRound = i > 0 ? curIds[i - 1] : null;
          node.nextInRound = i < curIds.length - 1 ? curIds[i + 1] : null;
        }
      }

      roundNodeIds.push(curIds);

      // Build surface triangles between prevIds and curIds
      if (prevIds.length >= 2 && curIds.length >= 2) {
        this.triangulateRingPair(prevIds, curIds, round.mode === 'round', triangles);
      }
    }

    // Cap bottom and top if closed round with small opening
    const isClosedTube = part.mode === 'round' && roundNodeIds.length >= 2;

    return {
      partId: part.id,
      partName: part.name,
      quantity: part.quantity,
      yarnStyle: part.yarnStyle,
      mode: part.mode,
      isClosedTube,
      nodes,
      edges: [],
      triangles,
      roundCount: part.rounds.length,
      bounds: {
        minX: 0,
        maxX: 0,
        minY: 0,
        maxY: 0,
        minZ: 0,
        maxZ: 0,
        width: 0,
        height: 0,
        depth: 0,
      },
    };
  }

  private splitIntoPartBlocks(input: string): RawPartBlock[] {
    const initialLines = input
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('//'));

    // Detect repeated PDF running headers/footers (lines appearing verbatim 3+ times that aren't rounds/rows)
    const freq = new Map<string, number>();
    for (const l of initialLines) {
      freq.set(l, (freq.get(l) ?? 0) + 1);
    }

    const rawLines = initialLines.filter((l) => {
      if (/^\d{1,3}$/.test(l)) return false; // Standalone PDF page numbers
      if ((freq.get(l) ?? 0) >= 3 && !this.looksLikeInstructionLine(l) && l.length > 6) {
        return false; // Repeated PDF page header/footer
      }
      return true;
    });

    const blocks: RawPartBlock[] = [];
    let current: RawPartBlock | null = null;
    let colorIdx = 0;

    for (const line of rawLines) {
      const header = this.tryParsePartHeader(line, colorIdx);
      if (header) {
        current = { ...header, lines: [] };
        blocks.push(current);
        colorIdx++;
        continue;
      }

      if (!current) {
        current = {
          name: 'Piece 1',
          quantity: 1,
          defaultColor: DEFAULT_PART_PALETTE[colorIdx % DEFAULT_PART_PALETTE.length],
          yarnStyle: 'smooth',
          lines: [],
        };
        blocks.push(current);
        colorIdx++;
      }

      current.lines.push(line);
    }

    return blocks;
  }

  private tryParsePartHeader(
    line: string,
    colorIdx: number,
  ): Omit<RawPartBlock, 'lines'> | null {
    // Strip markdown links first
    const cleanLine = line.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();

    // Handle glued prose + header like "First make two legs:Leg 2x:"
    const gluedMatch = cleanLine.match(/:([A-Z][a-zA-Z0-9\s]{1,24}(?:\s+\d+x|\s+x\d+)?)\s*:$/);
    if (gluedMatch && !this.looksLikeInstructionLine(gluedMatch[1])) {
      return this.buildHeaderMeta(gluedMatch[1].trim(), colorIdx);
    }

    // Explicit markdown header: # BODY (make 2, fuzzy, color: #fff) — ignore numeric captions like "#13"
    const mdMatch = cleanLine.match(/^#{1,3}\s+([a-zA-Z].+)$/);
    let candidate: string | null = mdMatch ? mdMatch[1].trim() : null;

    // Bold header: **BODY**, ALL CAPS header, Title Case header ending with ":",
    // OR crochet part header with "(make ...)" / "(using ... yarn)" like "Small plates (make 4 total...)"
    if (!candidate) {
      const boldMatch = cleanLine.match(/^\*\*(.+?)\*\*$/);
      if (boldMatch && !this.looksLikeInstructionLine(boldMatch[1])) {
        candidate = boldMatch[1].trim();
      } else if (
        !this.looksLikeInstructionLine(cleanLine) &&
        /^[A-Z][A-Z0-9\s/&:-]{1,36}(?:\s*\([^)]{1,32}\))?:?$/.test(cleanLine)
      ) {
        candidate = cleanLine.replace(/:$/, '').trim();
      } else if (
        !this.looksLikeInstructionLine(cleanLine) &&
        !/^(?:note|tip|subscribe|use|change|fasten|stuff|sew|insert|finish|put|continue|in the|wrap|flatten|pic\.?|stop|do not|position|using|when|making)\b/i.test(
          cleanLine,
        ) &&
        /^[A-Z][a-zA-Z0-9\s/&()-]{1,30}:$/.test(cleanLine)
      ) {
        candidate = cleanLine.replace(/:$/, '').trim();
      } else if (
        !this.looksLikeInstructionLine(cleanLine) &&
        !/^(?:note|tip|subscribe|use|change|fasten|stuff|sew|insert|finish|put|continue|in the|wrap|flatten|pic\.?|stop|do not|position|using|when|making)\b/i.test(
          cleanLine,
        ) &&
        /^[A-Z][a-zA-Z\s]{1,34}\((?:make\s+(?:\d+|one|two|three|four)|using\s+[^)]+yarn)[^)]*\)$/i.test(
          cleanLine,
        )
      ) {
        candidate = cleanLine;
      }
    }

    if (!candidate) return null;
    return this.buildHeaderMeta(candidate, colorIdx);
  }

  private buildHeaderMeta(
    candidate: string,
    colorIdx: number,
  ): Omit<RawPartBlock, 'lines'> {
    let quantity = 1;
    let yarnStyle: YarnStyle = 'smooth';
    let defaultColor = DEFAULT_PART_PALETTE[colorIdx % DEFAULT_PART_PALETTE.length];

    const qtyMatch = candidate.match(/\b(?:make\s+(\d+)|x\s*(\d+)|(\d+)\s*x)\b/i);
    if (qtyMatch) {
      quantity = Math.max(1, Math.min(12, parseInt(qtyMatch[1] || qtyMatch[2] || qtyMatch[3], 10)));
    }

    if (/\b(fuzzy|fluffy|pipsqueak|fur|chenille|velvet)\b/i.test(candidate)) {
      yarnStyle = 'fuzzy';
    }

    const extractedColor = this.extractColorToken(candidate);
    if (extractedColor) {
      defaultColor = extractedColor;
    }

    // Clean parenthetical metadata & trailing "2x" from display name
    const cleanName = candidate
      .replace(/\([^)]*\)/g, '')
      .replace(/\[[^\]]*\]/g, '')
      .replace(/\b(?:\d+\s*x|x\s*\d+)\b/gi, '')
      .replace(/:$/, '')
      .trim();

    return {
      name: cleanName || `Piece ${colorIdx + 1}`,
      quantity,
      defaultColor,
      yarnStyle,
    };
  }

  private looksLikeInstructionLine(line: string): boolean {
    return /^(?:rounds?|rnds?|rows?|r|foundation|ch)\s*\d*/i.test(line.trim());
  }

  private parsePartBlock(block: RawPartBlock, blockIndex: number): ParsedPart {
    const rounds: ParsedRound[] = [];
    const warnings: string[] = [];
    let partMode: 'round' | 'row' = 'round';
    let prevCount = 0;
    let partDefaultColor = block.defaultColor;
    let activeColor = block.defaultColor;

    // Reassemble multi-line wrapped PDF rounds (unclosed parens) & wrapped prose sentences
    const mergedLines: string[] = [];
    for (const raw of block.lines) {
      if (mergedLines.length > 0) {
        const prev = mergedLines[mergedLines.length - 1];
        const openP = (prev.match(/\(/g) ?? []).length - (prev.match(/\)/g) ?? []).length;
        const openB = (prev.match(/\[/g) ?? []).length - (prev.match(/\]/g) ?? []).length;
        const isWrappedProse =
          !this.looksLikeInstructionLine(prev) &&
          !/[.!?:]$/.test(prev) &&
          /^[a-z]/.test(raw) &&
          !this.looksLikeInstructionLine(raw);
        if (openP > 0 || openB > 0 || isWrappedProse) {
          mergedLines[mergedLines.length - 1] = `${prev} ${raw}`;
          continue;
        }
      }
      mergedLines.push(raw);
    }

    for (const origLine of mergedLines) {
      // Strip markdown links [text](url) -> text
      const rawLine = origLine.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();

      // Handle yarn color directive lines: "Use beige yarn", "Change to white yarn(...)", "Make in Cream."
      const yarnColorMatch =
        rawLine.match(/^(?:use|change\s+to|switch\s+to)\s+([a-zA-Z\s]+?)\s+yarn\b/i) ??
        rawLine.match(
          /^(?:make\s+in|work\s+in|start\s+(?:in|with)|in|use|change\s+to|switch\s+to)\s+([a-zA-Z\s]+?)(?:\s+yarn)?\s*\.?$/i,
        );
      if (yarnColorMatch) {
        const key = yarnColorMatch[1].trim().toLowerCase().replace(/\s+/g, '');
        if (NAMED_COLORS[key]) {
          activeColor = NAMED_COLORS[key];
          if (rounds.length === 0) {
            partDefaultColor = activeColor;
          }
          continue;
        }
        // Only swallow unrecognized color names if the line explicitly said "... yarn"
        if (/\byarn\b/i.test(rawLine)) {
          continue;
        }
      }

      // Skip purely descriptive notes, assembly prose, picture captions, and blog newsletter/ad banners
      if (
        /^(?:fasten|stuff|sew|weave in|insert|note:|finish|put |subscribe|get updates|we use your|first make|in the next|continue |wrap yarn|flatten|or use|cut |pic\.?\s*#|#\w+|stop |do not |position |using your|when you|making the\b|start to stuff|place |with the |your [a-z]+ |i love |please tag|ch\s+\d+\s*\(does not count)/i.test(
          rawLine,
        )
      ) {
        continue;
      }

      const lineColor = this.extractColorToken(rawLine);
      if (lineColor) {
        activeColor = lineColor;
      }

      // Clean inline color tags before parsing stitches
      const cleanedLine = rawLine
        .replace(/\[color\s*:\s*[^\]]+\]/gi, '')
        .replace(/\[#[0-9a-f]{3,6}\]/gi, '')
        .trim();

      // Match prefix: Round 1:, Rnd 1:, Rnd 12-14:, Rounds 4-45:, R4-45:, Row 2-4:, Foundation:
      const prefixMatch = cleanedLine.match(
        /^(?:(rounds?|rnds?|r)|(rows?)|(foundation))\s*(\d+)?(?:\s*[-–—to]+\s*(\d+))?\s*[:.]\s*(.+)$/i,
      );

      let mode: 'round' | 'row' = partMode;
      let startNum = rounds.length + 1;
      let endNum = startNum;
      let body = cleanedLine;
      let isFoundation = false;

      if (prefixMatch) {
        if (prefixMatch[2]) {
          mode = 'row';
          partMode = 'row';
        } else if (prefixMatch[3]) {
          mode = 'row';
          partMode = 'row';
          isFoundation = true;
        } else if (prefixMatch[1]) {
          mode = 'round';
        }

        if (prefixMatch[4]) {
          startNum = parseInt(prefixMatch[4], 10);
          endNum = prefixMatch[5] ? parseInt(prefixMatch[5], 10) : startNum;
        }
        body = prefixMatch[6].trim();
      } else if (/^ch\s+\d+\.?$/i.test(cleanedLine) && rounds.length === 0) {
        mode = 'row';
        partMode = 'row';
        isFoundation = true;
      } else if (/^ch\s+\d+\b/i.test(cleanedLine) && rounds.length === 0 && !/into\s+(?:first|1st|2nd|second)/i.test(cleanedLine)) {
        mode = 'row';
        partMode = 'row';
      }

      if (endNum < startNum) endNum = startNum;
      const repeatRounds = Math.min(200, endNum - startNum + 1);

      for (let rep = 0; rep < repeatRounds; rep++) {
        const roundNum = isFoundation ? 0 : startNum + rep;
        const parsed = this.parseSingleRound(
          body,
          rawLine,
          roundNum,
          mode,
          prevCount,
          activeColor,
          isFoundation,
        );

        if (parsed.stitches.length === 0) {
          if (rep === 0) {
            warnings.push(`Could not parse "${rawLine}"`);
          }
          continue;
        }

        if (parsed.warning && rep === 0) {
          warnings.push(`${parsed.label}: ${parsed.warning}`);
        }

        rounds.push(parsed);
        prevCount = parsed.actualCount;
      }
    }

    return {
      id: `${block.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${blockIndex}`,
      name: block.name,
      quantity: block.quantity,
      defaultColor: partDefaultColor,
      yarnStyle: block.yarnStyle,
      mode: partMode,
      rounds,
      warnings,
    };
  }

  private parseSingleRound(
    body: string,
    rawLine: string,
    roundNumber: number,
    mode: 'round' | 'row',
    prevCount: number,
    color: string,
    isFoundation: boolean,
  ): ParsedRound {
    // Convert asterisk repeat notation "*sc 6, dec* rep 2 times" -> "(sc 6, dec) repeat 2 times"
    // BEFORE stripping any other stray asterisks!
    let work = body
      .replace(
        /\*([^*]+)\*\s*(?:rep(?:eat)?\s*(\d+)\s*times?|(?:x|×)\s*(\d+)(?:\s*times?)?)/gi,
        (_, inner, n1, n2) => {
          return `(${inner.trim()}) x ${n1 || n2}`;
        },
      )
      .replace(/\*[^*]*\*/g, '')
      .trim();

    // Strip trailing round-count reminders after stitch count, e.g. "(18) 3 rounds" or "(12) 2 rows"
    work = work.replace(/\s+\d+\s+(?:rounds?|rnds?|rows?)\s*\.?$/i, '').trim();

    // Strip trailing prose parenthetical notes like "(see pics. #3 & #4)", "(you can use...)", "(8 rounds total...)"
    // while keeping stitch counts like "(22 sts)" or "(18)"!
    while (true) {
      const trailingParen = work.match(/\(([^()]*)\)\s*\.?$/);
      if (!trailingParen) break;
      const inside = trailingParen[1].trim();
      if (/^\d+\s*(?:sc|hdc|dc|tr|sts?|stitches?)?$/i.test(inside)) {
        break;
      }
      work = work.slice(0, trailingParen.index).trim();
    }

    // Extract expected stitch count at the end: "– 15 sc", "- 15", "(15)", "(15 sts)"
    let expectedCount: number | undefined;
    const dashCountMatch = work.match(/[–—-]\s*(\d+)\s*(?:sc|hdc|dc|tr|sts?|stitches?)?\s*\.?$/i);
    if (dashCountMatch) {
      expectedCount = parseInt(dashCountMatch[1], 10);
      work = work.slice(0, dashCountMatch.index).trim();
    } else {
      const parenCountMatch = work.match(/\((\d+)\s*(?:sc|hdc|dc|tr|sts?|stitches?)?\)\s*\.?$/i);
      if (parenCountMatch) {
        expectedCount = parseInt(parenCountMatch[1], 10);
        work = work.slice(0, parenCountMatch.index).trim();
      }
    }

    // Special case: "ch 2, starting in the 2nd ch from hook, sc 4" (ch-2 magic-ring start)
    const ch2StartMatch = work.match(
      /^ch\s+2\s*,\s*starting\s+in\s+(?:the\s+)?(?:2nd|second)\s+ch\s+from\s+hook\s*,\s*(?:(\d+)\s*(sc|hdc|dc)|(sc|hdc|dc)\s+(\d+))$/i,
    );
    if (ch2StartMatch) {
      const count = parseInt(ch2StartMatch[1] || ch2StartMatch[4], 10);
      const kind = this.normalizeStitchKind(ch2StartMatch[2] || ch2StartMatch[3]);
      const stitches = Array.from({ length: count }, () => ({
        kind,
        loop: 'both' as LoopModifier,
        color,
      }));
      return this.makeRound(roundNumber, rawLine, mode, stitches, expectedCount, color, isFoundation);
    }

    // Detect round-wide BLO / FLO modifier
    let defaultLoop: LoopModifier = 'both';
    if (/\b(?:blo|back\s+loop\s+only)\b/i.test(work)) {
      defaultLoop = 'blo';
      work = work.replace(/\b(?:in\s+)?(?:blo|back\s+loop\s+only)\b/gi, '').trim();
    } else if (/\b(?:flo|front\s+loop\s+only)\b/i.test(work)) {
      defaultLoop = 'flo';
      work = work.replace(/\b(?:in\s+)?(?:flo|front\s+loop\s+only)\b/gi, '').trim();
    }

    // Strip leading/trailing turning chains & row start phrases on flat rows:
    // "ch 1, turn,", "Start in second ch from hook,", trailing ", ch 1, turn"
    if (mode === 'row' && !isFoundation) {
      work = work.replace(/^start\s+in\s+(?:the\s+)?(?:second|2nd)\s+ch\s+from\s+hook\s*,?\s*/i, '').trim();
      work = work.replace(/^ch\s+\d+\s*,?\s*turn\s*,?\s*/i, '').trim();
      work = work.replace(/^turn\s*,?\s*/i, '').trim();
      work = work.replace(/,?\s*ch\s+\d+\s*,?\s*turn\s*$/i, '').trim();
    }

    // Special case: "Ch 2, 4 sc into first ch" (mini magic ring start)
    const chRingMatch = work.match(
      /^ch\s+\d+\s*,\s*(\d+)\s*(sc|hdc|dc)\s+(?:in|into)\s+(?:the\s+)?(?:first|1st|second|2nd)\s+ch/i,
    );
    if (chRingMatch) {
      const count = parseInt(chRingMatch[1], 10);
      const kind = this.normalizeStitchKind(chRingMatch[2]);
      const stitches = Array.from({ length: count }, () => ({
        kind,
        loop: defaultLoop,
        color,
      }));
      return this.makeRound(roundNumber, rawLine, mode, stitches, expectedCount, color, isFoundation);
    }

    // Special case: Magic ring "start 6 sc in a magic ring" / "Make 6 sc in to a MR" / "6 sc in MR" / "MR 6"
    const mrWork = work.replace(/^(?:start|make|work|crochet|do)\s+(?:with\s+)?/i, '').trim();
    const mrMatch =
      mrWork.match(
        /^(\d+)\s*(sc|hdc|dc)\s+(?:in\s+to|into|in)\s+(?:a\s+|the\s+)?(?:magic\s+(?:ring|circle)|mr|mc)\b/i,
      ) ?? mrWork.match(/^(?:magic\s+(?:ring|circle)|mr|mc)\s*[:,-]?\s*(\d+)\s*(sc|hdc|dc)?/i);
    if (mrMatch) {
      const count = parseInt(mrMatch[1], 10);
      const kind = this.normalizeStitchKind(mrMatch[2] || 'sc');
      const stitches = Array.from({ length: count }, () => ({
        kind,
        loop: defaultLoop,
        color,
      }));
      return this.makeRound(roundNumber, rawLine, mode, stitches, expectedCount, color, isFoundation);
    }

    // Special case: plain Foundation chain "Ch 51" (only when no other stitches follow)
    if ((isFoundation || prevCount === 0) && /^ch\s+\d+\.?$/i.test(work)) {
      const chMatch = work.match(/^ch\s+(\d+)/i);
      if (chMatch) {
        const count = parseInt(chMatch[1], 10);
        const stitches = Array.from({ length: count }, () => ({
          kind: 'ch' as StitchKind,
          loop: defaultLoop,
          color,
        }));
        return this.makeRound(roundNumber, rawLine, 'row', stitches, expectedCount, color, true);
      }
    }

    // Parse general stitch expressions with optional repeat brackets:
    // e.g. "[2 sc in next st, sc in next 3 st] around" or "(2 sc, inc) x 6"
    let stitches = this.parseExpression(work, prevCount, expectedCount, defaultLoop, color);

    // Fallback for complex prose join rounds (e.g. "join two legs ... (40)" or "(insert your hook ...) repeat x 45 times (45)")
    if (
      expectedCount !== undefined &&
      expectedCount > 0 &&
      /\b(?:join|insert\s+your\s+hook|line\s+up|attach|together)\b/i.test(work) &&
      stitches.reduce((s, o) => s + this.producedCount(o.kind), 0) !== expectedCount
    ) {
      stitches = Array.from({ length: expectedCount }, () => ({
        kind: 'sc' as StitchKind,
        loop: defaultLoop,
        color,
      }));
    }

    return this.makeRound(roundNumber, rawLine, mode, stitches, expectedCount, color, isFoundation);
  }

  private parseExpression(
    expr: string,
    prevCount: number,
    expectedCount: number | undefined,
    defaultLoop: LoopModifier,
    color: string,
  ): ParsedStitchOp[] {
    const result: ParsedStitchOp[] = [];
    const tokens = this.splitTopLevelCommas(expr);

    for (const rawToken of tokens) {
      const token = rawToken.trim().replace(/\.+$/, '').trim();
      if (!token) continue;

      // Bracketed repeat: "(...) x 6", "(...) x 6 times", "(...) repeat x 5 times", "(...) repeat 6 times", "[...] around"
      const groupMatch = token.match(
        /^[\[(](.+)[\])]\s*(?:(?:rep(?:eat)?\s+)?(?:x|×|\*)\s*(\d+)(?:\s*times?)?|(?:rep(?:eat)?\s+)?(\d+)\s*(?:times?|x)|(?:rep(?:eat)?\s+)?(around|across))?$/i,
      );
      if (groupMatch) {
        const innerOps = this.parseExpression(
          groupMatch[1],
          prevCount,
          undefined,
          defaultLoop,
          color,
        );
        if (innerOps.length === 0) continue;

        let times = 1;
        if (groupMatch[2] || groupMatch[3]) {
          times = parseInt(groupMatch[2] || groupMatch[3], 10);
        } else if (groupMatch[4]) {
          const consumedPerRep = innerOps.reduce((s, o) => s + this.consumedCount(o.kind), 0);
          const producedPerRep = innerOps.reduce((s, o) => s + this.producedCount(o.kind), 0);
          if (prevCount > 0 && consumedPerRep > 0) {
            times = Math.max(1, Math.round(prevCount / consumedPerRep));
          } else if (expectedCount && producedPerRep > 0) {
            times = Math.max(1, Math.round(expectedCount / producedPerRep));
          }
        }

        for (let t = 0; t < times; t++) {
          result.push(...innerOps.map((o) => ({ ...o })));
        }
        continue;
      }

      // Whole-round / whole-row natural phrases
      // "2 sc in each st around" / "inc in each st around" / "inc around"
      if (/^(?:2\s*sc\s+in\s+each\s+(?:st|ch)|inc\s+(?:in\s+each\s+(?:st|ch)\s*)?(?:around|across))/i.test(token)) {
        const count = prevCount > 0 ? prevCount : expectedCount ? Math.floor(expectedCount / 2) : 6;
        for (let i = 0; i < count; i++) {
          result.push({ kind: 'inc', loop: defaultLoop, color });
        }
        continue;
      }

      // "3 sc in each st around" / "inc3 around"
      if (/^(?:3\s*sc\s+in\s+each\s+(?:st|ch)|inc3\s+(?:around|across))/i.test(token)) {
        const count = prevCount > 0 ? prevCount : expectedCount ? Math.floor(expectedCount / 3) : 6;
        for (let i = 0; i < count; i++) {
          result.push({ kind: 'inc3', loop: defaultLoop, color });
        }
        continue;
      }

      // "sc2tog around" / "dec around" / "invdec around"
      if (/^(?:sc2tog|invdec|dec)\s+(?:in\s+each\s+st\s+)?(?:around|across)/i.test(token)) {
        const count = prevCount > 0 ? Math.max(1, Math.floor(prevCount / 2)) : expectedCount ?? 6;
        for (let i = 0; i < count; i++) {
          result.push({ kind: 'dec', loop: defaultLoop, color });
        }
        continue;
      }

      // "sc in each st around" / "sc in each ch across" / "sc around" / "hdc around"
      const aroundMatch = token.match(
        /^(sc|hdc|dc|tr|sl\s*st|slst)\s+(?:in\s+each\s+(?:st|ch|stitch)\s+)?(?:around|across)$/i,
      );
      if (aroundMatch) {
        const kind = this.normalizeStitchKind(aroundMatch[1]);
        const count = expectedCount ?? (prevCount > 0 ? prevCount : 6);
        for (let i = 0; i < count; i++) {
          result.push({ kind, loop: defaultLoop, color });
        }
        continue;
      }

      // "2 sc in next st" / "2 sc in next 3 st"
      const multiInNextMatch = token.match(/^([23])\s*(?:sc|hdc|dc)\s+in\s+(?:the\s+)?next\s*(?:(\d+)\s*)?(?:sts?|stitches?)?/i);
      if (multiInNextMatch) {
        const mult = parseInt(multiInNextMatch[1], 10);
        const count = multiInNextMatch[2] ? parseInt(multiInNextMatch[2], 10) : 1;
        const kind: StitchKind = mult === 3 ? 'inc3' : 'inc';
        for (let i = 0; i < count; i++) {
          result.push({ kind, loop: defaultLoop, color });
        }
        continue;
      }

      // "sc in all 54 st" / "sc in all 18 sts"
      const inAllMatch = token.match(/^(sc|hdc|dc|tr)\s+in\s+all\s+(\d+)\s*(?:sts?|stitches?)?$/i);
      if (inAllMatch) {
        const kind = this.normalizeStitchKind(inAllMatch[1]);
        const count = parseInt(inAllMatch[2], 10);
        for (let i = 0; i < count; i++) {
          result.push({ kind, loop: defaultLoop, color });
        }
        continue;
      }

      // "inc 6 times" / "inc x 6 times" / "inc x 6" / "dec 6 times" / "inc 8 times"
      const timesMatch = token.match(
        /^(inc3|inc|dec3|sc3tog|sc2tog|invdec|dec|sc|hdc|dc|tr)\s+(?:(?:x|×|\*)\s*(\d+)(?:\s*times)?|(\d+)\s*times)$/i,
      );
      if (timesMatch) {
        const kind = this.normalizeStitchKind(timesMatch[1]);
        const count = parseInt(timesMatch[2] || timesMatch[3], 10);
        for (let i = 0; i < count; i++) {
          result.push({ kind, loop: defaultLoop, color });
        }
        continue;
      }

      // "inc in next st" / "inc in next 3 st" / "dec in next st"
      const incDecInNextMatch = token.match(
        /^(inc3|inc|dec3|sc3tog|sc2tog|invdec|dec)\s+in\s+(?:the\s+)?next\s*(?:(\d+)\s*)?(?:sts?|stitches?)?$/i,
      );
      if (incDecInNextMatch) {
        const kind = this.normalizeStitchKind(incDecInNextMatch[1]);
        const count = incDecInNextMatch[2] ? parseInt(incDecInNextMatch[2], 10) : 1;
        for (let i = 0; i < count; i++) {
          result.push({ kind, loop: defaultLoop, color });
        }
        continue;
      }

      // "sc in next 3 st" / "sc in next st"
      const inNextMatch = token.match(
        /^(sc|hdc|dc|tr|sl\s*st|slst)\s+in\s+(?:the\s+)?next\s*(?:(\d+)\s*)?(?:sts?|stitches?|sc|ch)?/i,
      );
      if (inNextMatch) {
        const kind = this.normalizeStitchKind(inNextMatch[1]);
        const count = inNextMatch[2] ? parseInt(inNextMatch[2], 10) : 1;
        for (let i = 0; i < count; i++) {
          result.push({ kind, loop: defaultLoop, color });
        }
        continue;
      }

      // "sl st back 2 ch" / "sc back 2 ch" (claw / picot / spike toes)
      const backMatch = token.match(
        /^(sl\s*st|slst|sc|hdc|dc|tr)\s+back\s+(\d+)\s*(?:ch|sts?|stitches?)?$/i,
      );
      if (backMatch) {
        const kind = this.normalizeStitchKind(backMatch[1]);
        const count = parseInt(backMatch[2], 10);
        for (let i = 0; i < count; i++) {
          result.push({ kind, loop: defaultLoop, color });
        }
        continue;
      }

      // Compact tokens: "3 sc", "sc 3", "6 inc", "inc", "hdc-inc", "dc-dec", "Puff", "bo", "dec", "sc2tog", "sl st"
      const compactMatch = token.match(
        /^(?:(\d+)\s*)?(?:(?:sc|hdc|dc|tr)[- ](inc3|inc|dec3|dec)|(inc3|inc|dec3|sc3tog|sc2tog|invdec|dec|sl\s*st|slst|puff|bobble|popcorn|cluster|bo|pc|hdc|dc|tr|sc|ch))(?:\s*(\d+))?$/i,
      );
      if (compactMatch) {
        const count = parseInt(compactMatch[1] || compactMatch[4] || '1', 10);
        const kind = this.normalizeStitchKind(compactMatch[2] || compactMatch[3]);
        for (let i = 0; i < count; i++) {
          result.push({ kind, loop: defaultLoop, color });
        }
        continue;
      }
    }

    return result;
  }

  private splitTopLevelCommas(text: string): string[] {
    const parts: string[] = [];
    let depth = 0;
    let cur = '';
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '(' || ch === '[') depth++;
      else if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);

      if (ch === ',' && depth === 0) {
        parts.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) parts.push(cur);
    return parts;
  }

  private makeRound(
    roundNumber: number,
    rawText: string,
    mode: 'round' | 'row',
    stitches: ParsedStitchOp[],
    expectedCount: number | undefined,
    color: string,
    isFoundation: boolean,
  ): ParsedRound {
    const actualCount = stitches.reduce((sum, op) => sum + this.producedCount(op.kind), 0);
    const label = isFoundation
      ? 'Foundation'
      : mode === 'row'
        ? `Row ${roundNumber}`
        : `Round ${roundNumber}`;
    let warning: string | undefined;
    if (expectedCount !== undefined && expectedCount !== actualCount) {
      warning = `Expected ${expectedCount} sts, parsed ${actualCount} sts`;
    }
    return {
      roundNumber,
      label,
      rawText,
      mode,
      stitches,
      expectedCount,
      actualCount,
      color,
      warning,
    };
  }

  private normalizeStitchKind(raw: string): StitchKind {
    const k = raw.toLowerCase().replace(/\s+/g, '');
    if (k === 'inc' || k === '2sc') return 'inc';
    if (k === 'inc3' || k === '3sc') return 'inc3';
    if (k === 'dec' || k === 'sc2tog' || k === 'invdec') return 'dec';
    if (k === 'dec3' || k === 'sc3tog') return 'dec3';
    if (k === 'slst') return 'slst';
    if (k === 'hdc') return 'hdc';
    if (k === 'dc' || k === 'puff' || k === 'bobble' || k === 'popcorn' || k === 'cluster' || k === 'bo' || k === 'pc') {
      return 'dc';
    }
    if (k === 'tr') return 'tr';
    if (k === 'ch') return 'ch';
    return 'sc';
  }

  private producedCount(kind: StitchKind): number {
    if (kind === 'inc') return 2;
    if (kind === 'inc3') return 3;
    return 1;
  }

  private consumedCount(kind: StitchKind): number {
    if (kind === 'dec') return 2;
    if (kind === 'dec3') return 3;
    return 1;
  }

  private extractColorToken(text: string): string | null {
    const hexMatch = text.match(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/);
    if (hexMatch) return hexMatch[0].toLowerCase();

    const namedMatch =
      text.match(/\bcolor\s*:\s*([a-zA-Z\s]+?)(?:[,)\]]|$)/i) ??
      text.match(/\busing\s+([a-zA-Z\s]+?)\s+yarn\b/i);
    if (namedMatch) {
      const key = namedMatch[1].trim().toLowerCase().replace(/\s+/g, '');
      if (NAMED_COLORS[key]) return NAMED_COLORS[key];
    }
    return null;
  }

  private createNode(
    id: number,
    roundIndex: number,
    stitchInRound: number,
    kind: StitchKind,
    loop: LoopModifier,
    color: string,
    parents: number[],
  ): StitchNode {
    return {
      id,
      roundIndex,
      stitchInRound,
      kind,
      loop,
      color,
      parents,
      prevInRound: null,
      nextInRound: null,
      x: 0,
      y: 0,
      z: 0,
      nx: 0,
      ny: 1,
      nz: 0,
    };
  }

  private triangulateRingPair(
    ringA: number[],
    ringB: number[],
    closed: boolean,
    out: [number, number, number][],
  ): void {
    const nA = ringA.length;
    const nB = ringB.length;
    const stepsA = closed ? nA : nA - 1;
    const stepsB = closed ? nB : nB - 1;

    let i = 0;
    let j = 0;

    while (i < stepsA || j < stepsB) {
      const a0 = ringA[i % nA];
      const a1 = ringA[(i + 1) % nA];
      const b0 = ringB[j % nB];
      const b1 = ringB[(j + 1) % nB];

      const fracA = stepsA > 0 ? (i + 1) / stepsA : 1;
      const fracB = stepsB > 0 ? (j + 1) / stepsB : 1;

      if (i < stepsA && (j >= stepsB || fracA <= fracB)) {
        out.push([a0, a1, b0]);
        i++;
      } else {
        out.push([a0, b1, b0]);
        j++;
      }
    }
  }
}
