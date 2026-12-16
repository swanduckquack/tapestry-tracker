import { Injectable } from '@angular/core';
import { AssemblyProp, AssemblyTransform } from '../models/amigurumi-assembly.model';
import { StitchGraph } from '../models/amigurumi.model';

@Injectable({ providedIn: 'root' })
export class AmigurumiAssemblyService {
  /**
   * Builds a rough, recognizable 3D assembled pose from anatomical part names
   * (Head, Body, Legs, Arms, Ears, Nose, Spot, Tail, Hat, Hat Brim, Scarf),
   * plus default Safety Eyes and Pom Pom props when appropriate.
   */
  buildAutoPose(
    graphs: StitchGraph[],
    patternText: string,
  ): { transforms: AssemblyTransform[]; props: AssemblyProp[] } {
    const findBy = (re: RegExp) => graphs.find((g) => re.test(g.partName));

    const headG = findBy(/\bhead\b/i);
    const bodyG = findBy(/\bbody\b/i);
    const legG = findBy(/\blegs?\b/i);
    const hatG = findBy(/\bhat\b(?!.*\bbrim\b)/i);

    const legH = legG ? legG.bounds.height : 0;
    const bodyH = bodyG ? bodyG.bounds.height : 0;
    const bodyR = bodyG ? Math.max(bodyG.bounds.width, bodyG.bounds.depth) * 0.5 : 4;
    const headH = headG ? headG.bounds.height : 0;
    const headR = headG ? Math.max(headG.bounds.width, headG.bounds.depth) * 0.5 : 5;

    const bodyBottomY = legG ? legH * 0.68 : 0;
    const bodyCenterY = bodyBottomY + bodyH * 0.5;
    const bodyTopY = bodyBottomY + bodyH;

    const headBottomY = bodyG ? bodyTopY - headH * 0.12 : legH;
    const headCenterY = headBottomY + headH * 0.5;
    const headTopY = headBottomY + headH;

    const transforms: AssemblyTransform[] = [];
    let unplacedIdx = 0;

    for (const g of graphs) {
      const name = g.partName.toLowerCase();
      const copies = Math.max(1, g.quantity);

      for (let c = 0; c < copies; c++) {
        const instanceId = `${g.partId}::${c}`;
        const label = copies > 1 ? `${g.partName} ${c + 1}` : g.partName;
        const sideSign = c % 2 === 0 ? -1 : 1;

        let x = 0;
        let y = 0;
        let z = 0;
        let rx = 0;
        let ry = 0;
        let rz = 0;
        let flatten = 0;
        let curve = 0;

        if (/\bhead\b/.test(name)) {
          y = headBottomY;
        } else if (/\bbody\b/.test(name)) {
          y = bodyBottomY;
        } else if (/\blegs?\b/.test(name)) {
          const spread = Math.max(g.bounds.width * 0.6, bodyR * 0.52);
          x = copies > 1 ? sideSign * spread : 0;
          y = 0;
          z = bodyR * 0.15;
        } else if (/\b(?:arms?|limbs?)\b/.test(name)) {
          const spread = bodyR + g.bounds.height * 0.15;
          x = copies > 1 ? sideSign * spread : bodyR;
          y = bodyTopY - bodyH * 0.28;
          z = bodyR * 0.12;
          rz = sideSign * 0.85;
          if (copies > 2) {
            // 4 limbs (e.g., Brushbuddy): pair front & back along body
            y = c < 2 ? bodyBottomY + bodyH * 0.25 : bodyBottomY + bodyH * 0.72;
          }
        } else if (/\bears?\b/.test(name)) {
          x = copies > 1 ? sideSign * (headR * 0.96) : headR;
          y = headCenterY + headH * 0.12;
          z = headR * 0.05;
          rx = Math.PI; // Flip so R1 rounded tip hangs downward like floppy ears
          rz = sideSign * -0.28;
          flatten = 0.62;
        } else if (/\b(?:nose|snout|muzzle)\b/.test(name)) {
          x = 0;
          y = headCenterY - headH * 0.08;
          z = headR * 0.88;
          rx = Math.PI * 0.5;
        } else if (/\bspot\b/.test(name)) {
          x = 0;
          y = bodyCenterY;
          z = bodyR * 0.92;
          rx = Math.PI * 0.5;
          flatten = 0.72;
        } else if (/\btail\b/.test(name)) {
          x = 0;
          y = bodyBottomY + bodyH * 0.25;
          z = -bodyR * 0.92;
          rx = -Math.PI * 0.42;
        } else if (/\bbrim\b/.test(name)) {
          // Wrap flat brim strip into a full circular ring hugging the hat base
          x = 0;
          y = headTopY - headH * 0.28;
          z = 0;
          curve = 1.0;
        } else if (/\bhat\b/.test(name)) {
          // Invert hat so R1 crown points up and open wide brim sits over the head
          x = 0;
          y = headTopY + g.bounds.height * 0.78 - headH * 0.26;
          z = 0;
          rx = Math.PI;
        } else if (/\bscarf\b/.test(name)) {
          // Wrap flat scarf strip into a cozy neck ring between body and head
          x = 0;
          y = bodyTopY - 1.2;
          z = 0;
          curve = 0.92;
        } else {
          // Fallback: neatly place unrecognized parts beside the model
          x = (unplacedIdx + 1) * (Math.max(4, bodyR) + 4);
          y = 0;
          unplacedIdx++;
        }

        transforms.push({
          instanceId,
          partId: g.partId,
          copyIndex: c,
          label,
          x: this.round2(x),
          y: this.round2(y),
          z: this.round2(z),
          rx: this.round2(rx),
          ry: this.round2(ry),
          rz: this.round2(rz),
          flatten,
          curve,
          visible: true,
        });
      }
    }

    // Default accessory props (Safety Eyes & Pom Pom)
    const props: AssemblyProp[] = [];
    if (headG) {
      const eyeSpacing = Math.max(1.8, headR * 0.42);
      const eyeY = this.round2(headCenterY + headH * 0.04);
      const eyeZ = this.round2(headR * 0.92);
      const eyeRadius = this.round2(Math.max(0.55, headR * 0.11));
      props.push(
        {
          id: 'prop-eye-left',
          kind: 'eye',
          label: 'Safety Eye L',
          pairId: 'prop-eye-right',
          x: this.round2(-eyeSpacing),
          y: eyeY,
          z: eyeZ,
          radius: eyeRadius,
          color: '#171618',
          visible: true,
        },
        {
          id: 'prop-eye-right',
          kind: 'eye',
          label: 'Safety Eye R',
          pairId: 'prop-eye-left',
          x: this.round2(eyeSpacing),
          y: eyeY,
          z: eyeZ,
          radius: eyeRadius,
          color: '#171618',
          visible: true,
        },
      );
    }

    if (hatG || /\bpom\s*pom\b/i.test(patternText)) {
      const pomY = hatG
        ? headTopY + hatG.bounds.height * 0.85 - headH * 0.24
        : headTopY + 2;
      const pomColor = hatG?.nodes[0]?.color ?? '#e6c667';
      props.push({
        id: 'prop-pompom-1',
        kind: 'pompom',
        label: 'Pom Pom',
        x: 0,
        y: this.round2(pomY),
        z: 0,
        radius: this.round2(Math.max(1.4, headR * 0.26)),
        color: pomColor,
        visible: true,
      });
    }

    return { transforms, props };
  }

  /**
   * Lays out every part instance cleanly separated on the tabletop grid.
   */
  buildExplodedLayout(graphs: StitchGraph[]): AssemblyTransform[] {
    const items: { graph: StitchGraph; copyIndex: number }[] = [];
    for (const g of graphs) {
      const copies = Math.max(1, g.quantity);
      for (let c = 0; c < copies; c++) {
        items.push({ graph: g, copyIndex: c });
      }
    }

    const cols = Math.max(1, Math.min(4, Math.ceil(Math.sqrt(items.length))));
    const spacingX = 4.2;
    const spacingZ = 4.6;
    const transforms: AssemblyTransform[] = [];

    const rows: typeof items[] = [];
    for (let i = 0; i < items.length; i += cols) {
      rows.push(items.slice(i, i + cols));
    }

    let cursorZ = -((rows.length - 1) * spacingZ) * 0.5;
    for (const row of rows) {
      const widths = row.map((it) => Math.max(3, it.graph.bounds.width));
      const totalW = widths.reduce((a, b) => a + b, 0) + spacingX * Math.max(0, row.length - 1);
      let cursorX = -totalW * 0.5;
      let maxDepth = 0;

      for (let i = 0; i < row.length; i++) {
        const { graph, copyIndex } = row[i];
        const x = cursorX + widths[i] * 0.5;
        cursorX += widths[i] + spacingX;
        maxDepth = Math.max(maxDepth, graph.bounds.depth);

        transforms.push({
          instanceId: `${graph.partId}::${copyIndex}`,
          partId: graph.partId,
          copyIndex,
          label: graph.quantity > 1 ? `${graph.partName} ${copyIndex + 1}` : graph.partName,
          x: this.round2(x),
          y: 0,
          z: this.round2(cursorZ),
          rx: 0,
          ry: 0,
          rz: 0,
          flatten: 0,
          curve: 0,
          visible: true,
        });
      }

      cursorZ += Math.max(spacingZ, maxDepth + 2.8);
    }

    return transforms;
  }

  /**
   * Applies per-instance Flatten (squashes Z depth for folded ears/spots) and
   * Curve/Wrap (bends flat row strips like hat brims & scarves into circular rings)
   * without mutating the source StitchGraph.
   */
  applyShapeModifiers(graph: StitchGraph, flatten: number, curve: number): StitchGraph {
    if (flatten <= 0.005 && curve <= 0.005) return graph;

    const nodes = graph.nodes.map((n) => ({ ...n, parents: [...n.parents] }));

    // 1. Flatten along Z (great for folded Ears & flat belly Spot)
    if (flatten > 0.005) {
      const zScale = Math.max(0.12, 1 - Math.min(0.88, flatten));
      for (const n of nodes) {
        n.z *= zScale;
      }
    }

    // 2. Curve/Wrap flat strip into a circular ring around the Y axis
    //    (handles both wide-X strips AND tall-Y ribbed strips like BLO Scarf / Hat Brim!)
    if (curve > 0.005 && graph.mode === 'row' && nodes.length > 0) {
      const spanX = Math.max(0.01, graph.bounds.width);
      const spanY = Math.max(0.01, graph.bounds.height);
      const wrapAlongY = spanY > spanX; // BLO scarves & hat brims grow vertically in rows!
      const stripLen = wrapAlongY ? spanY : spanX;
      const arcAngle = Math.min(1, curve) * Math.PI * 2;
      const radius = Math.max(1.2, stripLen / Math.max(0.25, arcAngle));

      for (const n of nodes) {
        if (wrapAlongY) {
          // Strip length is Y (0..spanY), strip width/band-height is X (-spanX/2..spanX/2)
          const t = n.y / spanY - 0.5;
          const angle = t * arcAngle;
          const r = radius + n.z;
          const bandY = n.x + spanX * 0.5;
          n.x = Math.sin(angle) * r;
          n.y = bandY;
          n.z = Math.cos(angle) * r;
          n.nx = Math.sin(angle);
          n.ny = 0;
          n.nz = Math.cos(angle);
        } else {
          // Strip length is X (-spanX/2..spanX/2), strip height is Y
          const t = n.x / spanX;
          const angle = t * arcAngle;
          const r = radius + n.z;
          n.x = Math.sin(angle) * r;
          n.z = Math.cos(angle) * r;
          n.nx = Math.sin(angle);
          n.ny = 0;
          n.nz = Math.cos(angle);
        }
      }
    }

    return {
      ...graph,
      nodes,
    };
  }

  private round2(v: number): number {
    return Math.round(v * 100) / 100;
  }
}
