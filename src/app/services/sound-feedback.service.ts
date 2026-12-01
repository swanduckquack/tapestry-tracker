import { Injectable } from '@angular/core';
import { XpAwardResult } from '../models/gamification.model';

@Injectable({ providedIn: 'root' })
export class SoundFeedbackService {
  private audioCtx: AudioContext | null = null;

  playXpFeedback(award: XpAwardResult, soundEnabled: boolean, majorEvent: boolean): void {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      if (majorEvent) {
        navigator.vibrate([18, 30, 24, 30, 36]);
      } else if (award.confettiChain >= 2) {
        navigator.vibrate([10, 18, 14]);
      } else {
        navigator.vibrate(8);
      }
    }

    if (!soundEnabled) return;

    if (majorEvent) {
      this.playTone(523.25, 0.08, 0);
      this.playTone(659.25, 0.08, 0.07);
      this.playTone(783.99, 0.12, 0.14);
    } else if (award.completedRow) {
      this.playTone(440, 0.07, 0);
      this.playTone(659.25, 0.1, 0.06);
    } else if (award.confettiChain >= 2) {
      const pitch = Math.min(880, 420 + award.confettiChain * 55);
      this.playTone(pitch, 0.055, 0);
    } else {
      this.playTone(390, 0.04, 0);
    }
  }

  playTone(freq: number, durationSec: number, delaySec = 0): void {
    try {
      const AudioCtor =
        typeof window !== 'undefined'
          ? window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
          : undefined;
      if (!AudioCtor) return;
      if (!this.audioCtx) {
        this.audioCtx = new AudioCtor();
      }
      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }
      const now = this.audioCtx.currentTime + delaySec;
      const osc = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.06, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
      osc.connect(gain);
      gain.connect(this.audioCtx.destination);
      osc.start(now);
      osc.stop(now + durationSec + 0.01);
    } catch {
      // Ignore audio errors
    }
  }
}
