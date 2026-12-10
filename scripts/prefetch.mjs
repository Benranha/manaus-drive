import fs from 'node:fs';
const LAT0 = -3.13464, LON0 = -60.0234, HALF = 1000, KLAT = 110574, KLON = 111320 * Math.cos(LAT0 * Math.PI / 180);
const S = LAT0 - (HALF + 120) / KLAT, N = LAT0 + (HALF + 120) / KLAT, W = LON0 - (HALF + 120) / KLON, E = LON0 + (HALF + 120) / KLON;
const API = 'https://api.openstreetmap.org/api/0.6/';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url) {
  for (let i = 0; i < 5; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'manaus-drive-build/1.0' }, signal: AbortSignal.timeout(120000) });
      if (r.ok) return await r.json();
      console.log('HTTP', r.status, url);
    } catch (e) { console.log('erro', e.message); }
    await sleep(2000 * (i + 1));
  }
  throw new Error('falhou: ' + url);
}
fs.mkdirSync('.cache', { recursive: true });
if (!fs.existsSync('.cache/osm-main.json')) {
  const els = new Map(), T = 4;
  for (let i = 0; i < T; i++) for (let j = 0; j < T; j++) {
    const w = W + (E - W) * i / T, e = W + (E - W) * (i + 1) / T, s = S + (N - S) * j / T, n = S + (N - S) * (j + 1) / T;
    const d = await get(`${API}map.json?bbox=${w.toFixed(6)},${s.toFixed(6)},${e.toFixed(6)},${n.toFixed(6)}`);
    for (const el of d.elements) els.set(el.type + el.id, el);
    console.log('OSM bloco', i * T + j + 1, '/', T * T, els.size);
  }
  const all = [...els.values()];
  fs.writeFileSync('.cache/osm-main.json', JSON.stringify({ elements: all }));
  const nodes = new Map(all.filter((x) => x.type === 'node').map((x) => [x.id, x]));
  const geom = (ids, nd) => ids.map((id) => nd.get(id)).filter(Boolean).map((x) => ({ lat: x.lat, lon: x.lon }));
  const water = [];
  for (const el of all) if (el.type === 'way' && el.tags && el.tags.natural === 'water') water.push({ type: 'way', id: el.id, tags: el.tags, geometry: geom(el.nodes, nodes) });
  const rels = new Set([9845896]);
  for (const el of all) if (el.type === 'relation' && el.tags && el.tags.natural === 'water') rels.add(el.id);
  for (const id of rels) {
    const d = await get(`${API}relation/${id}/full.json`);
    const nd = new Map(d.elements.filter((x) => x.type === 'node').map((x) => [x.id, x]));
    const wy = new Map(d.elements.filter((x) => x.type === 'way').map((x) => [x.id, x]));
    const rel = d.elements.find((x) => x.type === 'relation' && x.id === id);
    if (!rel) continue;
    water.push({ type: 'relation', id, tags: rel.tags, members: rel.members.filter((m) => m.type === 'way' && wy.has(m.ref)).map((m) => ({ type: 'way', ref: m.ref, role: m.role, geometry: geom(wy.get(m.ref).nodes, nd) })) });
    console.log('água: relação', id);
  }
  fs.writeFileSync('.cache/osm-water.json', JSON.stringify({ elements: water }));
}
console.log('prefetch ok');
