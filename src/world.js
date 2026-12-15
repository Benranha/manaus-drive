import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildBuildings } from './buildings.js';
import { makeRoadClearance, clearFootprint } from './clearance.js';

// Constrói o Centro de Manaus a partir de public/map (OSM + SRTM).
export async function buildWorld(scene, renderer, onProgress, quality) {
  const [map, hbuf] = await Promise.all([
    fetch('map/map.json').then((r) => r.json()),
    fetch('map/height.bin').then((r) => r.arrayBuffer()),
  ]);
  onProgress(0.3);
  // tira prédios de cima das ruas (contornos do OSM que invadem a pista); pontos de referência (b.l) só podem ser movidos
  {
    const roadAt = makeRoadClearance(map, 0.3), kept = [];
    for (const b of map.buildings) {
      const pts = []; for (let k = 0; k < b.p.length; k += 2) pts.push([b.p[k], b.p[k + 1]]);
      const r = clearFootprint(pts, roadAt);
      if (r.status === 'removed') { if (b.l) kept.push(b); continue; }
      if (r.status === 'moved') b.p = r.pts.flat();
      kept.push(b);
    }
    map.buildings = kept;
  }
  const { half: HALF, grid: G } = map.meta;
  const H = new Float32Array(hbuf);
  const CELL = (2 * HALF) / (G - 1);

  const heightAt = (x, z) => {
    const fx = Math.min(G - 1.0001, Math.max(0, (x + HALF) / CELL));
    const fz = Math.min(G - 1.0001, Math.max(0, (z + HALF) / CELL));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const a = H[j * G + i], b = H[j * G + i + 1], c = H[(j + 1) * G + i], d = H[(j + 1) * G + i + 1];
    // mesma divisão em triângulos da malha do terreno (PlaneGeometry)
    if (u + v < 1) return a + (b - a) * u + (c - a) * v;
    return d + (c - d) * (1 - u) + (b - d) * (1 - v);
  };
  const isWater = (x, z) => heightAt(x, z) < 0.25;

  const loader = new THREE.TextureLoader();
  const aniso = Math.min(renderer.capabilities.getMaxAnisotropy(), quality.mobile ? 4 : 8);
  const tex = (name, srgb = false) => {
    const t = loader.load(`tex/${name}.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = aniso;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };

  // ---------------- materiais ----------------
  const matAsphalt = new THREE.MeshStandardMaterial({ map: tex('asphalt_d', true), normalMap: tex('asphalt_n'), roughnessMap: tex('asphalt_r'),
    color: 0x8a8a8a, roughness: 1, normalScale: new THREE.Vector2(0.6, 0.6), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const matSidewalk = new THREE.MeshStandardMaterial({ map: tex('sidewalk_d', true), normalMap: tex('sidewalk_n'), color: 0xd8d2c8, roughness: 0.9,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const matCobble = new THREE.MeshStandardMaterial({ map: tex('cobble_d', true), normalMap: tex('cobble_n'), roughnessMap: tex('cobble_r'), color: 0xc9bfb0,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const matMarkW = new THREE.MeshStandardMaterial({ color: 0xeeeeea, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const matMarkY = new THREE.MeshStandardMaterial({ color: 0xf0b81c, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const matGrass = new THREE.MeshStandardMaterial({ map: tex('grass_d', true), normalMap: tex('grass_n'), color: 0xb5c49a, roughness: 1,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const matPark = new THREE.MeshStandardMaterial({ map: tex('sidewalk_d', true), color: 0xa9a49a, roughness: 0.95,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });

  // ---------------- terreno ----------------
  {
    const geo = new THREE.PlaneGeometry(2 * HALF, 2 * HALF, G - 1, G - 1);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position, col = new Float32Array(pos.count * 3), uv = geo.attributes.uv;
    const c = new THREE.Color();
    for (let k = 0; k < pos.count; k++) {
      const x = pos.getX(k), z = pos.getZ(k);
      const h = H[k];
      pos.setY(k, h);
      uv.setXY(k, x / 9, z / 9);
      // margem do rio: lama escura, depois terra/grama, cidade acima
      if (h < 1.5) c.setRGB(0.36, 0.3, 0.24);
      else if (h < 4) c.setRGB(0.5, 0.52, 0.36);
      else c.setRGB(0.82, 0.8, 0.76);
      col.set([c.r, c.g, c.b], k * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const m = new THREE.MeshStandardMaterial({ map: tex('ground_d', true), normalMap: tex('ground_n'), vertexColors: true, roughness: 1 });
    const grassT = tex('grass_d', true);
    m.onBeforeCompile = (sh) => {
      sh.uniforms.grassMap = { value: grassT };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        uniform sampler2D grassMap; varying vec3 vWP;
        float hsh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(hsh(i), hsh(i+vec2(1,0)), f.x), mix(hsh(i+vec2(0,1)), hsh(i+vec2(1,1)), f.x), f.y); }`)
        .replace('#include <map_fragment>', `
          vec4 g1 = texture2D(map, vMapUv);
          vec4 g2 = texture2D(grassMap, vWP.xz / 5.0);
          float n = vn(vWP.xz / 38.0) * 0.65 + vn(vWP.xz / 9.0) * 0.35;
          float gm = smoothstep(0.36, 0.52, n);
          diffuseColor.rgb *= mix(g1.rgb * vec3(0.82, 0.8, 0.78), g2.rgb * vec3(0.85, 1.0, 0.75), gm);`);
    };
    const mesh = new THREE.Mesh(geo, m);
    mesh.receiveShadow = true;
    scene.add(mesh);

    // entorno: o terreno continua além da borda e some na neblina, com a cidade ao longe
    const AP = 7000, SEG = 70; // células de 200 m; a borda ±1000 cai num vértice
    const ag = new THREE.PlaneGeometry(AP * 2, AP * 2, SEG, SEG); ag.rotateX(-Math.PI / 2);
    const ap = ag.attributes.position;
    for (let k = 0; k < ap.count; k++) {
      const x = ap.getX(k), z = ap.getZ(k);
      const cx = Math.max(-HALF, Math.min(HALF, x)), cz = Math.max(-HALF, Math.min(HALF, z));
      const inside = Math.abs(x) < HALF - 1 && Math.abs(z) < HALF - 1;
      const edge = heightAt(cx, cz);
      const far = Math.min(1, Math.hypot(x - cx, z - cz) / 2500);
      ap.setY(k, inside ? -30 : edge < 0.3 ? -6 : edge * (1 - far) + 18 * far - 0.4);
    }
    ag.computeVertexNormals();
    const am = new THREE.Mesh(ag, new THREE.MeshStandardMaterial({ color: 0x8b8a80, roughness: 1 }));
    am.receiveShadow = true;
    scene.add(am);
    // prédios distantes (só silhueta)
    const boxG = new THREE.BoxGeometry(1, 1, 1); boxG.translate(0, 0.5, 0);
    const far = new THREE.InstancedMesh(boxG, new THREE.MeshStandardMaterial({ color: 0xd8d2c6, roughness: 0.95 }), 2200);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), fc = new THREE.Color();
    let n = 0, seed = 1;
    const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let tries = 0; tries < 20000 && n < 2200; tries++) {
      const ang = r() * Math.PI * 2, dist = HALF + 60 + r() * 1700;
      const x = Math.cos(ang) * dist * 1.1, z = Math.sin(ang) * dist * 1.1;
      if (Math.abs(x) < HALF + 40 && Math.abs(z) < HALF + 40) continue;
      const cx = Math.max(-HALF, Math.min(HALF, x)), cz = Math.max(-HALF, Math.min(HALF, z));
      const edge = heightAt(cx, cz);
      if (edge < 1) continue;
      const fl = Math.min(1, Math.hypot(x - cx, z - cz) / 2500);
      const y = edge * (1 - fl) + 18 * fl - 1;
      const tall = r() < 0.08;
      sc.set(10 + r() * 22, (tall ? 25 + r() * 60 : 4 + r() * 9), 10 + r() * 22);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 3);
      ps.set(x, y, z);
      far.setMatrixAt(n, m4.compose(ps, q, sc));
      far.setColorAt(n, fc.setHSL(0.08 + r() * 0.1, 0.15 + r() * 0.2, 0.72 + r() * 0.15));
      n++;
    }
    far.count = n;
    scene.add(far);
  }
  onProgress(0.4);

  // ---------------- ruas ----------------
  const T = map.meta.roadTypes;
  const tIdx = (n) => T.indexOf(n);
  const MAJOR = new Set(['trunk', 'primary', 'secondary', 'tertiary'].map(tIdx));
  const NOWALK = new Set(['service', 'pedestrian', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link'].map(tIdx));
  const PED = tIdx('pedestrian');

  const B = () => ({ p: [], n: [], uv: [], i: [] });
  const bAsph = B(), bSide = B(), bCob = B(), bMW = B(), bMY = B();
  const lift = { road: 0.1, side: 0.06, mark: 0.13 };

  function pushQuadStrip(buf, left, right, uvL, uvR) {
    const base = buf.p.length / 3;
    for (let k = 0; k < left.length; k++) {
      buf.p.push(...left[k], ...right[k]);
      buf.n.push(0, 1, 0, 0, 1, 0);
      buf.uv.push(...uvL[k], ...uvR[k]);
    }
    for (let k = 0; k + 1 < left.length; k++) {
      const a = base + k * 2;
      buf.i.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  function resample(p, step) {
    const out = [];
    for (let k = 0; k + 3 < p.length; k += 2) {
      const x1 = p[k], z1 = p[k + 1], x2 = p[k + 2], z2 = p[k + 3];
      const L = Math.hypot(x2 - x1, z2 - z1), n = Math.max(1, Math.ceil(L / step));
      for (let s = 0; s < n; s++) out.push([x1 + ((x2 - x1) * s) / n, z1 + ((z2 - z1) * s) / n]);
    }
    out.push([p.at(-2), p.at(-1)]);
    return out;
  }
  // tira lateral: de offset o1 a o2 (metros, + = esquerda), entre as distâncias d0 e d1
  function strip(pts, o1, o2, yLift, buf, uvScale, d0 = 0, d1 = Infinity, uvMode = 0) {
    const L = [], R = [], UL = [], UR = [];
    let dist = 0;
    for (let k = 0; k < pts.length; k++) {
      if (k > 0) dist += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
      if (dist < d0 - 1e-6 || dist > d1 + 1e-6) continue;
      const a = pts[Math.max(0, k - 1)], b = pts[Math.min(pts.length - 1, k + 1)];
      let tx = b[0] - a[0], tz = b[1] - a[1];
      const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
      const nx = -tz, nz = tx;
      const x = pts[k][0], z = pts[k][1];
      const lx = x + nx * o1, lz = z + nz * o1, rx = x + nx * o2, rz = z + nz * o2;
      L.push([lx, heightAt(lx, lz) + yLift, lz]);
      R.push([rx, heightAt(rx, rz) + yLift, rz]);
      if (uvMode) { UL.push([lx / uvScale, lz / uvScale]); UR.push([rx / uvScale, rz / uvScale]); }
      else { UL.push([o1 / uvScale, dist / uvScale]); UR.push([o2 / uvScale, dist / uvScale]); }
    }
    if (L.length > 1) pushQuadStrip(buf, L, R, UL, UR);
  }
  function disc(x, z, r, yLift, buf, uvScale) {
    const base = buf.p.length / 3, n = 20;
    buf.p.push(x, heightAt(x, z) + yLift, z); buf.n.push(0, 1, 0); buf.uv.push(x / uvScale, z / uvScale);
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      buf.p.push(px, heightAt(px, pz) + yLift, pz); buf.n.push(0, 1, 0); buf.uv.push(px / uvScale, pz / uvScale);
      if (k > 0) buf.i.push(base, base + k + 1, base + k);
    }
  }

  const nodeMaxW = new Float32Array(map.nodes.length / 2);
  const nodeType = new Int8Array(map.nodes.length / 2).fill(-1);
  const edgePts = [];
  for (const e of map.edges) {
    nodeMaxW[e.a] = Math.max(nodeMaxW[e.a], e.w);
    nodeMaxW[e.b] = Math.max(nodeMaxW[e.b], e.w);
    if (e.t === PED) { nodeType[e.a] = nodeType[e.a] === -1 ? PED : nodeType[e.a]; nodeType[e.b] = nodeType[e.b] === -1 ? PED : nodeType[e.b]; }
    else { nodeType[e.a] = 0; nodeType[e.b] = 0; }
  }
  for (const e of map.edges) {
    const pts = resample(e.p, 3);
    edgePts.push(pts);
    const hw = e.w / 2;
    if (e.t === PED) { strip(pts, hw, -hw, lift.road - 0.01, bCob, 4, 0, Infinity, 1); continue; }
    strip(pts, hw, -hw, lift.road, bAsph, 7);
    if (!NOWALK.has(e.t)) {
      const sw = e.t === tIdx('residential') ? 2.4 : 3.4;
      strip(pts, hw + sw, hw - 0.2, lift.side, bSide, 3, 0, Infinity, 1);
      strip(pts, -hw + 0.2, -hw - sw, lift.side, bSide, 3, 0, Infinity, 1);
    }
    // sinalização
    let total = 0;
    for (let k = 1; k < pts.length; k++) total += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    const gapA = nodeMaxW[e.a] / 2 + 3, gapB = nodeMaxW[e.b] / 2 + 3;
    if (MAJOR.has(e.t) && total > gapA + gapB + 4) {
      if (!e.o && e.w >= 7.5) {
        strip(pts, 0.22, 0.08, lift.mark, bMY, 1, gapA, total - gapB);
        strip(pts, -0.08, -0.22, lift.mark, bMY, 1, gapA, total - gapB);
      } else if (e.o) {
        const lanes = Math.max(1, Math.round((e.w - 1) / 3.3));
        for (let l = 1; l < lanes; l++) {
          const off = -hw + (e.w * l) / lanes;
          for (let d = gapA; d + 3 < total - gapB; d += 9) strip(pts, off + 0.07, off - 0.07, lift.mark, bMW, 1, d, d + 3);
        }
      }
      // bordas
      strip(pts, hw - 0.35, hw - 0.5, lift.mark, bMW, 1, gapA - 2, total - gapB + 2);
      strip(pts, -hw + 0.5, -hw + 0.35, lift.mark, bMW, 1, gapA - 2, total - gapB + 2);
      // faixas de pedestre perto dos cruzamentos
      for (const [d0, deg] of [[gapA - 2.6, map.deg[e.a]], [total - gapB + 0.2, map.deg[e.b]]]) {
        if (deg < 3 || d0 < 0 || total < 14) continue;
        for (let o = -hw + 0.6; o + 0.5 < hw - 0.4; o += 1.0) strip(pts, o + 0.5, o, lift.mark, bMW, 1, d0, d0 + 2.4);
      }
    }
  }
  for (let k = 0; k < nodeMaxW.length; k++) {
    if (map.deg[k] < 2 || nodeMaxW[k] === 0) continue;
    const x = map.nodes[k * 2], z = map.nodes[k * 2 + 1];
    if (nodeType[k] === PED) disc(x, z, nodeMaxW[k] / 2, lift.road - 0.01, bCob, 4);
    else disc(x, z, nodeMaxW[k] / 2 + 0.05, lift.road + 0.005, bAsph, 7);
    if (map.deg[k] >= 3 && nodeType[k] !== PED) disc(x, z, nodeMaxW[k] / 2 + 3.2, lift.side, bSide, 3);
  }
  const toMesh = (buf, mat, shadow = true) => {
    if (!buf.i.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(buf.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(buf.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uv, 2));
    g.setIndex(buf.i);
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = shadow;
    m.renderOrder = 1;
    scene.add(m);
    return m;
  };
  toMesh(bSide, matSidewalk); toMesh(bAsph, matAsphalt); toMesh(bCob, matCobble); toMesh(bMW, matMarkW); toMesh(bMY, matMarkY);
  onProgress(0.55);

  // ---------------- praças, gramados, estacionamentos ----------------
  {
    const bufG = B(), bufP = B();
    for (const a of map.areas) {
      const ring = [];
      for (let k = 0; k < a.p.length; k += 2) ring.push(new THREE.Vector2(a.p[k], a.p[k + 1]));
      const tris = THREE.ShapeUtils.triangulateShape(ring, []);
      const buf = a.k === 1 ? bufG : bufP;
      const base = buf.p.length / 3;
      for (const v of ring) { buf.p.push(v.x, heightAt(v.x, v.y) + 0.05, v.y); buf.n.push(0, 1, 0); buf.uv.push(v.x / 4, v.y / 4); }
      for (const t of tris) buf.i.push(base + t[0], base + t[2], base + t[1]);
    }
    toMesh(bufG, matGrass); toMesh(bufP, matPark);
  }

  // ---------------- prédios ----------------
  const RK = (i, j) => i * 4096 + j, RG0 = 20, rg0 = new Map();
  const BIGT = new Set(['trunk', 'primary', 'secondary', 'tertiary'].map((n) => T.indexOf(n)));
  map.edges.forEach((e) => {
    if (e.t === T.indexOf('footway') || e.t === T.indexOf('path')) return;
    for (let k = 0; k + 3 < e.p.length; k += 2) {
      const s = [e.p[k], e.p[k + 1], e.p[k + 2], e.p[k + 3], e.w / 2 + 1.2, BIGT.has(e.t)];
      const i0 = Math.floor((Math.min(s[0], s[2]) - s[4]) / RG0), i1 = Math.floor((Math.max(s[0], s[2]) + s[4]) / RG0);
      const j0 = Math.floor((Math.min(s[1], s[3]) - s[4]) / RG0), j1 = Math.floor((Math.max(s[1], s[3]) + s[4]) / RG0);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const kk = RK(i, j); if (!rg0.has(kk)) rg0.set(kk, []); rg0.get(kk).push(s); }
    }
  });
  const roadNear = (x, z) => {
    const a = rg0.get(RK(Math.floor(x / RG0), Math.floor(z / RG0)));
    if (!a) return null;
    for (const [x1, z1, x2, z2, hw, big] of a) {
      const dx = x2 - x1, dz = z2 - z1, L = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / L));
      const ex = x1 + t * dx - x, ez = z1 + t * dz - z;
      if (ex * ex + ez * ez < hw * hw) return { big };
    }
    return null;
  };
  const bres = buildBuildings({ scene, map, heightAt, roadNear, tex, quality, aniso, landmarkFns: { teatroDome, cathedralTowers } });
  const colliders = bres.colliders, landmarkObjs = bres.landmarkObjs;
  onProgress(0.75);

  // ---------------- árvores ----------------
  const treeColliders = [];
  {
    const n = map.trees.length / 2;
    const isPalm = (k) => (k * 2654435761) % 100 < 14;
    const trunkG = new THREE.CylinderGeometry(0.14, 0.28, 4.4, 7); trunkG.translate(0, 2.2, 0);
    const crownG = makeCrown();
    const palmTrunkG = new THREE.CylinderGeometry(0.14, 0.22, 9, 7); palmTrunkG.translate(0, 4.5, 0);
    const palmLeafG = makePalmLeaves();
    const barkM = new THREE.MeshStandardMaterial({ color: 0x5b4a3a, roughness: 1 });
    const leafM = new THREE.MeshStandardMaterial({ map: leafTexture(), vertexColors: true, roughness: 0.8, alphaTest: 0.45, side: THREE.DoubleSide });
    const palmLeafM = new THREE.MeshStandardMaterial({ map: frondTexture(), roughness: 0.75, alphaTest: 0.4, side: THREE.DoubleSide });
    const TT = 3, groups = new Map();
    const tk = (x, z) => Math.min(TT - 1, Math.floor(((x + HALF) / (2 * HALF)) * TT)) * TT + Math.min(TT - 1, Math.floor(((z + HALF) / (2 * HALF)) * TT));
    for (let k = 0; k < n; k++) {
      const key = tk(map.trees[k * 2], map.trees[k * 2 + 1]);
      if (!groups.has(key)) groups.set(key, { t: [], p: [] });
      groups.get(key)[isPalm(k) ? 'p' : 't'].push(k);
    }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), tint = new THREE.Color();
    for (const gr of groups.values()) {
      const trunks = new THREE.InstancedMesh(trunkG, barkM, Math.max(1, gr.t.length)), crowns = new THREE.InstancedMesh(crownG, leafM, Math.max(1, gr.t.length));
      const ptr = new THREE.InstancedMesh(palmTrunkG, barkM, Math.max(1, gr.p.length)), pls = new THREE.InstancedMesh(palmLeafG, palmLeafM, Math.max(1, gr.p.length));
      trunks.count = crowns.count = gr.t.length; ptr.count = pls.count = gr.p.length;
      gr.t.forEach((k, it) => {
        const x = map.trees[k * 2], z = map.trees[k * 2 + 1], y = heightAt(x, z) + 0.05;
        const r1 = fract(Math.sin(k * 12.9898) * 43758.5), r2 = fract(Math.sin(k * 78.233) * 12345.6);
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r1 * 6.28);
        const sc = 0.75 + r2 * 0.7;
        s.set(sc, sc * (0.9 + r1 * 0.3), sc); p.set(x, y, z);
        trunks.setMatrixAt(it, m4.compose(p, q, s));
        crowns.setMatrixAt(it, m4);
        tint.setHSL(0.22 + r1 * 0.07, 0.35 + r2 * 0.25, 0.55 + r2 * 0.25);
        crowns.setColorAt(it, tint);
      });
      gr.p.forEach((k, ip) => {
        const x = map.trees[k * 2], z = map.trees[k * 2 + 1], y = heightAt(x, z) + 0.05;
        const r1 = fract(Math.sin(k * 12.9898) * 43758.5), r2 = fract(Math.sin(k * 78.233) * 12345.6);
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r1 * 6.28);
        const sc = 0.8 + r2 * 0.5;
        s.set(sc, sc, sc); p.set(x, y, z);
        ptr.setMatrixAt(ip, m4.compose(p, q, s));
        p.set(x, y + 9 * sc, z);
        pls.setMatrixAt(ip, m4.compose(p, q, s));
      });
      for (const m of [trunks, crowns, ptr, pls]) {
        if (!m.count) continue;
        m.computeBoundingSphere();
        m.castShadow = true; m.receiveShadow = m !== pls; scene.add(m);
      }
    }
    for (let k = 0; k < n; k++) treeColliders.push([map.trees[k * 2], map.trees[k * 2 + 1], 0.45]);
  }
  onProgress(0.85);

  // ---------------- índice espacial de colisão ----------------
  const CG = 16, grid = new Map();
  const key = (i, j) => i * 4096 + j;
  const addTo = (i, j, item) => { const k = key(i, j); let a = grid.get(k); if (!a) grid.set(k, (a = [])); a.push(item); };
  for (const s of colliders) {
    const i0 = Math.floor(Math.min(s[0], s[2]) / CG), i1 = Math.floor(Math.max(s[0], s[2]) / CG);
    const j0 = Math.floor(Math.min(s[1], s[3]) / CG), j1 = Math.floor(Math.max(s[1], s[3]) / CG);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) addTo(i, j, s);
  }
  for (const t of treeColliders) addTo(Math.floor(t[0] / CG), Math.floor(t[1] / CG), t);
  const query = (x, z, r, out) => {
    out.length = 0;
    const i0 = Math.floor((x - r) / CG), i1 = Math.floor((x + r) / CG), j0 = Math.floor((z - r) / CG), j1 = Math.floor((z + r) / CG);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const a = grid.get(key(i, j)); if (a) for (const s of a) out.push(s); }
    return out;
  };

  // ---------------- postes de iluminação nas avenidas ----------------
  const lampColliders = [];
  const nightFx = new THREE.Group(); let lampHeadMat = null, poolMat = null;
  {
    const poleG = new THREE.CylinderGeometry(0.07, 0.11, 8, 6); poleG.translate(0, 4, 0);
    const armG = new THREE.BoxGeometry(0.08, 0.08, 1.8); armG.translate(0, 7.9, 0.8);
    const headG = new THREE.BoxGeometry(0.32, 0.12, 0.7); headG.translate(0, 7.85, 1.6);
    const parts = [poleG, armG, headG].map((g) => g.index ? g.toNonIndexed() : g);
    const lampG = mergeGeometries(parts); lampG.computeVertexNormals();
    const spots = [];
    const BIG = new Set(['trunk', 'primary', 'secondary', 'tertiary'].map(tIdx));
    map.edges.forEach((e, ei) => {
      if (!BIG.has(e.t)) return;
      const pts = edgePts[ei];
      let d = 0, next = 12 + (ei % 5) * 3, side = ei % 2 ? 1 : -1;
      for (let k = 1; k < pts.length; k++) {
        const seg = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
        d += seg;
        if (d >= next) {
          next += 34; side = -side;
          const tx = (pts[k][0] - pts[k - 1][0]) / (seg || 1), tz = (pts[k][1] - pts[k - 1][1]) / (seg || 1);
          const nx = tz, nz = -tx, off = e.w / 2 + 0.7;
          const x = pts[k][0] + nx * off * side, z = pts[k][1] + nz * off * side;
          if (isWater(x, z) || query(x, z, 1.2, []).some((c) => c.length === 4 && distSeg(x, z, c) < 1.2)) continue;
          spots.push([x, z, Math.atan2(-nx * side, -nz * side)]);
        }
      }
    });
    const lamps = new THREE.InstancedMesh(lampG, new THREE.MeshStandardMaterial({ color: 0x5b6066, roughness: 0.5, metalness: 0.6 }), spots.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
    spots.forEach(([x, z, h], k) => { q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), h); p.set(x, heightAt(x, z), z); lamps.setMatrixAt(k, m4.compose(p, q, one)); lampColliders.push([x, z, 0.18]); });
    lamps.castShadow = true; lamps.receiveShadow = true;
    scene.add(lamps);
    // à noite: cabeça do poste acesa e poça de luz no chão
    {
      const hg = new THREE.BoxGeometry(0.3, 0.05, 0.66); hg.translate(0, 7.8, 1.6);
      lampHeadMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0, toneMapped: false, fog: true });
      lampHeadMat.color.setScalar(2.2); lampHeadMat.color.multiply(new THREE.Color(0xffd9a0));
      const heads = new THREE.InstancedMesh(hg, lampHeadMat, spots.length);
      const cv = document.createElement('canvas'); cv.width = cv.height = 128;
      const cx = cv.getContext('2d'), gr = cx.createRadialGradient(64, 64, 2, 64, 64, 62);
      gr.addColorStop(0, 'rgba(255,214,150,0.95)'); gr.addColorStop(0.35, 'rgba(255,190,110,0.42)'); gr.addColorStop(1, 'rgba(255,170,90,0)');
      cx.fillStyle = gr; cx.fillRect(0, 0, 128, 128);
      poolMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6, fog: false });
      const pg = new THREE.PlaneGeometry(17, 17); pg.rotateX(-Math.PI / 2);
      const pools = new THREE.InstancedMesh(pg, poolMat, spots.length);
      pools.frustumCulled = false; heads.frustumCulled = false; pools.renderOrder = 2;
      spots.forEach(([x, z, h], k) => {
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), h); p.set(x, heightAt(x, z), z); heads.setMatrixAt(k, m4.compose(p, q, one));
        const px = x + Math.sin(h) * 1.6, pz = z + Math.cos(h) * 1.6;
        pools.setMatrixAt(k, m4.compose(p.set(px, heightAt(px, pz) + 0.07, pz), new THREE.Quaternion(), one));
      });
      nightFx.add(heads, pools); nightFx.visible = false; scene.add(nightFx);
    }
    for (const c of lampColliders) addTo(Math.floor(c[0] / CG), Math.floor(c[1] / CG), c);
  }

  // ---------------- postes de concreto com a fiação emaranhada do Centro, e orelhões ----------------
  {
    const POLE_T = new Set(['primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'trunk'].map(tIdx));
    const poleParts = [];
    const shaft = new THREE.CylinderGeometry(0.1, 0.17, 9.2, 8); shaft.translate(0, 4.6, 0); poleParts.push(shaft);
    const arm = new THREE.BoxGeometry(0.1, 0.12, 1.9); arm.translate(0, 8.5, 0); poleParts.push(arm);
    for (const o of [-0.8, 0, 0.8]) { const ins = new THREE.CylinderGeometry(0.05, 0.07, 0.22, 6); ins.translate(0, 8.68, o); poleParts.push(ins); }
    const box1 = new THREE.BoxGeometry(0.22, 0.4, 0.14); box1.translate(0.16, 6.0, 0); poleParts.push(box1);
    const poleG = mergeGeometries(poleParts.map((g) => (g.index ? g.toNonIndexed() : g))); poleG.computeVertexNormals();
    const trafoG = new THREE.CylinderGeometry(0.32, 0.32, 0.95, 10); trafoG.translate(0.42, 7.3, 0);
    const poles = [], trafos = [], booths = [], wire = [];
    let seed = 5; const rr = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const nearLamp = (x, z) => lampColliders.some((c) => Math.abs(c[0] - x) < 3 && Math.abs(c[1] - z) < 3);
    const sag = (A, B, n, s) => { // fio pendurado entre dois pontos
      for (let k = 0; k < n; k++) {
        const t0 = k / n, t1 = (k + 1) / n;
        for (const t of [t0, t1]) wire.push(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t - s * 4 * t * (1 - t), A[2] + (B[2] - A[2]) * t);
      }
    };
    map.edges.forEach((e, ei) => {
      if (!POLE_T.has(e.t) || e.w < 5) return;
      const pts = edgePts[ei];
      const cum = [0]; for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
      const L = cum.at(-1); if (L < 20) return;
      const side = ei % 3 === 0 ? -1 : 1, off = e.w / 2 + 0.55;
      let prev = null;
      for (let d = 6 + rr() * 8; d < L - 4; d += 28 + rr() * 8) {
        let k = 1; while (k < cum.length - 1 && cum[k] < d) k++;
        const t = (d - cum[k - 1]) / (cum[k] - cum[k - 1] || 1);
        const tx = (pts[k][0] - pts[k - 1][0]) / (cum[k] - cum[k - 1] || 1), tz = (pts[k][1] - pts[k - 1][1]) / (cum[k] - cum[k - 1] || 1);
        const nx = tz * side, nz = -tx * side;
        const x = pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * t + nx * off, z = pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * t + nz * off;
        if (isWater(x, z) || nearLamp(x, z) || query(x, z, 1.0, []).some((c) => c.length === 4 && distSeg(x, z, c) < 0.9)) { prev = null; continue; }
        const y = heightAt(x, z), h = Math.atan2(nx, nz);
        const p = { x, y, z, h, nx, nz };
        poles.push(p);
        if (rr() < 0.16) trafos.push(p);
        if (rr() < 0.05) booths.push({ x: x - tx * 1.6, y: heightAt(x - tx * 1.6, z - tz * 1.6), z: z - tz * 1.6, h });
        if (prev && Math.hypot(prev.x - x, prev.z - z) < 45) {
          // três fios de energia na cruzeta
          for (const o of [-0.8, 0, 0.8]) sag([prev.x + prev.nx * o, prev.y + 8.76, prev.z + prev.nz * o], [x + nx * o, y + 8.76, z + nz * o], 10, 0.55 + rr() * 0.2);
          // cabos de telefone e internet, cada vez mais embolados
          const n = 2 + Math.floor(rr() * 4);
          for (let c = 0; c < n; c++) {
            const h0 = 5.4 + rr() * 1.0, j = (rr() - 0.5) * 0.3;
            sag([prev.x + prev.nx * (0.15 + j), prev.y + h0, prev.z + prev.nz * (0.15 + j)], [x + nx * (0.15 + j), y + h0 + (rr() - 0.5) * 0.4, z + nz * (0.15 + j)], 10, 0.6 + rr() * 0.9);
          }
        }
        prev = p;
      }
    });
    const inst = (g, mat, list, ry = 0) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(g, mat, list.length), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
      list.forEach((o, k) => { q.setFromAxisAngle(up, o.h + ry); im.setMatrixAt(k, m4.compose(p.set(o.x, o.y, o.z), q, one)); });
      im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im);
    };
    inst(poleG, new THREE.MeshStandardMaterial({ color: 0x9c9a93, roughness: 0.9 }), poles);
    inst(trafoG, new THREE.MeshStandardMaterial({ color: 0x6f767c, roughness: 0.6, metalness: 0.4 }), trafos);
    // orelhão: concha laranja sobre um poste
    const shell = new THREE.SphereGeometry(0.5, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62); shell.scale(1, 1.25, 1); shell.translate(0, 1.55, 0);
    const post = new THREE.CylinderGeometry(0.05, 0.05, 1.6, 6); post.translate(0, 0.8, -0.3);
    const phone = new THREE.BoxGeometry(0.22, 0.34, 0.1); phone.translate(0, 1.45, -0.25);
    inst(shell, new THREE.MeshStandardMaterial({ color: 0xe8731c, roughness: 0.45, side: THREE.DoubleSide }), booths);
    inst(mergeGeometries([post.toNonIndexed(), phone.toNonIndexed()]), new THREE.MeshStandardMaterial({ color: 0x2b5ea8, roughness: 0.5 }), booths);
    for (const p of poles) addTo(Math.floor(p.x / CG), Math.floor(p.z / CG), [p.x, p.z, 0.22]);
    if (wire.length) {
      const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
      const wl = new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x1a1a1a }));
      wl.frustumCulled = true; wg.computeBoundingSphere(); scene.add(wl);
    }
  }

  // ---------------- rio (Rio Negro: água escura que espelha o céu) ----------------
  const waterNormals = tex('waternormals');
  waterNormals.repeat.set(1, 1);
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x0f0b07, roughness: 0.06, metalness: 0.0, normalMap: waterNormals,
    normalScale: new THREE.Vector2(0.35, 0.35), envMapIntensity: 1.25 });
  {
    const g = new THREE.PlaneGeometry(14000, 14000, 1, 1); g.rotateX(-Math.PI / 2);
    const uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * 14000 / 40, uv.getY(k) * 14000 / 40);
    const w = new THREE.Mesh(g, waterMat);
    w.position.y = 0.05; w.receiveShadow = true;
    scene.add(w);
  }

  // índice de ruas (para atrito e para spawn)
  const RG = 20, rgrid = new Map();
  map.edges.forEach((e, ei) => {
    for (let k = 0; k + 3 < e.p.length; k += 2) {
      const s = [e.p[k], e.p[k + 1], e.p[k + 2], e.p[k + 3], e.w / 2 + 0.3, ei];
      const i0 = Math.floor((Math.min(s[0], s[2]) - s[4]) / RG), i1 = Math.floor((Math.max(s[0], s[2]) + s[4]) / RG);
      const j0 = Math.floor((Math.min(s[1], s[3]) - s[4]) / RG), j1 = Math.floor((Math.max(s[1], s[3]) + s[4]) / RG);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const kk = key(i, j); if (!rgrid.has(kk)) rgrid.set(kk, []); rgrid.get(kk).push(s); }
    }
  });
  const onRoad = (x, z) => {
    const a = rgrid.get(key(Math.floor(x / RG), Math.floor(z / RG)));
    if (!a) return false;
    for (const [x1, z1, x2, z2, hw] of a) {
      const dx = x2 - x1, dz = z2 - z1, L = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / L));
      const ex = x1 + t * dx - x, ez = z1 + t * dz - z;
      if (ex * ex + ez * ez < hw * hw) return true;
    }
    return false;
  };
  // ponto de rua mais próximo de (x,z), com direção
  const nearestRoad = (x, z, minW = 0) => {
    let best = null, bd = Infinity;
    for (const e of map.edges) {
      if (e.w < minW || e.t === PED) continue;
      for (let k = 0; k + 3 < e.p.length; k += 2) {
        const x1 = e.p[k], z1 = e.p[k + 1], x2 = e.p[k + 2], z2 = e.p[k + 3];
        const dx = x2 - x1, dz = z2 - z1, L = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / L));
        const d = (x1 + t * dx - x) ** 2 + (z1 + t * dz - z) ** 2;
        if (d < bd) { bd = d; best = { x: x1 + t * dx, z: z1 + t * dz, heading: Math.atan2(dx, dz), edge: e }; }
      }
    }
    return best;
  };

  const addCollider = (c) => addTo(Math.floor(c[0] / CG), Math.floor(c[1] / CG), c);
  return { nightFx, poolMat, wetMats: [matAsphalt, matCobble, matSidewalk], updateLod: bres.updateLod, map, heightAt, isWater, query, onRoad, nearestRoad, waterMat, HALF, landmarkObjs, addCollider, edgePts };
}

function fract(v) { return v - Math.floor(v); }
function distSeg(x, z, s) {
  const dx = s[2] - s[0], dz = s[3] - s[1], L = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (z - s[1]) * dz) / L));
  return Math.hypot(s[0] + t * dx - x, s[1] + t * dz - z);
}
function safeColor(c) { try { const t = new THREE.Color(c); return '#' + t.getHexString(); } catch { return '#eeeeee'; } }

// Fachadas procedurais: cada textura é 1 vão (3,2 m) x 1 andar (3,3 m).
// Alfa 255 = parede (recebe a cor do prédio); alfa 0 = vidro, esquadria, veneziana.
function makeFacadeMaterials() {
  const S = 128;
  const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  function canvas() {
    const d = new Uint8Array(S * S * 4);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const k = (y * S + x) * 4, n = 228 + ((x * 7 + y * 13) % 17) + (Math.random() * 10 - 5) - (y < 6 ? 28 : 0);
      d[k] = d[k + 1] = d[k + 2] = Math.max(0, Math.min(255, n)); d[k + 3] = 255;
    }
    return d;
  }
  // retângulo em frações (x, y a partir de baixo)
  function rect(d, x, y, w, h, col, tinted = false, grad = null) {
    const x0 = Math.round(x * S), x1 = Math.round((x + w) * S), y0 = Math.round(y * S), y1 = Math.round((y + h) * S);
    for (let yy = Math.max(0, y0); yy < Math.min(S, y1); yy++) for (let xx = Math.max(0, x0); xx < Math.min(S, x1); xx++) {
      const k = (yy * S + xx) * 4;
      let c = col;
      if (grad) { const t = (yy - y0) / Math.max(1, y1 - y0); c = grad(t, (xx - x0) / Math.max(1, x1 - x0)); }
      d[k] = c[0]; d[k + 1] = c[1]; d[k + 2] = c[2]; d[k + 3] = tinted ? 255 : 0;
    }
  }
  const glassG = (t, u) => { const r = 0.55 + 0.45 * Math.abs(t - 0.62) + (u + t > 1.1 && u + t < 1.25 ? 0.25 : 0); return [36 * r + 18, 48 * r + 20, 62 * r + 24]; };
  const glassModern = (t, u) => { const r = 0.6 + 0.5 * t + (u + t > 0.9 && u + t < 1.05 ? 0.3 : 0); return [70 * r, 92 * r, 112 * r]; };
  const styles = [
    () => { // colonial: janela alta, moldura branca, venezianas verdes
      const d = canvas();
      rect(d, 0.27, 0.12, 0.46, 0.04, hex('#f4f1e8'));
      rect(d, 0.3, 0.16, 0.4, 0.72, hex('#f4f1e8'));
      rect(d, 0.35, 0.19, 0.3, 0.64, null, false, glassG);
      rect(d, 0.495, 0.19, 0.01, 0.64, hex('#e8e4da'));
      rect(d, 0.17, 0.19, 0.12, 0.64, hex('#3f6b4a'));
      rect(d, 0.71, 0.19, 0.12, 0.64, hex('#3f6b4a'));
      for (let k = 0; k < 16; k++) { rect(d, 0.17, 0.2 + k * 0.04, 0.12, 0.01, hex('#2d5038')); rect(d, 0.71, 0.2 + k * 0.04, 0.12, 0.01, hex('#2d5038')); }
      return d;
    },
    () => { // janela média com grade
      const d = canvas();
      rect(d, 0.2, 0.3, 0.6, 0.44, hex('#dcdcd6'));
      rect(d, 0.24, 0.34, 0.52, 0.36, null, false, glassG);
      for (let k = 1; k < 7; k++) rect(d, 0.24 + k * 0.074, 0.34, 0.012, 0.36, hex('#2a2a2a'));
      rect(d, 0.24, 0.51, 0.52, 0.012, hex('#2a2a2a'));
      return d;
    },
    () => { // sobrado: porta-janela com sacada de ferro
      const d = canvas();
      rect(d, 0.28, 0.08, 0.44, 0.8, hex('#f2efe6'));
      rect(d, 0.33, 0.1, 0.34, 0.74, null, false, glassG);
      rect(d, 0.495, 0.1, 0.01, 0.74, hex('#ece8de'));
      rect(d, 0.22, 0.34, 0.56, 0.025, hex('#222222'));
      for (let k = 0; k < 10; k++) rect(d, 0.23 + k * 0.058, 0.08, 0.012, 0.26, hex('#222222'));
      return d;
    },
    () => { // moderno: faixa contínua de vidro
      const d = canvas();
      rect(d, 0, 0.2, 1, 0.62, null, false, glassModern);
      rect(d, 0, 0.2, 0.02, 0.62, hex('#c8cdd2'));
      return d;
    },
  ];
  return styles.map((draw) => {
    const d = draw();
    const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
    const rd = new Uint8Array(S * S * 4);
    for (let k = 0; k < S * S; k++) { const v = d[k * 4 + 3] > 128 ? 240 : (d[k * 4] < 120 ? 25 : 150); rd[k * 4] = rd[k * 4 + 1] = rd[k * 4 + 2] = v; rd[k * 4 + 3] = 255; }
    const r = new THREE.DataTexture(rd, S, S, THREE.RGBAFormat);
    r.wrapS = r.wrapT = THREE.RepeatWrapping; r.magFilter = THREE.LinearFilter; r.minFilter = THREE.LinearMipmapLinearFilter; r.generateMipmaps = true; r.needsUpdate = true;
    const m = new THREE.MeshStandardMaterial({ map: t, roughnessMap: r, roughness: 1, metalness: 0, vertexColors: true, side: THREE.DoubleSide });
    m.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <map_fragment>', `
          vec4 texelColor = texture2D( map, vMapUv );
          float wallMask = step(0.5, texelColor.a);
          diffuseColor.rgb *= texelColor.rgb;`)
        .replace('#include <color_fragment>', `
          diffuseColor.rgb *= mix(vec3(1.0), vColor.rgb, wallMask);`);
    };
    return m;
  });
}

// copa: cartões com textura de folhas, normais esféricas (volume macio)
function makeCrown() {
  const pos = [], nor = [], uv = [], col = [], idx = [];
  const C = new THREE.Vector3(0, 5.4, 0), R = 2.7;
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const N = 18;
  for (let k = 0; k < N; k++) {
    // pontos distribuídos na esfera (espiral de Fibonacci), achatada em cima
    const y = 1 - (k + 0.5) / N * 1.7, rr = Math.sqrt(Math.max(0, 1 - y * y)), th = k * 2.39996;
    const c = new THREE.Vector3(Math.cos(th) * rr * R, y * R * 0.75, Math.sin(th) * rr * R).multiplyScalar(0.62).add(C);
    const size = 2.3 + rnd() * 0.9;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd() * 3, rnd() * 3, rnd() * 3));
    const ax = new THREE.Vector3(1, 0, 0).applyQuaternion(q).multiplyScalar(size / 2);
    const ay = new THREE.Vector3(0, 1, 0).applyQuaternion(q).multiplyScalar(size / 2);
    const base = pos.length / 3;
    const corners = [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]];
    for (const [sx, sy, u, v] of corners) {
      const p = c.clone().addScaledVector(ax, sx).addScaledVector(ay, sy);
      pos.push(p.x, p.y, p.z);
      const n = p.clone().sub(C).normalize(); nor.push(n.x, n.y, n.z);
      uv.push(u, v);
      const sh = 0.55 + 0.45 * Math.max(0, (p.y - (C.y - R)) / (2 * R)); col.push(sh, sh, sh);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}
function leafTexture() {
  const S = 256, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d');
  let seed = 3; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 520; k++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * S * 0.44;
    const x = S / 2 + Math.cos(a) * d, y = S / 2 + Math.sin(a) * d;
    const l = 22 + r() * 30, hue = 85 + r() * 40;
    g.fillStyle = `hsl(${hue}, ${40 + r() * 25}%, ${l}%)`;
    g.save(); g.translate(x, y); g.rotate(r() * Math.PI * 2);
    g.beginPath(); g.ellipse(0, 0, 9 + r() * 6, 4 + r() * 2.5, 0, 0, Math.PI * 2); g.fill();
    g.restore();
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function frondTexture() {
  const W = 64, H = 256, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  g.strokeStyle = '#5b6b2a'; g.lineWidth = 3; g.beginPath(); g.moveTo(W / 2, 0); g.lineTo(W / 2, H); g.stroke();
  for (let y = 6; y < H - 4; y += 5) {
    const t = y / H, len = (W / 2 - 2) * Math.sin(Math.PI * (0.15 + t * 0.85)) ;
    g.strokeStyle = `hsl(${88 + (y % 3) * 6}, 45%, ${26 + (y % 4) * 4}%)`; g.lineWidth = 2.2;
    for (const s of [1, -1]) { g.beginPath(); g.moveTo(W / 2, y); g.lineTo(W / 2 + s * len, y + 10); g.stroke(); }
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function makePalmLeaves() {
  const parts = [];
  for (let k = 0; k < 9; k++) {
    const g = new THREE.PlaneGeometry(0.9, 4.2, 1, 6);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i) + 2.1, t = y / 4.2;
      p.setXYZ(i, p.getX(i) * (1 - t * 0.7), -t * t * 2.0 + t * 0.6, y);
    }
    g.rotateY((k / 9) * Math.PI * 2 + (k % 2) * 0.2);
    parts.push(g);
  }
  const m = mergeGeometries(parts); m.computeVertexNormals(); return m;
}

// Cúpula do Teatro Amazonas: 36 mil escamas nas cores da bandeira
function teatroDome(pts, top, scene) {
  // a cúpula fica na metade da frente do prédio; usamos o centro do maior eixo
  let cx = 0, cz = 0; for (const [x, z] of pts) { cx += x; cz += z; } cx /= pts.length; cz /= pts.length;
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
  const g = cv.getContext('2d');
  const cols = ['#1f7a3d', '#f2c21b', '#1d4f9c', '#2c8a49', '#e6b417'];
  for (let y = 0; y < 16; y++) for (let x = 0; x < 32; x++) {
    g.fillStyle = cols[(x + y * 3 + ((x * y) % 5)) % cols.length];
    g.beginPath(); const px = x * 8 + (y % 2) * 4, py = y * 8;
    g.moveTo(px + 4, py); g.lineTo(px + 8, py + 4); g.lineTo(px + 4, py + 8); g.lineTo(px, py + 4); g.fill();
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.repeat.set(3, 2);
  const prof = [];
  for (let k = 0; k <= 24; k++) { const a = (k / 24) * Math.PI / 2; prof.push(new THREE.Vector2(Math.cos(a) * 9 * (1 - 0.08 * Math.sin(a * 2)), Math.sin(a) * 11)); }
  prof.push(new THREE.Vector2(0, 11));
  const dome = new THREE.Mesh(new THREE.LatheGeometry(prof, 40), new THREE.MeshStandardMaterial({ map: t, roughness: 0.35, metalness: 0.2 }));
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(9.3, 9.3, 3, 40), new THREE.MeshStandardMaterial({ color: 0xe7a7a9, roughness: 0.8 }));
  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.4, 3, 12), new THREE.MeshStandardMaterial({ color: 0xf3efe6, roughness: 0.6 }));
  const grp = new THREE.Group();
  drum.position.y = 1.5; dome.position.y = 3; lantern.position.y = 14.5;
  grp.add(drum, dome, lantern);
  grp.position.set(cx, top, cz);
  grp.traverse((o) => { o.castShadow = true; o.receiveShadow = true; });
  scene.add(grp);
  return grp;
}
function cathedralTowers(pts, top, scene, col) {
  // torres nos dois cantos do lado mais ao norte (fachada voltada para o porto fica ao sul; usa o lado sul)
  let best = 0, bi = 0;
  for (let k = 0; k < pts.length; k++) { const [x1, z1] = pts[k], [x2, z2] = pts[(k + 1) % pts.length]; const m = (z1 + z2) / 2; if (m > best) { best = m; bi = k; } }
  const a = pts[bi], b = pts[(bi + 1) % pts.length];
  const grp = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color().copy(col), roughness: 0.8 });
  const roofM = new THREE.MeshStandardMaterial({ color: 0x4a5560, roughness: 0.5, metalness: 0.4 });
  for (const t of [0.15, 0.85]) {
    const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
    const tower = new THREE.Mesh(new THREE.BoxGeometry(5, 14, 5), mat); tower.position.set(x, top + 7, z);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(3.6, 6, 4), roofM); cap.position.set(x, top + 17, z); cap.rotation.y = Math.PI / 4;
    grp.add(tower, cap);
  }
  grp.traverse((o) => { o.castShadow = true; o.receiveShadow = true; });
  scene.add(grp);
  return grp;
}
