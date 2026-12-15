import * as THREE from 'three';
import { CAR_TYPES, buildCarType, wheelGeometry, CAR_COLORS, pickWeighted } from './carmodels.js';

// Trânsito: carros seguem o grafo real de ruas, mão direita, respeitam mão única.
const COLORS = ['#f2f2f0', '#f2f2f0', '#c9ccd0', '#c9ccd0', '#1c1d20', '#2a2c31', '#7d1418', '#1f3c6b', '#8a8f96', '#e8e6df', '#b9b196', '#3d4a3a'];
const SPEED = { trunk: 16, primary: 15, secondary: 13, tertiary: 11, unclassified: 8, residential: 8, living_street: 5, service: 5 };

export class Traffic {
  constructor(scene, world, count, extra = []) {
    this.world = world; this.cars = [];
    const map = world.map, T = map.meta.roadTypes;
    this.edges = map.edges.map((e) => {
      const pts = []; for (let k = 0; k < e.p.length; k += 2) pts.push([e.p[k], e.p[k + 1]]);
      const cum = [0]; for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
      const type = T[e.t];
      return { e, pts, cum, len: cum.at(-1), ok: !!SPEED[type.replace('_link', '')] && type !== 'service', speed: SPEED[type.replace('_link', '')] || 6 };
    });
    this.adj = new Map();
    const push = (n, v) => { if (!this.adj.has(n)) this.adj.set(n, []); this.adj.get(n).push(v); };
    this.edges.forEach((ed, i) => {
      if (!ed.ok || ed.len < 4) return;
      push(ed.e.a, { i, dir: 1 });
      if (!ed.e.o) push(ed.e.b, { i, dir: -1 });
    });
    this.valid = this.edges.map((ed, i) => i).filter((i) => this.edges[i].ok && this.edges[i].len > 15);

    // malhas instanciadas: um par (lataria + detalhes) por tipo de carro
    let seed = 7; const rr = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    this.types = CAR_TYPES.map(buildCarType);
    // modelos reais (Camaro, Urus, AMG, clássico) entram mais raros
    this.weights = CAR_TYPES.map((t) => t.w);
    for (const x of extra) { this.types.push(x.type); this.weights.push(x.w); }
    const pickT = (r) => { let tot = 0; for (const w of this.weights) tot += w; let v = r * tot; for (let i = 0; i < this.weights.length; i++) { v -= this.weights[i]; if (v <= 0) return i; } return 0; };
    this.pickT = pickT;
    this.paintM = new THREE.MeshPhysicalMaterial({ roughness: 0.26, metalness: 0.5, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.15 });
    this.lampM = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, fog: true });
    this.lampM.color.setScalar(0.7); this.wet = 0;
    this.detailM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.22, metalness: 0.25 });
    this.wheelG = wheelGeometry();
    this.wheelMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.3 });
    const per = this.types.map(() => 0);
    for (let k = 0; k < count; k++) {
      const t = pickT(rr());
      this.cars.push({ i: 0, dir: 1, s: 0, v: 0, x: 0, z: 0, h: 0, vis: 0, wait: 0, col: [], t, ti: per[t]++ });
    }
    this.meshes = [];
    const c = new THREE.Color();
    this.bodyMs = this.types.map((tp, t) => this.mkInst(tp.body, this.paintM, Math.max(1, per[t]), scene));
    this.detMs = this.types.map((tp, t) => this.mkInst(tp.detail, this.detailM, Math.max(1, per[t]), scene));
    this.lampMs = this.types.map((tp, t) => { const m = this.mkInst(tp.lamps, this.lampM, Math.max(1, per[t]), scene); m.castShadow = false; m.receiveShadow = false; return m; });
    this.wheelMs = this.types.map((tp, t) => this.mkInst(tp.wheel || this.wheelG, this.wheelMat, Math.max(1, per[t] * 4), scene));
    for (const car of this.cars) this.bodyMs[car.t].setColorAt(car.ti, c.set(pickWeighted(CAR_COLORS, rr())[0]));
    for (const m of this.bodyMs) if (m.instanceColor) m.instanceColor.needsUpdate = true;
    this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.q2 = new THREE.Quaternion(); this.p = new THREE.Vector3(); this.sc = new THREE.Vector3(1, 1, 1);
    this.colliders = [];
  }

  spawnAll(px, pz) { for (const car of this.cars) this.respawn(car, px, pz, 40, 380, true); }
  respawn(car, px, pz, dmin, dmax, init = false) {
    for (let t = 0; t < 60; t++) {
      const i = this.valid[Math.floor(Math.random() * this.valid.length)], ed = this.edges[i];
      const s = Math.random() * ed.len, [x, z] = this.at(ed, s);
      const d = Math.hypot(x - px, z - pz);
      if (d < dmin || d > dmax) continue;
      if (this.cars.some((o) => o !== car && Math.hypot(o.x - x, o.z - z) < 12)) continue;
      car.i = i; car.dir = ed.e.o ? 1 : Math.random() < 0.5 ? 1 : -1; car.s = car.dir > 0 ? s : ed.len - s;
      car.v = init ? ed.speed * 0.6 : ed.speed * 0.8; car.wait = 0; car.snap = true;
      this.place(car);
      return;
    }
  }
  at(ed, s) {
    s = Math.max(0, Math.min(ed.len, s));
    let k = 1; while (k < ed.cum.length - 1 && ed.cum[k] < s) k++;
    const a = ed.pts[k - 1], b = ed.pts[k], L = ed.cum[k] - ed.cum[k - 1] || 1, t = (s - ed.cum[k - 1]) / L;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, b[0] - a[0], b[1] - a[1]];
  }
  place(car) {
    const ed = this.edges[car.i];
    const sAbs = car.dir > 0 ? car.s : ed.len - car.s;
    let [x, z, tx, tz] = this.at(ed, sAbs);
    if (car.dir < 0) { tx = -tx; tz = -tz; }
    const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    // mão direita: deslocamento para a direita do sentido
    const off = ed.e.o ? (ed.e.w > 8 ? 1.7 : 0) : Math.min(ed.e.w / 4, 1.9);
    x += -tz * off; z += tx * off;
    const h = Math.atan2(tx, tz);
    if (car.snap) { car.x = x; car.z = z; car.h = h; car.snap = false; }
    else {
      car.x += (x - car.x) * 0.25; car.z += (z - car.z) * 0.25;
      let dh = h - car.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      car.h += dh * 0.2;
    }
  }
  update(dt, player) {
    const W = this.world;
    for (const car of this.cars) {
      const ed = this.edges[car.i];
      if (Math.hypot(car.x - player.x, car.z - player.z) > 480) { this.respawn(car, player.x, player.z, 160, 420); continue; }
      // distância livre à frente (jogador e outros carros)
      const fx = Math.sin(car.h), fz = Math.cos(car.h);
      let free = 40;
      const check = (ox, oz) => {
        const dx = ox - car.x, dz = oz - car.z, along = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx);
        if (along > 0 && along < free && side < 2.2) free = along;
      };
      check(player.x, player.z);
      for (const o of this.cars) if (o !== car) check(o.x, o.z);
      let target = ed.speed;
      if (free < 30) target = Math.min(target, Math.max(0, (free - 6) * 0.7));
      // desacelera perto do fim do trecho (cruzamento)
      const left = ed.len - car.s;
      if (left < 12) target = Math.min(target, 5 + left * 0.4);
      if (car.wait > 0) { car.wait -= dt; target = 0; }
      car.v += Math.max(-9 * dt, Math.min(2.6 * dt, target - car.v));
      car.v = Math.max(0, car.v);
      car.s += car.v * dt;
      if (car.s >= ed.len) this.next(car);
      this.place(car);
      car.y = W.heightAt(car.x, car.z) + 0.1;
    }
    this.draw();
  }
  next(car) {
    const ed = this.edges[car.i];
    const node = car.dir > 0 ? ed.e.b : ed.e.a;
    const opts = (this.adj.get(node) || []).filter((o) => o.i !== car.i);
    if (!opts.length) {
      if (!ed.e.o) { car.dir = -car.dir; car.s = 0; return; }
      car.s = ed.len; car.v = 0; car.wait = 1; car.dead = true; return;
    }
    // preferência por seguir reto
    const [, , tx0, tz0] = this.at(ed, car.dir > 0 ? ed.len : 0);
    const h0 = Math.atan2(car.dir > 0 ? tx0 : -tx0, car.dir > 0 ? tz0 : -tz0);
    let best = null, bw = -Infinity;
    for (const o of opts) {
      const e2 = this.edges[o.i];
      const [, , tx, tz] = this.at(e2, o.dir > 0 ? 0.5 : e2.len - 0.5);
      const h = Math.atan2(o.dir > 0 ? tx : -tx, o.dir > 0 ? tz : -tz);
      const turn = Math.abs(Math.atan2(Math.sin(h - h0), Math.cos(h - h0)));
      const w = Math.random() * 1.4 - turn * 0.6 + (e2.speed > 9 ? 0.3 : 0);
      if (w > bw) { bw = w; best = o; }
    }
    car.s -= ed.len; car.i = best.i; car.dir = best.dir;
    if (car.s > this.edges[car.i].len) car.s = 0;
  }
  mkInst(geo, mat, n, scene) {
    const m = new THREE.InstancedMesh(geo, mat, n);
    m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; scene.add(m); this.meshes.push(m);
    return m;
  }
  setVisible(v) { for (const m of this.meshes) m.visible = v; }
  draw() {
    const { m4, q, p, sc, q2 } = this; const UP = new THREE.Vector3(0, 1, 0);
    this.colliders.length = 0;
    this.cars.forEach((car, k) => {
      if (car.dead) { this.respawn(car, car.x + 1e4, car.z, 0, 1e9); car.dead = false; }
      const tp = this.types[car.t];
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), car.h);
      p.set(car.x, car.y, car.z); sc.set(1, 1, 1);
      m4.compose(p, q, sc);
      this.bodyMs[car.t].setMatrixAt(car.ti, m4); this.detMs[car.t].setMatrixAt(car.ti, m4); this.lampMs[car.t].setMatrixAt(car.ti, m4);
      const s = Math.sin(car.h), c = Math.cos(car.h);
      let wi = car.ti * 4;
      tp.axles.forEach((lz, ai) => {
        const R = ai && tp.Rr ? tp.Rr : tp.R;
        sc.set(R, R, R);
        for (const lx of [tp.track, -tp.track]) {
          p.set(car.x + c * lx + s * lz, car.y + R, car.z - s * lx + c * lz);
          q2.setFromAxisAngle(UP, car.h + (lx < 0 && tp.real ? Math.PI : 0));
          this.wheelMs[car.t].setMatrixAt(wi++, m4.compose(p, q2, sc));
        }
      });
      sc.set(1, 1, 1);
      for (const lz of [tp.half - 1.0, -(tp.half - 1.0)]) {
        const col = [car.x + s * lz, car.z + c * lz, tp.W + 0.12];
        col.isCar = true; col.onHit = (v) => { car.wait = 1.5 + Math.min(3, v * 0.3); car.v = 0; };
        this.colliders.push(col);
      }
    });
    for (const m of this.bodyMs) m.instanceMatrix.needsUpdate = true;
    for (const m of this.detMs) m.instanceMatrix.needsUpdate = true;
    for (const m of this.lampMs) m.instanceMatrix.needsUpdate = true;
    for (const m of this.wheelMs) m.instanceMatrix.needsUpdate = true;
  }
  // carros estacionados junto ao meio-fio (instanciados, com colisão)
  addParked(scene, world) {
    const map = world.map, T = map.meta.roadTypes, spots = [];
    const ok = new Set(['residential', 'tertiary', 'secondary', 'unclassified', 'living_street'].map((n) => T.indexOf(n)));
    let seed = 11; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    map.edges.forEach((e, ei) => {
      if (!ok.has(e.t)) return;
      const twoWayWide = !e.o && e.w >= 9, oneWay = e.o && e.w >= 6.5;
      if (!twoWayWide && !oneWay) return;
      const pts = world.edgePts[ei];
      let d = 0, total = 0;
      for (let k = 1; k < pts.length; k++) total += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
      let next = 12;
      for (let k = 1; k < pts.length; k++) {
        const seg = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
        d += seg;
        while (d >= next && next < total - 12) {
          const run = r() < 0.17;
          if (run) {
            const tx = (pts[k][0] - pts[k - 1][0]) / (seg || 1), tz = (pts[k][1] - pts[k - 1][1]) / (seg || 1);
            // mão dupla: lado direito; mão única: lado esquerdo
            const side = e.o ? 1 : -1, off = e.w / 2 - 1.0;
            const x = pts[k][0] - tx * (d - next) + tz * off * side, z = pts[k][1] - tz * (d - next) - tx * off * side;
            if (!world.isWater(x, z)) spots.push([x, z, Math.atan2(tx, tz) + (r() < 0.5 ? Math.PI : 0) * (e.o ? 0 : 0)]);
          }
          next += 5.8 + r() * 1.5;
        }
      }
    });
    const c = new THREE.Color(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    const H = world.HALF, TT = 7, groups = new Map();
    this.parkedGroups = [];
    for (const sp of spots) {
      const key = Math.min(TT - 1, Math.floor(((sp[0] + H) / (2 * H)) * TT)) * TT + Math.min(TT - 1, Math.floor(((sp[1] + H) / (2 * H)) * TT));
      if (!groups.has(key)) groups.set(key, []); groups.get(key).push(sp);
    }
    for (const list of groups.values()) {
      const g = new THREE.Group(); scene.add(g);
      let cx = 0, cz = 0; for (const sp of list) { cx += sp[0]; cz += sp[1]; }
      g.userData.c = [cx / list.length, cz / list.length];
      g.userData.r = Math.max(...list.map((sp) => Math.hypot(sp[0] - g.userData.c[0], sp[1] - g.userData.c[1])));
      this.addParkedGroup(g, world, list, r); this.parkedGroups.push(g);
    }
    this.parkedCount = spots.length;
  }
  // só desenha os estacionados perto da câmera
  updateParked(x, z, R = 170) {
    for (const g of this.parkedGroups || []) { const [cx, cz] = g.userData.c; g.visible = Math.hypot(cx - x, cz - z) - g.userData.r < R; }
  }
  addParkedGroup(scene, world, spots, r) {
    const byType = this.types.map(() => []);
    for (const sp of spots) {
      let t = this.pickT(r());
      if (CAR_TYPES[t]?.kind === 'van' && r() < 0.5) t = 0;
      byType[t].push(sp);
    }
    const c = new THREE.Color(), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), sc = new THREE.Vector3();

    byType.forEach((list, t) => {
      if (!list.length) return;
      const tp = this.types[t];
      const body = new THREE.InstancedMesh(tp.body, this.paintM, list.length);
      const det = new THREE.InstancedMesh(tp.detail, this.detailM, list.length);
      const wheels = new THREE.InstancedMesh(tp.wheel || this.wheelG, this.wheelMat, list.length * 4);
      const lamps = new THREE.InstancedMesh(tp.lamps, this.lampM, list.length);
      let w = 0;
      list.forEach(([x, z, h], k) => {
        const y = world.heightAt(x, z) + 0.1;
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), h); p.set(x, y, z); m4.compose(p, q, one);
        body.setMatrixAt(k, m4); det.setMatrixAt(k, m4); lamps.setMatrixAt(k, m4);
        body.setColorAt(k, c.set(pickWeighted(CAR_COLORS, r())[0]));
        const sn = Math.sin(h), cs = Math.cos(h);
        tp.axles.forEach((lz, ai) => {
          const R = ai && tp.Rr ? tp.Rr : tp.R; sc.set(R, R, R);
          for (const lx of [tp.track, -tp.track]) {
            const qq = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), h + (lx < 0 && tp.real ? Math.PI : 0));
            p.set(x + cs * lx + sn * lz, y + R, z - sn * lx + cs * lz); wheels.setMatrixAt(w++, m4.compose(p, qq, sc));
          }
        });
        for (const lz of [tp.half - 1.0, -(tp.half - 1.0)]) world.addCollider([x + sn * lz, z + cs * lz, tp.W + 0.1]);
      });
      lamps.frustumCulled = false; lamps.computeBoundingSphere(); scene.add(lamps);
      for (const m of [body, det, wheels]) { m.castShadow = m !== wheels; m.receiveShadow = true; m.computeBoundingSphere(); scene.add(m); }
    });
  }
  near(x, z) { return this.colliders.filter((c) => Math.abs(c[0] - x) < 4 && Math.abs(c[1] - z) < 4); }
}

