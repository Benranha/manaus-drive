import * as THREE from 'three';
import { pathLength, resample } from './route.js';
import { CARS } from './cars.js';

// Festival de Manaus: progresso salvo, cadeia de habilidades e eventos espalhados pelo Centro.
const SAVE = 'md-save-v2';
export const MEDALS = ['', 'Bronze', 'Prata', 'Ouro'];

export function loadSave() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(SAVE) || '{}'); } catch {}
  const old = (() => { try { return JSON.parse(localStorage.getItem('md-settings') || '{}'); } catch { return {}; } })();
  return {
    xp: 0, level: 1, cr: 5000, owned: ['camaro'], car: 'camaro', paint: {}, stripes: old.stripes ?? true,
    best: {}, boards: [], found: [], tutorial: 0, settings: { assist: old.assist ?? true, traffic: old.traffic ?? true, mute: false, gfx: null, cam: 0 },
    stats: { km: 0, races: 0, drift: 0 }, granted: [], unlockedAll: false,
    ...s,
  };
}

const LANDMARKS = ['Teatro Amazonas', 'Palácio da Justiça', 'Praça Cinco de Setembro (Praça da Saudade)', 'Praça do Congresso', 'Praça São Sebastião', 'Paço da Liberdade',
  'Catedral Metropolitana de Manaus - Nossa Senhora da Conceição', 'Praça Tenreiro Aranha', 'Praça Heliodoro Balbi', 'Centro Cultural Usina Chaminé', 'Praça Monte Cristo',
  'Praça Dom Pedro II', 'Mirante Lúcia Almeida', 'Igreja de Nossa Senhora de Aparecida;Igreja da Aparecida', 'Praça Osvaldo Cruz', 'Palacete Provincial', 'Mercado dos Pães',
  'Parque Jefferson Peres', 'Praça dos Remédios', 'Hotel Manaos', 'Jardim Santos Dumont', 'Praça Gonçalves Dias', 'Praça Bandeira Branca', 'Central Park', 'Acadêmia Amazonense de Letras',
  'San Sebastian cathedral', 'Edifício Garagem', 'Praça Nove de Novembro', 'Manaus Shopping Center', 'Praca dos Remédios'];
const SHORT = { 'Praça Cinco de Setembro (Praça da Saudade)': 'Praça da Saudade', 'Catedral Metropolitana de Manaus - Nossa Senhora da Conceição': 'Catedral da Matriz',
  'Igreja de Nossa Senhora de Aparecida;Igreja da Aparecida': 'Igreja da Aparecida', 'San Sebastian cathedral': 'Igreja de São Sebastião', 'Acadêmia Amazonense de Letras': 'Academia Amazonense de Letras',
  'Praca dos Remédios': 'Praça dos Remédios' };
export const short = (n) => SHORT[n] || n;

export class Festival {
  constructor({ scene, world, router, audio, ui, save }) {
    Object.assign(this, { scene, world, router, audio, ui, save });
    this.chain = null; this.event = null; this.markers = []; this.t = 0;
    this.nearMissed = new Map();
    this.buildEvents();
    this.buildBoards();
    this.lastImpact = 0;
  }
  persist() { try { localStorage.setItem(SAVE, JSON.stringify(this.save)); } catch {} }
  xpFor(l) { return 2500 + l * 750; }
  addXP(n) {
    const s = this.save;
    s.xp += Math.round(n);
    while (s.xp >= this.xpFor(s.level)) {
      s.xp -= this.xpFor(s.level); s.level++;
      const cr = 6000 + s.level * 1000;
      s.cr += cr;
      this.ui.levelUp(s.level, cr);
      this.audio.fanfare?.();
    }
    this.ui.profile(s, this.xpFor(s.level));
    this.persist();
  }
  addCR(n) { this.save.cr += Math.round(n); this.ui.profile(this.save, this.xpFor(this.save.level)); this.persist(); }

  // ---------------- eventos ----------------
  snap(x, z) { const r = this.world.nearestRoad(x, z, 6) || this.world.nearestRoad(x, z, 0); return r ? [r.x, r.z, r.heading] : [x, z, 0]; }
  poi(n) { return this.world.map.meta.pois[n]; }
  buildEvents() {
    const R = this.router, ev = [];
    const race = (id, name, sub, wps, loop = false) => {
      const pts = [];
      for (let k = 1; k < wps.length; k++) {
        const a = wps[k - 1], b = wps[k];
        const p = R.path(a[0], a[1], b[0], b[1]);
        if (!p) return;
        pts.push(...(pts.length ? p.slice(1) : p));
      }
      if (pts.length < 2) return;
      const L = pathLength(pts);
      const cps = resample(pts, 120).slice(1);
      // metas: ouro ~ 62 km/h de média no Centro, prata 50, bronze 40
      const gold = L / 17.2, silver = L / 13.9, bronze = L / 11.1;
      ev.push({ id, type: 'race', name, sub, pts, cps, L, loop, targets: [bronze, silver, gold], start: (() => { // largada alguns metros já dentro da rota (o início do trecho pode ser ponta de rua)
        let k = 1; while (k < pts.length - 1 && Math.hypot(pts[k][0] - pts[0][0], pts[k][1] - pts[0][1]) < 9) k++;
        const a = pts[k - 1], b = pts[k], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, d0 = Math.hypot(a[0] - pts[0][0], a[1] - pts[0][1]), t = Math.min(1, Math.max(0, (9 - d0) / L));
        const x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t, h = Math.atan2(b[0] - a[0], b[1] - a[1]);
        return { x, z, h }; })() });
    };
    const P = (n) => this.poi(n);
    const L = (...names) => names.map((n) => (typeof n === 'string' ? P(n) : n)).filter(Boolean);
    race('tour', 'Tour do Centro', 'Circuito pelos marcos históricos', L('Teatro Amazonas', 'Palácio da Justiça', 'Praça Cinco de Setembro (Praça da Saudade)', 'Praça do Congresso',
      'Paço da Liberdade', 'Catedral Metropolitana de Manaus - Nossa Senhora da Conceição', 'Praça Tenreiro Aranha', 'Praça Heliodoro Balbi', 'Teatro Amazonas'), true);
    race('porto', 'Descida ao Porto', 'Do Teatro Amazonas ao Mirante, na beira do Rio Negro', L('Teatro Amazonas', [-292, -796], 'Paço da Liberdade', 'Mirante Lúcia Almeida'));
    race('getulio', 'Sprint Getúlio Vargas', 'A avenida inteira, de ponta a ponta', L([336, -1250], [305, -700], [311, -91], 'Praça Heliodoro Balbi'));
    race('aparecida', 'Circuito da Aparecida', 'Ruas estreitas do bairro vizinho', L('Igreja de Nossa Senhora de Aparecida;Igreja da Aparecida', 'Praça Bandeira Branca', 'Colégio Militar de Manaus',
      'Praça Cinco de Setembro (Praça da Saudade)', 'Igreja de Nossa Senhora de Aparecida;Igreja da Aparecida'), true);
    race('sete', 'Sprint Sete de Setembro', 'Atravessando o Centro até a Usina Chaminé', L('Praça Dom Pedro II', 'Praça Osvaldo Cruz', 'Praça Gonçalves Dias', 'Centro Cultural Usina Chaminé'));
    // radares de velocidade nas retas mais longas
    const radar = (id, name, x, z) => { const [sx, sz] = this.snap(x, z); ev.push({ id, type: 'radar', name, x: sx, z: sz, targets: [90, 125, 160] }); };
    radar('r-getulio', 'Radar · Av. Getúlio Vargas', 305, -1030);
    radar('r-sete', 'Radar · Av. Sete de Setembro', 400, 8);
    radar('r-ramos', 'Radar · Rua Ramos Ferreira', 393, -710);
    radar('r-malcher', 'Radar · Av. Leonardo Malcher', -113, -965);
    radar('r-antony', 'Radar · Rua Luiz Antony', -483, -362);
    radar('r-major', 'Radar · Rua Major Gabriel', 740, -850);
    // zonas de drift
    const drift = (id, name, x, z, r) => { const [sx, sz] = this.snap(x, z); ev.push({ id, type: 'drift', name, x: sx, z: sz, r, targets: [5000, 14000, 30000] }); };
    drift('d-saudade', 'Zona de Drift · Praça da Saudade', -292, -760, 85);
    drift('d-congresso', 'Zona de Drift · Praça do Congresso', -82, -660, 75);
    drift('d-chamine', 'Zona de Drift · Usina Chaminé', 640, 430, 80);
    this.events = ev;
    for (const e of ev) this.addMarker(e);
    // descobertas
    this.discover = LANDMARKS.map((n) => ({ n, p: this.poi(n) })).filter((d) => d.p);
  }
  addMarker(e) {
    const col = e.type === 'race' ? 0xff3d7f : e.type === 'radar' ? 0x2fa8ff : 0xb44dff;
    const g = new THREE.Group();
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(e.type === 'radar' ? 1.6 : 3.2, e.type === 'radar' ? 1.6 : 3.2, 70, 24, 1, true), beamMat(col));
    beam.position.y = 35;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(e.type === 'drift' ? 5.5 : 4.2, 0.16, 6, 40), new THREE.MeshBasicMaterial({ color: col, fog: false }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.35;
    const icon = new THREE.Sprite(new THREE.SpriteMaterial({ map: iconTex(e.type, col), depthTest: false, fog: false, transparent: true }));
    icon.scale.set(5, 5, 1); icon.position.y = 9; icon.renderOrder = 5;
    g.add(beam, ring, icon);
    const x = e.type === 'race' ? e.start.x : e.x, z = e.type === 'race' ? e.start.z : e.z;
    g.position.set(x, this.world.heightAt(x, z), z);
    if (e.type === 'radar') ring.visible = false;
    this.scene.add(g);
    e.marker = g; e.mx = x; e.mz = z;
  }
  buildBoards() {
    // placas bônus (como as de Forza): 30 pela cidade, longe umas das outras
    let s = 7; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const map = this.world.map, T = map.meta.roadTypes, ok = new Set(['primary', 'secondary', 'tertiary', 'residential', 'unclassified'].map((n) => T.indexOf(n)));
    const pos = [];
    for (let tries = 0; tries < 4000 && pos.length < 30; tries++) {
      const e = map.edges[Math.floor(r() * map.edges.length)];
      if (!ok.has(e.t) || e.p.length < 4) continue;
      const k = Math.floor(r() * (e.p.length / 2 - 1)) * 2, t = 0.3 + r() * 0.4;
      const ax = e.p[k], az = e.p[k + 1], bx = e.p[k + 2], bz = e.p[k + 3], L = Math.hypot(bx - ax, bz - az);
      if (L < 20) continue;
      const tx = (bx - ax) / L, tz = (bz - az) / L, side = r() < 0.5 ? 1 : -1, off = e.w / 2 - 0.4;
      const x = ax + (bx - ax) * t + tz * off * side, z = az + (bz - az) * t - tx * off * side;
      if (this.world.isWater(x, z) || pos.some((p) => Math.hypot(p.x - x, p.z - z) < 140)) continue;
      pos.push({ id: pos.length, x, z, h: Math.atan2(tx, tz) });
    }
    const tex = boardTex();
    const panel = new THREE.BoxGeometry(2.4, 1.4, 0.08); panel.translate(0, 1.9, 0);
    const legs = new THREE.BoxGeometry(0.08, 1.3, 0.08);
    this.boards = pos.map((p) => {
      const g = new THREE.Group();
      const mats = [new THREE.MeshStandardMaterial({ color: 0xff7a1a }), new THREE.MeshStandardMaterial({ color: 0xff7a1a }), new THREE.MeshStandardMaterial({ color: 0xff7a1a }),
        new THREE.MeshStandardMaterial({ color: 0xff7a1a }), new THREE.MeshStandardMaterial({ map: tex, emissive: 0xff5a00, emissiveIntensity: 0.25 }), new THREE.MeshStandardMaterial({ map: tex, emissive: 0xff5a00, emissiveIntensity: 0.25 })];
      g.add(new THREE.Mesh(panel, mats));
      for (const lx of [-0.9, 0.9]) { const l = new THREE.Mesh(legs, new THREE.MeshStandardMaterial({ color: 0x333333 })); l.position.set(lx, 0.65, 0); g.add(l); }
      g.position.set(p.x, this.world.heightAt(p.x, p.z), p.z); g.rotation.y = p.h;
      g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      this.scene.add(g);
      const found = this.save.boards.includes(p.id);
      g.visible = !found;
      return { ...p, g, found, fly: 0, v: new THREE.Vector3(), w: 0 };
    });
  }
  boardCount() { return this.boards.filter((b) => b.found).length; }

  // ---------------- cadeia de habilidades ----------------
  skill(name, pts, kind) {
    if (this.event && this.event.type === 'race' && this.event.state === 'count') return;
    let c = this.chain;
    if (!c) c = this.chain = { pts: 0, mult: 1, idle: 0, last: null, label: '', count: 0 };
    if (c.last !== kind || kind === 'near') { c.mult = Math.min(10, +(c.mult + (c.count ? 0.15 : 0)).toFixed(2)); c.count++; }
    c.last = kind; c.idle = 0; c.pts += pts; c.label = name;
    this.ui.chain(c);
  }
  updateSkills(dt, veh, traffic, trafficOn) {
    const kmh = veh.kmh;
    const beta = Math.abs(Math.atan2(veh.v, Math.abs(veh.u) + 0.01));
    // derrapagem
    if (beta > 0.17 && kmh > 28 && veh.u > 0) {
      const p = dt * (beta * 57.3) * kmh * 0.9;
      this.skill(beta > 0.5 ? 'DERRAPAGEM ÉPICA' : beta > 0.3 ? 'GRANDE DERRAPAGEM' : 'DERRAPAGEM', p, 'drift');
      if (this.event?.type === 'drift' && this.event.state === 'run') this.event.score += p;
      this.save.stats.drift += dt;
    }
    // alta velocidade
    if (kmh > 140) this.skill(kmh > 220 ? 'VELOCIDADE MÁXIMA' : 'ALTA VELOCIDADE', dt * (kmh - 110) * 4, 'speed');
    // quase-batidas no trânsito
    if (trafficOn && kmh > 45) {
      const fx = Math.sin(veh.heading), fz = Math.cos(veh.heading);
      for (const c of traffic.cars) {
        const dx = c.x - veh.x, dz = c.z - veh.z;
        if (Math.abs(dx) > 6 || Math.abs(dz) > 6) continue;
        const along = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx);
        if (Math.abs(along) < 2.6 && side > 1.6 && side < 2.9 && !(this.nearMissed.get(c) > this.t)) {
          this.nearMissed.set(c, this.t + 4);
          this.skill('QUASE!', 320 + kmh * 2, 'near');
          this.audio.whoosh?.();
        }
      }
    }
    // batida quebra a cadeia
    const c = this.chain;
    if (c && veh.impact > this.lastImpact + 0.18 && veh.impact > 0.25) {
      this.ui.chainEnd(c, false);
      this.chain = null;
    } else if (c) {
      c.idle += dt;
      if (c.idle > 3.2) {
        const total = Math.round(c.pts * c.mult);
        this.ui.chainEnd(c, true, total);
        this.addXP(total * 0.25); this.addCR(total * 0.6);
        this.chain = null;
        this.audio.chime?.();
      } else this.ui.chain(c);
    }
    this.lastImpact = veh.impact;
  }

  // ---------------- laço ----------------
  update(dt, veh, ctx) {
    this.t += dt;
    const kmh = veh.kmh;
    this.save.stats.km += (Math.abs(veh.u) * dt) / 1000;
    const E = this.event;
    // marcadores pulsam; o do evento atual some
    for (const e of this.events) {
      e.marker.visible = !E || E === e && E.type !== 'race';
      e.marker.children[2].material.opacity = 0.75 + 0.25 * Math.sin(this.t * 3);
      // o feixe some quando o carro está dentro dele (não ofusca a tela)
      const d = Math.hypot(e.mx - veh.x, e.mz - veh.z);
      e.marker.children[0].material.opacity = 0.55 * Math.min(1, Math.max(0.08, (d - 5) / 30));
    }
    // placas bônus
    for (const b of this.boards) {
      if (b.found && b.fly > 0) {
        b.fly -= dt; b.g.position.addScaledVector(b.v, dt); b.v.y -= 9.8 * dt; b.g.rotation.x += b.w * dt; b.g.rotation.z += b.w * 0.6 * dt;
        if (b.fly <= 0) b.g.visible = false;
        continue;
      }
      if (b.found) continue;
      if (Math.abs(b.x - veh.x) < 3.2 && Math.abs(b.z - veh.z) < 3.2 && Math.hypot(b.x - veh.x, b.z - veh.z) < 3.0) {
        b.found = true; b.fly = 1.6; this.save.boards.push(b.id);
        const sp = Math.max(6, Math.abs(veh.u));
        b.v.set(Math.sin(veh.heading) * sp * 0.8, 4 + sp * 0.15, Math.cos(veh.heading) * sp * 0.8); b.w = 6 + Math.random() * 6;
        this.audio.smash?.();
        const n = this.boardCount();
        this.ui.notify(`PLACA BÔNUS ${n}/${this.boards.length}`, '+600 XP · +1.500 créditos', '#ff7a1a');
        this.addXP(600); this.addCR(1500);
        if (n === this.boards.length) this.ui.notify('TODAS AS PLACAS!', '+25.000 créditos', '#ffc533'), this.addCR(25000);
      }
    }
    // descobertas
    for (const d of this.discover) {
      if (this.save.found.includes(d.n)) continue;
      if (Math.hypot(d.p[0] - veh.x, d.p[1] - veh.z) < 45) {
        this.save.found.push(d.n);
        this.ui.notify(`DESCOBERTA: ${short(d.n).toUpperCase()}`, '+800 XP', '#3ddc97');
        this.addXP(800);
      }
    }
    if (!E) {
      // radares sempre ativos
      for (const e of this.events) {
        if (e.type !== 'radar') continue;
        const d = Math.hypot(e.x - veh.x, e.z - veh.z);
        if (d < 8 && !(e.cool > this.t)) {
          e.cool = this.t + 3;
          const stars = e.targets.filter((t) => kmh >= t).length, best = this.save.best[e.id]?.v || 0;
          if (kmh > best) {
            const prev = this.save.best[e.id]?.stars || 0;
            this.save.best[e.id] = { v: kmh, stars: Math.max(prev, stars) };
            const gain = Math.max(0, stars - prev);
            if (gain) { this.addXP(gain * 700); this.addCR(gain * 2000); }
            this.persist();
          }
          this.ui.radar(e.name, kmh, stars, this.save.best[e.id]?.v || kmh);
          this.audio.camera?.();
        }
      }
      // zonas de drift: entrar começa a contar
      for (const e of this.events) {
        if (e.type !== 'drift') continue;
        if (Math.hypot(e.x - veh.x, e.z - veh.z) < e.r * 0.5) { this.event = { ...e, ref: e, state: 'run', score: 0, time: 0 }; this.ui.zone(this.event); break; }
      }
      // corridas: parar dentro do anel oferece o botão
      let offer = null;
      for (const e of this.events) if (e.type === 'race' && Math.hypot(e.mx - veh.x, e.mz - veh.z) < 7 && kmh < 30) offer = e;
      this.ui.offer(offer);
    } else if (E.type === 'drift') {
      E.time += dt;
      const d = Math.hypot(E.x - veh.x, E.z - veh.z);
      this.ui.zone(E);
      if (d > E.r) this.finishDrift();
    } else if (E.type === 'race') this.updateRace(dt, veh, ctx);
  }
  finishDrift() {
    const E = this.event; this.event = null;
    const score = Math.round(E.score), stars = E.targets.filter((t) => score >= t).length;
    const prev = this.save.best[E.id] || { v: 0, stars: 0 };
    if (score > prev.v) {
      this.save.best[E.id] = { v: score, stars: Math.max(prev.stars, stars) };
      const gain = Math.max(0, stars - prev.stars);
      if (gain) { this.addXP(gain * 900); this.addCR(gain * 2500); }
      this.persist();
    }
    this.ui.zone(null, { name: E.name, score, stars, best: this.save.best[E.id].v });
  }

  // ---------------- corrida ----------------
  startRace(e, veh, ctx) {
    this.ui.offer(null);
    veh.place(e.start.x, e.start.z, e.start.h);
    ctx.resetCamera?.();
    this.event = { ...e, ref: e, state: 'count', t: 0, count: 3.2, idx: 0, splits: [] };
    this.chain = null;
    this.ui.route(e.pts);
    this.ui.race(this.event, veh);
    this.gates(e);
  }
  gates(e) {
    if (!this.gateGroup) {
      this.gateGroup = new THREE.Group(); this.scene.add(this.gateGroup);
      const mk = (op) => {
        const g = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color: 0xff3d7f, transparent: true, opacity: op, fog: false, depthWrite: false });
        const post = new THREE.BoxGeometry(0.35, 5, 0.35);
        for (const x of [-5.5, 5.5]) { const p = new THREE.Mesh(post, m); p.position.set(x, 2.5, 0); g.add(p); }
        const bar = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.6, 0.35), m); bar.position.y = 5; g.add(bar);
        const flag = new THREE.Mesh(new THREE.PlaneGeometry(11, 4.4), new THREE.MeshBasicMaterial({ map: chevronTex(), transparent: true, opacity: op * 0.55, side: THREE.DoubleSide, depthWrite: false, fog: false }));
        flag.position.y = 2.5; g.add(flag);
        return g;
      };
      this.gNext = mk(0.95); this.gAfter = mk(0.3);
      this.gateGroup.add(this.gNext, this.gAfter);
    }
    this.gateGroup.visible = true;
  }
  placeGates() {
    const E = this.event, cps = E.cps;
    for (const [g, i] of [[this.gNext, E.idx], [this.gAfter, E.idx + 1]]) {
      const c = cps[i];
      g.visible = !!c;
      if (!c) continue;
      g.position.set(c.x, this.world.heightAt(c.x, c.z), c.z); g.rotation.y = c.h;
      const fin = i === cps.length - 1;
      g.children.forEach((m) => m.material.color?.set(fin ? 0xffc533 : 0xff3d7f));
    }
  }
  updateRace(dt, veh, ctx) {
    const E = this.event;
    if (E.state === 'count') {
      const before = Math.ceil(E.count);
      E.count -= dt;
      veh.u = 0; veh.v = 0; veh.r = 0;
      if (Math.ceil(E.count) !== before && E.count > 0) this.audio.beep(660);
      if (E.count <= 0) { E.state = 'run'; this.audio.beep(1320); }
      this.placeGates();
      this.ui.race(E, veh);
      return;
    }
    if (E.state !== 'run') return;
    E.t += dt;
    const c = E.cps[E.idx];
    const d = Math.hypot(c.x - veh.x, c.z - veh.z);
    if (d < 11) {
      E.idx++;
      E.splits.push(E.t);
      if (E.idx >= E.cps.length) return this.finishRace(veh);
      this.audio.beep(988);
    }
    this.placeGates();
    this.ui.race(E, veh);
  }
  finishRace() {
    const E = this.event; E.state = 'done';
    this.gateGroup.visible = false;
    this.ui.route(null);
    const t = E.t, medal = E.targets.filter((x) => t <= x).length;
    const prev = this.save.best[E.id] || { t: 0, medal: 0 };
    const record = !prev.t || t < prev.t;
    if (record) this.save.best[E.id] = { t, medal: Math.max(medal, prev.medal || 0) };
    const cr = [900, 2500, 4500, 8000][medal] + Math.round(E.L / 4), xp = [500, 1200, 2000, 3200][medal];
    this.save.stats.races++;
    this.addXP(xp); this.addCR(cr);
    this.audio.fanfare?.();
    this.event = null;
    this.ui.race(null);
    this.ui.result({ name: E.name, t, medal, record, best: this.save.best[E.id].t, targets: E.targets, cr, xp, id: E.id });
    this.persist();
  }
  abort() {
    if (!this.event) return;
    if (this.gateGroup) this.gateGroup.visible = false;
    this.ui.route(null); this.ui.race(null); this.ui.zone(null);
    this.event = null;
  }
  // custo e posse dos carros
  buy(id) {
    const c = CARS.find((x) => x.id === id);
    if (!c || this.save.owned.includes(id) || this.save.cr < c.price) return false;
    this.save.cr -= c.price; this.save.owned.push(id); this.persist();
    this.ui.profile(this.save, this.xpFor(this.save.level));
    return true;
  }
}

// ---------------- texturas pequenas ----------------
function beamMat(col) {
  const cv = document.createElement('canvas'); cv.width = 4; cv.height = 128;
  const g = cv.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0.9)');
  g.fillStyle = gr; g.fillRect(0, 0, 4, 128);
  const t = new THREE.CanvasTexture(cv);
  return new THREE.MeshBasicMaterial({ color: col, map: t, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
}
function iconTex(type, col) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  g.fillStyle = '#' + new THREE.Color(col).getHexString(); g.beginPath(); g.arc(64, 64, 56, 0, Math.PI * 2); g.fill();
  g.lineWidth = 6; g.strokeStyle = '#fff'; g.stroke();
  g.fillStyle = '#fff'; g.strokeStyle = '#fff';
  if (type === 'race') { // bandeira quadriculada
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) if ((i + j) % 2 === 0) g.fillRect(38 + i * 14, 36 + j * 14, 14, 14);
    g.strokeRect(38, 36, 56, 42); g.fillRect(34, 36, 5, 58);
  } else if (type === 'radar') { // câmera
    g.fillRect(34, 50, 46, 30); g.beginPath(); g.moveTo(80, 58); g.lineTo(96, 48); g.lineTo(96, 82); g.lineTo(80, 72); g.fill();
  } else { // pneu derrapando
    g.lineWidth = 9; g.beginPath(); g.arc(64, 64, 22, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 5; for (const a of [0.6, 1.0, 1.4]) { g.beginPath(); g.arc(64, 64, 34 + a * 4, Math.PI * (0.8 + a * 0.1), Math.PI * (1.25 + a * 0.1)); g.stroke(); }
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function boardTex() {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 150;
  const g = cv.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 256, 150); gr.addColorStop(0, '#ff9a2e'); gr.addColorStop(1, '#ff4f1a');
  g.fillStyle = gr; g.fillRect(0, 0, 256, 150);
  g.fillStyle = '#fff'; g.font = 'italic 900 46px Arial'; g.textAlign = 'center'; g.fillText('MANAUS', 128, 66); g.font = 'italic 900 34px Arial'; g.fillText('DRIVE', 128, 106);
  g.strokeStyle = '#fff'; g.lineWidth = 6; g.strokeRect(8, 8, 240, 134);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function chevronTex() {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 112;
  const g = cv.getContext('2d'); g.fillStyle = '#fff';
  // setas para cima: "passe por aqui"
  for (const y of [8, 50]) { g.beginPath(); g.moveTo(88, y + 40); g.lineTo(128, y); g.lineTo(168, y + 40); g.lineTo(168, y + 54); g.lineTo(128, y + 16); g.lineTo(88, y + 54); g.fill(); }
  return new THREE.CanvasTexture(cv);
}
