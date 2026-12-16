export type GizmoMode = 'translate' | 'rotate';

export interface AssemblyTransform {
  instanceId: string;
  partId: string;
  copyIndex: number;
  label: string;
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  /** 0 = original 3D roundness, up to 0.85 = flattened (e.g. folded ears / flat belly spot) */
  flatten: number;
  /** 0 = flat strip, up to 1.0 = wrapped 360° into a circular ring (e.g. hat brim / scarf) */
  curve: number;
  visible: boolean;
}

export interface AssemblyProp {
  id: string;
  kind: 'eye' | 'pompom';
  label: string;
  pairId?: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  color: string;
  visible: boolean;
}

export interface AssemblySelection {
  kind: 'part' | 'prop';
  id: string;
}
