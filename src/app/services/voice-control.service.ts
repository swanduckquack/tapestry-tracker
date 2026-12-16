import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { SoundFeedbackService } from './sound-feedback.service';

export type CameraCommandType =
  | 'zoom_in'
  | 'zoom_out'
  | 'rotate_left'
  | 'rotate_right'
  | 'tilt_up'
  | 'tilt_down'
  | 'flip'
  | 'focus'
  | 'top'
  | 'front'
  | 'back'
  | 'side'
  | 'left'
  | 'bottom'
  | 'toggle_ortho'
  | 'row_focus'
  | 'reset';

export type VoiceCommandType =
  | 'next_stitch'
  | 'next_section'
  | 'next_round'
  | 'undo'
  | 'stop'
  | 'camera';

export interface VoiceCommand {
  type: VoiceCommandType;
  count: number;
  cameraAction?: CameraCommandType;
  phrase: string;
  label: string;
  seq: number;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  to: 2,
  too: 2,
  three: 3,
  four: 4,
  for: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
};

const AMBIGUOUS_PREFIXES = new Set([
  'next',
  'plus',
  'add',
  'go',
  'stop',
  'zoom',
  'zoomed',
  'top',
  'front',
  'back',
  'left',
  'right',
  'side',
  'bottom',
  'reset',
  'fit',
  'row',
  'and',
  'on',
  'new',
  'pull',
  'rotate',
  'turn',
  'tilt',
  'look',
  'toggle',
]);

const ROUND_WORDS = new Set(['round', 'row', 'around', 'brown', 'ground', 'rows', 'rounds']);
const SECTION_WORDS = new Set(['section', 'sections', 'chunk', 'block']);
const NEXT_STITCH_WORDS = new Set([
  'next',
  'necks',
  'nets',
  'nest',
  'stitch',
  'stich',
  'stitches',
  'tick',
  'plus',
  'one',
  'won',
  '1',
  'yep',
  'yes',
  'count',
]);
const DONE_ROUND_WORDS = new Set(['done', 'finish', 'finished', 'complete', 'round', 'row']);
const UNDO_WORDS = new Set(['undo', 'under', 'oops', 'minus', 'back', 'previous', 'reverse']);

@Injectable({ providedIn: 'root' })
export class VoiceControlService {
  private readonly sound = inject(SoundFeedbackService);
  private readonly destroyRef = inject(DestroyRef);

  readonly isSupported = this.detectSupport();
  readonly listening = signal<boolean>(false);
  readonly error = signal<string | null>(null);
  readonly lastTranscript = signal<string>('');
  readonly lastCommand = signal<VoiceCommand | null>(null);

  private recognition: SpeechRecognitionLike | null = null;
  private shouldKeepListening = false;
  private commandSeq = 0;

  // Per-result word cursor so interim results trigger fast without double-firing
  private consumedByResult = new Map<number, number>();
  private finalizedResults = new Set<number>();
  private lastRoundEmitMs = 0;
  private pendingTimer: ReturnType<typeof setTimeout> | null = null;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => this.stop());
  }

  toggle(): void {
    if (this.listening()) {
      this.stop();
    } else {
      this.start();
    }
  }

  start(): void {
    if (!this.isSupported) {
      this.error.set('Voice recognition is not supported in this browser (try Chrome or Edge).');
      return;
    }
    if (this.shouldKeepListening) return;

    this.error.set(null);
    this.shouldKeepListening = true;
    this.listening.set(true);
    this.consumedByResult.clear();
    this.finalizedResults.clear();
    this.lastRoundEmitMs = 0;

    this.startRecognizer();
    this.sound.playTone(520, 0.05, 0);
    this.sound.playTone(680, 0.06, 0.05);
  }

  stop(): void {
    this.shouldKeepListening = false;
    this.listening.set(false);
    this.clearTimers();
    if (this.recognition) {
      try {
        this.recognition.onend = null;
        this.recognition.onresult = null;
        this.recognition.onerror = null;
        this.recognition.stop();
      } catch {
        // Ignore stop errors
      }
      this.recognition = null;
    }
  }

  /**
   * Pure parser: consumes recognized crochet voice commands from a token array.
   * Returns parsed commands and how many tokens were consumed.
   */
  parseTokens(
    words: string[],
    isFinal: boolean,
  ): { commands: Omit<VoiceCommand, 'seq'>[]; consumed: number; holdForMore: boolean } {
    const commands: Omit<VoiceCommand, 'seq'>[] = [];
    let i = 0;
    let holdForMore = false;

    while (i < words.length) {
      const w = words[i];
      const next = words[i + 1];
      const isLast = i === words.length - 1;

      // Stop listening
      if (
        (w === 'stop' && next === 'listening') ||
        (w === 'pause' && next === 'voice') ||
        w === 'mute'
      ) {
        const consumedCount = w === 'mute' ? 1 : 2;
        commands.push({
          type: 'stop',
          count: 1,
          phrase: words.slice(i, i + consumedCount).join(' '),
          label: 'Voice Off',
        });
        i += consumedCount;
        continue;
      }

      // Complete section (Tapestry sections / general)
      if (
        ((w === 'next' || w === 'necks' || w === 'done' || w === 'finish' || w === 'complete' || w === 'new') &&
          next !== undefined &&
          SECTION_WORDS.has(next)) ||
        (SECTION_WORDS.has(w) && (next === 'done' || next === 'complete' || next === 'over' || next === 'finished'))
      ) {
        commands.push({
          type: 'next_section',
          count: 1,
          phrase: `${w} ${next}`,
          label: 'Done Section',
        });
        i += 2;
        continue;
      }

      // Row focus toggle ("row focus" / "focus row")
      if ((w === 'row' && next === 'focus') || (w === 'focus' && next === 'row')) {
        commands.push({
          type: 'camera',
          count: 1,
          cameraAction: 'row_focus',
          phrase: `${w} ${next}`,
          label: 'Row Focus',
        });
        i += 2;
        continue;
      }

      // Complete round / row (2-word phrases first, then unambiguous single-word "done" / "round" / "row" / "finish")
      if (
        ((w === 'next' || w === 'necks' || w === 'done' || w === 'finish' || w === 'complete' || w === 'new') &&
          next !== undefined &&
          ROUND_WORDS.has(next)) ||
        (ROUND_WORDS.has(w) && (next === 'done' || next === 'complete' || next === 'over' || next === 'finished'))
      ) {
        commands.push({
          type: 'next_round',
          count: 1,
          phrase: `${w} ${next}`,
          label: 'Done Row / Round',
        });
        i += 2;
        continue;
      }

      if (DONE_ROUND_WORDS.has(w)) {
        commands.push({
          type: 'next_round',
          count: 1,
          phrase: w,
          label: 'Done Row / Round',
        });
        i += 1;
        continue;
      }

      // Camera controls: zoom in/out, focus, top/front/side/bottom/reset view
      if (
        (w === 'zoom' || w === 'zoomed' || w === 'zooming' || w === 'room' || w === 'soon' || w === 'pull') &&
        (next === 'in' || next === 'inn' || next === 'end' || next === 'out' || next === 'al' || next === 'back')
      ) {
        const isOut = next === 'out' || next === 'al' || next === 'back';
        commands.push({
          type: 'camera',
          count: 1,
          cameraAction: isOut ? 'zoom_out' : 'zoom_in',
          phrase: `${w} ${next}`,
          label: isOut ? 'Zoom Out' : 'Zoom In',
        });
        i += 2;
        continue;
      }

      if (w === 'zoomin' || w === 'zooming' || w === 'closer' || w === 'in') {
        commands.push({ type: 'camera', count: 1, cameraAction: 'zoom_in', phrase: w, label: 'Zoom In' });
        i += 1;
        continue;
      }

      if (w === 'zoomout' || w === 'further' || w === 'farther' || w === 'out') {
        commands.push({ type: 'camera', count: 1, cameraAction: 'zoom_out', phrase: w, label: 'Zoom Out' });
        i += 1;
        continue;
      }

      // Camera rotation & tilt: "rotate left/right/up/down", "turn left/right/around", "tilt up/down", "left", "right", "spin", "flip"
      if (
        (w === 'rotate' || w === 'turn' || w === 'tilt' || w === 'look') &&
        (next === 'left' || next === 'right' || next === 'up' || next === 'down' || next === 'around')
      ) {
        const actionMap: Record<string, { action: CameraCommandType; label: string }> = {
          left: { action: 'rotate_left', label: 'Rotate Left' },
          right: { action: 'rotate_right', label: 'Rotate Right' },
          up: { action: 'tilt_up', label: 'Tilt Up' },
          down: { action: 'tilt_down', label: 'Tilt Down' },
          around: { action: 'flip', label: 'Turn Around' },
        };
        const mapped = actionMap[next];
        commands.push({
          type: 'camera',
          count: 1,
          cameraAction: mapped.action,
          phrase: `${w} ${next}`,
          label: mapped.label,
        });
        i += 2;
        continue;
      }

      // Orthographic / Perspective toggle ("ortho", "orthographic", "perspective", "toggle ortho")
      if (
        w === 'ortho' ||
        w === 'orthographic' ||
        w === 'perspective' ||
        (w === 'toggle' && (next === 'ortho' || next === 'orthographic' || next === 'perspective'))
      ) {
        const consumedCount = w === 'toggle' ? 2 : 1;
        commands.push({
          type: 'camera',
          count: 1,
          cameraAction: 'toggle_ortho',
          phrase: words.slice(i, i + consumedCount).join(' '),
          label: 'Ortho / Persp',
        });
        i += consumedCount;
        continue;
      }

      // View presets: "top/front/back/side/left/right/bottom/reset/fit view|camera"
      if (
        (w === 'top' ||
          w === 'front' ||
          w === 'back' ||
          w === 'side' ||
          w === 'left' ||
          w === 'right' ||
          w === 'bottom' ||
          w === 'reset' ||
          w === 'fit') &&
        (next === 'view' || next === 'camera')
      ) {
        const action: CameraCommandType =
          w === 'fit' ? 'reset' : w === 'right' ? 'side' : (w as CameraCommandType);
        const label = `${w[0].toUpperCase()}${w.slice(1)} View`;
        commands.push({
          type: 'camera',
          count: 1,
          cameraAction: action,
          phrase: `${w} ${next}`,
          label,
        });
        i += 2;
        continue;
      }

      if (w === 'left') {
        commands.push({ type: 'camera', count: 1, cameraAction: 'rotate_left', phrase: w, label: 'Rotate Left' });
        i += 1;
        continue;
      }
      if (w === 'right') {
        commands.push({ type: 'camera', count: 1, cameraAction: 'rotate_right', phrase: w, label: 'Rotate Right' });
        i += 1;
        continue;
      }
      if (w === 'spin' || w === 'flip') {
        commands.push({ type: 'camera', count: 1, cameraAction: 'flip', phrase: w, label: 'Turn Around' });
        i += 1;
        continue;
      }

      if (w === 'focus' || w === 'focused' || w === 'center') {
        const consumedCount = next === 'round' || next === 'stitch' || next === 'in' || next === 'view' ? 2 : 1;
        commands.push({
          type: 'camera',
          count: 1,
          cameraAction: 'focus',
          phrase: words.slice(i, i + consumedCount).join(' '),
          label: 'Focus',
        });
        i += consumedCount;
        continue;
      }

      // Undo / back (including common speech mishears "and do" / "on do")
      if (UNDO_WORDS.has(w)) {
        commands.push({ type: 'undo', count: 1, phrase: w, label: 'Undo' });
        i += 1;
        continue;
      }
      if ((w === 'go' && next === 'back') || ((w === 'and' || w === 'on') && next === 'do')) {
        commands.push({ type: 'undo', count: 1, phrase: `${w} ${next}`, label: 'Undo' });
        i += 2;
        continue;
      }

      // Multi-stitch: "next 3", "plus 5", "add four"
      if ((w === 'next' || w === 'plus' || w === 'add') && next !== undefined) {
        const num = this.parseNumberToken(next);
        if (num !== null) {
          commands.push({
            type: 'next_stitch',
            count: num,
            phrase: `${w} ${next}`,
            label: `+${num} sts`,
          });
          i += 2;
          continue;
        }
      }

      // Multi-stitch: "3 stitches" / "five stitch"
      const leadingNum = this.parseNumberToken(w);
      if (leadingNum !== null && (next === 'stitch' || next === 'stitches' || next === 'stich')) {
        commands.push({
          type: 'next_stitch',
          count: leadingNum,
          phrase: `${w} ${next}`,
          label: `+${leadingNum} sts`,
        });
        i += 2;
        continue;
      }

      // If this is an interim result and the last word could be a 2-word prefix ("next ...", "done ..."),
      // hold briefly so "next round" or "next 3" doesn't prematurely fire as "+1 stitch".
      if (!isFinal && isLast && AMBIGUOUS_PREFIXES.has(w)) {
        holdForMore = true;
        break;
      }

      // Single-word +1 stitch triggers
      if (NEXT_STITCH_WORDS.has(w)) {
        commands.push({
          type: 'next_stitch',
          count: 1,
          phrase: w,
          label: '+1 stitch',
        });
        i += 1;
        continue;
      }

      // Unrecognized filler word — skip it
      i += 1;
    }

    return { commands, consumed: i, holdForMore };
  }

  private startRecognizer(): void {
    const Ctor = this.getRecognitionCtor();
    if (!Ctor) return;

    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 3;
    rec.lang = 'en-US';

    rec.onresult = (ev) => this.handleResult(ev);

    rec.onerror = (ev) => {
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        this.error.set('Microphone permission denied. Allow mic access in your browser to use voice.');
        this.stop();
      } else if (ev.error === 'audio-capture') {
        this.error.set('No microphone detected.');
        this.stop();
      }
      // 'no-speech' and 'network' are transient — let onend auto-restart
    };

    rec.onend = () => {
      if (!this.shouldKeepListening) return;
      this.consumedByResult.clear();
      this.finalizedResults.clear();
      this.restartTimer = setTimeout(() => {
        if (this.shouldKeepListening) {
          this.startRecognizer();
        }
      }, 220);
    };

    this.recognition = rec;
    try {
      rec.start();
    } catch {
      // Ignore already-started race
    }
  }

  private handleResult(ev: SpeechRecognitionEventLike): void {
    if (this.pendingTimer) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }

    const startIdx = Math.max(0, ev.resultIndex ?? 0);
    for (let idx = startIdx; idx < ev.results.length; idx++) {
      if (this.finalizedResults.has(idx)) continue;

      const result = ev.results[idx];
      const alreadyConsumed = this.consumedByResult.get(idx) ?? 0;

      // Check top recognition alternatives (up to 3) so short crochet words are much more sensitive
      const rawTop = (result[0]?.transcript ?? '').trim();
      if (rawTop) this.lastTranscript.set(rawTop);
      let words = this.tokenize(rawTop);
      let bestParse =
        words.length >= alreadyConsumed
          ? this.parseTokens(words.slice(alreadyConsumed), result.isFinal)
          : { commands: [], consumed: 0, holdForMore: false };

      if (bestParse.commands.length === 0 && !bestParse.holdForMore && result.length > 1) {
        for (let alt = 1; alt < Math.min(3, result.length); alt++) {
          const altWords = this.tokenize(result[alt]?.transcript ?? '');
          if (altWords.length < alreadyConsumed) continue;
          const altParse = this.parseTokens(altWords.slice(alreadyConsumed), result.isFinal);
          if (altParse.commands.length > 0) {
            words = altWords;
            bestParse = altParse;
            break;
          }
        }
      }

      if (words.length < alreadyConsumed) {
        if (result.isFinal) this.finalizedResults.add(idx);
        continue;
      }

      const { commands, consumed, holdForMore } = bestParse;

      if (consumed > 0) {
        this.consumedByResult.set(idx, alreadyConsumed + consumed);
        for (const cmd of commands) {
          this.emitCommand(cmd);
        }
      }

      if (result.isFinal) {
        this.finalizedResults.add(idx);
      } else if (holdForMore && idx === ev.results.length - 1) {
        const heldIdx = idx;
        const heldPos = this.consumedByResult.get(idx) ?? 0;
        const heldWord = words[heldPos];
        // Hold standalone "next" slightly longer (450ms) so "next round" / "next 3" never misfires as +1 stitch
        if (heldWord && NEXT_STITCH_WORDS.has(heldWord)) {
          this.pendingTimer = setTimeout(() => {
            if (this.finalizedResults.has(heldIdx)) return;
            if ((this.consumedByResult.get(heldIdx) ?? 0) !== heldPos) return;
            const flushed = this.parseTokens([heldWord], true);
            if (flushed.consumed > 0) {
              this.consumedByResult.set(heldIdx, heldPos + flushed.consumed);
              for (const cmd of flushed.commands) {
                this.emitCommand(cmd);
              }
            }
          }, 450);
        }
      }
    }
  }

  private emitCommand(cmd: Omit<VoiceCommand, 'seq'>): void {
    if (cmd.type === 'stop') {
      this.sound.playTone(320, 0.08, 0);
      this.stop();
      return;
    }

    // Dedupe accidental double-fire of "next round" when Chrome splits interim/final results
    if (cmd.type === 'next_round') {
      const now = Date.now();
      if (now - this.lastRoundEmitMs < 750) {
        return;
      }
      this.lastRoundEmitMs = now;
    }

    this.commandSeq++;
    this.lastCommand.set({ ...cmd, seq: this.commandSeq });

    if (cmd.type === 'next_stitch') {
      this.sound.playTone(460, 0.045, 0);
    } else if (cmd.type === 'next_round') {
      this.sound.playTone(460, 0.06, 0);
      this.sound.playTone(690, 0.09, 0.055);
    } else if (cmd.type === 'undo') {
      this.sound.playTone(280, 0.07, 0);
    } else if (cmd.type === 'camera') {
      this.sound.playTone(580, 0.04, 0);
    }
  }

  private tokenize(text: string): string[] {
    return text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
  }

  private parseNumberToken(token: string): number | null {
    if (/^\d+$/.test(token)) {
      const n = parseInt(token, 10);
      return n >= 1 && n <= 50 ? n : null;
    }
    return NUMBER_WORDS[token] ?? null;
  }

  private detectSupport(): boolean {
    return this.getRecognitionCtor() !== null;
  }

  private getRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
    if (typeof window === 'undefined') return null;
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
  }

  private clearTimers(): void {
    if (this.pendingTimer) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }
}
