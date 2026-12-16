export type StitchKind =
  | 'mr'
  | 'ch'
  | 'sc'
  | 'hdc'
  | 'dc'
  | 'tr'
  | 'slst'
  | 'inc'
  | 'inc3'
  | 'dec'
  | 'dec3';

export type LoopModifier = 'both' | 'blo' | 'flo';

export type YarnStyle = 'smooth' | 'fuzzy';

export type RenderMode = 'stitches' | 'plush' | 'graph';

export interface ParsedStitchOp {
  kind: StitchKind;
  loop: LoopModifier;
  color?: string;
}

export interface ParsedRound {
  roundNumber: number;
  label: string;
  rawText: string;
  mode: 'round' | 'row';
  stitches: ParsedStitchOp[];
  expectedCount?: number;
  actualCount: number;
  color?: string;
  warning?: string;
}

export interface ParsedPart {
  id: string;
  name: string;
  quantity: number;
  defaultColor: string;
  yarnStyle: YarnStyle;
  mode: 'round' | 'row';
  rounds: ParsedRound[];
  warnings: string[];
}

export interface ParsedPattern {
  parts: ParsedPart[];
  warnings: string[];
}

export interface StitchNode {
  id: number;
  roundIndex: number;
  stitchInRound: number;
  kind: StitchKind;
  loop: LoopModifier;
  color: string;
  parents: number[];
  prevInRound: number | null;
  nextInRound: number | null;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
}

export interface SpringEdge {
  a: number;
  b: number;
  restLength: number;
  stiffness: number;
  kind: 'horizontal' | 'vertical' | 'diagonal' | 'bend';
}

export interface StitchGraph {
  partId: string;
  partName: string;
  quantity: number;
  yarnStyle: YarnStyle;
  mode: 'round' | 'row';
  isClosedTube: boolean;
  nodes: StitchNode[];
  edges: SpringEdge[];
  triangles: [number, number, number][];
  roundCount: number;
  bounds: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    minZ: number;
    maxZ: number;
    width: number;
    height: number;
    depth: number;
  };
}

export interface SimulationParams {
  stitchWidth: number;
  stitchHeight: number;
  stuffingPressure: number;
  tension: number;
  iterations: number;
}

export const DEFAULT_SIMULATION_PARAMS: SimulationParams = {
  stitchWidth: 1.0,
  stitchHeight: 0.92,
  stuffingPressure: 0.55,
  tension: 1.0,
  iterations: 180,
};

export interface AmigurumiPreset {
  id: string;
  name: string;
  subtitle: string;
  sourceUrl?: string;
  patternText: string;
}
