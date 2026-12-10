// GPS: caminho mais curto pelas ruas reais (A*), respeitando mão única.
export class Router {
  constructor(map) {
    const T = map.meta.roadTypes;
    const skip = new Set(['pedestrian', 'service'].map((n) => T.indexOf(n)));
    this.nodes = map.nodes;
    this.adj = new Map();
    this.edges = map.edges;
    map.edges.forEach((e, i) => {
      if (skip.has(e.t)) return;
      let len = 0;
      for (let k = 2; k < e.p.length; k += 2) len += Math.hypot(e.p[k] - e.p[k - 2], e.p[k + 1] - e.p[k - 1]);
      const push = (a, b, dir) => { if (!this.adj.has(a)) this.adj.set(a, []); this.adj.get(a).push({ to: b, i, dir, len }); };
      push(e.a, e.b, 1);
      if (!e.o) push(e.b, e.a, -1);
    });
  }
  nx(n) { return this.nodes[n * 2]; }
  nz(n) { return this.nodes[n * 2 + 1]; }
  nearestNode(x, z) {
    let best = -1, bd = Infinity;
    for (const n of this.adj.keys()) { const d = (this.nx(n) - x) ** 2 + (this.nz(n) - z) ** 2; if (d < bd) { bd = d; best = n; } }
    return best;
  }
  // devolve a lista de pontos [x, z] do caminho de (x0,z0) até (x1,z1)
  path(x0, z0, x1, z1) {
    const s = this.nearestNode(x0, z0), t = this.nearestNode(x1, z1);
    if (s < 0 || t < 0) return null;
    const g = new Map([[s, 0]]), came = new Map(), open = [[this.h(s, t), s]], closed = new Set();
    while (open.length) {
      let bi = 0; for (let k = 1; k < open.length; k++) if (open[k][0] < open[bi][0]) bi = k;
      const [, n] = open.splice(bi, 1)[0];
      if (n === t) break;
      if (closed.has(n)) continue;
      closed.add(n);
      for (const e of this.adj.get(n) || []) {
        const ng = g.get(n) + e.len;
        if (ng < (g.get(e.to) ?? Infinity)) { g.set(e.to, ng); came.set(e.to, { from: n, e }); open.push([ng + this.h(e.to, t), e.to]); }
      }
    }
    if (!came.has(t) && s !== t) return null;
    const segs = [];
    for (let n = t; n !== s;) { const c = came.get(n); segs.push(c.e); n = c.from; }
    segs.reverse();
    const pts = [[this.nx(s), this.nz(s)]];
    for (const e of segs) {
      const p = this.edges[e.i].p, list = [];
      for (let k = 0; k < p.length; k += 2) list.push([p[k], p[k + 1]]);
      if (e.dir < 0) list.reverse();
      for (const q of list.slice(1)) pts.push(q);
    }
    return pts;
  }
  h(a, b) { return Math.hypot(this.nx(a) - this.nx(b), this.nz(a) - this.nz(b)); }
}

export function pathLength(pts) { let L = 0; for (let k = 1; k < pts.length; k++) L += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); return L; }

// pontos a cada `step` metros ao longo do caminho, com a direção local
export function resample(pts, step) {
  const out = []; let acc = 0, next = 0;
  for (let k = 1; k < pts.length; k++) {
    const [ax, az] = pts[k - 1], [bx, bz] = pts[k], L = Math.hypot(bx - ax, bz - az);
    while (next <= acc + L) {
      const t = L ? (next - acc) / L : 0;
      out.push({ x: ax + (bx - ax) * t, z: az + (bz - az) * t, h: Math.atan2(bx - ax, bz - az), d: next });
      next += step;
    }
    acc += L;
  }
  const [lx, lz] = pts.at(-1), [px, pz] = pts.at(-2) || pts.at(-1);
  if (!out.length || Math.hypot(out.at(-1).x - lx, out.at(-1).z - lz) > step * 0.4) out.push({ x: lx, z: lz, h: Math.atan2(lx - px, lz - pz), d: acc });
  return out;
}
