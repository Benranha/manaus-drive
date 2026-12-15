import * as THREE from 'three';
import { sharpLoft, capSection } from './car.js';

// Carros do trânsito: sedã, hatch, SUV, picape e furgão, com vincos e proporções de carros comuns no Brasil.
// Cada tipo gera duas geometrias: a lataria (pintada pela cor da instância) e os detalhes (vidros, borrachas, faróis).
const smooth = (a, b, t) => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); };
const table = (z, T) => {
  for (let k = 1; k < T.length; k++) if (z >= T[k][0]) { const t = (z - T[k][0]) / (T[k - 1][0] - T[k][0]); return T[k][1] + (T[k - 1][1] - T[k][1]) * t; }
  return T[T.length - 1][1];
};

export const CAR_TYPES = [
  // L: comprimento, W: meia largura, wb: entre-eixos, R: raio da roda, gc: altura do assoalho
  { name: 'sedã', w: 30, L: 4.45, W: 0.87, wb: 2.62, R: 0.31, gc: 0.2, nose: 0.72, hood: 0.9, belt: 1.0, ws: 1.32, r0: 0.5, r1: -0.6, rg: -1.22, roof: 1.47, deck: 1.0, tail: 1.0, kind: 'sedan' },
  { name: 'hatch', w: 30, L: 3.95, W: 0.86, wb: 2.52, R: 0.3, gc: 0.2, nose: 0.72, hood: 0.9, belt: 1.02, ws: 1.2, r0: 0.38, r1: -0.88, rg: -1.72, roof: 1.5, deck: 1.04, tail: 1.02, kind: 'hatch' },
  { name: 'SUV', w: 20, L: 4.35, W: 0.9, wb: 2.6, R: 0.36, gc: 0.3, nose: 0.9, hood: 1.06, belt: 1.18, ws: 1.25, r0: 0.36, r1: -1.08, rg: -1.94, roof: 1.72, deck: 1.2, tail: 1.18, kind: 'hatch' },
  { name: 'picape', w: 12, L: 5.25, W: 0.93, wb: 3.08, R: 0.38, gc: 0.33, nose: 1.0, hood: 1.12, belt: 1.2, ws: 1.62, r0: 0.82, r1: -0.24, rg: -0.42, roof: 1.86, deck: 1.18, tail: 1.18, kind: 'pickup' },
  { name: 'furgão', w: 8, L: 4.9, W: 0.95, wb: 3.0, R: 0.33, gc: 0.25, nose: 0.94, hood: 1.08, belt: 1.18, ws: 1.62, r0: 1.0, r1: -2.3, rg: -2.38, roof: 2.08, deck: 1.18, tail: 1.2, kind: 'van' },
];

export function buildCarType(sp) {
  const F = sp.L / 2, Rr = -sp.L / 2;
  const fa = F - (sp.L - sp.wb) / 2 + 0.05, ra = fa - sp.wb; // eixos
  const planW = (z) => {
    let w = sp.W;
    const ef = (z - (F - 0.45)) / 0.45, er = ((Rr + 0.35) - z) / 0.35;
    if (ef > 0) w -= 0.16 * ef ** 2.2;
    if (er > 0) w -= 0.1 * er ** 2.2;
    return w;
  };
  const deck = (z) => {
    const zw = F - sp.ws;
    if (z > zw) return table(z, [[F, sp.nose], [F - 0.4, sp.hood - 0.05], [zw, sp.hood]]);
    // a cintura sobe do capô até a traseira da cabine
    const zc = Math.min(zw - 0.3, sp.rg + 0.05);
    return table(z, [[zw, sp.hood], [zw - 0.35, sp.belt - 0.05], [zc, sp.belt], [Rr + 0.3, sp.deck], [Rr, sp.tail]]);
  };
  const bottom = (z) => {
    let y = sp.gc + 0.08 * smooth(F - 0.5, F, z) + 0.1 * smooth(Rr + 0.45, Rr, z);
    for (const zw of [fa, ra]) {
      const R = sp.R + 0.06, d = Math.abs(z - zw) / R;
      if (d < 1) y = Math.max(y, sp.R + R * Math.pow(1 - Math.pow(d, 2.6), 1 / 2.6));
    }
    return y;
  };
  const prof = (z) => {
    const w = planW(z), yb = bottom(z), yT = deck(z), yS = yT - 0.13;
    const p = [[0, yb], [w - 0.11, yb], [w - 0.02, yb + 0.06], [w, Math.max(yb + 0.1, (yb + yS) / 2)], [w, yS], [w - 0.04, yT - 0.03], [w - 0.14, yT], [0, yT + 0.015]];
    for (let j = 1; j < p.length; j++) if (p[j][1] < p[j - 1][1] + 0.006) p[j][1] = p[j - 1][1] + 0.006;
    return p;
  };
  const NZ = 70, zs = [];
  for (let k = 0; k <= NZ; k++) zs.push(Rr + (F - Rr) * (k / NZ));
  const secs = zs.map(prof);
  const g = sharpLoft(zs, secs, [true, false, false, true, false, false, false, true], (j) => (j === 0 ? 1 : 0), sp.hood * 0.55);
  capSection(g, secs.at(-1), F, 1, 0); capSection(g, secs[0], Rr, -1, 0);

  // cabine
  const zw = F - sp.ws, zEnd = sp.kind === 'pickup' ? sp.rg : sp.kind === 'van' ? Rr + 0.02 : sp.rg;
  const roofY = (z) => {
    if (sp.kind === 'van') return table(z, [[zw, deck(zw)], [zw - 0.75, sp.roof], [Rr + 0.02, sp.roof]]);
    return table(z, [[zw, deck(zw)], [sp.r0, sp.roof], [sp.r1, sp.roof - 0.02], [zEnd, sp.kind === 'pickup' ? sp.roof - 0.05 : deck(zEnd) + (sp.kind === 'hatch' ? 0.42 : 0.02)]]);
  };
  const cz = [], cs = [], N = 40;
  for (let k = 0; k <= N; k++) {
    const z = zw + (zEnd - zw) * (k / N);
    const yb = deck(z) - 0.01, yr = Math.max(yb, roofY(z));
    const bw = planW(z) - 0.12, rw = Math.min(bw - 0.03, sp.W - 0.2);
    cz.push(z); cs.push([[bw, yb], [rw + 0.03, Math.max(yb, yr - 0.04)], [rw, yr], [0, yr + 0.02]]);
  }
  const winA = zw - 0.18, winB = zEnd + (sp.kind === 'van' ? 2.6 : 0.2);
  const cmat = (j, z) => {
    if (j === 0) {
      if (z > winA || z < winB) return 0;
      const bp = (zw + zEnd) / 2 + 0.05; // coluna B
      return Math.abs(z - bp) < 0.05 && sp.kind !== 'pickup' ? 1 : 2;
    }
    if (j === 1) return 1;
    return z > sp.r0 - 0.02 || (sp.kind !== 'van' && z < sp.r1 + 0.02) ? 2 : 0;
  };
  const gc = sharpLoft(cz, cs, [false, false, true, true], cmat, sp.hood + 0.25);
  if (sp.kind === 'pickup' || sp.kind === 'hatch' || sp.kind === 'van') capSection(gc, cs.at(-1), zEnd, -1, sp.kind === 'pickup' ? 2 : 2);
  const [bp, bb] = g.build(), [cp, cb, cg] = gc.build();

  // detalhes com cor própria (não tingidos)
  const det = { p: [], n: [], c: [] };
  const box = (x0, y0, z0, x1, y1, z1, col) => {
    const c = new THREE.Color(col).convertSRGBToLinear();
    const B = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).toNonIndexed(); B.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    det.p.push(...B.attributes.position.array); det.n.push(...B.attributes.normal.array);
    for (let k = 0; k < B.attributes.position.count; k++) det.c.push(c.r, c.g, c.b);
  };
  const addGeo = (geo, col) => {
    const c = new THREE.Color(col).convertSRGBToLinear();
    det.p.push(...geo.attributes.position.array); det.n.push(...geo.attributes.normal.array);
    for (let k = 0; k < geo.attributes.position.count; k++) det.c.push(c.r, c.g, c.b);
  };
  addGeo(cg, '#33424f'); addGeo(cb, '#111214'); addGeo(bb, '#151618');
  // luzes acesas (material próprio, brilha à noite): faróis, lanternas, luz de freio e setas
  const lamp = { p: [], c: [] };
  const lbox = (x0, y0, z0, x1, y1, z1, col) => {
    const c = new THREE.Color(col).convertSRGBToLinear();
    const B = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).toNonIndexed(); B.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    lamp.p.push(...B.attributes.position.array);
    for (let k = 0; k < B.attributes.position.count; k++) lamp.c.push(c.r, c.g, c.b);
  };
  const W = planW(F - 0.02) - 0.02, yN = sp.nose;
  // frente: faróis, grade, para-choque
  for (const s of [1, -1]) box(s * W - (s > 0 ? 0.32 : 0), yN - 0.15, F - 0.03, s * W + (s > 0 ? 0 : 0.32), yN - 0.05, F + 0.015, '#e9eef4');
  box(-W + 0.36, yN - 0.17, F - 0.03, W - 0.36, yN - 0.06, F + 0.01, '#202225');
  box(-W - 0.01, sp.gc + 0.06, F - 0.12, W + 0.01, sp.gc + 0.2, F + 0.035, '#1a1b1d');
  box(-W + 0.25, sp.gc + 0.2, F - 0.03, W - 0.25, sp.gc + 0.3, F + 0.012, '#141517');
  // traseira: lanternas e para-choque
  const Wr = planW(Rr + 0.02) - 0.02, yt = sp.tail;
  for (const s of [1, -1]) box(s * Wr - (s > 0 ? 0.3 : 0), yt - 0.24, Rr - 0.015, s * Wr + (s > 0 ? 0 : 0.3), yt - 0.08, Rr + 0.03, '#8c1010');
  box(-Wr - 0.01, sp.gc + 0.08, Rr - 0.035, Wr + 0.01, sp.gc + 0.24, Rr + 0.12, '#1a1b1d');
  box(-0.2, sp.gc + 0.3, Rr - 0.012, 0.2, sp.gc + 0.42, Rr + 0.01, '#e8e8e2'); // placa
  // luzes
  const Wl = planW(F - 0.02) - 0.02;
  for (const s of [1, -1]) {
    lbox(s * Wl - (s > 0 ? 0.3 : 0.02), yN - 0.135, F - 0.01, s * Wl - (s > 0 ? 0.02 : 0.3), yN - 0.07, F + 0.028, '#f4f8ff');
    lbox(s * (Wl - 0.02) - (s > 0 ? 0.12 : 0), yN - 0.2, F - 0.01, s * (Wl - 0.02) + (s > 0 ? 0 : 0.12), yN - 0.165, F + 0.02, '#ffb347');
    lbox(s * Wr - (s > 0 ? 0.28 : 0.02), yt - 0.225, Rr - 0.028, s * Wr - (s > 0 ? 0.02 : 0.28), yt - 0.1, Rr + 0.004, '#ff2a1c');
  }
  lbox(-0.28, yt - 0.2, Rr - 0.02, 0.28, yt - 0.17, Rr + 0.004, '#c81410');
  // acabamento: frisos das portas, maçanetas, grade cromada, escapamento, antena
  const bpz = (zw + zEnd) / 2 + 0.05;
  for (const s of [1, -1]) {
    const sx = (z) => planW(z) * s;
    for (const z of [zw - 0.2, bpz, zEnd + (sp.kind === 'van' ? 0.9 : 0.12)]) if (z > Rr + 0.3 && z < F - 0.3) box(Math.min(sx(z), sx(z) + s * 0.012) - 0.006, sp.gc + 0.28, z - 0.007, Math.max(sx(z), sx(z) + s * 0.012) + 0.006, sp.belt - 0.04, z + 0.007, '#0c0d0e');
    for (const z of [zw - 0.55, bpz - 0.55]) box(Math.min(sx(z), sx(z) + s * 0.03) - 0.005, sp.belt - 0.13, z - 0.07, Math.max(sx(z), sx(z) + s * 0.03) + 0.005, sp.belt - 0.1, z + 0.07, '#b8bcc2');
    box(s * (planW(F - 0.5) - 0.07) - 0.02, sp.gc + 0.04, Rr + 0.05, s * (planW(F - 0.5) - 0.07) + 0.02, sp.gc + 0.1, Rr - 0.1, '#15161a');
  }
  box(-W + 0.4, yN - 0.15, F - 0.01, W - 0.4, yN - 0.12, F + 0.018, '#9aa0a6');
  box(Wr - 0.38, sp.gc + 0.02, Rr - 0.09, Wr - 0.22, sp.gc + 0.1, Rr + 0.02, '#8d9298');
  if (sp.kind !== 'pickup' && sp.kind !== 'van') box(-0.012 + 0.35, sp.roof - 0.01, zEnd + 0.25, 0.012 + 0.35, sp.roof + 0.22, zEnd + 0.262, '#101012');
  // retrovisores
  for (const s of [1, -1]) box(s * (planW(zw) - 0.02), deck(zw) + 0.1, zw - 0.2, s * (planW(zw) + 0.14), deck(zw) + 0.2, zw - 0.08, '#18191b');
  if (sp.kind === 'pickup') {
    // caçamba aberta: forro escuro e bordas
    const z0 = zEnd - 0.08, z1 = Rr + 0.08, y = sp.deck;
    box(-sp.W + 0.1, y - 0.42, z1, sp.W - 0.1, y + 0.005, z0, '#202022');
  }
  const dg = new THREE.BufferGeometry();
  dg.setAttribute('position', new THREE.Float32BufferAttribute(det.p, 3));
  dg.setAttribute('normal', new THREE.Float32BufferAttribute(det.n, 3));
  dg.setAttribute('color', new THREE.Float32BufferAttribute(det.c, 3));

  const merge = (a, b) => {
    const g2 = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'uv']) g2.setAttribute(k, new THREE.Float32BufferAttribute([...a.attributes[k].array, ...b.attributes[k].array], k === 'uv' ? 2 : 3));
    return g2;
  };
  const body = merge(bp, cp);
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.Float32BufferAttribute(lamp.p, 3));
  lg.setAttribute('color', new THREE.Float32BufferAttribute(lamp.c, 3));
  body.computeBoundingSphere(); dg.computeBoundingSphere(); lg.computeBoundingSphere();
  return { body, detail: dg, lamps: lg, headZ: F, tailZ: Rr, headY: yN - 0.1, axles: [fa, ra], track: sp.W - 0.12, R: sp.R, half: sp.L / 2, W: sp.W };
}

// roda com pneu, aro e calota (cores por vértice), raio 1 (escalar pela instância)
export function wheelGeometry() {
  const parts = [];
  const tire = new THREE.CylinderGeometry(1, 1, 0.62, 18); tire.rotateZ(Math.PI / 2);
  parts.push([tire, '#161618']);
  const rim = new THREE.CylinderGeometry(0.66, 0.66, 0.64, 18); rim.rotateZ(Math.PI / 2);
  parts.push([rim, '#9aa0a6']);
  const hub = new THREE.CylinderGeometry(0.2, 0.2, 0.68, 10); hub.rotateZ(Math.PI / 2);
  parts.push([hub, '#55595e']);
  const p = [], n = [], c = [];
  for (const [g0, col] of parts) {
    const g = g0.toNonIndexed(), cc = new THREE.Color(col).convertSRGBToLinear();
    p.push(...g.attributes.position.array); n.push(...g.attributes.normal.array);
    for (let k = 0; k < g.attributes.position.count; k++) c.push(cc.r, cc.g, cc.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  return g;
}

// cores de carro mais comuns nas ruas do Brasil (branco e prata dominam)
export const CAR_COLORS = [
  ['#f3f3f1', 24], ['#c9ccd0', 20], ['#8e9399', 12], ['#1c1d20', 12], ['#2b2d31', 6], ['#7b1418', 6], ['#b81d1d', 3],
  ['#1f3c6b', 5], ['#3a5f8a', 2], ['#e8e3d2', 3], ['#2e4a37', 2], ['#c78f2a', 1], ['#6b4a2e', 2], ['#d9d4c6', 2],
];
export function pickWeighted(list, r) {
  let tot = 0; for (const it of list) tot += it[1] ?? it.w;
  let x = r * tot;
  for (const it of list) { x -= it[1] ?? it.w; if (x <= 0) return it; }
  return list[0];
}
