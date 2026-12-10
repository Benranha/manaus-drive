import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { inflateSync } from 'three/examples/jsm/libs/fflate.module.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Camaro 2010 (modelo 3D enviado pelo dono do jogo), reduzido e compactado com meshoptimizer.
export async function loadCamaroModel(url = 'car/camaro.bin') {
  const res = await fetch(url);
  if (!res.ok) throw new Error('modelo');
  const all = inflateSync(new Uint8Array(await res.arrayBuffer()));
  const hl = new DataView(all.buffer, all.byteOffset, 4).getUint32(0, true);
  const H = JSON.parse(new TextDecoder().decode(all.subarray(4, 4 + hl)));
  const bin = all.subarray(4 + hl);
  await MeshoptDecoder.ready;
  const S = (1 << H.Q) - 1, parts = {};
  for (const p of H.parts) {
    const vb = new Uint8Array(p.nv * 8), ib = new Uint8Array(p.ni * 4);
    MeshoptDecoder.decodeVertexBuffer(vb, p.nv, 8, bin.subarray(p.vOff, p.vOff + p.vLen));
    MeshoptDecoder.decodeIndexBuffer(ib, p.ni, 4, bin.subarray(p.iOff, p.iOff + p.iLen));
    const q = new Uint16Array(vb.buffer), pos = new Float32Array(p.nv * 3);
    for (let i = 0; i < p.nv; i++) for (let a = 0; a < 3; a++) pos[i * 3 + a] = H.min[a] + (q[i * 4 + a] / S) * H.span[a];
    let g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(ib.buffer), 1));
    (parts[p.name] ||= []).push(g);
  }
  const out = {};
  for (const [k, list] of Object.entries(parts)) {
    // junta peças de mesmo material e recalcula normais com quinas vivas
    const gs = list.map((g) => toCreasedNormals(g, k === 'tire' || k === 'rim' ? 0.75 : 0.6));
    out[k] = gs.length === 1 ? gs[0] : mergeNonIndexed(gs);
  }
  return { parts: out, zf: H.zf, zr: H.zr, R: H.R };
}

function mergeNonIndexed(gs) {
  const n = gs.reduce((a, g) => a + g.attributes.position.count, 0);
  const P = new Float32Array(n * 3), N = new Float32Array(n * 3);
  let o = 0;
  for (const g of gs) { P.set(g.attributes.position.array, o * 3); N.set(g.attributes.normal.array, o * 3); o += g.attributes.position.count; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  return g;
}
