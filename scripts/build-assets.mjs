// Gera os dados do mapa (OpenStreetMap + relevo SRTM) e baixa texturas CC0.
// Roda localmente e no build da Vercel. Tudo vai para public/.
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import jpeg from 'jpeg-js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const CACHE = path.join(ROOT, '.cache');
const OUT = path.join(ROOT, 'public');
fs.mkdirSync(CACHE, { recursive: true });
fs.mkdirSync(path.join(OUT, 'map'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'tex'), { recursive: true });

// Centro de Manaus: área de 2 x 2 km
const LAT0 = -3.13464, LON0 = -60.0234, HALF = 1000;
const KLAT = 110574, KLON = 111320 * Math.cos(LAT0 * Math.PI / 180);
const S = LAT0 - (HALF + 120) / KLAT, N = LAT0 + (HALF + 120) / KLAT;
const W = LON0 - (HALF + 120) / KLON, E = LON0 + (HALF + 120) / KLON;
const BB = `${S.toFixed(5)},${W.toFixed(5)},${N.toFixed(5)},${E.toFixed(5)}`;
const px = (lon) => (lon - LON0) * KLON;
const pz = (lat) => -(lat - LAT0) * KLAT;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function fetchBuf(url, opts = {}, tries = 4) {
  let err;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { ...opts, signal: AbortSignal.timeout(180000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) { err = e; await sleep(1500 * (i + 1)); }
  }
  throw new Error(`falha ao baixar ${url}: ${err}`);
}
async function cached(name, fn) {
  const p = path.join(CACHE, name);
  if (fs.existsSync(p) && fs.statSync(p).size > 1000) return fs.readFileSync(p);
  const b = await fn();
  fs.writeFileSync(p, b);
  return b;
}

const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
async function overpass(q) {
  let last;
  for (let round = 0; round < 3; round++) {
    for (const ep of OVERPASS) {
      try {
        const b = await fetchBuf(ep, { method: 'POST', body: new URLSearchParams({ data: q }) }, 1);
        const j = JSON.parse(b.toString());
        if (j.elements && j.elements.length) return b;
        last = 'vazio';
      } catch (e) { last = e; }
    }
    await sleep(4000 * (round + 1));
  }
  throw new Error('Overpass indisponível: ' + last);
}

// ---------- 1. Dados OSM ----------
const qMain = `[out:json][timeout:180];(way["highway"](${BB});way["building"](${BB});way["leisure"](${BB});way["landuse"](${BB});way["natural"](${BB});node["natural"="tree"](${BB});way["amenity"="parking"](${BB}););out body;>;out skel qt;`;
const qWater = `[out:json][timeout:180];(relation(9845896);relation["natural"="water"](${BB});way["natural"="water"](${BB}););out geom;`;
console.log('OSM: baixando...');
const osm = JSON.parse((await cached('osm-main.json', () => overpass(qMain))).toString());
const wat = JSON.parse((await cached('osm-water.json', () => overpass(qWater))).toString());

const nodes = new Map();
for (const e of osm.elements) if (e.type === 'node') nodes.set(e.id, e);
const ways = osm.elements.filter((e) => e.type === 'way' && e.tags);

// ---------- 2. Relevo (Terrarium/SRTM) ----------
const G = 257; // vértices por lado
const CELL = (2 * HALF) / (G - 1);
const Z = 15;
const tileXY = (lat, lon) => {
  const n = 2 ** Z;
  return [((lon + 180) / 360) * n, ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n];
};
const [tx0, ty0] = tileXY(N, W), [tx1, ty1] = tileXY(S, E);
const tiles = new Map();
console.log('Relevo: baixando tiles...');
for (let x = Math.floor(tx0); x <= Math.floor(tx1); x++)
  for (let y = Math.floor(ty0); y <= Math.floor(ty1); y++) {
    const b = await cached(`dem-${Z}-${x}-${y}.png`, () =>
      fetchBuf(`https://elevation-tiles-prod.s3.amazonaws.com/terrarium/${Z}/${x}/${y}.png`));
    tiles.set(`${x},${y}`, PNG.sync.read(b));
  }
function demAt(lat, lon) {
  const [fx, fy] = tileXY(lat, lon);
  const tx = Math.floor(fx), ty = Math.floor(fy);
  const t = tiles.get(`${tx},${ty}`);
  const ix = Math.min(255, Math.floor((fx - tx) * 256)), iy = Math.min(255, Math.floor((fy - ty) * 256));
  const i = (iy * 256 + ix) * 4;
  return t.data[i] * 256 + t.data[i + 1] + t.data[i + 2] / 256 - 32768;
}
let H = new Float32Array(G * G);
for (let j = 0; j < G; j++)
  for (let i = 0; i < G; i++) {
    const x = -HALF + i * CELL, z = -HALF + j * CELL;
    let v = demAt(LAT0 - z / KLAT, LON0 + x / KLON);
    if (!(v > -5 && v < 120)) v = NaN;
    H[j * G + i] = v;
  }
// preenche buracos e mediana 5x5 (remove picos de prédios no SRTM)
const med = new Float32Array(G * G);
for (let j = 0; j < G; j++)
  for (let i = 0; i < G; i++) {
    const a = [];
    for (let dj = -2; dj <= 2; dj++)
      for (let di = -2; di <= 2; di++) {
        const ii = Math.min(G - 1, Math.max(0, i + di)), jj = Math.min(G - 1, Math.max(0, j + dj));
        const v = H[jj * G + ii];
        if (!Number.isNaN(v)) a.push(v);
      }
    a.sort((p, q) => p - q);
    med[j * G + i] = a.length ? a[a.length >> 1] : 25;
  }
function blur(src, sigma) {
  const r = Math.ceil(sigma * 2.5), k = [];
  let s = 0;
  for (let d = -r; d <= r; d++) { const w = Math.exp(-(d * d) / (2 * sigma * sigma)); k.push(w); s += w; }
  for (let d = 0; d < k.length; d++) k[d] /= s;
  const tmp = new Float32Array(G * G), out = new Float32Array(G * G);
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    let v = 0;
    for (let d = -r; d <= r; d++) v += src[j * G + Math.min(G - 1, Math.max(0, i + d))] * k[d + r];
    tmp[j * G + i] = v;
  }
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    let v = 0;
    for (let d = -r; d <= r; d++) v += tmp[Math.min(G - 1, Math.max(0, j + d)) * G + i] * k[d + r];
    out[j * G + i] = v;
  }
  return out;
}
H = blur(med, 3.2);

// ---------- 3. Máscara de água (par/ímpar por linha) ----------
const water = new Uint8Array(G * G);
function rasterRings(rings) {
  const segs = [];
  for (const r of rings) for (let k = 0; k + 1 < r.length; k++) segs.push([r[k][0], r[k][1], r[k + 1][0], r[k + 1][1]]);
  for (let j = 0; j < G; j++) {
    const z = -HALF + j * CELL, xs = [];
    for (const [x1, z1, x2, z2] of segs) {
      if ((z1 <= z) !== (z2 <= z)) xs.push(x1 + ((z - z1) / (z2 - z1)) * (x2 - x1));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil((xs[k] + HALF) / CELL)), i1 = Math.min(G - 1, Math.floor((xs[k + 1] + HALF) / CELL));
      for (let i = i0; i <= i1; i++) water[j * G + i] = 1;
    }
  }
}
for (const e of wat.elements) {
  const rings = [];
  const geoms = e.type === 'way' ? [e.geometry] : (e.members || []).filter((m) => m.type === 'way').map((m) => m.geometry);
  for (const g of geoms) if (g && g.length > 1) rings.push(g.filter(Boolean).map((p) => [px(p.lon), pz(p.lat)]));
  if (e.type === 'way') { const r = rings[0]; if (r && (r[0][0] !== r.at(-1)[0] || r[0][1] !== r.at(-1)[1])) continue; }
  rasterRings(rings);
}
// distância (em células) até a água / até a terra
function bfs(target) {
  const d = new Float32Array(G * G).fill(1e9), q = [];
  for (let k = 0; k < G * G; k++) if (water[k] === target) { d[k] = 0; q.push(k); }
  for (let h = 0; h < q.length; h++) {
    const k = q[h], i = k % G, j = (k / G) | 0;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ii = i + di, jj = j + dj;
      if (ii < 0 || jj < 0 || ii >= G || jj >= G) continue;
      const kk = jj * G + ii;
      if (d[kk] > d[k] + 1) { d[kk] = d[k] + 1; q.push(kk); }
    }
  }
  return d;
}
const dWater = bfs(1), dLand = bfs(0);
const shore = [];
for (let k = 0; k < G * G; k++) if (!water[k] && dWater[k] <= 3) shore.push(H[k]);
shore.sort((a, b) => a - b);
const WATER_LEVEL = shore.length ? shore[Math.floor(shore.length * 0.1)] - 1.2 : 0;
for (let k = 0; k < G * G; k++) {
  if (water[k]) H[k] = WATER_LEVEL - 1.5 - Math.min(dLand[k], 6) * 1.2;
  else {
    const t = Math.min(1, (dWater[k] - 0.5) / 3);
    const land = Math.max(H[k], WATER_LEVEL + 1.6);
    H[k] = WATER_LEVEL - 0.6 + (land - WATER_LEVEL + 0.6) * (t * t * (3 - 2 * t));
  }
}
const hb = Buffer.alloc(G * G * 4);
for (let k = 0; k < G * G; k++) hb.writeFloatLE(H[k] - WATER_LEVEL, k * 4);
fs.writeFileSync(path.join(OUT, 'map', 'height.bin'), hb);
const sampleH = (x, z) => {
  const fx = Math.min(G - 1.001, Math.max(0, (x + HALF) / CELL)), fz = Math.min(G - 1.001, Math.max(0, (z + HALF) / CELL));
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  const a = H[j * G + i], b = H[j * G + i + 1], c = H[(j + 1) * G + i], d = H[(j + 1) * G + i + 1];
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v - WATER_LEVEL;
};
const isWater = (x, z) => {
  const i = Math.round((x + HALF) / CELL), j = Math.round((z + HALF) / CELL);
  if (i < 0 || j < 0 || i >= G || j >= G) return false;
  return water[j * G + i] === 1;
};

// ---------- 4. Ruas (grafo) ----------
const DRIVE = { trunk: 14, trunk_link: 8, primary: 13, primary_link: 8, secondary: 11, secondary_link: 7, tertiary: 9, tertiary_link: 7,
  unclassified: 7, residential: 7, living_street: 6, service: 4.5, pedestrian: 7 };
const TYPES = Object.keys(DRIVE);
const rnd = (seed) => { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };
const q1 = (v) => Math.round(v * 10) / 10;
const inside = (x, z, m = 0) => Math.abs(x) < HALF - m && Math.abs(z) < HALF - m;

const roadWays = ways.filter((w) => DRIVE[w.tags.highway] && w.tags.area !== 'yes' && w.nodes.some((n) => { const p = nodes.get(n); return p && inside(px(p.lon), pz(p.lat), -60); }));
const useCount = new Map();
for (const w of roadWays) w.nodes.forEach((n, k) => useCount.set(n, (useCount.get(n) || 0) + (k === 0 || k === w.nodes.length - 1 ? 2 : 1)));
const nodeIdx = new Map(), gNodes = [];
const gIdx = (id) => {
  if (!nodeIdx.has(id)) { const p = nodes.get(id); nodeIdx.set(id, gNodes.length); gNodes.push([q1(px(p.lon)), q1(pz(p.lat))]); }
  return nodeIdx.get(id);
};
const edges = [];
for (const w of roadWays) {
  const t = w.tags;
  let width = DRIVE[t.highway];
  const lanes = parseInt(t.lanes);
  if (lanes > 0 && t.highway !== 'service') width = Math.max(width, lanes * 3.3 + 1);
  const ow = t.oneway === 'yes' || t.oneway === '1' || t.junction === 'roundabout' ? 1 : t.oneway === '-1' ? -1 : 0;
  let cur = [];
  for (let k = 0; k < w.nodes.length; k++) {
    const id = w.nodes[k];
    if (!nodes.has(id)) continue;
    cur.push(id);
    if (cur.length > 1 && (useCount.get(id) > 1 || k === w.nodes.length - 1)) {
      let ids = ow === -1 ? [...cur].reverse() : cur;
      const pts = ids.map((n) => { const p = nodes.get(n); return [q1(px(p.lon)), q1(pz(p.lat))]; });
      edges.push({ a: gIdx(ids[0]), b: gIdx(ids.at(-1)), t: TYPES.indexOf(t.highway), w: width, o: ow ? 1 : 0,
        n: t.name || '', p: pts.flat() });
      cur = [id];
    }
  }
}
const nodeDeg = new Array(gNodes.length).fill(0);
for (const e of edges) { nodeDeg[e.a]++; nodeDeg[e.b]++; }

// índice espacial dos segmentos de rua (para árvores)
const segGrid = new Map();
const GS = 20;
const segKey = (i, j) => i * 10000 + j;
for (const e of edges) for (let k = 0; k + 3 < e.p.length; k += 2) {
  const s = [e.p[k], e.p[k + 1], e.p[k + 2], e.p[k + 3], e.w / 2];
  const i0 = Math.floor((Math.min(s[0], s[2]) - 10) / GS), i1 = Math.floor((Math.max(s[0], s[2]) + 10) / GS);
  const j0 = Math.floor((Math.min(s[1], s[3]) - 10) / GS), j1 = Math.floor((Math.max(s[1], s[3]) + 10) / GS);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k2 = segKey(i, j); if (!segGrid.has(k2)) segGrid.set(k2, []); segGrid.get(k2).push(s); }
}
function roadClear(x, z, extra) {
  const list = segGrid.get(segKey(Math.floor(x / GS), Math.floor(z / GS))) || [];
  for (const [x1, z1, x2, z2, hw] of list) {
    const dx = x2 - x1, dz = z2 - z1, L = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / L));
    const ex = x1 + t * dx - x, ez = z1 + t * dz - z;
    if (ex * ex + ez * ez < (hw + extra) ** 2) return false;
  }
  return true;
}

// ---------- 5. Prédios ----------
const polyArea = (p) => { let a = 0; for (let k = 0; k < p.length; k++) { const [x1, z1] = p[k], [x2, z2] = p[(k + 1) % p.length]; a += x1 * z2 - x2 * z1; } return a / 2; };
function cleanRing(ids) {
  let p = ids.map((n) => nodes.get(n)).filter(Boolean).map((n) => [px(n.lon), pz(n.lat)]);
  if (p.length > 1 && p[0][0] === p.at(-1)[0] && p[0][1] === p.at(-1)[1]) p.pop();
  // remove pontos repetidos e colineares
  let changed = true;
  while (changed && p.length > 3) {
    changed = false;
    for (let k = 0; k < p.length; k++) {
      const a = p[(k - 1 + p.length) % p.length], b = p[k], c = p[(k + 1) % p.length];
      const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      const lab = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (lab < 0.4 || Math.abs(cross) < 0.15) { p.splice(k, 1); changed = true; break; }
    }
  }
  if (p.length < 3) return null;
  if (polyArea(p) < 0) p.reverse(); // sentido fixo
  return p;
}
const pointInPoly = (x, z, p) => {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++)
    if ((p[i][1] > z) !== (p[j][1] > z) && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
};
const buildings = [];
const bGrid = new Map();
for (const w of ways) {
  const t = w.tags;
  if (!t.building) continue;
  const p = cleanRing(w.nodes);
  if (!p) continue;
  const area = Math.abs(polyArea(p));
  if (area < 10) continue;
  const cx = p.reduce((s, v) => s + v[0], 0) / p.length, cz = p.reduce((s, v) => s + v[1], 0) / p.length;
  if (!inside(cx, cz, 15)) continue;
  if (isWater(cx, cz)) continue;
  const r = rnd(w.id);
  let h = parseFloat(t.height);
  const lv = parseFloat(t['building:levels']);
  if (!(h > 0)) {
    let levels = lv > 0 ? lv : 0;
    if (!levels) {
      if (area < 90) levels = 1 + (r() < 0.35 ? 1 : 0);
      else if (area < 350) levels = 1 + Math.floor(r() * 3);
      else if (area < 1500) levels = 2 + Math.floor(r() * 3);
      else if (area < 3500) levels = 2 + Math.floor(r() * 4);
      else levels = 1 + Math.floor(r() * 2); // galpões, mercados, terminais
      if (area > 250 && area < 3500 && r() < 0.06) levels = 7 + Math.floor(r() * 10);
    }
    h = levels * 3.3 + 0.6;
  }
  const name = t.name || '';
  let lm = 0;
  if (/^Teatro Amazonas/.test(name)) lm = 1;
  else if (/^Catedral Metropolitana/.test(name)) lm = 2;
  else if (/^Palácio da Justiça/.test(name)) lm = 3;
  if (t.building === 'roof') h = Math.min(h, 5);
  const rect = (() => { // é quase retangular? (telhado de telha)
    if (p.length !== 4) return 0;
    for (let k = 0; k < 4; k++) {
      const a = p[k], b = p[(k + 1) % 4], c = p[(k + 2) % 4];
      const v1 = [b[0] - a[0], b[1] - a[1]], v2 = [c[0] - b[0], c[1] - b[1]];
      const cos = (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2));
      if (Math.abs(cos) > 0.17) return 0;
    }
    return 1;
  })();
  const pitched = rect && h < 12 && area < 600 && !lm && r() < 0.75 ? 1 : 0;
  const b = { p: p.map(([x, z]) => [q1(x), q1(z)]).flat(), h: Math.round(h * 10) / 10, s: Math.floor(r() * 1000), r: pitched,
    c: t['building:colour'] || '', l: lm, n: lm ? name : '' };
  buildings.push(b);
  const gi = Math.floor(cx / 40), gj = Math.floor(cz / 40);
  for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
    const k = segKey(gi + di, gj + dj); if (!bGrid.has(k)) bGrid.set(k, []); bGrid.get(k).push(p);
  }
}
const inBuilding = (x, z) => (bGrid.get(segKey(Math.floor(x / 40), Math.floor(z / 40))) || []).some((p) => pointInPoly(x, z, p));

// ---------- 6. Áreas verdes, praças ----------
const areas = [];
const GREEN = { park: 1, garden: 1, pitch: 2, grass: 1, scrub: 1, village_green: 1, parking: 3 };
for (const w of ways) {
  const t = w.tags;
  const kind = GREEN[t.leisure] || GREEN[t.landuse] || GREEN[t.natural] || (t.amenity === 'parking' ? 3 : 0);
  if (!kind || w.nodes[0] !== w.nodes.at(-1)) continue;
  const p = cleanRing(w.nodes);
  if (!p) continue;
  const cx = p.reduce((s, v) => s + v[0], 0) / p.length, cz = p.reduce((s, v) => s + v[1], 0) / p.length;
  if (!inside(cx, cz, 0)) continue;
  areas.push({ k: kind, p: p.map(([x, z]) => [q1(x), q1(z)]).flat() });
}

// ---------- 7. Árvores ----------
const trees = [];
const treeOk = (x, z) => inside(x, z, 5) && !isWater(x, z) && roadClear(x, z, 2.2) && !inBuilding(x, z);
for (const e of osm.elements) if (e.type === 'node' && e.tags && e.tags.natural === 'tree') {
  const x = px(e.lon), z = pz(e.lat); if (treeOk(x, z)) trees.push(q1(x), q1(z));
}
for (const w of ways) if (w.tags.natural === 'tree_row') {
  const pts = w.nodes.map((n) => nodes.get(n)).filter(Boolean).map((n) => [px(n.lon), pz(n.lat)]);
  for (let k = 0; k + 1 < pts.length; k++) {
    const L = Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]);
    for (let d = 0; d < L; d += 9) { const x = pts[k][0] + (pts[k + 1][0] - pts[k][0]) * d / L, z = pts[k][1] + (pts[k + 1][1] - pts[k][1]) * d / L; if (treeOk(x, z)) trees.push(q1(x), q1(z)); }
  }
}
const rt = rnd(777);
for (const a of areas) if (a.k === 1) {
  const p = []; for (let k = 0; k < a.p.length; k += 2) p.push([a.p[k], a.p[k + 1]]);
  const xs = p.map((v) => v[0]), zs = p.map((v) => v[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  for (let x = x0; x < x1; x += 11) for (let z = z0; z < z1; z += 11) {
    const xx = x + (rt() - 0.5) * 8, zz = z + (rt() - 0.5) * 8;
    if (rt() < 0.7 && pointInPoly(xx, zz, p) && treeOk(xx, zz)) trees.push(q1(xx), q1(zz));
  }
}
// árvores de calçada nas avenidas
for (const e of edges) {
  if (![TYPES.indexOf('secondary'), TYPES.indexOf('tertiary'), TYPES.indexOf('trunk'), TYPES.indexOf('residential')].includes(e.t)) continue;
  for (let k = 0; k + 3 < e.p.length; k += 2) {
    const x1 = e.p[k], z1 = e.p[k + 1], x2 = e.p[k + 2], z2 = e.p[k + 3];
    const L = Math.hypot(x2 - x1, z2 - z1); if (L < 1) continue;
    const nx = -(z2 - z1) / L, nz = (x2 - x1) / L;
    for (let d = 6; d < L - 6; d += 16) for (const side of [-1, 1]) {
      if (rt() > (e.t === TYPES.indexOf('residential') ? 0.18 : 0.5)) continue;
      const off = e.w / 2 + 2.3;
      const x = x1 + (x2 - x1) * d / L + nx * off * side, z = z1 + (z2 - z1) * d / L + nz * off * side;
      if (treeOk(x, z)) trees.push(q1(x), q1(z));
    }
  }
}

// ---------- 8. Pontos de partida e checkpoints (marcos reais) ----------
const lmPos = {};
for (const b of buildings) if (b.l) {
  let x = 0, z = 0; for (let k = 0; k < b.p.length; k += 2) { x += b.p[k]; z += b.p[k + 1]; }
  lmPos[b.l] = [x / (b.p.length / 2), z / (b.p.length / 2)];
}

const pois = {};
for (const w of ways) {
  const t = w.tags;
  if (!t.name || !(t.leisure || t.building)) continue;
  const p = w.nodes.map((n) => nodes.get(n)).filter(Boolean);
  if (!p.length) continue;
  const x = p.reduce((s, n) => s + px(n.lon), 0) / p.length, z = p.reduce((s, n) => s + pz(n.lat), 0) / p.length;
  if (inside(x, z, 30) && !pois[t.name]) pois[t.name] = [Math.round(x), Math.round(z)];
}
const meta = { lat0: LAT0, lon0: LON0, half: HALF, grid: G, waterLevel: 0, srcWaterLevel: WATER_LEVEL, landmarks: lmPos, pois,
  roadTypes: TYPES, attribution: '© OpenStreetMap contributors (ODbL); relevo: Mapzen Terrarium / SRTM; texturas e céu: Poly Haven (CC0)' };
const map = { meta, nodes: gNodes.flat(), deg: nodeDeg, edges, buildings, areas, trees };
fs.writeFileSync(path.join(OUT, 'map', 'map.json'), JSON.stringify(map));
console.log(`Mapa: ${edges.length} trechos de rua, ${buildings.length} prédios, ${areas.length} áreas, ${trees.length / 2} árvores, nível da água ${WATER_LEVEL.toFixed(1)} m`);

// ---------- 9. Texturas CC0 (Poly Haven) ----------
const PH = 'https://dl.polyhaven.org/file/ph-assets';
const TEX = { asphalt: 'asphalt_02', sidewalk: 'concrete_floor_02', grass: 'leafy_grass', ground: 'dirty_concrete', cobble: 'cobblestone_floor_08', roof: 'clay_roof_tiles_02', plaster: 'plastered_wall' };
function shrink(buf, size, quality) {
  const img = jpeg.decode(buf, { useTArray: true, maxMemoryUsageInMB: 1024 });
  const f = img.width / size, out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const acc = [0, 0, 0];
    for (let dy = 0; dy < f; dy++) for (let dx = 0; dx < f; dx++) {
      const i = ((y * f + dy) * img.width + (x * f + dx)) * 4;
      acc[0] += img.data[i]; acc[1] += img.data[i + 1]; acc[2] += img.data[i + 2];
    }
    const o = (y * size + x) * 4, n = f * f;
    out[o] = acc[0] / n; out[o + 1] = acc[1] / n; out[o + 2] = acc[2] / n; out[o + 3] = 255;
  }
  return jpeg.encode({ data: out, width: size, height: size }, quality).data;
}
for (const [key, id] of Object.entries(TEX)) {
  for (const [suf, out] of [['diff', 'd'], ['nor_gl', 'n'], ['rough', 'r']]) {
    if (key === 'plaster' && suf !== 'diff') continue;
    if (suf === 'rough' && key !== 'asphalt' && key !== 'cobble') continue;
    const dst = path.join(OUT, 'tex', `${key}_${out}.jpg`);
    if (fs.existsSync(dst)) continue;
    const b = await cached(`${id}_${suf}_1k.jpg`, () => fetchBuf(`${PH}/Textures/jpg/1k/${id}/${id}_${suf}_1k.jpg`));
    fs.writeFileSync(dst, suf === 'diff' ? shrink(b, 1024 / (key === 'plaster' ? 2 : 1), 80) : shrink(b, 512, 84));
  }
}
// água: normal map do three.js (MIT)
if (!fs.existsSync(path.join(OUT, 'tex', 'waternormals.jpg'))) {
  const b = await cached('waternormals.jpg', () => fetchBuf('https://raw.githubusercontent.com/mrdoob/three.js/r170/examples/textures/waternormals.jpg'));
  fs.writeFileSync(path.join(OUT, 'tex', 'waternormals.jpg'), b);
}

// ---------- 10. Céu: HDR para reflexos + JPG nítido para o fundo ----------
const SKY = 'kloofendal_48d_partly_cloudy_puresky';
const envDst = path.join(OUT, 'tex', 'sky_1k.hdr');
if (!fs.existsSync(envDst)) fs.writeFileSync(envDst, await cached(`${SKY}_1k.hdr`, () => fetchBuf(`${PH}/HDRIs/hdr/1k/${SKY}_1k.hdr`)));
const bgDst = path.join(OUT, 'tex', 'sky_bg.jpg');
const sunPath = path.join(OUT, 'map', 'sun.json');
if (!fs.existsSync(bgDst) || !fs.existsSync(sunPath)) {
  const hdr = await cached(`${SKY}_2k.hdr`, () => fetchBuf(`${PH}/HDRIs/hdr/2k/${SKY}_2k.hdr`));
  const { w, h, data } = decodeRGBE(hdr);
  // tom ACES-ish, metade de cima apenas (o horizonte fica atrás da neblina)
  const oh = h / 2, out = Buffer.alloc(w * oh * 4);
  let best = 0, bx = 0, by = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 3, L = data[i] + data[i + 1] + data[i + 2];
    if (L > best) { best = L; bx = x; by = y; }
  }
  const exp = 0.55;
  for (let y = 0; y < oh; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 3, o = (y * w + x) * 4;
    for (let c = 0; c < 3; c++) {
      let v = data[i + c] * exp;
      v = (v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14);
      out[o + c] = Math.max(0, Math.min(255, Math.round(Math.pow(Math.min(1, v), 1 / 2.2) * 255)));
    }
    out[o + 3] = 255;
  }
  fs.writeFileSync(bgDst, jpeg.encode({ data: out, width: w, height: oh }, 86).data);
  const phi = (bx / w) * Math.PI * 2, theta = (by / h) * Math.PI;
  fs.writeFileSync(sunPath, JSON.stringify({ u: bx / w, v: by / h, phi, theta }));
}
console.log('Pronto.');

function decodeRGBE(buf) {
  let pos = 0;
  const line = () => { let s = ''; while (buf[pos] !== 0x0a) s += String.fromCharCode(buf[pos++]); pos++; return s; };
  let l; while ((l = line()) !== '') { /* cabeçalho */ }
  const [, h, , w] = line().split(' ').map((v, i) => (i % 2 ? +v : v));
  const data = new Float32Array(w * h * 3), scan = new Uint8Array(w * 4);
  for (let y = 0; y < h; y++) {
    pos += 4;
    for (let c = 0; c < 4; c++) {
      let x = 0;
      while (x < w) {
        let n = buf[pos++];
        if (n > 128) { n -= 128; const v = buf[pos++]; for (let k = 0; k < n; k++) scan[(x++) * 4 + c] = v; }
        else for (let k = 0; k < n; k++) scan[(x++) * 4 + c] = buf[pos++];
      }
    }
    for (let x = 0; x < w; x++) {
      const e = scan[x * 4 + 3], f = e ? Math.pow(2, e - 136) : 0, i = (y * w + x) * 3;
      data[i] = scan[x * 4] * f; data[i + 1] = scan[x * 4 + 1] * f; data[i + 2] = scan[x * 4 + 2] * f;
    }
  }
  return { w, h, data };
}
