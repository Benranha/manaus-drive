import * as THREE from 'three';

// Camaro SS (6ª geração) modelado em código. Frente do carro = +Z.
export const CAR_DIM = { length: 4.78, width: 1.9, wheelbase: 2.81, frontAxle: 1.42, rearAxle: -1.39, track: 0.8, wheelR: 0.35 };

const HL = 2.39; // meio comprimento
const FRONT = 2.34, REAR = -2.3;
const smooth = (a, b, t) => { const x = Math.min(1, Math.max(0, (t - a) / (b - a))); return x * x * (3 - 2 * x); };
const bump = (z, c, r) => { const d = (z - c) / r; return Math.abs(d) >= 1 ? 0 : (1 - d * d) ** 2; };
const table = (z, T) => {
  for (let k = 1; k < T.length; k++) if (z >= T[k][0]) { const t = (z - T[k][0]) / (T[k - 1][0] - T[k][0]); return T[k][1] + (T[k - 1][1] - T[k][1]) * t; }
  return T[T.length - 1][1];
};
// planta quase retangular, cantos da frente chanfrados, paralamas traseiros largos
function planW(z) {
  let w = 0.94;
  if (z > 1.8) { const t = (z - 1.8) / (FRONT - 1.8); w -= 0.12 * t * t; }
  if (z < -1.9) { const t = (-1.9 - z) / (-1.9 - REAR); w -= 0.08 * t * t; }
  return w + 0.03 * bump(z, -1.4, 0.62) + 0.014 * bump(z, 1.42, 0.5);
}
// altura do capô / tampa traseira (bico baixo, traseira alta com ducktail)
const deckY = (z) => table(z, [[FRONT, 0.83], [2.05, 0.9], [1.3, 0.965], [0.62, 0.99], [-1.48, 0.995], [-2.12, 1.025], [REAR, 1.045]]);
// vinco da cintura: sobe para trás e faz o "quadril" sobre a roda traseira
const shoulderY = (z) => table(z, [[FRONT, 0.74], [1.5, 0.785], [0, 0.8], [-0.8, 0.83], [-1.4, 0.875], [-2.0, 0.875], [REAR, 0.86]]);
const hoodBulge = (z) => 0.032 * smooth(2.05, 1.75, z) * smooth(0.7, 0.95, z);
const roofY = (z) => table(z, [[0.68, 0.985], [-0.08, 1.325], [-0.5, 1.34], [-0.82, 1.33], [-1.2, 1.17], [-1.52, 1.0]]);
function bottomY(z) {
  let y = 0.19 + 0.08 * smooth(1.9, FRONT, z) + 0.13 * smooth(-1.85, REAR, z);
  // caixas de roda quase quadradas
  for (const zw of [CAR_DIM.frontAxle, CAR_DIM.rearAxle]) {
    const R = 0.405, d = Math.abs(z - zw) / R;
    if (d < 1) y = Math.max(y, CAR_DIM.wheelR + R * Math.pow(1 - Math.pow(d, 3.2), 1 / 3.2));
  }
  return y;
}
function bodyProfile(z) {
  const w = planW(z), yb = bottomY(z), yS = shoulderY(z), yT = deckY(z), hb = hoodBulge(z);
  const p = [[0, yb], [w - 0.13, yb], [w - 0.035, yb + 0.045], [w - 0.012, 0.34], [w - 0.045, (0.34 + yS) / 2], [w, yS], [w - 0.035, yS + 0.05],
    [w - 0.09, yT - 0.025], [w - 0.16, yT], [0.35, yT + 0.006], [0.31, yT + 0.006 + hb], [0, yT + 0.012 + hb]];
  for (let j = 1; j < p.length; j++) if (p[j][1] < p[j - 1][1] + 0.006 && j <= 8) p[j][1] = p[j - 1][1] + 0.006;
  return p;
}
// loft com normais quebradas nos vincos (SMOOTH[j] = false) e suaves ao longo do comprimento
export function sharpLoft(zs, secs, SMOOTH, matOf, cy) {
  const out = [[], [], []].map(() => ({ p: [], n: [], uv: [] }));
  const K = zs.length, J = secs[0].length;
  const sn = (k, j) => { // normal da faixa j na seção k
    const a = secs[k][j], b = secs[k][j + 1];
    const k0 = Math.max(0, k - 1), k1 = Math.min(K - 1, k + 1);
    const tz = new THREE.Vector3((secs[k1][j][0] + secs[k1][j + 1][0] - secs[k0][j][0] - secs[k0][j + 1][0]) / 2, (secs[k1][j][1] + secs[k1][j + 1][1] - secs[k0][j][1] - secs[k0][j + 1][1]) / 2, zs[k1] - zs[k0]);
    const tp = new THREE.Vector3(b[0] - a[0], b[1] - a[1], 0);
    const n = new THREE.Vector3().crossVectors(tp, tz);
    if (n.lengthSq() < 1e-12) n.set(0, 1, 0);
    n.normalize();
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    if (n.x * mx + n.y * (my - cy) < 0) n.negate();
    return n;
  };
  const N = []; for (let k = 0; k < K; k++) { N.push([]); for (let j = 0; j < J - 1; j++) N[k].push(sn(k, j)); }
  const vn = (k, j, strip) => {
    if (j === strip && j > 0 && SMOOTH[j]) return N[k][j - 1].clone().add(N[k][j]).normalize();
    if (j === strip + 1 && j < J - 1 && SMOOTH[j]) return N[k][j].clone().add(N[k][j - 1]).normalize();
    return N[k][strip];
  };
  for (let j = 0; j < J - 1; j++) for (let k = 0; k < K - 1; k++) {
    const m = out[matOf(j, (zs[k] + zs[k + 1]) / 2)];
    const V = [[k, j], [k, j + 1], [k + 1, j], [k + 1, j + 1]].map(([kk, jj]) => ({ p: [secs[kk][jj][0], secs[kk][jj][1], zs[kk]], n: vn(kk, jj, j) }));
    for (const side of [1, -1]) {
      const W = V.map((v) => ({ p: [v.p[0] * side, v.p[1], v.p[2]], n: [v.n.x * side, v.n.y, v.n.z] }));
      for (const [a, b, c] of [[0, 1, 2], [1, 3, 2]]) {
        let t = [W[a], W[b], W[c]];
        const e1 = new THREE.Vector3(t[1].p[0] - t[0].p[0], t[1].p[1] - t[0].p[1], t[1].p[2] - t[0].p[2]);
        const e2 = new THREE.Vector3(t[2].p[0] - t[0].p[0], t[2].p[1] - t[0].p[1], t[2].p[2] - t[0].p[2]);
        const fn = e1.cross(e2);
        if (fn.x * (t[0].n[0] + t[1].n[0] + t[2].n[0]) + fn.y * (t[0].n[1] + t[1].n[1] + t[2].n[1]) + fn.z * (t[0].n[2] + t[1].n[2] + t[2].n[2]) < 0) t = [t[0], t[2], t[1]];
        for (const v of t) { m.p.push(...v.p); m.n.push(...v.n); m.uv.push(v.p[0] / 2 + 0.5, 0.5); }
      }
    }
  }
  return {
    out,
    build() {
      return out.map((m) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(m.p, 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute(m.n, 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute(m.uv, 2));
        return g;
      });
    },
  };
}
// tampa plana na frente / traseira
export function capSection(g, sec, z, dir, mi) {
  const ring = [...sec.map(([x, y]) => new THREE.Vector2(x, y)), ...sec.slice(1, -1).reverse().map(([x, y]) => new THREE.Vector2(-x, y))];
  const m = g.out[mi];
  for (const t of THREE.ShapeUtils.triangulateShape(ring, [])) {
    let tri = [ring[t[0]], ring[t[1]], ring[t[2]]];
    const cr = (tri[1].x - tri[0].x) * (tri[2].y - tri[0].y) - (tri[1].y - tri[0].y) * (tri[2].x - tri[0].x);
    if (cr * dir < 0) tri = [tri[0], tri[2], tri[1]];
    for (const v of tri) { m.p.push(v.x, v.y, z); m.n.push(0, 0, dir); m.uv.push(v.x / 2 + 0.5, 0.5); }
  }
}

function stripeTexture(stripes) {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 8;
  const g = cv.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 512, 8);
  if (stripes) {
    g.fillStyle = '#0b0b0c';
    // u = x/2 + 0.5 ; faixas entre |x| 0.07 e 0.32 m, com filete
    const px = (x) => (x / 2 + 0.5) * 512;
    for (const s of [1, -1]) {
      g.fillRect(Math.min(px(s * 0.07), px(s * 0.32)), 0, Math.abs(px(0.32) - px(0.07)), 8);
    }
    g.fillStyle = '#ffffff';
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

export function createCamaro(color = '#c4121a', stripes = true) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const paint = new THREE.MeshPhysicalMaterial({ color, map: stripeTexture(stripes), metalness: 0.35, roughness: 0.38,
    clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 0.85 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x07090b, metalness: 0.1, roughness: 0.04, clearcoat: 1, envMapIntensity: 1.4 });
  const black = new THREE.MeshStandardMaterial({ color: 0x101112, roughness: 0.55, metalness: 0.2 });
  const gloss = new THREE.MeshPhysicalMaterial({ color: 0x0c0c0d, roughness: 0.15, clearcoat: 1, metalness: 0.3 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xdfe3e8, roughness: 0.12, metalness: 1 });
  const headM = new THREE.MeshStandardMaterial({ color: 0xe6eef8, emissive: 0xcfe2ff, emissiveIntensity: 0.6, roughness: 0.1, metalness: 0.6 });
  const tailM = new THREE.MeshStandardMaterial({ color: 0x5a0306, emissive: 0xff1a12, emissiveIntensity: 0.5, roughness: 0.25 });
  const revM = new THREE.MeshStandardMaterial({ color: 0xdddddd, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.2 });

  // ---------- carroceria: seções com vincos marcados (linhas retas do Camaro 6ª geração) ----------
  {
    const NZ = 132, zs = [];
    for (let k = 0; k <= NZ; k++) zs.push(REAR + (FRONT - REAR) * (k / NZ));
    const secs = zs.map(bodyProfile);
    const SMOOTH = [true, false, false, false, true, false, false, true, false, true, false, true];
    const g = sharpLoft(zs, secs, SMOOTH, (j) => (j === 0 ? 1 : 0), 0.55);
    capSection(g, secs[secs.length - 1], FRONT, 1, 0);
    capSection(g, secs[0], REAR, -1, 0);
    const [gp, gb] = g.build();
    body.add(mk(gp, paint)); body.add(mk(gb, black));
  }

  // ---------- cabine: teto baixo, para-brisa inclinado, vigia em fastback ----------
  {
    const z0 = 0.68, z1 = -1.52, N = 64, zs = [], secs = [];
    for (let k = 0; k <= N; k++) {
      const z = z0 + (z1 - z0) * (k / N);
      const yb = deckY(z) - 0.012, yr = Math.max(yb, roofY(z));
      const bw = planW(z) - 0.17;
      const rw = Math.min(bw - 0.02, 0.555 + 0.03 * smooth(-0.05, z0, z));
      zs.push(z);
      secs.push([[bw, yb], [rw + 0.04, Math.max(yb, yr - 0.05)], [rw, yr], [rw * 0.5, yr + 0.012], [0, yr + 0.016]]);
    }
    const mat = (j, z) => {
      if (j === 0) return z < 0.46 && z > -1.06 ? 2 : (z > 0.46 ? 0 : 0);
      if (j === 1) return 1;
      return z > -0.06 || z < -0.86 ? 2 : 0;
    };
    const g = sharpLoft(zs, secs, [false, false, true, true, true], mat, 0.95);
    const [gp, gb, gg] = g.build();
    body.add(mk(gp, paint)); body.add(mk(gb, black)); body.add(mk(gg, glass));
  }

  // ---------- detalhes ----------
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = body) => {
    const m = mk(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); parent.add(m); return m;
  };
  const rbox = (w, h, d, r = 0.02) => roundedBox(w, h, d, r);
  // capô SS com ressalto e entrada de ar
  add(rbox(0.44, 0.03, 0.14, 0.012), black, 0, deckY(1.62) + hoodBulge(1.62) + 0.012, 1.62, -0.07);
  // face frontal: grade superior larga, grade inferior grande, lábio
  const FZ = 2.355;
  add(rbox(1.0, 0.1, 0.06, 0.02), gloss, 0, 0.66, FZ);
  add(rbox(1.18, 0.24, 0.06, 0.04), black, 0, 0.43, FZ + 0.005);
  for (let k = -5; k <= 5; k++) add(new THREE.BoxGeometry(0.012, 0.2, 0.02), gloss, k * 0.1, 0.43, FZ + 0.03);
  add(rbox(1.5, 0.05, 0.2, 0.02), black, 0, 0.27, 2.28);
  for (const s of [1, -1]) add(rbox(0.16, 0.12, 0.06, 0.03), black, s * 0.72, 0.42, FZ - 0.02, 0, s * 0.35);
  // faróis estreitos que avançam para os cantos
  for (const s of [1, -1]) {
    add(rbox(0.36, 0.085, 0.1, 0.02), gloss, s * 0.62, 0.675, FZ - 0.03, 0, s * 0.3, s * -0.05);
    add(rbox(0.3, 0.035, 0.03, 0.01), headM, s * 0.62, 0.685, FZ + 0.015, 0, s * 0.3, s * -0.05);
    add(rbox(0.26, 0.012, 0.02, 0.004), headM, s * 0.64, 0.64, FZ + 0.01, 0, s * 0.3, s * -0.05);
  }
  // lanternas traseiras (quatro elementos)
  const tails = [];
  for (const s of [1, -1]) {
    add(rbox(0.56, 0.14, 0.08, 0.02), gloss, s * 0.52, 0.86, -2.28, 0, -s * 0.12);
    for (const off of [0.13, -0.11]) tails.push(add(rbox(0.2, 0.08, 0.04, 0.01), tailM, s * (0.52 + off * s * s) + s * off * 0, 0.86, -2.31, 0, -s * 0.12));
    tails.at(-1).position.x = s * (0.52 - 0.12); tails.at(-2).position.x = s * (0.52 + 0.12);
  }
  const rev = add(rbox(0.3, 0.035, 0.03, 0.01), revM, 0, 0.72, -2.33);
  // spoiler, difusor e 4 ponteiras
  add(rbox(1.62, 0.035, 0.16, 0.012), paint, 0, deckY(-2.2) + 0.03, -2.2, 0.12);
  add(rbox(1.3, 0.18, 0.2, 0.03), black, 0, 0.36, -2.24, 0.1);
  const tip = new THREE.CylinderGeometry(0.048, 0.052, 0.12, 16, 1, true); tip.rotateX(Math.PI / 2);
  const tipIn = new THREE.CircleGeometry(0.044, 16);
  for (const x of [-0.5, -0.36, 0.36, 0.5]) { add(tip, chrome, x, 0.3, -2.34); add(tipIn, black, x, 0.3, -2.36, 0, Math.PI); }
  // retrovisores
  for (const s of [1, -1]) {
    add(rbox(0.08, 0.03, 0.12, 0.01), black, s * 0.85, 0.985, 0.5);
    add(rbox(0.16, 0.085, 0.1, 0.035), paint, s * 0.9, 1.0, 0.52, 0, s * 0.12);
  }
  // soleiras
  for (const s of [1, -1]) add(rbox(0.06, 0.08, 2.0, 0.02), black, s * 0.92, 0.25, 0.02);
  // placa Mercosul
  const plate = plateTexture();
  const pm = new THREE.MeshStandardMaterial({ map: plate, roughness: 0.4, metalness: 0.2 });
  add(new THREE.PlaneGeometry(0.4, 0.13), pm, 0, 0.55, -2.33, 0, Math.PI);
  add(new THREE.PlaneGeometry(0.4, 0.13), pm, 0, 0.33, FZ + 0.04, 0);
  // assoalho e caixas de roda
  const under = new THREE.PlaneGeometry(1.7, 4.2); under.rotateX(Math.PI / 2);
  add(under, black, 0, 0.21, 0);
  const well = new THREE.CylinderGeometry(0.4, 0.4, 0.3, 20, 1, true, 0, Math.PI); well.rotateZ(Math.PI / 2);
  const wellM = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 1, side: THREE.BackSide });
  for (const z of [CAR_DIM.frontAxle, CAR_DIM.rearAxle]) for (const s of [1, -1]) add(well, wellM, s * 0.76, CAR_DIM.wheelR, z);

  // ---------- rodas ----------
  const wheels = [];
  const tireG = tireGeometry();
  const rimG = rimGeometry();
  const tireM = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.92 });
  const rimM = new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 0.28, metalness: 0.9 });
  const discM = new THREE.MeshStandardMaterial({ color: 0x77797c, roughness: 0.4, metalness: 0.9 });
  const calM = new THREE.MeshStandardMaterial({ color: 0xc8101a, roughness: 0.35, metalness: 0.2 });
  const discG = new THREE.CylinderGeometry(0.19, 0.19, 0.03, 24); discG.rotateZ(Math.PI / 2);
  for (const [z, front] of [[CAR_DIM.frontAxle, true], [CAR_DIM.rearAxle, false]]) for (const s of [1, -1]) {
    const pivot = new THREE.Group(); pivot.position.set(s * CAR_DIM.track, CAR_DIM.wheelR, z);
    const spin = new THREE.Group();
    const tire = mk(tireG, tireM); const rim = mk(rimG, rimM);
    if (s < 0) { tire.rotation.y = Math.PI; rim.rotation.y = Math.PI; }
    const disc = mk(discG, discM); disc.position.x = -s * 0.06;
    spin.add(tire, rim, disc);
    const cal = mk(rbox(0.06, 0.15, 0.1, 0.02), calM); cal.position.set(-s * 0.04, 0.12, front ? -0.08 : 0.08);
    pivot.add(spin, cal);
    root.add(pivot);
    wheels.push({ pivot, spin, front, side: s, baseY: CAR_DIM.wheelR });
  }

  // sombra de contato (suave, funciona até sem sombras em tempo real)
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 5.4), new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, opacity: 0.85 }));
  sh.rotation.x = -Math.PI / 2; sh.position.y = 0.03; sh.renderOrder = 2;
  root.add(sh);

  body.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  root.traverse((o) => { if (o.isMesh && o !== sh) o.castShadow = true; });

  return {
    root, body, wheels, paint, shadow: sh,
    setHead(on) { headM.emissiveIntensity = on ? 3.2 : 0.6; },
    setLights(brake, reverse) {
      for (const t of tails) t.material.emissiveIntensity = brake ? 3.2 : 0.6;
      rev.material.emissiveIntensity = reverse ? 2 : 0;
    },
    setColor(c, st) { paint.color.set(c); paint.map = stripeTexture(st); paint.needsUpdate = true; },
  };
}

function mk(g, m) { const o = new THREE.Mesh(g, m); return o; }

// garante normais apontando para fora (centro de referência)
function fixWinding(g, center) {
  const p = g.attributes.position, idx = g.index.array;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), m = new THREE.Vector3();
  let out = 0, inn = 0;
  for (let k = 0; k < idx.length; k += 3) {
    a.fromBufferAttribute(p, idx[k]); b.fromBufferAttribute(p, idx[k + 1]); c.fromBufferAttribute(p, idx[k + 2]);
    n.subVectors(b, a).cross(m.subVectors(c, a));
    m.copy(a).add(b).add(c).multiplyScalar(1 / 3).sub(center);
    if (n.dot(m) >= 0) out++; else inn++;
  }
  if (inn > out) { for (let k = 0; k < idx.length; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; } g.index.needsUpdate = true; g.computeVertexNormals(); }
}

function roundedBox(w, h, d, r) {
  const shape = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  r = Math.min(r, w / 2, h / 2);
  shape.moveTo(x + r, y); shape.lineTo(x + w - r, y); shape.quadraticCurveTo(x + w, y, x + w, y + r);
  shape.lineTo(x + w, y + h - r); shape.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  shape.lineTo(x + r, y + h); shape.quadraticCurveTo(x, y + h, x, y + h - r);
  shape.lineTo(x, y + r); shape.quadraticCurveTo(x, y, x + r, y);
  const g = new THREE.ExtrudeGeometry(shape, { depth: d - 2 * Math.min(r, d / 3), bevelEnabled: true, bevelThickness: Math.min(r, d / 3), bevelSize: Math.min(r, d / 3) * 0.6, bevelSegments: 2, curveSegments: 3 });
  g.translate(0, 0, -(d - 2 * Math.min(r, d / 3)) / 2);
  return g;
}

function tireGeometry() {
  // perfil do pneu 245/40 R20 (eixo = X)
  const R = 0.35, rIn = 0.255, W = 0.25;
  const pts = [];
  pts.push(new THREE.Vector2(rIn, -W / 2 + 0.02));
  for (let k = 0; k <= 8; k++) { const a = -Math.PI / 2 + (k / 8) * (Math.PI / 2); pts.push(new THREE.Vector2(R - 0.035 + Math.cos(a) * 0.035, -W / 2 + 0.035 + Math.sin(a) * 0.035)); }
  for (let k = 0; k <= 8; k++) { const a = (k / 8) * (Math.PI / 2); pts.push(new THREE.Vector2(R - 0.035 + Math.cos(a) * 0.035, W / 2 - 0.035 + Math.sin(a) * 0.035)); }
  pts.push(new THREE.Vector2(rIn, W / 2 - 0.02));
  const g = new THREE.LatheGeometry(pts, 36);
  g.rotateZ(Math.PI / 2);
  return g;
}
function rimGeometry() {
  const parts = [];
  const barrel = new THREE.CylinderGeometry(0.255, 0.255, 0.22, 36, 1, true); barrel.rotateZ(Math.PI / 2);
  parts.push(barrel);
  const lip = new THREE.TorusGeometry(0.252, 0.012, 6, 36); lip.rotateY(Math.PI / 2); lip.translate(0.11, 0, 0);
  parts.push(lip);
  const hub = new THREE.CylinderGeometry(0.075, 0.085, 0.06, 16); hub.rotateZ(Math.PI / 2); hub.translate(0.09, 0, 0);
  parts.push(hub);
  for (let k = 0; k < 10; k++) {
    const sp = new THREE.BoxGeometry(0.035, 0.2, 0.03);
    sp.translate(0, 0.155, 0);
    const pair = Math.floor(k / 2), off = (k % 2 ? 1 : -1) * 0.11;
    sp.rotateY(0); sp.rotateZ(0);
    const m = new THREE.Matrix4().makeRotationX((pair / 5) * Math.PI * 2 + off);
    sp.applyMatrix4(m);
    sp.translate(0.1, 0, 0);
    parts.push(sp);
  }
  return mergeAll(parts);
}
function mergeAll(parts) {
  const geos = parts.map((p) => (p.index ? p.toNonIndexed() : p));
  let n = 0; for (const g of geos) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  let o = 0;
  for (const g of geos) { g.computeVertexNormals(); pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); o += g.attributes.position.count; }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}
function blobTexture() {
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = 128;
  const g = cv.getContext('2d');
  const gr = g.createRadialGradient(32, 64, 4, 32, 64, 62);
  gr.addColorStop(0, 'rgba(0,0,0,0.75)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.save(); g.scale(1, 1.0); g.fillStyle = gr; g.fillRect(0, 0, 64, 128); g.restore();
  return new THREE.CanvasTexture(cv);
}
function plateTexture() {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 84;
  const g = cv.getContext('2d');
  g.fillStyle = '#f4f4f2'; g.fillRect(0, 0, 256, 84);
  g.fillStyle = '#1b3f94'; g.fillRect(0, 0, 256, 20);
  g.fillStyle = '#fff'; g.font = 'bold 13px Arial'; g.textAlign = 'center'; g.fillText('BRASIL', 128, 15);
  g.fillStyle = '#111'; g.font = 'bold 46px Arial'; g.fillText('MAO2A26', 128, 72);
  g.strokeStyle = '#111'; g.lineWidth = 3; g.strokeRect(1.5, 1.5, 253, 81);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// carro a partir do modelo 3D real (qualquer carro da garagem)
export function createCarFromModel(M, spec, color, accentOn = true) {
  const root = new THREE.Group(), body = new THREE.Group();
  root.add(body);
  const P = M.hi;
  const paint = new THREE.MeshPhysicalMaterial({ color, metalness: 0.45, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.035, envMapIntensity: 1.0 });
  const stripeM = new THREE.MeshPhysicalMaterial({ color: 0x0b0b0c, metalness: 0.3, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.05 });
  const accentM = new THREE.MeshPhysicalMaterial({ color: spec.accent && spec.accent !== 'stripe' ? spec.accent : 0x0b0b0c, metalness: 0.3, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.05 });
  const D = THREE.DoubleSide;
  const M_ = {
    glass: new THREE.MeshPhysicalMaterial({ color: 0x0a0d10, metalness: 0.2, roughness: 0.03, clearcoat: 1, envMapIntensity: 1.5, side: D, transparent: true, opacity: 0.92 }),
    black: new THREE.MeshStandardMaterial({ color: 0x0e0f10, roughness: 0.55, metalness: 0.15, side: D }),
    carbon: new THREE.MeshPhysicalMaterial({ color: 0x141518, roughness: 0.3, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08, side: D }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xd0d4da, roughness: 0.12, metalness: 1, side: D }),
    headlight: new THREE.MeshStandardMaterial({ color: 0xdfe8f2, emissive: 0xcfe0ff, emissiveIntensity: 0.55, roughness: 0.1, metalness: 0.6, side: D }),
    tailhouse: new THREE.MeshStandardMaterial({ color: 0x3a0506, emissive: 0x7a0000, emissiveIntensity: 0.25, roughness: 0.2, metalness: 0.3, side: D }),
    tail: new THREE.MeshStandardMaterial({ color: 0x8a0a0a, emissive: 0xff1a12, emissiveIntensity: 0.6, roughness: 0.2, side: D }),
    signal: new THREE.MeshStandardMaterial({ color: 0xa35a00, emissive: 0xff8a00, emissiveIntensity: 0.3, roughness: 0.2, side: D }),
    plate: new THREE.MeshStandardMaterial({ map: plateTexture(), roughness: 0.4, side: D }),
  };
  const add = (g, m) => { if (!g) return null; const o = new THREE.Mesh(g, m); body.add(o); return o; };
  add(P.paint, paint);
  const accentMesh = add(P.accent, spec.accent === 'stripe' ? (accentOn ? stripeM : paint) : accentM);
  for (const k of ['glass', 'black', 'carbon', 'chrome', 'headlight', 'tailhouse', 'tail', 'signal']) add(P[k], M_[k]);
  if (P.plate) { const pm = new THREE.MeshStandardMaterial({ color: 0xeeeeea, roughness: 0.5, side: D }); add(P.plate, pm); }

  // rodas: o modelo traz a dianteira esquerda; ela vira as quatro (traseira escala pelo raio)
  const tireM = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.92 });
  const rimM = new THREE.MeshStandardMaterial({ color: spec.rim || 0x8e9399, roughness: 0.28, metalness: 0.95 });
  const brakeM = new THREE.MeshStandardMaterial({ color: 0x5c5e62, roughness: 0.4, metalness: 0.8 });
  const calM = new THREE.MeshStandardMaterial({ color: spec.caliper || 0x9a1010, roughness: 0.4, metalness: 0.3 });
  const W = M.wheels, LF = W.LF, BK = W.LB || W.RB;
  const wheels = [];
  for (const [w, front] of [[LF, true], [BK, false]]) for (const s of [1, -1]) {
    const pivot = new THREE.Group(); pivot.position.set(s * Math.abs(w.x), w.y, w.z);
    const turn = new THREE.Group(), spin = new THREE.Group();
    if (s < 0) turn.rotation.y = Math.PI;
    const k = w.R / LF.R;
    spin.scale.setScalar(k);
    for (const [part, mat] of [['tire', tireM], ['rim', rimM]]) if (P[part]) spin.add(new THREE.Mesh(P[part], mat));
    turn.add(spin);
    for (const [part, mat] of [['brake', brakeM], ['caliper', calM]]) if (P[part]) { const o = new THREE.Mesh(P[part], mat); o.scale.setScalar(k); turn.add(o); }
    pivot.add(turn); root.add(pivot);
    wheels.push({ pivot, spin, front, side: s, baseY: w.y, mirror: s < 0 });
  }
  const L = M.size[2], Wd = M.size[0];
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(Wd * 1.35, L * 1.15), new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, opacity: 0.85 }));
  sh.rotation.x = -Math.PI / 2; sh.position.y = 0.03; sh.renderOrder = 2;
  root.add(sh);
  root.traverse((o) => { if (o.isMesh && o !== sh) { o.castShadow = true; o.receiveShadow = true; } });
  return {
    root, body, wheels, paint, shadow: sh, real: true, length: L,
    setHead(on) { M_.headlight.emissiveIntensity = on ? 3.4 : 0.55; },
    setLights(brake) { M_.tail.emissiveIntensity = brake ? 3.4 : 0.6; M_.tailhouse.emissiveIntensity = brake ? 0.8 : 0.25; },
    setColor(col, st) { paint.color.set(col); if (accentMesh && spec.accent === 'stripe') accentMesh.material = st ? stripeM : paint; },
    dispose() { root.traverse((o) => { if (o.isMesh) { o.material.dispose?.(); } }); },
  };
}
