import { Injectable } from '@angular/core';
import {
  DEFAULT_SIMULATION_PARAMS,
  SimulationParams,
  SpringEdge,
  StitchGraph,
  StitchKind,
  StitchNode,
} from '../models/amigurumi.model';

@Injectable({ providedIn: 'root' })
export class AmigurumiPhysicsService {
  simulate(graph: StitchGraph, partialParams?: Partial<SimulationParams>): StitchGraph {
    const params: SimulationParams = { ...DEFAULT_SIMULATION_PARAMS, ...partialParams };
    const nodes = graph.nodes.map((n) => ({ ...n, parents: [...n.parents] }));

    if (nodes.length === 0) {
      return { ...graph, nodes, edges: [] };
    }

    const rounds = this.groupByRound(nodes);
    const w = params.stitchWidth / Math.max(0.4, params.tension);
    const h = params.stitchHeight / Math.max(0.4, params.tension);

    // 1. Initialize 3D layout
    if (graph.mode === 'round') {
      this.initializeRoundLayout(nodes, rounds, w, h);
    } else {
      this.initializeRowLayout(nodes, rounds, w, h);
    }

    // 2. Build spring constraints
    const edges = this.buildSprings(nodes, w, h);

    // 3. Position-Based Dynamics (PBD) relaxation
    const iterations = Math.max(20, Math.min(400, Math.round(params.iterations)));
    const isRound = graph.mode === 'round';
    const hasTriangles = graph.triangles.length > 0;
    const isRuffledSheet =
      !isRound && rounds.some((r, idx) => idx > 0 && r.length > rounds[idx - 1].length * 1.25);

    for (let iter = 0; iter < iterations; iter++) {
      const progress = iter / iterations;

      // Apply gentle stuffing pressure for tubular/spherical amigurumi pieces
      if (isRound && params.stuffingPressure > 0.01 && progress < 0.8) {
        const pressureStrength = params.stuffingPressure * 0.022 * (1 - progress * 0.5);
        if (hasTriangles) {
          this.computeNormals(nodes, graph.triangles, true);
          for (const node of nodes) {
            // Reduce pressure on very first/last cap rounds so ends stay neat
            const capFactor =
              node.roundIndex === 0 || node.roundIndex === rounds.length - 1 ? 0.35 : 1.0;
            node.x += node.nx * pressureStrength * capFactor;
            node.y += node.ny * pressureStrength * capFactor;
            node.z += node.nz * pressureStrength * capFactor;
          }
        }
      }

      // Satisfy spring length constraints
      for (const edge of edges) {
        const a = nodes[edge.a];
        const b = nodes[edge.b];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const dist = Math.hypot(dx, dy, dz);
        if (dist < 1e-6) continue;

        const diff = ((dist - edge.restLength) / dist) * 0.5 * edge.stiffness;
        const ox = dx * diff;
        const oy = dy * diff;
        const oz = dz * diff;

        a.x += ox;
        a.y += oy;
        a.z += oz;
        b.x -= ox;
        b.y -= oy;
        b.z -= oz;
      }

      // Mild local repulsion only for ruffled flat rows (e.g. curly tentacles), not straight ribbons
      if (!isRound && isRuffledSheet && nodes.length <= 220 && iter % 4 === 0 && progress < 0.85) {
        this.applyLocalRepulsion(nodes, w * 0.72, 0.14);
      }
    }

    // 4. Center X/Z and place bottom at Y = 0
    const bounds = this.centerAndMeasure(nodes);

    // 5. Final smooth outward normals
    this.computeNormals(nodes, graph.triangles, isRound);

    return {
      ...graph,
      nodes,
      edges,
      bounds,
    };
  }

  private groupByRound(nodes: StitchNode[]): StitchNode[][] {
    const map = new Map<number, StitchNode[]>();
    for (const node of nodes) {
      let arr = map.get(node.roundIndex);
      if (!arr) {
        arr = [];
        map.set(node.roundIndex, arr);
      }
      arr.push(node);
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([, list]) => list);
  }

  private initializeRoundLayout(
    _nodes: StitchNode[],
    rounds: StitchNode[][],
    w: number,
    h: number,
  ): void {
    let curY = 0;
    let prevRadius = 0;

    for (let r = 0; r < rounds.length; r++) {
      const ring = rounds[r];
      const count = ring.length;
      const targetRadius = Math.max(0.24 * w, (count * w) / (2 * Math.PI));

      if (r > 0) {
        const dr = targetRadius - prevRadius;
        const avgHeight =
          (ring.reduce((s, n) => s + this.heightFactor(n.kind), 0) / Math.max(1, count)) * h;
        const hasFloFlare = ring.some((n) => n.loop === 'flo') && dr > 0;

        if (hasFloFlare) {
          curY += avgHeight * 0.22;
        } else if (Math.abs(dr) < avgHeight * 0.94) {
          curY += Math.sqrt(Math.max(0.04, avgHeight * avgHeight - dr * dr));
        } else {
          curY += avgHeight * 0.28;
        }
      }

      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2;
        const node = ring[i];
        node.x = Math.cos(angle) * targetRadius;
        node.y = curY;
        node.z = Math.sin(angle) * targetRadius;
      }

      prevRadius = targetRadius;
    }
  }

  private initializeRowLayout(
    _nodes: StitchNode[],
    rounds: StitchNode[][],
    w: number,
    h: number,
  ): void {
    // Special 1-row spiked/branched layout for claws/toes (alternating ch + slst prongs)
    if (rounds.length === 1) {
      const row = rounds[0];
      const hasCh = row.some((n) => n.kind === 'ch');
      const hasSlst = row.some((n) => n.kind === 'slst');
      if (hasCh && hasSlst) {
        // Group consecutive (ch... + slst...) segments into fanning claw prongs
        const prongs: StitchNode[][] = [];
        let curProng: StitchNode[] = [];
        for (const node of row) {
          if (node.kind === 'ch' && curProng.length > 0 && curProng[curProng.length - 1].kind === 'slst') {
            prongs.push(curProng);
            curProng = [];
          }
          curProng.push(node);
        }
        if (curProng.length > 0) prongs.push(curProng);

        const prongCount = prongs.length;
        for (let p = 0; p < prongCount; p++) {
          const prong = prongs[p];
          const angle = prongCount > 1 ? ((p / (prongCount - 1)) - 0.5) * 1.15 : 0;
          const dirX = Math.sin(angle);
          const dirY = Math.cos(angle);
          const baseOffset = (p - (prongCount - 1) * 0.5) * w * 0.55;
          const chNodes = prong.filter((n) => n.kind === 'ch');
          const slstNodes = prong.filter((n) => n.kind !== 'ch');

          for (let i = 0; i < chNodes.length; i++) {
            const dist = (i + 0.5) * h * 0.72;
            chNodes[i].x = baseOffset + dirX * dist - dirY * w * 0.14;
            chNodes[i].y = dirY * dist;
            chNodes[i].z = 0;
          }
          for (let i = 0; i < slstNodes.length; i++) {
            const dist = Math.max(0.2, (chNodes.length - 0.5 - i) * h * 0.72);
            slstNodes[i].x = baseOffset + dirX * dist + dirY * w * 0.14;
            slstNodes[i].y = dirY * dist;
            slstNodes[i].z = 0.08;
          }
        }
        return;
      }
    }

    let curY = 0;
    for (let r = 0; r < rounds.length; r++) {
      const row = rounds[r];
      const count = row.length;
      const prevCount = r > 0 ? rounds[r - 1].length : count;
      const isRuffled = r > 0 && count > prevCount * 1.35;

      if (r > 0) {
        const avgHeight =
          (row.reduce((s, n) => s + this.heightFactor(n.kind), 0) / Math.max(1, count)) * h;
        curY += avgHeight;
      }

      const spanWidth = Math.min(count, Math.max(prevCount, 1)) * w;
      for (let i = 0; i < count; i++) {
        const t = count > 1 ? i / (count - 1) - 0.5 : 0;
        const node = row[i];
        node.x = t * (isRuffled ? spanWidth * 1.15 : count * w);
        node.y = curY;
        // Deterministic out-of-plane wave for rapid increases so tentacles curl into 3D spirals
        node.z = isRuffled ? Math.sin(i * 0.95) * w * 0.9 + Math.cos(i * 0.45) * w * 0.4 : 0;
      }
    }
  }

  private buildSprings(nodes: StitchNode[], w: number, h: number): SpringEdge[] {
    const edges: SpringEdge[] = [];
    const seen = new Set<string>();

    const addEdge = (
      a: number,
      b: number,
      restLength: number,
      stiffness: number,
      kind: SpringEdge['kind'],
    ) => {
      if (a === b) return;
      const lo = a < b ? a : b;
      const hi = a < b ? b : a;
      const key = `${lo}:${hi}`;
      if (seen.has(key)) return;
      seen.add(key);
      edges.push({ a: lo, b: hi, restLength, stiffness, kind });
    };

    for (const node of nodes) {
      // Horizontal neighbor spring
      if (node.nextInRound !== null) {
        addEdge(node.id, node.nextInRound, w, 0.82, 'horizontal');
      }

      // Vertical parent springs
      const vLen = h * this.heightFactor(node.kind);
      for (const pId of node.parents) {
        addEdge(node.id, pId, vLen, 0.85, 'vertical');

        // Diagonal shear springs for structural stability
        const parent = nodes[pId];
        const diagLen = Math.hypot(w, vLen);
        if (parent.prevInRound !== null) {
          addEdge(node.id, parent.prevInRound, diagLen, 0.18, 'diagonal');
        }
        if (parent.nextInRound !== null) {
          addEdge(node.id, parent.nextInRound, diagLen, 0.18, 'diagonal');
        }

        // 2-hop bending spring (softened at BLO/FLO so ridges fold crisply!)
        if (node.loop === 'both' && parent.parents.length > 0) {
          const grandParentId = parent.parents[0];
          const bendLen = vLen + h * this.heightFactor(parent.kind);
          addEdge(node.id, grandParentId, bendLen * 0.96, 0.08, 'bend');
        }
      }
    }

    return edges;
  }

  private applyLocalRepulsion(nodes: StitchNode[], minDist: number, strength: number): void {
    const minDistSq = minDist * minDist;
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        if (Math.abs(a.roundIndex - b.roundIndex) <= 1 && Math.abs(a.stitchInRound - b.stitchInRound) <= 1) {
          continue;
        }
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dz = b.z - a.z;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq > 1e-6 && distSq < minDistSq) {
          const dist = Math.sqrt(distSq);
          const push = ((minDist - dist) / dist) * 0.5 * strength;
          a.x -= dx * push;
          a.y -= dy * push;
          a.z -= dz * push;
          b.x += dx * push;
          b.y += dy * push;
          b.z += dz * push;
        }
      }
    }
  }

  private computeNormals(
    nodes: StitchNode[],
    triangles: [number, number, number][],
    orientOutward: boolean,
  ): void {
    for (const n of nodes) {
      n.nx = 0;
      n.ny = 0;
      n.nz = 0;
    }

    // Compute approximate centroid for outward orientation
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const n of nodes) {
      cx += n.x;
      cy += n.y;
      cz += n.z;
    }
    cx /= Math.max(1, nodes.length);
    cy /= Math.max(1, nodes.length);
    cz /= Math.max(1, nodes.length);

    for (const [ia, ib, ic] of triangles) {
      const a = nodes[ia];
      const b = nodes[ib];
      const c = nodes[ic];
      const abx = b.x - a.x;
      const aby = b.y - a.y;
      const abz = b.z - a.z;
      const acx = c.x - a.x;
      const acy = c.y - a.y;
      const acz = c.z - a.z;

      let nx = aby * acz - abz * acy;
      let ny = abz * acx - abx * acz;
      let nz = abx * acy - aby * acx;

      if (orientOutward) {
        const mx = (a.x + b.x + c.x) / 3 - cx;
        const my = (a.y + b.y + c.y) / 3 - cy;
        const mz = (a.z + b.z + c.z) / 3 - cz;
        if (nx * mx + ny * my + nz * mz < 0) {
          nx = -nx;
          ny = -ny;
          nz = -nz;
        }
      }

      a.nx += nx;
      a.ny += ny;
      a.nz += nz;
      b.nx += nx;
      b.ny += ny;
      b.nz += nz;
      c.nx += nx;
      c.ny += ny;
      c.nz += nz;
    }

    for (const n of nodes) {
      const len = Math.hypot(n.nx, n.ny, n.nz);
      if (len > 1e-6) {
        n.nx /= len;
        n.ny /= len;
        n.nz /= len;
      } else {
        const rx = n.x - cx;
        const rz = n.z - cz;
        const rLen = Math.hypot(rx, rz);
        n.nx = rLen > 1e-6 ? rx / rLen : 0;
        n.ny = 0;
        n.nz = rLen > 1e-6 ? rz / rLen : 1;
      }
    }
  }

  private centerAndMeasure(nodes: StitchNode[]): StitchGraph['bounds'] {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (const n of nodes) {
      if (n.x < minX) minX = n.x;
      if (n.x > maxX) maxX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.y > maxY) maxY = n.y;
      if (n.z < minZ) minZ = n.z;
      if (n.z > maxZ) maxZ = n.z;
    }

    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;

    for (const n of nodes) {
      n.x -= cx;
      n.y -= minY;
      n.z -= cz;
    }

    const width = maxX - minX;
    const height = maxY - minY;
    const depth = maxZ - minZ;

    return {
      minX: -width * 0.5,
      maxX: width * 0.5,
      minY: 0,
      maxY: height,
      minZ: -depth * 0.5,
      maxZ: depth * 0.5,
      width,
      height,
      depth,
    };
  }

  private heightFactor(kind: StitchKind): number {
    switch (kind) {
      case 'slst':
        return 0.55;
      case 'ch':
        return 0.65;
      case 'hdc':
        return 1.35;
      case 'dc':
        return 1.8;
      case 'tr':
        return 2.3;
      default:
        return 1.0;
    }
  }
}
