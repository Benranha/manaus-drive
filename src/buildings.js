import * as THREE from 'three';

// Prédios do Centro de Manaus, inspirados nos casarões ecléticos da época da borracha
// (platibanda, cornijas, pilastras, janelas em arco com moldura branca) e no comércio
// popular do Centro (portas de enrolar, letreiros, toldos, ar-condicionado na parede).

const WB = 0.3; // profundidade do plano da parede no mapa de relevo (0 = mais saliente, 1 = mais fundo)

// ---------------------------------------------------------------- texturas procedurais
function painter(w, h, seed = 1) {
  const c = new Uint8Array(w * h * 4); // rgb + máscara (255 = parede tingida pela cor do prédio)
  const d = new Float32Array(w * h).fill(WB);
  const r = new Uint8Array(w * h).fill(235);
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const P = {
    w, h, c, d, r, rnd,
    // test(fx, fy) em frações da célula; y a partir de baixo
    fill(x0, y0, x1, y1, o, test = null, ox = 0, cw = 1) {
      const X0 = Math.max(0, Math.floor((ox + x0 * cw) * w)), X1 = Math.min(w, Math.ceil((ox + x1 * cw) * w));
      const Y0 = Math.max(0, Math.floor(y0 * h)), Y1 = Math.min(h, Math.ceil(y1 * h));
      for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) {
        const fx = ((x + 0.5) / w - ox) / cw, fy = (y + 0.5) / h;
        if (fx < x0 || fx > x1 || fy < y0 || fy > y1) continue;
        if (test && !test(fx, fy)) continue;
        const k = y * w + x;
        let col = typeof o.c === 'function' ? o.c(fx, fy, (fx - x0) / (x1 - x0), (fy - y0) / (y1 - y0)) : o.c;
        if (col) { c[k * 4] = col[0]; c[k * 4 + 1] = col[1]; c[k * 4 + 2] = col[2]; c[k * 4 + 3] = o.tint ? 255 : 0; }
        if (o.d !== undefined) d[k] = typeof o.d === 'function' ? o.d(fx, fy) : o.d;
        if (o.r !== undefined) r[k] = o.r;
      }
    },
    wall(noise = 1) {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const k = y * w + x;
        const n = 226 + ((x * 7 + y * 13) % 11) + (rnd() * 12 - 6) * noise;
        c[k * 4] = c[k * 4 + 1] = c[k * 4 + 2] = Math.max(0, Math.min(255, n)); c[k * 4 + 3] = 255; d[k] = WB; r[k] = 235;
      }
    },
    // escorrido de umidade (mofo) típico das fachadas de Manaus
    stain(x0, x1, ytop, ybot, amt, ox = 0, cw = 1) {
      const X0 = Math.floor((ox + x0 * cw) * w), X1 = Math.ceil((ox + x1 * cw) * w);
      const cols = [];
      for (let x = X0; x < X1; x++) cols.push(0.4 + rnd() * 0.6);
      for (let x = X0; x < X1; x++) {
        const len = cols[x - X0];
        for (let y = Math.floor(ybot * h); y < Math.floor(ytop * h); y++) {
          const k = y * w + x; if (c[k * 4 + 3] !== 255) continue;
          const t = (ytop * h - y) / ((ytop - ybot) * h * len); if (t > 1) continue;
          const f = 1 - amt * (1 - t) * (0.7 + 0.3 * Math.sin(x * 1.7));
          for (let j = 0; j < 3; j++) c[k * 4 + j] *= f;
        }
      }
    },
    grime(top = 0.12, amt = 0.12) { // sujeira sob a cornija
      for (let y = Math.floor((1 - top) * h); y < h; y++) for (let x = 0; x < w; x++) {
        const k = y * w + x; if (c[k * 4 + 3] !== 255) continue;
        const t = (y / h - (1 - top)) / top, f = 1 - amt * t * (0.6 + 0.4 * rnd());
        for (let j = 0; j < 3; j++) c[k * 4 + j] *= f;
      }
    },
  };
  return P;
}

const hx = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const archTest = (x0, x1, yb, ah) => (fx, fy) => {
  if (fy <= yb) return true;
  const cx = (x0 + x1) / 2, hw = (x1 - x0) / 2;
  return ((fx - cx) / hw) ** 2 + ((fy - yb) / ah) ** 2 <= 1;
};
const glass = (tone = 1) => (fx, fy, u, v) => {
  const k = (0.45 + 0.55 * Math.abs(v - 0.65) + (u + v > 1.05 && u + v < 1.2 ? 0.2 : 0)) * tone;
  return [32 * k + 14, 44 * k + 18, 56 * k + 22];
};
const WHITE = hx('#f2eee4'), IRON = hx('#1e1f22'), ALU = hx('#b9bec4');

// janela/porta em arco com moldura saliente, como nos casarões do Centro
function archedOpening(P, x0, x1, y0, y1, o = {}) {
  const ah = o.ah ?? 0.09, m = o.m ?? 0.045, ox = o.ox ?? 0, cw = o.cw ?? 1;
  const yb = y1 - ah;
  P.fill(x0 - m, y0 - 0.02, x1 + m, y1 + m, { c: WHITE, d: 0.14 }, archTest(x0 - m, x1 + m, yb, ah + m), ox, cw);
  P.fill(x0 - m * 0.45, y0, x1 + m * 0.45, y1 + m * 0.45, { c: hx('#e6e1d4'), d: 0.2 }, archTest(x0 - m * 0.45, x1 + m * 0.45, yb, ah + m * 0.45), ox, cw);
  // fecho (pedra-chave) e peitoril
  P.fill((x0 + x1) / 2 - 0.035, y1 - 0.01, (x0 + x1) / 2 + 0.035, y1 + m + 0.03, { c: WHITE, d: 0.06 }, null, ox, cw);
  P.fill(x0 - m - 0.03, y0 - 0.045, x1 + m + 0.03, y0 - 0.005, { c: WHITE, d: 0.04 }, null, ox, cw);
  // vão
  const inner = archTest(x0, x1, yb, ah);
  if (o.door) {
    const wood = hx(o.wood || '#5b3a24');
    P.fill(x0, y0, x1, y1, { c: wood, d: 0.62, r: 200 }, inner, ox, cw);
    P.fill(x0 + 0.03, yb - 0.02, x1 - 0.03, y1, { c: glass(0.9), d: 0.72, r: 40 }, archTest(x0 + 0.03, x1 - 0.03, yb, ah - 0.02), ox, cw);
    for (const t of [0.25, 0.5, 0.75]) P.fill(x0 + (x1 - x0) * t - 0.006, yb, x0 + (x1 - x0) * t + 0.006, y1, { c: wood, d: 0.66 }, inner, ox, cw);
    const mid = (x0 + x1) / 2;
    for (const [a, b] of [[x0 + 0.03, mid - 0.015], [mid + 0.015, x1 - 0.03]]) {
      P.fill(a, y0 + 0.06, b, (y0 + yb) / 2 - 0.02, { c: hx('#4a2f1d'), d: 0.68 }, null, ox, cw);
      P.fill(a, (y0 + yb) / 2 + 0.02, b, yb - 0.06, { c: glass(0.8), d: 0.74, r: 40 }, null, ox, cw);
    }
    P.fill(mid - 0.008, y0, mid + 0.008, yb, { c: hx('#3c2617'), d: 0.62 }, null, ox, cw);
  } else {
    P.fill(x0, y0, x1, y1, { c: glass(), d: 0.82, r: 30 }, inner, ox, cw);
    const fr = hx(o.frame || '#f4f2ec');
    const mid = (x0 + x1) / 2;
    P.fill(x0, y0, x1, y1, { c: fr, d: 0.7, r: 160 }, (fx, fy) => inner(fx, fy) && (Math.abs(fx - mid) < 0.009 || Math.abs(fy - yb) < 0.008 ||
      Math.abs(fy - (y0 + (yb - y0) * 0.5)) < 0.007 || fx < x0 + 0.015 || fx > x1 - 0.015), ox, cw);
    if (o.shutters) { // venezianas abertas encostadas na parede
      const sc = hx(o.shutters), w = (x1 - x0) / 2;
      for (const [a, b] of [[x0 - m - w * 0.62, x0 - m - 0.005], [x1 + m + 0.005, x1 + m + w * 0.62]]) {
        P.fill(a, y0, b, yb, { c: (fx, fy) => (Math.floor(fy * 160) % 3 === 0 ? sc.map((v) => v * 0.7) : sc), d: 0.22, r: 180 }, null, ox, cw);
      }
    }
  }
}

function drawStyles(quality) {
  const S = quality.mobile ? 192 : 256;
  const out = [];
  // 0: casarão eclético, andar superior, janela em arco com venezianas
  {
    const P = painter(S, S, 11); P.wall();
    P.fill(0, 0, 0.075, 1, { c: [240, 240, 240], tint: true, d: 0.2 }); P.fill(0.925, 0, 1, 1, { c: [240, 240, 240], tint: true, d: 0.2 });
    P.fill(0, 0, 1, 0.035, { c: [244, 244, 244], tint: true, d: 0.18 });
    archedOpening(P, 0.36, 0.64, 0.17, 0.84, { shutters: '#3f6b4a' });
    P.stain(0.3, 0.7, 0.13, 0.0, 0.18); P.grime(0.1, 0.08);
    out.push(P);
  }
  // 1: prédio comercial dos anos 60-80, janela de correr de alumínio
  {
    const P = painter(S, S, 23); P.wall(0.8);
    P.fill(0.15, 0.27, 0.85, 0.31, { c: hx('#d8d6d0'), d: 0.12 });
    P.fill(0.18, 0.31, 0.82, 0.78, { c: ALU, d: 0.5, r: 120 });
    P.fill(0.205, 0.335, 0.795, 0.755, { c: glass(1.1), d: 0.72, r: 30 });
    P.fill(0.495, 0.31, 0.505, 0.78, { c: ALU, d: 0.55 });
    P.fill(0.205, 0.535, 0.795, 0.545, { c: ALU, d: 0.6 });
    // grade de ferro
    for (let k = 1; k < 9; k++) P.fill(0.18 + k * 0.071 - 0.004, 0.31, 0.18 + k * 0.071 + 0.004, 0.78, { c: IRON, d: 0.36, r: 150 });
    P.fill(0.18, 0.775, 0.82, 0.785, { c: IRON, d: 0.36 }); P.fill(0.18, 0.31, 0.82, 0.32, { c: IRON, d: 0.36 });
    P.stain(0.17, 0.83, 0.27, 0.0, 0.2); P.grime(0.08, 0.1);
    out.push(P);
  }
  // 2: sobrado com porta-sacada e gradil de ferro
  {
    const P = painter(S, S, 37); P.wall();
    P.fill(0, 0, 0.07, 1, { c: [240, 240, 240], tint: true, d: 0.2 }); P.fill(0.93, 0, 1, 1, { c: [240, 240, 240], tint: true, d: 0.2 });
    archedOpening(P, 0.33, 0.67, 0.07, 0.86, { door: true, ah: 0.1, wood: '#6a4026' });
    P.fill(0.22, 0.035, 0.78, 0.075, { c: hx('#e9e5da'), d: 0.0 });
    P.fill(0.23, 0.36, 0.77, 0.38, { c: IRON, d: 0.01, r: 120 });
    for (let k = 0; k <= 14; k++) P.fill(0.235 + k * 0.0378 - 0.004, 0.075, 0.235 + k * 0.0378 + 0.004, 0.36, { c: IRON, d: 0.015, r: 120 });
    for (let k = 0; k < 7; k++) P.fill(0.235 + k * 0.0756 + 0.012, 0.2, 0.235 + k * 0.0756 + 0.064, 0.215, { c: IRON, d: 0.015 });
    P.stain(0.22, 0.78, 0.035, 0.0, 0.15); P.grime(0.1, 0.08);
    out.push(P);
  }
  // 3: torre envidraçada
  {
    const P = painter(S, S, 41); P.wall(0.5);
    P.fill(0, 0.22, 1, 0.96, { c: (fx, fy, u, v) => { const k = 0.6 + 0.5 * v + ((fx + v) % 0.5 < 0.08 ? 0.25 : 0); return [62 * k, 86 * k, 104 * k]; }, d: 0.55, r: 18 });
    for (let k = 0; k < 4; k++) P.fill(k * 0.25, 0.22, k * 0.25 + 0.022, 0.96, { c: ALU, d: 0.36, r: 90 });
    P.fill(0, 0.2, 1, 0.225, { c: ALU, d: 0.38 }); P.fill(0, 0.955, 1, 0.975, { c: ALU, d: 0.38 });
    out.push(P);
  }
  // 4: residencial com varanda (laje e guarda-corpo são geometria)
  {
    const P = painter(S, S, 53); P.wall(0.7);
    P.fill(0.08, 0.02, 0.62, 0.84, { c: ALU, d: 0.5 });
    P.fill(0.1, 0.04, 0.6, 0.82, { c: glass(1.15), d: 0.76, r: 30 });
    P.fill(0.345, 0.02, 0.355, 0.84, { c: ALU, d: 0.55 });
    P.fill(0.7, 0.42, 0.93, 0.8, { c: ALU, d: 0.5 }); P.fill(0.715, 0.44, 0.915, 0.78, { c: glass(1), d: 0.72, r: 30 });
    P.fill(0.69, 0.4, 0.94, 0.42, { c: hx('#d7d4cc'), d: 0.15 });
    out.push(P);
  }
  // 5: fachada de azulejos portugueses (comum nos casarões do Centro), janela alta com moldura de pedra
  {
    const P = painter(S, S, 61); P.wall();
    const tile = (fx, fy) => {
      const tx = Math.floor(fx * 16), ty = Math.floor(fy * 16), u = fx * 16 - tx, v = fy * 16 - ty;
      const d = Math.hypot(u - 0.5, v - 0.5), corner = Math.min(Math.hypot(u, v), Math.hypot(1 - u, v), Math.hypot(u, 1 - v), Math.hypot(1 - u, 1 - v));
      const blue = d > 0.18 && d < 0.3 || corner < 0.22 || Math.abs(u - 0.5) < 0.05 && d < 0.18;
      const grout = u < 0.04 || v < 0.04;
      return grout ? [205, 205, 198] : blue ? [38, 72, 140] : [236, 236, 228];
    };
    P.fill(0, 0, 1, 1, { c: tile, d: 0.3, r: 70 });
    P.fill(0, 0, 1, 0.04, { c: WHITE, d: 0.18 });
    P.fill(0.29, 0.1, 0.71, 0.88, { c: hx('#e9e4d6'), d: 0.15 });
    archedOpening(P, 0.34, 0.66, 0.14, 0.84, { door: true, ah: 0.02, m: 0.02, wood: '#2f4b3a' });
    P.fill(0.27, 0.1, 0.73, 0.13, { c: WHITE, d: 0.05 });
    out.push(P);
  }
  // 6: modernista dos anos 50-60, com painel de cobogó e janela em fita
  {
    const P = painter(S, S, 67); P.wall(0.6);
    P.fill(0.04, 0.06, 0.42, 0.94, { c: hx('#e7e2d6'), d: 0.2 });
    for (let i = 0; i < 6; i++) for (let j = 0; j < 9; j++) {
      const x0 = 0.06 + i * 0.06, y0 = 0.08 + j * 0.095;
      P.fill(x0 + 0.008, y0 + 0.012, x0 + 0.052, y0 + 0.083, { c: (fx, fy, u, v) => (Math.hypot(u - 0.5, v - 0.5) < 0.32 ? [40, 38, 36] : [214, 208, 196]), d: (fx, fy) => 0.85 });
    }
    P.fill(0.48, 0.3, 0.96, 0.8, { c: ALU, d: 0.45 });
    P.fill(0.5, 0.32, 0.94, 0.78, { c: glass(1.15), d: 0.7, r: 25 });
    for (const x of [0.64, 0.79]) P.fill(x - 0.006, 0.32, x + 0.006, 0.78, { c: ALU, d: 0.5 });
    P.fill(0.46, 0.26, 0.98, 0.3, { c: hx('#d9d4c8'), d: 0.08 });
    P.stain(0.46, 0.98, 0.26, 0.0, 0.22); P.grime(0.1, 0.12);
    out.push(P);
  }
  // 7: sobrado de tijolo aparente com verga em arco
  {
    const P = painter(S, S, 71);
    const brick = (fx, fy) => {
      const row = Math.floor(fy * 44), off = row % 2 ? 0.5 : 0, col = Math.floor(fx * 11 + off);
      const u = fx * 11 + off - col, v = fy * 44 - row;
      if (u < 0.08 || v < 0.16) return [176, 168, 154];
      const h = ((col * 73 + row * 151) % 17) / 17;
      return [150 + h * 40, 74 + h * 22, 52 + h * 14];
    };
    P.fill(0, 0, 1, 1, { c: brick, d: (fx, fy) => { const row = Math.floor(fy * 44), off = row % 2 ? 0.5 : 0, u = fx * 11 + off - Math.floor(fx * 11 + off), v = fy * 44 - row; return u < 0.08 || v < 0.16 ? 0.36 : 0.3; }, r: 230 });
    P.fill(0.3, 0.8, 0.7, 0.9, { c: hx('#8a4630'), d: 0.24 }, archTest(0.3, 0.7, 0.8, 0.1));
    archedOpening(P, 0.35, 0.65, 0.16, 0.82, { ah: 0.08, m: 0.02, frame: '#f1eee6', shutters: '#5a2e22' });
    P.fill(0.31, 0.12, 0.69, 0.16, { c: hx('#cfc6b2'), d: 0.06 });
    out.push(P);
  }
  // 8: casa / prédio simples: janela basculante com grade e reboco manchado
  {
    const P = painter(S, S, 79); P.wall(1.4);
    P.fill(0.22, 0.4, 0.78, 0.8, { c: WHITE, d: 0.2 });
    P.fill(0.25, 0.43, 0.75, 0.77, { c: (fx, fy, u, v) => (Math.floor(v * 6) % 2 ? [150, 170, 180] : [60, 74, 84]), d: 0.62, r: 40 });
    for (let k = 0; k <= 7; k++) P.fill(0.25 + k * 0.0714 - 0.005, 0.43, 0.25 + k * 0.0714 + 0.005, 0.77, { c: IRON, d: 0.28 });
    for (const y of [0.54, 0.66]) P.fill(0.25, y, 0.75, y + 0.008, { c: IRON, d: 0.28 });
    P.fill(0.2, 0.37, 0.8, 0.4, { c: hx('#cfcac0'), d: 0.08 });
    P.stain(0.15, 0.85, 0.37, 0.0, 0.32); P.stain(0.0, 1.0, 1.0, 0.75, 0.12); P.grime(0.15, 0.16);
    out.push(P);
  }
  // 9: prédio de escritórios com grelha de concreto e brises verticais
  {
    const P = painter(S, S, 83);
    P.fill(0, 0, 1, 1, { c: (fx, fy) => { const n = 196 + ((fx * 37 + fy * 53) * 97 % 9); return [n, n - 4, n - 12]; }, d: 0.3, r: 225 });
    P.fill(0.08, 0.2, 0.92, 0.9, { c: glass(0.85), d: 0.78, r: 22 });
    P.fill(0.08, 0.2, 0.92, 0.26, { c: hx('#6d7378'), d: 0.72 });
    for (const x of [0.29, 0.5, 0.71]) P.fill(x - 0.025, 0.2, x + 0.025, 0.9, { c: hx('#cfcbc2'), d: 0.12 });
    P.stain(0, 1, 0.2, 0, 0.1);
    out.push(P);
  }
  return out;
}

// atlas do térreo, 4 células de 3,2 m: 0 porta de enrolar fechada, 1 loja aberta, 2 vitrine, 3 casa (porta + janela com grade)
function drawGround(quality) {
  const S = quality.mobile ? 192 : 256, W = S * 4;
  const P = painter(W, S, 77); P.wall();
  const cw = 0.25;
  const cell = (i) => ({ ox: i * cw, cw });
  const SIGN0 = 0.79;
  for (let i = 0; i < 3; i++) {
    const { ox } = cell(i);
    P.fill(0, SIGN0 - 0.025, 1, SIGN0, { c: [236, 236, 236], tint: true, d: 0.18 }, null, ox, cw);
    P.fill(0, 0, 0.06, SIGN0, { c: [238, 238, 238], tint: true, d: 0.22 }, null, ox, cw);
    P.fill(0.94, 0, 1, SIGN0, { c: [238, 238, 238], tint: true, d: 0.22 }, null, ox, cw);
  }
  // 0: porta de enrolar fechada
  {
    const { ox } = cell(0);
    P.fill(0.07, 0, 0.93, 0.68, { c: (fx, fy) => { const t = Math.floor(fy * S * 0.5) % 2; const g = 150 + t * 22 - (fy < 0.05 ? 25 : 0); return [g, g + 2, g + 4]; }, d: (fx, fy) => 0.42 + (Math.floor(fy * S * 0.5) % 2) * 0.03, r: 110 }, null, ox, cw);
    P.fill(0.07, 0.68, 0.93, 0.745, { c: hx('#8d9196'), d: 0.36, r: 120 }, null, ox, cw);
    P.fill(0.45, 0.02, 0.55, 0.05, { c: hx('#3a3a3a'), d: 0.4 }, null, ox, cw);
    // pichações leves
    for (let k = 0; k < 6; k++) { const x = 0.15 + P.rnd() * 0.6, y = 0.12 + P.rnd() * 0.3; P.fill(x, y, x + 0.04 + P.rnd() * 0.12, y + 0.01 + P.rnd() * 0.02, { c: [40 + P.rnd() * 60, 40, 60 + P.rnd() * 90] }, null, ox, cw); }
  }
  // 1: loja aberta, mercadoria lá dentro
  {
    const { ox } = cell(1);
    P.fill(0.07, 0, 0.93, 0.7, { c: (fx, fy) => { const g = 52 + fy * 40; return [g, g * 0.92, g * 0.82]; }, d: 1.0, r: 220 }, null, ox, cw);
    const goods = ['#c0392b', '#2e86c1', '#f1c40f', '#27ae60', '#e67e22', '#8e44ad', '#ecf0f1', '#d35400'];
    for (const y of [0.18, 0.36, 0.54]) {
      P.fill(0.07, y - 0.012, 0.93, y, { c: hx('#6b5a45'), d: 0.95 }, null, ox, cw);
      for (let x = 0.09; x < 0.9;) { const wdt = 0.03 + P.rnd() * 0.06, ht = 0.05 + P.rnd() * 0.08; const g = hx(goods[Math.floor(P.rnd() * goods.length)]).map((v) => v * 0.55); P.fill(x, y, Math.min(0.91, x + wdt), y + ht, { c: g, d: 0.97 }, null, ox, cw); x += wdt + 0.01; }
    }
    P.fill(0.07, 0, 0.93, 0.04, { c: hx('#8a8178'), d: 0.5 }, null, ox, cw);
    P.fill(0.07, 0.63, 0.93, 0.745, { c: (fx, fy) => { const t = Math.floor(fy * S * 0.5) % 2; const g = 135 + t * 20; return [g, g, g + 3]; }, d: 0.38, r: 110 }, null, ox, cw);
  }
  // 2: vitrine de vidro com porta
  {
    const { ox } = cell(2);
    P.fill(0.07, 0, 0.93, 0.74, { c: ALU, d: 0.42, r: 90 }, null, ox, cw);
    P.fill(0.1, 0.03, 0.9, 0.71, { c: (fx, fy, u, v) => { const k = 0.7 + 0.6 * Math.abs(v - 0.6) + (u + v > 1 && u + v < 1.12 ? 0.3 : 0); return [44 * k + 20, 56 * k + 22, 66 * k + 26]; }, d: 0.62, r: 15 }, null, ox, cw);
    P.fill(0.38, 0.0, 0.4, 0.71, { c: ALU, d: 0.48 }, null, ox, cw); P.fill(0.6, 0.0, 0.62, 0.71, { c: ALU, d: 0.48 }, null, ox, cw);
    P.fill(0.1, 0.55, 0.9, 0.565, { c: ALU, d: 0.48 }, null, ox, cw);
    P.fill(0.49, 0.25, 0.51, 0.4, { c: hx('#d0d0d0'), d: 0.5 }, null, ox, cw);
  }
  // 3: casa: porta de madeira e janela com grade
  {
    const { ox } = cell(3);
    P.fill(0, 0, 1, 0.07, { c: [205, 205, 205], tint: true, d: 0.2 }, null, ox, cw);
    archedOpening(P, 0.1, 0.38, 0.0, 0.66, { door: true, ah: 0.06, m: 0.035, ox, cw, wood: '#7a4a2a' });
    P.fill(0.53, 0.33, 0.87, 0.68, { c: glass(), d: 0.8, r: 30 }, null, ox, cw);
    P.fill(0.5, 0.3, 0.9, 0.71, { c: WHITE, d: 0.16 }, (fx, fy) => fx < 0.53 || fx > 0.87 || fy < 0.33 || fy > 0.68, ox, cw);
    for (let k = 0; k <= 8; k++) P.fill(0.53 + k * 0.0425 - 0.005, 0.33, 0.53 + k * 0.0425 + 0.005, 0.68, { c: IRON, d: 0.28 }, null, ox, cw);
    for (const y of [0.43, 0.56]) P.fill(0.53, y, 0.87, y + 0.008, { c: IRON, d: 0.28 }, null, ox, cw);
    P.stain(0.5, 0.9, 0.3, 0.07, 0.2, ox, cw); P.grime(0.12, 0.1);
  }
  return P;
}

function finalize(P, aniso) {
  const { w, h, c, d, r } = P;
  // oclusão de cavidade: compara cada pixel com a média em volta
  const blur = new Float32Array(w * h), R = Math.max(2, Math.round(w / (4 * 64)) * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let j = -R; j <= R; j += 2) for (let i = -R; i <= R; i += 2) { const xx = (x + i + w) % w, yy = (y + j + h) % h; s += d[yy * w + xx]; n++; }
    blur[y * w + x] = s / n;
  }
  const dd = new Uint8Array(w * h * 4);
  for (let k = 0; k < w * h; k++) {
    const cav = Math.max(0, d[k] - blur[k]), deep = Math.max(0, d[k] - WB);
    const ao = Math.max(0.3, 1 - cav * 2.2 - deep * 0.35);
    dd[k * 4] = Math.round(Math.min(1, Math.max(0, d[k])) * 255); dd[k * 4 + 1] = r[k]; dd[k * 4 + 2] = Math.round(ao * 255); dd[k * 4 + 3] = 255;
  }
  const mk = (data) => {
    const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true; return t;
  };
  const col = mk(c); col.colorSpace = THREE.SRGBColorSpace;
  return { col, dep: mk(dd), texel: new THREE.Vector2(1 / w, 1 / h) };
}

export const nightUniform = { value: 0 };

// material de fachada com relevo por parallax occlusion mapping
function facadeMaterial({ col, dep, texel }, pomH, steps) {
  const m = new THREE.MeshStandardMaterial({ map: col, roughness: 1, metalness: 0, vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.dMap = { value: dep };
    sh.uniforms.pomH = { value: pomH };
    sh.uniforms.texel = { value: texel };
    sh.uniforms.nightU = nightUniform;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D dMap; uniform float pomH; uniform vec2 texel; uniform float nightU;
        float hsh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`)
      .replace('#include <map_fragment>', `
        vec3 pv = -vViewPosition;
        vec3 dpx = dFdx(pv), dpy = dFdy(pv);
        vec2 duvx = dFdx(vMapUv), duvy = dFdy(vMapUv);
        vec3 Ng = normalize(cross(dpx, dpy));
        if (dot(Ng, pv) > 0.0) Ng = -Ng;
        vec3 c1 = cross(dpy, Ng), c2 = cross(Ng, dpx);
        float det = dot(dpx, c1);
        det = abs(det) < 1e-12 ? 1e-12 : det;
        vec3 gU = (c1 * duvx.x + c2 * duvy.x) / det;
        vec3 gV = (c1 * duvx.y + c2 * duvy.y) / det;
        vec3 Dv = normalize(pv);
        float ndv = max(0.22, -dot(Dv, Ng));
        float pomFade = 1.0 - smoothstep(45.0, 90.0, length(pv));
        vec2 rayUv = vec2(dot(gU, Dv), dot(gV, Dv)) * (pomH / ndv) * pomFade;
        vec2 puv = vMapUv;
        if (pomFade > 0.01) {
          float stepH = 1.0 / float(${steps});
          float hh = 0.0, ph = 0.0;
          float dd = textureGrad(dMap, vMapUv, duvx, duvy).r, pd = dd;
          for (int i = 0; i < ${steps}; i++) {
            if (hh >= dd) break;
            ph = hh; pd = dd; hh += stepH;
            dd = textureGrad(dMap, vMapUv + rayUv * hh, duvx, duvy).r;
          }
          float a = dd - hh, b = pd - ph;
          float t = clamp(b / max(1e-4, b - a), 0.0, 1.0);
          puv = vMapUv + rayUv * mix(ph, hh, t);
        }
        vec4 dTex = textureGrad(dMap, puv, duvx, duvy);
        vec4 texelColor = textureGrad(map, puv, duvx, duvy);
        float wallMask = step(0.5, texelColor.a);
        diffuseColor.rgb *= texelColor.rgb * mix(1.0, dTex.b, 0.85);`)
      .replace('#include <color_fragment>', `diffuseColor.rgb *= mix(vec3(1.0), vColor.rgb, wallMask);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (nightU > 0.01) {
          float lum = dot(texelColor.rgb, vec3(0.3, 0.6, 0.1));
          float win = (1.0 - smoothstep(0.18, 0.5, lum));
          vec2 cell = floor(vMapUv);
          float lit = step(0.55, hsh(cell));
          totalEmissiveRadiance += vec3(1.0, 0.72, 0.4) * win * lit * nightU * nightU * 1.9;
        }`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness * dTex.g;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (pomFade > 0.01) {
          float hL = textureGrad(dMap, puv - vec2(texel.x, 0.0), duvx, duvy).r;
          float hR = textureGrad(dMap, puv + vec2(texel.x, 0.0), duvx, duvy).r;
          float hD = textureGrad(dMap, puv - vec2(0.0, texel.y), duvx, duvy).r;
          float hU = textureGrad(dMap, puv + vec2(0.0, texel.y), duvx, duvy).r;
          vec3 g = ((hR - hL) / (2.0 * texel.x)) * gU + ((hU - hD) / (2.0 * texel.y)) * gV;
          g *= pomH * pomFade;
          float gl = length(g); if (gl > 3.0) g *= 3.0 / gl;
          normal = normalize(normal + g);
        }`);
  };
  m.customProgramCacheKey = () => 'facade-pom-' + steps;
  return m;
}

// letreiros: texto falso (blocos com cara de letra), escuro sobre o fundo colorido
function signTexture() {
  const W = 512, H = 512, d = new Uint8Array(W * H * 4);
  let s = 99; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < W * H; k++) { const v = 238 + rnd() * 14; d[k * 4] = d[k * 4 + 1] = d[k * 4 + 2] = v; d[k * 4 + 3] = 255; }
  const box = (x0, y0, x1, y1, v) => { for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) { const k = (y * W + x) * 4; d[k] = d[k + 1] = d[k + 2] = v; } };
  for (let row = 0; row < 8; row++) {
    const y0 = row * 64;
    box(0, y0, W, y0 + 3, 150); box(0, y0 + 61, W, y0 + 64, 150);
    const line = (yb, hgt, x0, x1, v) => {
      let x = x0;
      while (x < x1 - hgt) {
        const word = 3 + Math.floor(rnd() * 6);
        for (let l = 0; l < word && x < x1 - hgt; l++) {
          const lw = Math.round(hgt * (0.5 + rnd() * 0.35)), st = Math.max(2, Math.round(hgt * 0.16));
          const kind = Math.floor(rnd() * 6);
          box(x, yb, x + st, yb + hgt, v);
          if (kind !== 1) box(x + lw - st, yb, x + lw, yb + hgt, v);
          if (kind % 2 === 0) box(x, yb + hgt - st, x + lw, yb + hgt, v);
          if (kind > 2) box(x, yb + Math.round(hgt / 2 - st / 2), x + lw, yb + Math.round(hgt / 2 + st / 2), v);
          if (kind !== 4) box(x, yb, x + lw, yb + st, v);
          x += lw + Math.round(hgt * 0.18);
        }
        x += Math.round(hgt * 0.6);
      }
    };
    const cx = 30 + Math.floor(rnd() * 60);
    line(y0 + 26, 26, cx, W - cx, 28);
    line(y0 + 10, 10, cx + 40, W - cx - 40, 70);
  }
  const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
function stripeTexture() {
  const W = 64, d = new Uint8Array(W * 4 * 4);
  for (let x = 0; x < W; x++) for (let y = 0; y < 4; y++) { const v = x < W / 2 ? 255 : 242; const k = (y * W + x) * 4; d[k] = d[k + 1] = d[k + 2] = v; d[k + 3] = 255; }
  const t = new THREE.DataTexture(d, W, 4, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}
function railTexture() {
  const W = 64, H = 64, d = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = (y * W + x) * 4, bar = x % 16 < 2 || y > H - 6 || (y > 4 && y < 8);
    const glassP = !bar;
    d[k] = bar ? 60 : 150; d[k + 1] = bar ? 62 : 175; d[k + 2] = bar ? 66 : 185; d[k + 3] = bar ? 255 : 90;
    if (glassP && y < 4) d[k + 3] = 0;
  }
  const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat); t.wrapS = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}
function acTexture() {
  const W = 64, d = new Uint8Array(W * W * 4);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const k = (y * W + x) * 4, edge = x < 3 || x > W - 4 || y < 3 || y > W - 4;
    let v = edge ? 205 : (y % 5 < 2 ? 120 : 218);
    if (!edge && x > 40 && y > 24 && y < 56) v = (Math.hypot(x - 52, y - 40) < 10) ? ((x + y) % 4 < 2 ? 70 : 140) : v;
    d[k] = v; d[k + 1] = v; d[k + 2] = v + 3; d[k + 3] = 255;
  }
  const t = new THREE.DataTexture(d, W, W, THREE.RGBAFormat); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}

// ---------------------------------------------------------------- geometria
const NB = () => ({ p: [], n: [], uv: [], c: [], i: [] });
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _n = new THREE.Vector3();
function quad(buf, a, b, c, d, uva, uvb, uvc, uvd, col) {
  const base = buf.p.length / 3;
  _a.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); _b.set(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
  _n.crossVectors(_a, _b).normalize();
  for (const [p, uv] of [[a, uva], [b, uvb], [c, uvc], [d, uvd]]) { buf.p.push(p[0], p[1], p[2]); buf.n.push(_n.x, _n.y, _n.z); buf.uv.push(uv[0], uv[1]); buf.c.push(col.r, col.g, col.b); }
  buf.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
}
function tri(buf, a, b, c, uva, uvb, uvc, col) {
  const base = buf.p.length / 3;
  _a.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]); _b.set(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
  _n.crossVectors(_a, _b).normalize();
  for (const [p, uv] of [[a, uva], [b, uvb], [c, uvc]]) { buf.p.push(p[0], p[1], p[2]); buf.n.push(_n.x, _n.y, _n.z); buf.uv.push(uv[0], uv[1]); buf.c.push(col.r, col.g, col.b); }
  buf.i.push(base, base + 1, base + 2);
}
// faixa saliente ao longo de uma aresta (cornija, faixa, platibanda, letreiro)
// P1,P2: [x,z]; n: normal para fora; t: direção da aresta; d: quanto sai; e0,e1: prolongamento nas pontas
function band(buf, P1, P2, t, n, y0, y1, d, col, o = {}) {
  const e0 = o.e0 ?? d, e1 = o.e1 ?? d, s = o.inset ?? 0;
  const ax = P1[0] - t[0] * e0, az = P1[1] - t[1] * e0, bx = P2[0] + t[0] * e1, bz = P2[1] + t[1] * e1;
  const f = (x, z, k) => [x + n[0] * k, z + n[1] * k];
  const [a0x, a0z] = f(ax, az, s), [b0x, b0z] = f(bx, bz, s), [a1x, a1z] = f(ax, az, d), [b1x, b1z] = f(bx, bz, d);
  const L = Math.hypot(bx - ax, bz - az), uvs = o.uv || [[0, 0], [0, 1], [L / 2, 1], [L / 2, 0]];
  quad(buf, [a1x, y0, a1z], [a1x, y1, a1z], [b1x, y1, b1z], [b1x, y0, b1z], ...uvs, col); // frente
  if (o.top !== false) quad(buf, [a1x, y1, a1z], [a0x, y1, a0z], [b0x, y1, b0z], [b1x, y1, b1z], [0, 0], [0, 0.1], [L / 2, 0.1], [L / 2, 0], o.topCol || col);
  if (o.bottom !== false) quad(buf, [a0x, y0, a0z], [a1x, y0, a1z], [b1x, y0, b1z], [b0x, y0, b0z], [0, 0], [0, 0.1], [L / 2, 0.1], [L / 2, 0], o.botCol || col);
  if (o.ends || o.endA) quad(buf, [a0x, y0, a0z], [a0x, y1, a0z], [a1x, y1, a1z], [a1x, y0, a1z], [0, 0], [0, 0.2], [0.1, 0.2], [0.1, 0], col);
  if (o.ends || o.endB) quad(buf, [b1x, y0, b1z], [b1x, y1, b1z], [b0x, y1, b0z], [b0x, y0, b0z], [0, 0], [0, 0.2], [0.1, 0.2], [0.1, 0], col);
}

export function buildBuildings({ scene, map, heightAt, roadNear, tex, quality, aniso, landmarkFns }) {
  const steps = quality.mobile ? 6 : 10;
  const styleTex = drawStyles(quality).map((P) => finalize(P, aniso));
  const groundTex = finalize(drawGround(quality), aniso);
  const mats = [
    ...styleTex.map((t, i) => facadeMaterial(t, [0.42, 0.36, 0.42, 0.3, 0.4, 0.38, 0.45, 0.4, 0.36, 0.38][i], steps)), facadeMaterial(groundTex, 0.55, steps),
  ];
  const GROUND = styleTex.length;
  const plaster = tex('plaster_d', true); plaster.repeat.set(1, 1);
  const trimMat = new THREE.MeshStandardMaterial({ map: plaster, vertexColors: true, roughness: 0.88, side: THREE.DoubleSide });
  const roofMat = new THREE.MeshStandardMaterial({ map: tex('roof_d', true), normalMap: tex('roof_n'), color: 0xc8a08a, roughness: 0.85, side: THREE.DoubleSide });
  const flatRoofMat = new THREE.MeshStandardMaterial({ map: plaster, vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
  const signMat = new THREE.MeshStandardMaterial({ map: signTexture(), vertexColors: true, roughness: 0.55, side: THREE.DoubleSide });
  const awnMat = new THREE.MeshStandardMaterial({ map: stripeTexture(), vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
  const railMat = new THREE.MeshStandardMaterial({ map: railTexture(), roughness: 0.4, metalness: 0.3, transparent: true, side: THREE.DoubleSide, depthWrite: false });

  const PALETTE = ['#efe6d2', '#f3dc9a', '#e9c79a', '#f2b9a5', '#d9e6d2', '#c8dbe6', '#f5f2ea', '#e3a982', '#d8c3d9', '#bfc4c6', '#f1d27a', '#9fc0c9', '#e8e3d8', '#f0c4b4', '#cfe0c3', '#f6e3b4',
    '#f4c430', '#e8875a', '#7fb3a6', '#5d8fc4', '#c96a6a', '#a8c66c', '#f0e0c0', '#d4a373', '#9b8fc4', '#f7a8b8', '#88b04b', '#e6b450', '#b5c7d3', '#ffffff', '#dcd3c0'];
  const SIGN_COL = ['#f4d03f', '#ffffff', '#e74c3c', '#3498db', '#f39c12', '#2ecc71', '#fdebd0', '#d6eaf8', '#f5b7b1', '#fcf3cf'];
  const AWN_COL = ['#c0392b', '#1f618d', '#1e8449', '#b7950b', '#7d3c98', '#d35400', '#566573'];
  const HALF = map.meta.half, TILE = 6, tiles = new Map();
  const tileOf = (x, z) => Math.min(TILE - 1, Math.max(0, Math.floor(((x + HALF) / (2 * HALF)) * TILE))) * TILE + Math.min(TILE - 1, Math.max(0, Math.floor(((z + HALF) / (2 * HALF)) * TILE)));
  const bufsAt = (x, z) => { const k = tileOf(x, z); if (!tiles.has(k)) tiles.set(k, { acs: [], cx: (Math.floor(k / TILE) + 0.5) / TILE * 2 * HALF - HALF, cz: ((k % TILE) + 0.5) / TILE * 2 * HALF - HALF, walls: mats.map(NB), roof: NB(), tile: NB(), trim: NB(), sign: NB(), awn: NB(), rail: NB() }); return tiles.get(k); };
  const colliders = [], landmarkObjs = [], details = [];
  const col = new THREE.Color(), gcolObj = new THREE.Color(), trimCol = new THREE.Color(), stone = new THREE.Color('#8f8a82').convertSRGBToLinear();
  const white = new THREE.Color(1, 1, 1), tmp = new THREE.Color();
  const lin = (h) => new THREE.Color(h).convertSRGBToLinear();

  for (const b of map.buildings) {
    let s = (b.s * 7919 + 13) % 2147483647 || 1;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const pts = [];
    for (let k = 0; k < b.p.length; k += 2) pts.push([b.p[k], b.p[k + 1]]);
    const n = pts.length;
    let hMin = Infinity, hMax = -Infinity, area = 0, cx = 0, cz = 0;
    for (let k = 0; k < n; k++) {
      const [x, z] = pts[k], [x2, z2] = pts[(k + 1) % n], h = heightAt(x, z);
      hMin = Math.min(hMin, h); hMax = Math.max(hMax, h); area += x * z2 - x2 * z; cx += x; cz += z;
    }
    cx /= n; cz /= n;
    const sg = area > 0 ? 1 : -1;
    const base = hMin - 0.6;
    const tb = bufsAt(cx, cz);
    const gcol = gcolObj;
    let height = b.h;
    if (b.l === 1) height = Math.max(height, 17);
    if (b.l === 2) height = Math.max(height, 15);
    // o OSM entrega alturas "redondas" (4, 7, 10 m) para quase tudo: cada prédio ganha a sua
    if (!b.l && height <= 14.5) {
      if (height < 5) height = rnd() < 0.4 ? 6.5 + rnd() * 3.5 : 3.4 + rnd() * 1.7;
      else height = Math.min(19, Math.max(6.5, height * (0.72 + rnd() * 0.95)));
    }
    const top = hMax + height;
    const tower = height > 20;
    const big = Math.abs(area) / 2 > 3500;
    const hist = !!b.l || (!tower && !big && rnd() < 0.62);
    const pick = (opts) => { let x = rnd() * opts.reduce((a, o) => a + o[1], 0); for (const o of opts) { x -= o[1]; if (x <= 0) return o[0]; } return opts[0][0]; };
    const style = b.l ? 0 : tower ? [3, 4, 9][b.s % 3] : hist ? pick([[0, 34], [2, 34], [5, 14], [7, 18]]) : pick([[1, 40], [6, 22], [8, 38]]);
    col.set(b.c && /^#|^[a-z]+$/.test(b.c) ? safeColor(b.c) : PALETTE[Math.floor(rnd() * PALETTE.length)]);
    // cada prédio com tom, desgaste e largura de janela próprios
    col.offsetHSL((rnd() - 0.5) * 0.04, (rnd() - 0.5) * 0.12, (rnd() - 0.5) * 0.1);
    const bayW = tower ? 3.0 + rnd() * 0.8 : 2.7 + rnd() * 1.3, floorH = 3.0 + rnd() * 0.6;
    if (b.l === 1) col.set('#e7a7a9');
    if (b.l === 2) col.set('#f4efe2');
    if (style === 3) col.lerp(new THREE.Color('#c9cfd4'), 0.6);
    if (style === 4) col.lerp(new THREE.Color('#e9e6df'), 0.45);
    if (!hist && style === 1 && rnd() < 0.35) col.lerp(new THREE.Color('#ffffff'), 0.4);
    col.convertSRGBToLinear();
    // térreo pintado de outra cor em muitas lojas
    if (rnd() < 0.38) gcolObj.set(PALETTE[Math.floor(rnd() * PALETTE.length)]).convertSRGBToLinear(); else gcolObj.copy(col);
    trimCol.copy(col).lerp(white, hist ? 0.75 : 0.35);
    if (style === 3) trimCol.set(0.55, 0.58, 0.6);

    // térreo e andares
    const single = height < 5.2;
    const gH = single ? height : hist ? 4.4 : 3.6;
    const g1 = hMax + gH;
    const floors = single ? 0 : Math.max(1, Math.round((top - g1) / floorH));
    const fh = single ? 1 : (top - g1) / floors;
    const accentTop = !hist && !tower && !single && rnd() < 0.32;
    const accentCol = lin(['#c0392b', '#1f618d', '#1e8449', '#d4a017', '#7d3c98', '#d35400', '#2c3e50', '#0e8a8a'][Math.floor(rnd() * 8)]);

    // ruas em volta: para cada aresta, há rua na frente?
    const edges = [];
    for (let k = 0; k < n; k++) {
      const P1 = pts[k], P2 = pts[(k + 1) % n];
      const dx = P2[0] - P1[0], dz = P2[1] - P1[1], len = Math.hypot(dx, dz) || 1;
      const t = [dx / len, dz / len], nn = [sg * t[1], -sg * t[0]];
      let road = null;
      if (len > 2.4) {
        const mx = (P1[0] + P2[0]) / 2, mz = (P1[1] + P2[1]) / 2;
        for (const o of [3, 6, 10, 14]) { road = roadNear(mx + nn[0] * o, mz + nn[1] * o); if (road) break; }
      }
      edges.push({ P1, P2, len, t, n: nn, road });
    }
    const commercial = !b.l && !tower && (edges.some((e) => e.road && e.road.big) || rnd() < 0.5);
    const shopW = 3.2;

    let perim = 0;
    for (const e of edges) {
      const { P1, P2, len, t, n: nn } = e;
      const [x1, z1] = P1, [x2, z2] = P2;
      const u0 = Math.round(perim / bayW), nb = Math.max(1, Math.round(len / bayW)), u1 = u0 + nb;
      perim += len;
      colliders.push([x1, z1, x2, z2]);
      const street = !!e.road && !b.l;
      const gA = heightAt(x1, z1), gB = heightAt(x2, z2);
      // térreo
      if (street || single) {
        const atlas = street && commercial;
        const bw = len / nb;
        for (let k = 0; k < nb; k++) {
          let cell;
          if (atlas) { const r = rnd(); cell = r < 0.45 ? 1 : r < 0.8 ? 0 : 2; } else cell = hist && !single ? 3 : (rnd() < 0.7 ? 3 : 0);
          if (!street && single && style !== 1) cell = 3;
          const ax = x1 + t[0] * bw * k, az = z1 + t[1] * bw * k, bx = x1 + t[0] * bw * (k + 1), bz = z1 + t[1] * bw * (k + 1);
          const ua = cell * 0.25 + 0.0005, ub = (cell + 1) * 0.25 - 0.0005;
          // cada vão acompanha o chão da calçada (ruas em ladeira)
          const fy = Math.min(hMax, Math.max(heightAt(ax, az), heightAt(bx, bz))) + 0.12;
          const ym = Math.min(g1 - 0.2, fy + gH * 0.76);
          quad(tb.trim, [ax, base, az], [ax, fy, az], [bx, fy, bz], [bx, base, bz], [0, 0], [0, 0.3], [bw / 2, 0.3], [bw / 2, 0], stone);
          quad(tb.walls[GROUND], [ax, fy, az], [ax, ym, az], [bx, ym, bz], [bx, fy, bz], [ua, 0.02], [ua, 0.76], [ub, 0.76], [ub, 0.02], gcol);
          quad(tb.walls[GROUND], [ax, ym, az], [ax, g1, az], [bx, g1, bz], [bx, ym, bz], [ua, 0.76], [ua, 1], [ub, 1], [ub, 0.76], gcol);
          if (cell === 3 && rnd() < 0.08) tb.acs.push([ax + t[0] * bw * 0.72 + nn[0] * 0.2, fy + gH * 0.24, az + t[1] * bw * 0.72 + nn[1] * 0.2, nn, 0]);
        }
        if (atlas) {
          // letreiro sobre as portas, em pedaços de até ~9 m
          const parts = Math.max(1, Math.round(len / 8));
          const pl = len / parts;
          for (let k = 0; k < parts; k++) {
            if (rnd() < 0.18) continue;
            const a = 0.25 + k * pl, bb = (k + 1) * pl - 0.25;
            const A = [x1 + t[0] * a, z1 + t[1] * a], B = [x1 + t[0] * bb, z1 + t[1] * bb];
            const sc = lin(SIGN_COL[Math.floor(rnd() * SIGN_COL.length)]);
            const row = Math.floor(rnd() * 8), v0 = row / 8 + 0.004, v1 = (row + 1) / 8 - 0.004, ulen = Math.min(1, (bb - a) / 7);
            const yb = g1 - gH * 0.21 + 0.02, yt = yb + Math.min(0.95, gH * 0.17);
            const suv = sg > 0 ? [[ulen, v0], [ulen, v1], [0, v1], [0, v0]] : [[0, v0], [0, v1], [ulen, v1], [ulen, v0]];
            band(tb.sign, A, B, t, nn, yb, yt, 0.12, sc, { e0: 0, e1: 0, ends: true, uv: suv, topCol: tmp.copy(sc).multiplyScalar(0.7).clone(), botCol: sc });
            if (rnd() < 0.5) { // toldo
              const ac = lin(AWN_COL[Math.floor(rnd() * AWN_COL.length)]);
              const y0 = yb - 0.12, depth = 1.15, drop = 0.55;
              const o = (P, k2) => [P[0] + nn[0] * k2, P[1] + nn[1] * k2];
              const A0 = o(A, 0.02), B0 = o(B, 0.02), A1 = o(A, depth), B1 = o(B, depth);
              const L = (bb - a) / 1.0;
              quad(tb.awn, [A0[0], y0, A0[1]], [A1[0], y0 - drop, A1[1]], [B1[0], y0 - drop, B1[1]], [B0[0], y0, B0[1]], [0, 0], [0, 1], [L, 1], [L, 0], ac);
              quad(tb.awn, [A1[0], y0 - drop, A1[1]], [A1[0], y0 - drop - 0.22, A1[1]], [B1[0], y0 - drop - 0.22, B1[1]], [B1[0], y0 - drop, B1[1]], [0, 0], [0, 1], [L, 1], [L, 0], ac);
            }
          }
        }
        if (!single) band(tb.trim, P1, P2, t, nn, g1 - 0.1, g1 + 0.22, hist ? 0.26 : 0.14, trimCol);
      } else if (!single) {
        // sem rua: a fachada do andar continua até embaixo
        const yl = Math.min(gA, gB) + 0.3, vB = (yl - g1) / fh;
        quad(tb.trim, [x1, base, z1], [x1, yl, z1], [x2, yl, z2], [x2, base, z2], [0, 0], [0, 0.3], [len / 2, 0.3], [len / 2, 0], stone);
        quad(tb.walls[style], [x1, yl, z1], [x1, g1, z1], [x2, g1, z2], [x2, yl, z2], [u0, vB], [u0, 0], [u1, 0], [u1, vB], col);
      }
      if (!single) {
        // andares superiores
        quad(tb.walls[style], [x1, g1, z1], [x1, top, z1], [x2, top, z2], [x2, g1, z2], [u0, 0], [u0, floors], [u1, floors], [u1, 0], col);
        if (accentTop && len > 2.4) band(tb.trim, P1, P2, t, nn, top - 0.9, top, 0.05, accentCol);
        if (hist && street && len > 2.4) for (let f = 1; f < floors; f++) band(tb.trim, P1, P2, t, nn, g1 + f * fh - 0.06, g1 + f * fh + 0.12, 0.12, trimCol);
        // ar-condicionado de janela, como em todo prédio do Centro
        const pAC = style === 1 ? 0.1 : style === 4 ? 0.06 : style === 3 ? 0 : 0.025;
        if (pAC && len > 2.4) {
          const bw = len / nb;
          for (let f = 0; f < floors; f++) for (let k = 0; k < nb; k++) {
            if (rnd() > pAC) continue;
            const along = bw * (k + (style === 4 ? 0.8 : 0.5)), y = g1 + f * fh + (style === 1 ? 0.55 : 1.0);
            tb.acs.push([x1 + t[0] * along + nn[0] * 0.22, y, z1 + t[1] * along + nn[1] * 0.22, nn, style === 4 ? 1 : 0]);
          }
        }
        // varandas dos residenciais altos
        if (style === 4 && len > 3) {
          for (let f = 0; f < floors; f++) {
            const y = g1 + f * fh;
            const A = [x1 + t[0] * 0.4, z1 + t[1] * 0.4], B = [x2 - t[0] * 0.4, z2 - t[1] * 0.4];
            band(tb.trim, A, B, t, nn, y - 0.14, y + 0.02, 1.2, trimCol, { e0: 0, e1: 0, ends: true });
            const o = (P) => [P[0] + nn[0] * 1.2, P[1] + nn[1] * 1.2], A1 = o(A), B1 = o(B), L = (len - 0.8) / 1.2;
            quad(tb.rail, [A1[0], y + 0.02, A1[1]], [A1[0], y + 1.08, A1[1]], [B1[0], y + 1.08, B1[1]], [B1[0], y + 0.02, B1[1]], [0, 0], [0, 1], [L, 1], [L, 0], white);
            quad(tb.rail, [A[0], y + 0.02, A[1]], [A[0], y + 1.08, A[1]], [A1[0], y + 1.08, A1[1]], [A1[0], y + 0.02, A1[1]], [0, 0], [0, 1], [1, 1], [1, 0], white);
            quad(tb.rail, [B1[0], y + 0.02, B1[1]], [B1[0], y + 1.08, B1[1]], [B[0], y + 1.08, B[1]], [B[0], y + 0.02, B[1]], [0, 0], [0, 1], [1, 1], [1, 0], white);
          }
        }
      }
      // pilastras nos cantos dos casarões
      if (hist && (street || !b.r) && len > 3.2 && n <= 10) {
        const pw = 0.55, pd = 0.14, yb = single ? hMax + 0.12 : g1 + 0.22;
        const s0 = [x1, z1], s1 = [x1 + t[0] * pw, z1 + t[1] * pw], e0 = [x2 - t[0] * pw, z2 - t[1] * pw], e1 = [x2, z2];
        band(tb.trim, s0, s1, t, nn, yb, top, pd, trimCol, { e0: pd, e1: 0, endB: true, top: false, bottom: false });
        band(tb.trim, e0, e1, t, nn, yb, top, pd, trimCol, { e0: 0, e1: pd, endA: true, top: false, bottom: false });
      }
    }

    // coroamento: cornija + platibanda (casarões e prédios de laje) ou telhado de 4 águas
    const parapet = hist || !b.r || tower;
    if (parapet) {
      const ph = tower ? 1.0 : hist ? 1.15 : 0.9;
      for (const e of edges) {
        if (e.len < 0.3) continue;
        const { P1, P2, t, n: nn } = e;
        if (b.r && !e.road && !b.l) continue; // casarão de telhado: coroamento só na frente
        if (hist || style === 1) band(tb.trim, P1, P2, t, nn, top - 0.45, top, hist ? 0.3 : 0.14, trimCol);
        // platibanda: face externa, interna e capa
        band(tb.trim, P1, P2, t, nn, top, top + ph, 0.0, trimCol, { inset: -0.2, e0: 0, e1: 0, top: false, bottom: false });
        band(tb.trim, P1, P2, t, nn, top, top + ph, -0.2, trimCol, { inset: 0, e0: 0, e1: 0, top: false, bottom: false });
        band(tb.trim, P1, P2, t, nn, top + ph, top + ph + 0.1, 0.08, trimCol, { inset: -0.24, e0: 0.08, e1: 0.08, bottom: false });
        if (hist && e.len > 4 && !tower) { // frontão central sobre a platibanda
          const mid = e.len / 2, fw = Math.min(2.6, e.len * 0.3);
          const A = [P1[0] + t[0] * (mid - fw / 2), P1[1] + t[1] * (mid - fw / 2)], B = [P1[0] + t[0] * (mid + fw / 2), P1[1] + t[1] * (mid + fw / 2)];
          if (e.road) band(tb.trim, A, B, t, nn, top + ph, top + ph + 0.65, 0.04, trimCol, { e0: 0, e1: 0, ends: true, inset: -0.2 });
        }
      }
    }
    if (b.r && n === 4) {
      // telhado de quatro águas (o mais comum nas casas de Manaus)
      const e0 = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]), e1 = Math.hypot(pts[2][0] - pts[1][0], pts[2][1] - pts[1][1]);
      const sI = e0 >= e1 ? 0 : 1;
      const A = pts[sI], B = pts[sI + 1], C = pts[(sI + 2) % 4], D = pts[(sI + 3) % 4];
      const Lh = Math.max(e0, e1) / 2, Sh = Math.min(e0, e1) / 2;
      const ux = (B[0] - A[0]) / (2 * Lh), uz = (B[1] - A[1]) / (2 * Lh);
      const gable = !hist && Lh / Sh > 1.15 && rnd() < 0.4;
      const rh = Math.min(3.0, Sh * (gable ? 0.42 : 0.55)), rr = gable ? Lh : Math.max(0, Lh - Sh);
      const R1 = [cx - ux * rr, top + rh, cz - uz * rr], R2 = [cx + ux * rr, top + rh, cz + uz * rr];
      const ov = hist || gable ? 0 : 0.55, ey = top - ov * (rh / Sh);
      const out = (P) => { const dx = P[0] - cx, dz = P[1] - cz, l = Math.hypot(dx, dz) || 1; return [P[0] + (dx / l) * ov * 1.41, ey, P[1] + (dz / l) * ov * 1.41]; };
      const a = out(A), bb = out(B), c = out(C), d = out(D);
      const sl = Math.hypot(Sh + ov, rh) / 2.2, L2 = (2 * Lh + 2 * ov) / 2.2, sw = (2 * Sh + 2 * ov) / 2.2;
      quad(tb.tile, a, R1, R2, bb, [0, 0], [(L2 - 2 * rr / 2.2) / 2, sl], [(L2 + 2 * rr / 2.2) / 2, sl], [L2, 0], white);
      quad(tb.tile, c, R2, R1, d, [0, 0], [(L2 - 2 * rr / 2.2) / 2, sl], [(L2 + 2 * rr / 2.2) / 2, sl], [L2, 0], white);
      if (gable) { // empena: parede triangular na cor da casa
        tri(tb.trim, bb, R2, c, [0, 0], [0.5, 0.5], [1, 0], col);
        tri(tb.trim, d, R1, a, [0, 0], [0.5, 0.5], [1, 0], col);
      } else {
        tri(tb.tile, bb, R2, c, [0, 0], [sw / 2, sl], [sw, 0], white);
        tri(tb.tile, d, R1, a, [0, 0], [sw / 2, sl], [sw, 0], white);
      }
      if (!hist) { // testeira (forro do beiral)
        const soff = lin('#e8e2d6');
        const P = [a, bb, c, d], Q = [A, B, C, D];
        for (let k = 0; k < 4; k++) { const p1 = P[k], p2 = P[(k + 1) % 4], q1 = Q[k], q2 = Q[(k + 1) % 4]; quad(tb.trim, [q1[0], top - 0.02, q1[1]], [p1[0], ey, p1[2]], [p2[0], ey, p2[2]], [q2[0], top - 0.02, q2[1]], [0, 0], [0, 0.2], [1, 0.2], [1, 0], soff); }
      }
      // fecha o topo das paredes por baixo do telhado
      const ring = pts.map(([x, z]) => new THREE.Vector2(x, z));
      const rc = lin('#6d6a66');
      for (const tt of THREE.ShapeUtils.triangulateShape(ring, [])) tri(tb.roof, [ring[tt[0]].x, top - 0.01, ring[tt[0]].y], [ring[tt[2]].x, top - 0.01, ring[tt[2]].y], [ring[tt[1]].x, top - 0.01, ring[tt[1]].y], [0, 0], [0, 0], [0, 0], rc);
    } else {
      const ring = pts.map(([x, z]) => new THREE.Vector2(x, z));
      const rc = new THREE.Color().setHSL(0, 0, 0.4 + (b.s % 10) * 0.02).convertSRGBToLinear();
      for (const tt of THREE.ShapeUtils.triangulateShape(ring, [])) {
        const v = [ring[tt[0]], ring[tt[2]], ring[tt[1]]];
        tri(tb.roof, [v[0].x, top, v[0].y], [v[1].x, top, v[1].y], [v[2].x, top, v[2].y], [v[0].x / 6, v[0].y / 6], [v[1].x / 6, v[1].y / 6], [v[2].x / 6, v[2].y / 6], rc);
      }
      // andar recuado no topo (cobertura), em parte dos prédios altos
      let tiered = false;
      if (n === 4 && !b.l && !single && (tower || floors >= 4) && Math.abs(area) / 2 > 120 && rnd() < (tower ? 0.75 : 0.5)) {
        tiered = true;
        const k = 0.55 + rnd() * 0.25, fl2 = 1 + Math.floor(rnd() * 3), topT = top + fl2 * floorH;
        const q = pts.map(([x, z]) => [cx + (x - cx) * k, cz + (z - cz) * k]);
        let pp = 0;
        for (let m = 0; m < 4; m++) {
          const [x1, z1] = q[m], [x2, z2] = q[(m + 1) % 4], len2 = Math.hypot(x2 - x1, z2 - z1), nb2 = Math.max(1, Math.round(len2 / bayW)), u0t = Math.round(pp / bayW);
          pp += len2;
          quad(tb.walls[style], [x1, top, z1], [x1, topT, z1], [x2, topT, z2], [x2, top, z2], [u0t, 0], [u0t, fl2], [u0t + nb2, fl2], [u0t + nb2, 0], col);
        }
        const rc2 = new THREE.Color().setHSL(0, 0, 0.5).convertSRGBToLinear();
        for (const tt of THREE.ShapeUtils.triangulateShape(q.map(([x, z]) => new THREE.Vector2(x, z)), [])) {
          const v = [q[tt[0]], q[tt[2]], q[tt[1]]];
          tri(tb.roof, [v[0][0], topT, v[0][1]], [v[1][0], topT, v[1][1]], [v[2][0], topT, v[2][1]], [0, 0], [0, 0], [0, 0], rc2);
        }
      }
      // caixa d'água e casa de máquinas nas lajes
      if (!tiered && !b.l && Math.abs(area) / 2 > 60 && rnd() < 0.55) {
        const w = 1.6 + rnd() * 1.2, hh = 1.4 + (tower ? 1.4 : 0);
        const ox = cx + (rnd() - 0.5) * 2, oz = cz + (rnd() - 0.5) * 2;
        const C4 = [[ox - w, oz - w], [ox + w, oz - w], [ox + w, oz + w], [ox - w, oz + w]];
        const tc = lin(rnd() < 0.5 ? '#3c78b5' : '#d9d6cf');
        for (let k = 0; k < 4; k++) { const Pa = C4[k], Pb = C4[(k + 1) % 4]; quad(tb.trim, [Pa[0], top, Pa[1]], [Pa[0], top + hh, Pa[1]], [Pb[0], top + hh, Pb[1]], [Pb[0], top, Pb[1]], [0, 0], [0, 0.5], [1, 0.5], [1, 0], tc); }
        quad(tb.trim, [C4[0][0], top + hh, C4[0][1]], [C4[1][0], top + hh, C4[1][1]], [C4[2][0], top + hh, C4[2][1]], [C4[3][0], top + hh, C4[3][1]], [0, 0], [0, 1], [1, 1], [1, 0], tc);
      }
    }
    if (b.l === 1) landmarkObjs.push(landmarkFns.teatroDome(pts, top + 1.15, scene));
    if (b.l === 2) landmarkObjs.push(landmarkFns.cathedralTowers(pts, top, scene, col));
  }

  const toMesh = (buf, mat, cast = true) => {
    if (!buf.i.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(buf.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(buf.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(buf.c, 3));
    g.setIndex(buf.i);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.castShadow = cast; m.receiveShadow = true;
    scene.add(m);
    return m;
  };
  let tris = 0, acCount = 0; const cat = {};
  for (const t of tiles.values()) {
    t.walls.forEach((b, i) => toMesh(b, mats[i]));
    toMesh(t.roof, flatRoofMat); toMesh(t.tile, roofMat);
    const dm = [toMesh(t.trim, trimMat, false), toMesh(t.sign, signMat, false), toMesh(t.awn, awnMat, true), toMesh(t.rail, railMat, false)];
    if (dm[3]) dm[3].renderOrder = 2;
    const ac = makeACs(t.acs); if (ac) { scene.add(ac); dm.push(ac); acCount += t.acs.length; }
    for (const m of dm) if (m) details.push({ m, x: t.cx, z: t.cz });
    for (const k of ['roof', 'tile', 'trim', 'sign', 'awn', 'rail']) { tris += t[k].i.length / 3; cat[k] = (cat[k] || 0) + t[k].i.length / 3; }
    t.walls.forEach((w, i) => { tris += w.i.length / 3; cat['w' + i] = (cat['w' + i] || 0) + w.i.length / 3; });
  }

  tris += acCount * 12;
  // detalhes (cornijas, letreiros, toldos, aparelhos) só perto da câmera
  const R = (2 * HALF) / TILE / 2 * 1.42 + (quality.mobile ? 170 : 260);
  const updateLod = (x, z) => { for (const d of details) d.m.visible = Math.hypot(d.x - x, d.z - z) < R; };
  return { colliders, landmarkObjs, updateLod, stats: { tris, acs: acCount, cat } };
}

let acGeo, acMat;
function makeACs(list) {
  if (!list.length) return null;
  acGeo ||= new THREE.BoxGeometry(1, 1, 1);
  acMat ||= new THREE.MeshStandardMaterial({ map: acTexture(), color: 0xf2f2ef, roughness: 0.6 });
  const im = new THREE.InstancedMesh(acGeo, acMat, list.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  list.forEach(([x, y, z, nn, kind], k) => {
    q.setFromAxisAngle(up, Math.atan2(nn[0], nn[1]));
    if (kind === 1) sc.set(0.85, 0.58, 0.3); else sc.set(0.7, 0.44, 0.5);
    p.set(x, y, z); im.setMatrixAt(k, m4.compose(p, q, sc));
  });
  im.computeBoundingSphere();
  im.receiveShadow = true;
  return im;
}

function safeColor(c) { try { const t = new THREE.Color(c); return '#' + t.getHexString(); } catch { return '#eeeeee'; } }
