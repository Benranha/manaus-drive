import { CAR_DIM } from './car.js';

// Física de carro (modelo de bicicleta com pneus não lineares), tração traseira.
// Camaro SS: V8 6.2 LT1, 455 cv, 617 N·m, 8 marchas, ~1700 kg.
const G = 9.81;
const P = {
  mass: 1700, a: 1.38, b: 1.43, h: 0.5, Iz: 2900,
  gears: [4.56, 2.97, 2.08, 1.69, 1.27, 1.0, 0.85, 0.65], final: 2.77, rev: 3.38, eff: 0.88,
  rw: CAR_DIM.wheelR, idle: 750, redline: 6500, cd: 0.47, rr: 14,
  muRoad: 1.1, muOff: 0.78, brake: 19500, steerMax: 0.62, rearGrip: 1.1, rearStiff: 1.45,
};
const torque = (rpm) => {
  // LT1: ~617 N·m a 4400 rpm, 455 cv a 6000 rpm
  const pts = [[700, 380], [1500, 470], [2500, 545], [3500, 595], [4400, 617], [5200, 600], [6000, 538], [6600, 470], [7000, 0]];
  for (let k = 1; k < pts.length; k++) if (rpm <= pts[k][0]) {
    const t = (rpm - pts[k - 1][0]) / (pts[k][0] - pts[k - 1][0]); return pts[k - 1][1] + t * (pts[k][1] - pts[k - 1][1]);
  }
  return 0;
};
const tireF = (alpha, Fz, mu) => mu * Fz * Math.sin(1.55 * Math.atan(9.5 * alpha - 0.9 * (9.5 * alpha - Math.atan(9.5 * alpha))));

const SLOPE_MAX = 0.65; // ~33 graus
export class Vehicle {
  constructor(world) {
    this.world = world;
    this.x = 0; this.z = 0; this.heading = 0; // heading: 0 = +Z
    this.u = 0; this.v = 0; this.r = 0;     // vel. longitudinal, lateral, guinada
    this.P = { ...P }; this.power = 1;
    this.steer = 0; this.gear = 1; this.rpm = this.P.idle; this.shiftT = 0;
    this.ax = 0; this.ay = 0; this.slip = 0; this.wheelSpin = 0; this.reverse = false;
    this.y = 0; this.pitch = 0; this.roll = 0; this.bodyPitch = 0; this.bodyRoll = 0;
    this.wheelRot = 0; this.wheelH = [0, 0, 0, 0]; this.impact = 0; this.onRoad = true;
    this.assist = true; this.driveMode = 'auto'; this._tmp = [];
    this.P = { ...P }; this.power = 1;
  }
  // troca o carro: massa, potência, aderência, tração
  setSpec(spec = {}) { this.P = { ...P, ...(spec.phys || {}) }; this.power = spec.phys?.power ?? 1; }
  place(x, z, heading) {
    this.x = x; this.z = z; this.heading = heading; this.u = this.v = this.r = 0; this.gear = 1; this.reverse = false; this.updateHeight(1);
  }
  get speed() { return Math.hypot(this.u, this.v); }
  get kmh() { return Math.abs(this.u) * 3.6; }

  update(dt, inp) {
    const n = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / n;
    for (let k = 0; k < n; k++) this.step(h, inp);
    this.updateHeight(dt);
  }

  step(dt, inp) {
    const W = this.world;
    const spd = Math.abs(this.u);
    // direção mais leve em alta velocidade (jogável no toque)
    let maxSteer = this.P.steerMax / (1 + spd / 8.5);
    // direção assistida: o volante todo virado pede só a curva que o pneu aguenta
    if (this.assist && spd > 6) {
      const muA = W.onRoad(this.x, this.z) ? this.P.muRoad : this.P.muOff;
      maxSteer = Math.min(maxSteer, Math.atan((this.P.a + this.P.b) * 1.0 * muA * G / (spd * spd)) + 0.035);
    }
    let target = inp.steer * maxSteer;
    // contra-esterço assistido: só quando a traseira escapa de verdade,
    // e aponta as rodas para onde o carro está indo (nunca soma na curva)
    if (this.assist && spd > 4) {
      const sg = Math.sign(this.u) || 1;
      const ar = Math.atan2(this.v - this.P.b * this.r, spd);
      const k = Math.max(0, Math.min(0.85, (Math.abs(ar) - 0.1) / 0.14));
      if (k > 0) target += (Math.atan2(this.v + this.P.a * this.r, spd) * sg - target) * k;
    }
    const rate = (Math.abs(target) < Math.abs(this.steer) ? 6 : 4.2);
    this.steer += Math.max(-rate * dt, Math.min(rate * dt, target - this.steer));

    this.onRoad = W.onRoad(this.x, this.z);
    const mu = this.onRoad ? this.P.muRoad : this.P.muOff;

    // ---- câmbio automático ----
    let throttle = inp.throttle, brake = inp.brake;
    if (!this.reverse && brake > 0.1 && this.u < 0.6 && throttle < 0.1) { this.reverse = true; }
    if (this.reverse && throttle > 0.1 && this.u > -0.6) { this.reverse = false; }
    if (this.reverse) { const t = throttle; throttle = brake; brake = t; }
    const ratio = this.reverse ? -this.P.rev : this.P.gears[this.gear - 1];
    const wheelRpm = (Math.abs(this.u) / this.P.rw) * 60 / (2 * Math.PI);
    let rpm = Math.max(this.P.idle, wheelRpm * Math.abs(ratio) * this.P.final);
    // patinagem: em 1ª com muito acelerador o motor sobe de giro
    if (spd < 8 && throttle > 0.5 && !this.reverse) rpm = Math.max(rpm, 2400 + 3000 * throttle * (1 - spd / 8));
    this.shiftT -= dt;
    if (!this.reverse && this.shiftT <= 0) {
      const up = this.P.redline - 600 - (1 - throttle) * 3000, down = 1500 + throttle * 1700;
      if (rpm > up && this.gear < 8) { this.gear++; this.shiftT = 0.22; }
      else if (rpm < down && this.gear > 1) { this.gear--; this.shiftT = 0.22; }
    }
    if (this.reverse) this.gear = 1;
    this.rpm += (Math.min(rpm, this.P.redline + 150) - this.rpm) * Math.min(1, dt * 14);

    // ---- forças ----
    const L = this.P.a + this.P.b;
    // transferência de carga limitada (num rodopio a aceleração medida explode)
    const axL = Math.max(-1.3 * G, Math.min(1.0 * G, this.ax));
    const Fz_f = Math.max(this.P.mass * G * 0.12, this.P.mass * G * this.P.b / L - this.P.mass * axL * this.P.h / L);
    const Fz_r = Math.max(this.P.mass * G * 0.12, this.P.mass * G * this.P.a / L + this.P.mass * axL * this.P.h / L);
    let drive = 0;
    if (this.shiftT < 0.12) drive = throttle * this.power * torque(Math.min(this.rpm, this.P.redline) * (6500 / this.P.redline)) * ratio * this.P.final * this.P.eff / this.P.rw;
    if (this.rpm >= this.P.redline && !this.reverse) drive *= 0.2;
    if (this.reverse && this.u < -8.5) drive = 0;
    // controle de tração
    // modo de tração: 'auto' usa a do carro; traseira, integral ou dianteira mudam o reparte do torque
    const dm = this.driveMode === 'auto' || !this.driveMode ? (this.P.awd ? 'awd' : 'rwd') : this.driveMode;
    const fShare = dm === 'fwd' ? 1 : dm === 'awd' ? 0.42 : 0;
    const maxRear = fShare >= 1 ? mu * Fz_f : fShare > 0 ? Math.min(mu * Fz_r / (1 - fShare), mu * Fz_f / fShare) * 0.97 : mu * Fz_r;
    this.dm = dm;
    // controle de tração: deixa sobrar aderência lateral para a curva
    if (this.assist && !inp.handbrake) {
      const lat = Math.min(0.92, this.latUseR || 0);
      const cap = maxRear * Math.min(0.98, Math.sqrt(1 - lat * lat)) * (spd > 6 && Math.abs(this.steer) > 0.03 ? 0.8 : 1);
      drive = Math.max(-cap, Math.min(cap, drive));
    }
    const sgnU = Math.sign(this.u) || 1;
    let brakeF = brake * this.P.brake * (Math.abs(this.u) > 0.05 ? sgnU : 0);
    const roll = (this.P.cd * Math.abs(this.u)) * this.u + Math.sign(this.u) * Math.min(1, Math.abs(this.u)) * 210 * (this.onRoad ? 1 : 2.6) + (Math.abs(this.u) < 0.4 ? this.u * 400 * (throttle < 0.05 ? 1 : 0) : 0);
    const slope = -this.P.mass * G * Math.sin(this.pitch);

    let Fx_r = drive * (1 - fShare) - brakeF * 0.4 - (inp.handbrake ? sgnU * 2800 * (Math.abs(this.u) > 0.3 ? 1 : 0) : 0);
    const Fx_f = drive * fShare - brakeF * 0.6;

    let Fy_f, Fy_r;
    const low = spd < 2.5;
    if (!low) {
      const af = Math.atan2(this.v + this.P.a * this.r, Math.abs(this.u)) - this.steer * sgnU;
      const ar = Math.atan2(this.v - this.P.b * this.r, Math.abs(this.u));
      const usedF = Math.min(0.97, Math.abs(drive * fShare) / (mu * Fz_f));
      Fy_f = -tireF(af, Fz_f, mu) * Math.sqrt(1 - usedF * usedF);
      // círculo de atrito na traseira
      let muR = mu * (inp.handbrake ? 0.5 : 1);
      const used = Math.min(0.97, Math.abs(Fx_r) / (muR * Fz_r));
      const latCap = Math.sqrt(1 - used * used);
      Fy_r = -tireF(ar * this.P.rearStiff, Fz_r, muR * this.P.rearGrip) * latCap;
      this.latUseR = Math.abs(Fy_r) / (muR * this.P.rearGrip * Fz_r);
      if (Math.abs(Fx_r) > muR * Fz_r) Fx_r = Math.sign(Fx_r) * muR * Fz_r;
      this.slip = Math.max(Math.abs(ar) * 2.2, Math.abs(af) * 1.6, (used > 0.9 || usedF > 0.9) && throttle > 0.6 ? 0.6 : 0, inp.handbrake && spd > 5 ? 0.8 : 0, brake > 0.9 && spd > 12 ? 0.35 : 0);
      if (Fy_f !== Fy_f) Fy_f = 0;
    } else {
      Fy_f = 0; Fy_r = 0; this.latUseR = 0; this.slip = throttle > 0.8 && !this.reverse ? 0.4 : 0;
    }
    const cs = Math.cos(this.steer), sn = Math.sin(this.steer);
    const fx = Fx_r + Fx_f * cs - Fy_f * sn - roll + slope;
    const fy = Fy_r + Fy_f * cs + Fx_f * sn;
    const prevU = this.u;
    this.u += (fx / this.P.mass + this.v * this.r) * dt;
    if (low) {
      // modelo cinemático em baixa velocidade (estável)
      this.v *= Math.max(0, 1 - dt * 8);
      this.r = (this.u * Math.tan(this.steer)) / L;
      if (Math.abs(this.u) < 0.05 && throttle < 0.05 && brake < 0.05) this.u *= 0.9;
    } else {
      this.v += (fy / this.P.mass - this.u * this.r) * dt;
      this.r += ((this.P.a * (Fy_f * cs + Fx_f * sn) - this.P.b * Fy_r) / this.P.Iz) * dt;
      // estabilidade: só freia a guinada que passa da geometria (sobre-esterço)
      if (this.assist && !inp.handbrake) {
        // guinada que o volante pede, limitada ao que o pneu aguenta
        const rmax = (mu * G) / Math.max(3, Math.abs(this.u));
        const rg = Math.max(-rmax, Math.min(rmax, (this.u * Math.tan(this.steer)) / L));
        const ex = this.r - rg;
        if (Math.abs(this.r) > Math.abs(rg) * 1.1 + 0.03 || Math.sign(this.r) !== Math.sign(rg)) {
          this.r -= ex * Math.min(1, dt * 5);
          this.v *= 1 - Math.min(1, dt * 1.5) * Math.min(1, Math.abs(ex) * 3);
        }
      }
    }
    // freio não inverte o sentido
    if (brake > 0 && Math.sign(prevU) !== Math.sign(this.u) && Math.abs(prevU) < 1.5 && throttle < 0.05) this.u = 0;
    this.ax += ((this.u - prevU) / dt - this.ax) * Math.min(1, dt * 6);
    this.ay += ((this.u * this.r) - this.ay) * Math.min(1, dt * 6);

    // ---- integra posição ----
    this.heading += this.r * dt;
    const sh = Math.sin(this.heading), ch = Math.cos(this.heading);
    const vx = sh * this.u + ch * this.v, vz = ch * this.u - sh * this.v;
    const px = this.x, pz = this.z;
    this.x += vx * dt; this.z += vz * dt;
    this.wheelRot += (this.u / this.P.rw) * dt + (this.slip > 0.5 && throttle > 0.6 ? 18 * dt : 0);
    this.collide(px, pz);
  }

  collide(px, pz) {
    const W = this.world, sh = Math.sin(this.heading), ch = Math.cos(this.heading);
    // fora do mapa ou dentro do rio: volta e bate
    const lim = W.HALF - 8;
    const probe = [[0, 2.1], [0, -2.1], [0.9, 1.6], [-0.9, 1.6], [0.9, -1.6], [-0.9, -1.6]];
    let blocked = Math.abs(this.x) > lim || Math.abs(this.z) > lim;
    if (!blocked) for (const [lx, lz] of probe) {
      const wx = this.x + ch * lx + sh * lz, wz = this.z - sh * lx + ch * lz;
      if (W.isWater(wx, wz)) { blocked = true; break; }
    }
    // morro íngreme fora da rua é parede: não dá para subir por dentro dele (descer, ré e qualquer rua continuam livres)
    if (!blocked) {
      const vx0 = sh * this.u + ch * this.v, vz0 = ch * this.u - sh * this.v;
      if (Math.hypot(vx0, vz0) > 0.5) for (const [lx, lz] of probe) {
        const wx = this.x + ch * lx + sh * lz, wz = this.z - sh * lx + ch * lz;
        const gx = (W.heightAt(wx + 1.5, wz) - W.heightAt(wx - 1.5, wz)) / 3, gz = (W.heightAt(wx, wz + 1.5) - W.heightAt(wx, wz - 1.5)) / 3;
        if (Math.hypot(gx, gz) > SLOPE_MAX && gx * vx0 + gz * vz0 > 0 && !W.onRoad(wx, wz)) { blocked = true; break; }
      }
    }
    if (blocked) {
      this.x = px; this.z = pz;
      this.hit(Math.abs(this.u));
      this.u *= -0.25; this.v *= 0.3; this.r *= 0.3;
      return;
    }
    // prédios (segmentos), árvores (círculos) e outros carros
    const circles = [[0, 1.45, 0.92], [0, 0, 0.96], [0, -1.45, 0.92]];
    let vx = sh * this.u + ch * this.v, vz = ch * this.u - sh * this.v;
    let hitAny = 0;
    for (let iter = 0; iter < 2; iter++) {
      for (const [lx, lz, rad] of circles) {
        const cx = this.x + ch * lx + sh * lz, cz = this.z - sh * lx + ch * lz;
        const list = W.query(cx, cz, rad + 1, this._tmp);
        const extra = W.dynamic ? W.dynamic(cx, cz) : [];
        for (const s of list.concat(extra)) {
          let qx, qz, rr = rad;
          if (s.length === 4) {
            const dx = s[2] - s[0], dz = s[3] - s[1], L2 = dx * dx + dz * dz || 1;
            const t = Math.max(0, Math.min(1, ((cx - s[0]) * dx + (cz - s[1]) * dz) / L2));
            qx = s[0] + t * dx; qz = s[1] + t * dz;
          } else { qx = s[0]; qz = s[1]; rr = rad + s[2]; }
          let nx = cx - qx, nz = cz - qz;
          const d = Math.hypot(nx, nz);
          if (d >= rr || d < 1e-6) continue;
          nx /= d; nz /= d;
          const pen = rr - d;
          this.x += nx * pen; this.z += nz * pen;
          const vn = vx * nx + vz * nz;
          if (vn < 0) {
            const e = 0.18;
            vx -= (1 + e) * vn * nx; vz -= (1 + e) * vn * nz;
            vx *= 0.92; vz *= 0.92;
            hitAny = Math.max(hitAny, -vn);
            // torque de impacto: gira o carro conforme o ponto da batida
            this.r += (lz * (-vn) * (nx * ch - nz * sh)) * 0.06;
            if (s.isCar && s.onHit) s.onHit(-vn, -nx, -nz);
          }
        }
      }
    }
    if (hitAny > 0) {
      this.u = sh * vx + ch * vz; this.v = ch * vx - sh * vz;
      this.hit(hitAny);
    }
  }
  hit(v) { if (v > 1.5) this.impact = Math.max(this.impact, Math.min(1, v / 18)); }

  updateHeight(dt) {
    const W = this.world, sh = Math.sin(this.heading), ch = Math.cos(this.heading);
    const pts = [[CAR_DIM.track, CAR_DIM.frontAxle], [-CAR_DIM.track, CAR_DIM.frontAxle], [CAR_DIM.track, CAR_DIM.rearAxle], [-CAR_DIM.track, CAR_DIM.rearAxle]];
    for (let k = 0; k < 4; k++) {
      const [lx, lz] = pts[k];
      this.wheelH[k] = W.heightAt(this.x + ch * lx + sh * lz, this.z - sh * lx + ch * lz) + 0.1;
    }
    const front = (this.wheelH[0] + this.wheelH[1]) / 2, rear = (this.wheelH[2] + this.wheelH[3]) / 2;
    const left = (this.wheelH[1] + this.wheelH[3]) / 2, right = (this.wheelH[0] + this.wheelH[2]) / 2;
    const k = Math.min(1, dt * 12);
    let yT = (front + rear) / 2;
    const pit = Math.atan2(front - rear, CAR_DIM.wheelbase);
    // para-choques e cantos não podem ficar dentro do morro: sobe o carro o que for preciso
    for (const [lx, lz] of [[0.85, 2.35], [-0.85, 2.35], [0.85, -2.35], [-0.85, -2.35]]) {
      const hp = W.heightAt(this.x + ch * lx + sh * lz, this.z - sh * lx + ch * lz) + 0.1;
      yT = Math.max(yT, hp - lz * Math.tan(pit));
    }
    this.y += (yT - this.y) * (dt >= 1 ? 1 : k);
    this.pitch = pit;
    this.roll = Math.atan2(right - left, CAR_DIM.track * 2);
    // inclinação da carroceria pela aceleração (suspensão)
    const tp = Math.max(-0.05, Math.min(0.05, -this.ax * 0.0042)), tr = Math.max(-0.06, Math.min(0.06, this.ay * 0.0048));
    this.bodyPitch += (tp - this.bodyPitch) * Math.min(1, dt * 7);
    this.bodyRoll += (tr - this.bodyRoll) * Math.min(1, dt * 7);
    this.impact = Math.max(0, this.impact - dt * 2.5);
  }
}
