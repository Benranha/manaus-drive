import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { inflateSync } from 'three/examples/jsm/libs/fflate.module.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Modelos 3D reais dos carros (enviados pelo dono do jogo), reduzidos e compactados.
// Cada arquivo traz uma versão detalhada (jogador) e uma leve (trânsito), separadas por material.
const cache = new Map();
export function loadCar(id) {
  if (!cache.has(id)) cache.set(id, decode(id));
  return cache.get(id);
}
async function decode(id) {
  const res = await fetch(`${import.meta.env.BASE_URL}car/${id}.bin`);
  if (!res.ok) throw new Error('modelo ' + id);
  const all = inflateSync(new Uint8Array(await res.arrayBuffer()));
  const hl = new DataView(all.buffer, all.byteOffset, 4).getUint32(0, true);
  const H = JSON.parse(new TextDecoder().decode(all.subarray(4, 4 + hl)));
  const bin = all.subarray(4 + hl);
  await MeshoptDecoder.ready;
  const S = (1 << H.Q) - 1, out = { id, wheels: H.wheels, size: H.size, hi: {}, lo: {} };
  for (const p of H.parts) {
    const vb = new Uint8Array(p.nv * 8), ib = new Uint8Array(p.ni * 4);
    MeshoptDecoder.decodeVertexBuffer(vb, p.nv, 8, bin.subarray(p.vOff, p.vOff + p.vLen));
    MeshoptDecoder.decodeIndexBuffer(ib, p.ni, 4, bin.subarray(p.iOff, p.iOff + p.iLen));
    const q = new Uint16Array(vb.buffer), pos = new Float32Array(p.nv * 3);
    for (let i = 0; i < p.nv; i++) for (let a = 0; a < 3; a++) pos[i * 3 + a] = H.min[a] + (q[i * 4 + a] / S) * H.span[a];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(ib.buffer), 1));
    out[p.lod][p.name] = toCreasedNormals(g, p.name === 'tire' || p.name === 'rim' ? 0.8 : 0.6);
  }
  return out;
}

export const WHEEL_PARTS = ['tire', 'rim', 'brake', 'caliper'];
// cores fixas das peças que não são pintura (usadas na versão leve do trânsito)
export const PART_COLORS = { black: '#111214', carbon: '#18191b', chrome: '#c9cdd2', glass: '#2a3540', headlight: '#e8eef6', tail: '#9a0f0f', tailhouse: '#3a0708',
  signal: '#e07a10', plate: '#eeeeea', rim: '#a9aeb4', tire: '#151516', brake: '#5a5c60', caliper: '#b01818', accent: '#151516' };

// junta várias geometrias não indexadas, pintando cada uma com uma cor (atributo color)
export function mergeColored(list) {
  const n = list.reduce((a, [g]) => a + g.attributes.position.count, 0);
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Float32Array(n * 3);
  let o = 0; const c = new THREE.Color();
  for (const [g, col] of list) {
    const k = g.attributes.position.count;
    P.set(g.attributes.position.array, o * 3); N.set(g.attributes.normal.array, o * 3);
    c.set(col).convertSRGBToLinear();
    for (let i = 0; i < k; i++) { C[(o + i) * 3] = c.r; C[(o + i) * 3 + 1] = c.g; C[(o + i) * 3 + 2] = c.b; }
    o += k;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3));
  g.computeBoundingSphere();
  return g;
}

// tipo de carro do trânsito a partir da versão leve (mesmo formato dos carros procedurais)
export function trafficTypeFromModel(m, opt = {}) {
  const L = m.lo, W = m.wheels;
  const bodyParts = [], det = [];
  for (const [k, g] of Object.entries(L)) {
    if (WHEEL_PARTS.includes(k)) continue;
    if (k === 'paint') bodyParts.push([g, '#ffffff']);
    else det.push([g, k === 'accent' && opt.accent ? opt.accent : PART_COLORS[k] || '#222']);
  }
  const wl = WHEEL_PARTS.filter((k) => L[k]).map((k) => [L[k], k === 'caliper' && opt.caliper ? opt.caliper : PART_COLORS[k]]);
  const wheel = mergeColored(wl);
  const R = W.LF.R;
  wheel.scale(1 / R, 1 / R, 1 / R); // roda com raio 1, a instância escala
  // luzes acesas aproximadas pelas medidas do modelo
  const hw = m.size[0] / 2 - 0.3, hz = m.size[2] / 2, hy = m.size[1] * 0.4;
  const lp = [];
  for (const sx of [1, -1]) {
    lp.push([new THREE.BoxGeometry(0.28, 0.08, 0.05).toNonIndexed().translate(sx * hw * 0.8, hy, hz - 0.02), '#f4f8ff']);
    lp.push([new THREE.BoxGeometry(0.28, 0.08, 0.05).toNonIndexed().translate(sx * hw * 0.8, hy + 0.1, -hz + 0.02), '#ff2a1c']);
  }
  const lamps = mergeColored(lp);
  return { body: mergeColored(bodyParts), detail: mergeColored(det), lamps, wheel, axles: [W.LF.z, (W.LB || W.RB).z], track: Math.abs(W.LF.x), R, Rr: (W.LB || W.RB).R,
    half: m.size[2] / 2, W: m.size[0] / 2 - 0.05, real: true };
}
