import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { VoiceControlService } from './voice-control.service';

describe('VoiceControlService', () => {
  const createSvc = () => TestBed.inject(VoiceControlService);

  it('parses single-stitch, multi-stitch, round, undo, and stop commands', () => {
    const svc = createSvc();

    expect(svc.parseTokens(['stitch'], false).commands).toEqual([
      { type: 'next_stitch', count: 1, phrase: 'stitch', label: '+1 stitch' },
    ]);

    expect(svc.parseTokens(['next', '3'], false).commands).toEqual([
      { type: 'next_stitch', count: 3, phrase: 'next 3', label: '+3 sts' },
    ]);

    expect(svc.parseTokens(['plus', 'five'], false).commands).toEqual([
      { type: 'next_stitch', count: 5, phrase: 'plus five', label: '+5 sts' },
    ]);

    expect(svc.parseTokens(['4', 'stitches'], false).commands).toEqual([
      { type: 'next_stitch', count: 4, phrase: '4 stitches', label: '+4 sts' },
    ]);

    expect(svc.parseTokens(['next', 'round'], false).commands).toEqual([
      { type: 'next_round', count: 1, phrase: 'next round', label: 'Done Row / Round' },
    ]);

    expect(svc.parseTokens(['done', 'row'], false).commands).toEqual([
      { type: 'next_round', count: 1, phrase: 'done row', label: 'Done Row / Round' },
    ]);

    expect(svc.parseTokens(['next', 'section'], false).commands).toEqual([
      { type: 'next_section', count: 1, phrase: 'next section', label: 'Done Section' },
    ]);

    expect(svc.parseTokens(['row', 'focus'], false).commands).toEqual([
      { type: 'camera', count: 1, cameraAction: 'row_focus', phrase: 'row focus', label: 'Row Focus' },
    ]);

    expect(svc.parseTokens(['undo'], false).commands).toEqual([
      { type: 'undo', count: 1, phrase: 'undo', label: 'Undo' },
    ]);

    expect(svc.parseTokens(['go', 'back'], false).commands).toEqual([
      { type: 'undo', count: 1, phrase: 'go back', label: 'Undo' },
    ]);

    expect(svc.parseTokens(['stop', 'listening'], false).commands).toEqual([
      { type: 'stop', count: 1, phrase: 'stop listening', label: 'Voice Off' },
    ]);

    expect(svc.parseTokens(['zoom', 'out'], false).commands).toEqual([
      { type: 'camera', count: 1, cameraAction: 'zoom_out', phrase: 'zoom out', label: 'Zoom Out' },
    ]);

    expect(svc.parseTokens(['top', 'view'], false).commands).toEqual([
      { type: 'camera', count: 1, cameraAction: 'top', phrase: 'top view', label: 'Top View' },
    ]);

    expect(svc.parseTokens(['focus'], false).commands).toEqual([
      { type: 'camera', count: 1, cameraAction: 'focus', phrase: 'focus', label: 'Focus' },
    ]);

    expect(svc.parseTokens(['done'], false).commands).toEqual([
      { type: 'next_round', count: 1, phrase: 'done', label: 'Done Row / Round' },
    ]);

    expect(svc.parseTokens(['back', 'view'], false).commands).toEqual([
      { type: 'camera', count: 1, cameraAction: 'back', phrase: 'back view', label: 'Back View' },
    ]);

    expect(svc.parseTokens(['left', 'view'], false).commands).toEqual([
      { type: 'camera', count: 1, cameraAction: 'left', phrase: 'left view', label: 'Left View' },
    ]);

    expect(svc.parseTokens(['ortho'], false).commands).toEqual([
      { type: 'camera', count: 1, cameraAction: 'toggle_ortho', phrase: 'ortho', label: 'Ortho / Persp' },
    ]);

    expect(svc.parseTokens(['out'], false).commands).toEqual([
      { type: 'camera', count: 1, cameraAction: 'zoom_out', phrase: 'out', label: 'Zoom Out' },
    ]);

    expect(svc.parseTokens(['rotate', 'left'], false).commands).toEqual([
      { type: 'camera', count: 1, cameraAction: 'rotate_left', phrase: 'rotate left', label: 'Rotate Left' },
    ]);

    expect(svc.parseTokens(['right'], false).commands).toEqual([
      { type: 'camera', count: 1, cameraAction: 'rotate_right', phrase: 'right', label: 'Rotate Right' },
    ]);

    expect(svc.parseTokens(['tilt', 'up'], false).commands).toEqual([
      { type: 'camera', count: 1, cameraAction: 'tilt_up', phrase: 'tilt up', label: 'Tilt Up' },
    ]);

    expect(svc.parseTokens(['turn', 'around'], false).commands).toEqual([
      { type: 'camera', count: 1, cameraAction: 'flip', phrase: 'turn around', label: 'Turn Around' },
    ]);
  });

  it('holds on ambiguous interim prefix like trailing "next" so "next round" does not misfire', () => {
    const svc = createSvc();

    const interim = svc.parseTokens(['next'], false);
    expect(interim.commands).toEqual([]);
    expect(interim.holdForMore).toBe(true);
    expect(interim.consumed).toBe(0);

    const finalized = svc.parseTokens(['next'], true);
    expect(finalized.commands).toEqual([
      { type: 'next_stitch', count: 1, phrase: 'next', label: '+1 stitch' },
    ]);
    expect(finalized.consumed).toBe(1);
  });
});
