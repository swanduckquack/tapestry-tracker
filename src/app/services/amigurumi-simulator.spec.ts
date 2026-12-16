import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { AmigurumiStudioComponent } from '../components/amigurumi-studio/amigurumi-studio.component';
import { AmigurumiAssemblyService } from './amigurumi-assembly.service';
import { AmigurumiParserService } from './amigurumi-parser.service';
import { AmigurumiPhysicsService } from './amigurumi-physics.service';
import { AMIGURUMI_PRESETS } from './amigurumi-presets';
import { AmigurumiScalerService } from './amigurumi-scaler.service';

describe('AmigurumiParserService & AmigurumiPhysicsService', () => {
  const parser = new AmigurumiParserService();
  const physics = new AmigurumiPhysicsService();
  const scaler = new AmigurumiScalerService();
  const assembly = new AmigurumiAssemblyService();

  it('parses the Ami Amour Brushbuddy preset cleanly with all 4 parts (Body, Limbs, Claws, Wire Cover)', () => {
    const brushbuddy = AMIGURUMI_PRESETS.find((p) => p.id === 'brushbuddy')!;
    const parsed = parser.parsePattern(brushbuddy.patternText);

    expect(parsed.warnings).toEqual([]);
    expect(parsed.parts).toHaveLength(4);

    const [body, limbs, claws, wireCover] = parsed.parts;
    expect(body.name).toBe('BODY');
    expect(body.yarnStyle).toBe('fuzzy');
    expect(body.rounds).toHaveLength(47);
    expect(body.rounds[0].actualCount).toBe(6);
    expect(body.rounds[1].actualCount).toBe(12);
    expect(body.rounds[2].actualCount).toBe(15);
    expect(body.rounds[44].actualCount).toBe(15);
    expect(body.rounds[45].actualCount).toBe(12);
    expect(body.rounds[46].actualCount).toBe(6);

    expect(limbs.name).toBe('LIMBS');
    expect(limbs.quantity).toBe(4);
    expect(limbs.rounds).toHaveLength(1);
    expect(limbs.rounds[0].actualCount).toBe(4);

    expect(claws.name).toBe('CLAWS');
    expect(claws.quantity).toBe(4);
    expect(claws.rounds).toHaveLength(1);
    expect(claws.rounds[0].actualCount).toBe(13);

    // Also parses raw pasted claw line without "Row 1:" prefix and with trailing period,
    // and preserves it cleanly when scaled to 0.75x (never turning it into a magic ring!)
    const rawClaw = parser.parsePattern(
      `CLAWS (make 4)\nCh 3, sl st back 2 ch, ch 2, sl st back 2 ch, ch 2, sl st back 2 ch.`,
    );
    expect(rawClaw.warnings).toEqual([]);
    expect(rawClaw.parts[0].mode).toBe('row');
    expect(rawClaw.parts[0].rounds[0].actualCount).toBe(13);
    const scaledClaw = scaler.scalePart(rawClaw.parts[0], 0.75);
    expect(scaledClaw.rounds[0].actualCount).toBe(13);
    expect(scaledClaw.rounds[0].rawText).toContain('sl st back 2 ch');

    expect(wireCover.name).toBe('WIRE COVER');
    expect(wireCover.mode).toBe('row');
    expect(wireCover.rounds).toHaveLength(5); // Foundation + Rows 1-4
    expect(wireCover.rounds[0].actualCount).toBe(51);
    expect(wireCover.rounds[1].actualCount).toBe(50);
    expect(wireCover.rounds[4].actualCount).toBe(50);
  });

  it('parses every built-in preset without warnings', () => {
    for (const preset of AMIGURUMI_PRESETS) {
      const parsed = parser.parsePattern(preset.patternText);
      expect(parsed.warnings, `Preset ${preset.id} had warnings`).toEqual([]);
      expect(parsed.parts.length).toBeGreaterThan(0);
    }
  });

  it('simulates Brushbuddy body into an elongated 3D tube with finite coordinates', () => {
    const brushbuddy = AMIGURUMI_PRESETS.find((p) => p.id === 'brushbuddy')!;
    const parsed = parser.parsePattern(brushbuddy.patternText);
    const bodyGraph = parser.buildStitchGraph(parsed.parts[0]);
    const sim = physics.simulate(bodyGraph);

    expect(sim.nodes.length).toBe(6 + 12 + 43 * 15 + 12 + 6);
    expect(sim.triangles.length).toBeGreaterThan(100);
    expect(sim.bounds.height).toBeGreaterThan(sim.bounds.width * 4);
    for (const node of sim.nodes) {
      expect(Number.isFinite(node.x)).toBe(true);
      expect(Number.isFinite(node.y)).toBe(true);
      expect(Number.isFinite(node.z)).toBe(true);
    }
  });

  it('simulates Witch Hat with a flared brim wider than its upper cone', () => {
    const hat = AMIGURUMI_PRESETS.find((p) => p.id === 'witch-hat')!;
    const parsed = parser.parsePattern(hat.patternText);
    const graph = parser.buildStitchGraph(parsed.parts[0]);
    const sim = physics.simulate(graph);

    const brimNodes = sim.nodes.filter((n) => n.roundIndex === graph.roundCount - 1);
    const midNodes = sim.nodes.filter((n) => n.roundIndex === 9);
    const avgRadius = (list: typeof sim.nodes) =>
      list.reduce((s, n) => s + Math.hypot(n.x, n.z), 0) / list.length;

    expect(avgRadius(brimNodes)).toBeGreaterThan(avgRadius(midNodes) * 2.5);
  });

  it('simulates ruffled octopus tentacles into 3D space (non-zero depth)', () => {
    const octo = AMIGURUMI_PRESETS.find((p) => p.id === 'mini-octopus')!;
    const parsed = parser.parsePattern(octo.patternText);
    const tentacle = parsed.parts[1];
    const graph = parser.buildStitchGraph(tentacle);
    const sim = physics.simulate(graph);

    expect(sim.bounds.depth).toBeGreaterThan(0.5);
  });

  it('keeps Brushbuddy flat wire cover clean and flat without twisting', () => {
    const brushbuddy = AMIGURUMI_PRESETS.find((p) => p.id === 'brushbuddy')!;
    const parsed = parser.parsePattern(brushbuddy.patternText);
    const wireCover = parsed.parts.find((p) => p.name === 'WIRE COVER')!;
    const graph = parser.buildStitchGraph(wireCover);
    const sim = physics.simulate(graph);

    expect(sim.bounds.width).toBeGreaterThan(30);
    expect(sim.bounds.depth).toBeLessThan(0.5);
  });

  it('scales Brushbuddy body up and down with the same yarn and exports valid re-parseable pattern text', () => {
    const brushbuddy = AMIGURUMI_PRESETS.find((p) => p.id === 'brushbuddy')!;
    const parsed = parser.parsePattern(brushbuddy.patternText);
    const body = parsed.parts[0];

    const half = scaler.scalePart(body, 0.5);
    expect(half.rounds.length).toBe(24); // ~50 cm
    expect(half.rounds[10].actualCount).toBe(8); // ~half of 15 sc

    const bigger = scaler.scalePart(body, 1.5);
    expect(bigger.rounds.length).toBe(71); // ~150 cm
    expect(bigger.rounds[35].actualCount).toBe(23); // ~1.5x of 15 sc

    // Independent width (0.5x slender) + length (1.2x long)
    const slenderLong = scaler.scalePart(body, 0.5, 1.2);
    expect(slenderLong.rounds.length).toBe(56);
    expect(slenderLong.rounds[25].actualCount).toBe(8);

    // Round-trip: formatted scaled pattern parses cleanly with zero warnings
    const scaledAll = parsed.parts.map((p) => scaler.scalePart(p, 0.5));
    const exportedText = scaler.formatPatternText(scaledAll);
    const reparsed = parser.parsePattern(exportedText);
    expect(reparsed.warnings).toEqual([]);
    expect(reparsed.parts).toHaveLength(4);
  });

  it('renders AmigurumiStudioComponent with all 4 Brushbuddy parts simulated cleanly', async () => {
    await TestBed.configureTestingModule({
      imports: [AmigurumiStudioComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(AmigurumiStudioComponent);
    fixture.componentInstance.loadPreset('brushbuddy');
    fixture.detectChanges();
    await fixture.whenStable();

    const comp = fixture.componentInstance;
    expect(comp.parsed().parts).toHaveLength(4);
    expect(comp.simulatedGraphs()).toHaveLength(4);

    // Also test with user's 0.5 width / 1.4 length scale
    comp.setPatternScale(0.5);
    comp.setLengthScale(1.4);
    comp.setAssemblyMode(false);
    fixture.detectChanges();
    expect(comp.simulatedGraphs()).toHaveLength(4);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('BODY');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('CLAWS');
  });

  it('parses DIY Fluffies Winter Puppy preset cleanly and builds 3D Auto-Pose with Eyes, Pom Pom, and curved Scarf/Brim', () => {
    const puppy = AMIGURUMI_PRESETS.find((p) => p.id === 'diy-fluffies-puppy')!;
    const parsed = parser.parsePattern(puppy.patternText);

    expect(parsed.warnings).toEqual([]);
    expect(parsed.parts).toHaveLength(11);

    const head = parsed.parts.find((p) => p.name === 'Head')!;
    const ears = parsed.parts.find((p) => p.name === 'Ears')!;
    const hat = parsed.parts.find((p) => p.name === 'Hat')!;
    const brim = parsed.parts.find((p) => p.name === 'Hat brim')!;

    expect(head.rounds).toHaveLength(36);
    expect(head.rounds[17].actualCount).toBe(72);
    expect(ears.quantity).toBe(2);
    expect(hat.rounds).toHaveLength(19);
    // Striped hat color changes preserved
    expect(hat.rounds[0].color).not.toBe(hat.rounds[4].color);

    const graphs = parsed.parts.map((p) => physics.simulate(parser.buildStitchGraph(p)));
    const pose = assembly.buildAutoPose(graphs, puppy.patternText);

    // 11 parts with 3 paired parts (Ears 2x, Leg 2x, Arm 2x) = 14 instances
    expect(pose.transforms).toHaveLength(14);
    // Auto-generated 2 Safety Eyes + 1 Pom Pom
    expect(pose.props.filter((p) => p.kind === 'eye')).toHaveLength(2);
    expect(pose.props.filter((p) => p.kind === 'pompom')).toHaveLength(1);

    // Verify curve modifier wraps Hat brim into a 3D ring with non-zero depth
    const brimGraph = graphs.find((g) => g.partId === brim.id)!;
    const curvedBrim = assembly.applyShapeModifiers(brimGraph, 0, 1.0);
    const maxAbsZ = curvedBrim.nodes.reduce((m, n) => Math.max(m, Math.abs(n.z)), 0);
    expect(maxAbsZ).toBeGreaterThan(2);
  });

  it('parses raw Stegosaurus blog pattern with asterisk repeats, ch 2 starts, and trailing notes cleanly', () => {
    const stego = `Body starting with the tail (using light purple yarn)
R1: ch 2, starting in the 2nd ch from hook, sc 4 (4 sts) (you can use the magic circle if you prefer)
R2: inc, sc 2, inc (6 sts)
R9: sc 2, inc, sc 1, inc, sc 7, *inc, sc 2* rep 2 times (22 sts)
Making the Body
R16-23: sc in all 46 sts (8 rounds total at 46 sts each) (see first two images in pic. #2)
Pic. #2
R26: *sc 6, dec* rep 2 times, sc 12, dec, sc 6, dec (34 sts)
Making the Head
R31: *sc 1, inc* rep 6 times (18 sts)
R38: *dec* rep 6 times, sc 18 (24 sts) (the 6 dec sts need to be centered)
Small plates (make 4 total. Make two in dark purple and two in light purple)
R1: ch 2, starting in the 2nd ch from hook, sc 4 (4 sts)
R2: *sc 1, inc* rep 2 times (6 sts)
#13
Large plate (make one using light purple yarn)
R1: ch 2, starting in the 2nd ch from hook, sc 4 (4 sts)
R2: *sc 1, inc* rep 2 times (6 sts)
Legs (make 4 using light purple yarn)
R1: ch 2, starting in the 2nd ch from hook, sc 6 (6 sts)
R2: *inc* rep 6 times (12 sts)
R3: in BLO sc in all 12 sts (12 sts) (this is the only round we will crochet in the BLO)`;

    const parsed = parser.parsePattern(stego);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.parts).toHaveLength(4);
    expect(parsed.parts[0].name).toBe('Body starting with the tail');
    expect(parsed.parts[0].defaultColor).toBe('#b89ad4');
    expect(parsed.parts[1].name).toBe('Small plates');
    expect(parsed.parts[1].quantity).toBe(4);
    expect(parsed.parts[2].name).toBe('Large plate');
    expect(parsed.parts[3].name).toBe('Legs');
    expect(parsed.parts[3].quantity).toBe(4);
    expect(parsed.parts[3].rounds[2].stitches[0].loop).toBe('blo');
  });

  it('parses the full Mini Popping Mushroom PDF pattern with zero warnings', () => {
    const parser = new AmigurumiParserService();
    const pattern = `Lex in Stitches Mini Popping Mushroom
4
THE BODY
Make in Cream.
Round 1. Make 6 sc in to a MR (6)
Round 2. inc x 6 times (12)
Round 3. (sc in the next st, inc) x 6 times (18)
Rounds 4-6. sc in each st around (18) 3 rounds
Round 7. (sc in the next st, dec) x 6 times (12)
Round 8-9. sc in each st around (12) 2 rounds
Round 10. sc in the next 5 sts, Puff, sc in the next 6 sts (12)
Round 11-13. sc in each st around (12) 3 rounds
Insert your safety eyes on either side of you puff stitch made in round 10.
Start to stuff the body and continue to add stuffing as you go.
Round 14. (sc in the next 2 sts, dec) repeat x 3 times (9)
Round 15-17. sc in each st around (9) 3 rounds
Round 18. FLO inc in each st around (18)
Round 19. (sc in the next st, inc) repeat x 9 times (27)
Round 20. (sc in the next 2 sts, inc) repeat x 9 times (36)
Round 21. (sc in the next 3 sts, inc) repeat x 9 times (45)
Do NOT fasten off. Place your loop on to a stitch marker to secure this.
Lex in Stitches Mini Popping Mushroom
5
THE CAP
Make in Mulberry.
Round 1. Make 5 sc in to a MR (5)
Round 2. sc in each st around (5)
Round 3. inc in each st around (10)
Round 4. sc in each st around (10)
Round 5. (sc in the next st, inc) repeat x 5 times (15)
Round 6. (sc in the next 2 sts, inc) repeat x 5 times (20)
Round 7. sc in each st around (20)
Round 8. (sc in the next 3 sts, inc) repeat x 5 times (25)
Round 9. (sc in the next 4 sts, inc) repeat x 5 times (30)
Round 10. (sc in the next 5 sts, inc) repeat x 5 times (35)
Round 11. (sc in the next 6 sts, inc) repeat x 5 times (40)
Round 12. (sc in the next 7 sts, inc) repeat x 5 times (45)
Stuff the cap gently. If you add too much stuffing it will loose some of the popping effect.
Do NOT fasten off.
Lex in Stitches Mini Popping Mushroom
6
JOINING THE CAP TO THE BODY
Continue working on from round 12 of the Mushroom Cap.
Round 1. (insert your hook through the next st on the cap, line up the final round of the
body with the sts of the cap, then insert your hook (from inside the body to ouwards)
through the BLO of any st on the body) repeat x 45 times (45)
Round 2. inc in each st around (90)
Fasten off and weave in the loose end.
THE FRILL
Place the cream yarn on your stitch marker back on to your hook.
Ch 2 (does not count as a st)
With the mushroom cap pointing upwards, work in the open FLOs on the final round of the
body.
Lex in Stitches Mini Popping Mushroom
7
Round 1. (hdc in the next st, hdc-inc) repeat 45 times (135)
Fasten off and make an invisible join . Weave in your yarn tail.
Your popping mushroom is now completed. I hope you enjoyed this pattern.
I love seeing your finished work. Please tag me on social media using @lex_in_stitches
#lexinstitches`;

    const parsed = parser.parsePattern(pattern);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.parts).toHaveLength(4);
    expect(parsed.parts[0].name).toBe('THE BODY');
    expect(parsed.parts[0].defaultColor).toBe('#efe5d6');
    expect(parsed.parts[0].rounds).toHaveLength(21);
    expect(parsed.parts[1].name).toBe('THE CAP');
    expect(parsed.parts[1].defaultColor).toBe('#8c3b4a');
    expect(parsed.parts[1].rounds).toHaveLength(12);
    expect(parsed.parts[2].name).toBe('JOINING THE CAP TO THE BODY');
    expect(parsed.parts[2].rounds).toHaveLength(2);
    expect(parsed.parts[3].name).toBe('THE FRILL');
    expect(parsed.parts[3].rounds).toHaveLength(1);
    expect(parsed.parts[3].rounds[0].actualCount).toBe(135);
  });
});
