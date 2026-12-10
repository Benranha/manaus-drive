import { MEDALS } from './festival.js';

const $ = (s) => document.querySelector(s);
const nf = new Intl.NumberFormat('pt-BR');
export const fmtT = (t) => { const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(2).padStart(5, '0')}`; };
const stars = (n, of = 3) => '★'.repeat(n) + '☆'.repeat(of - n);

export class UI {
  constructor() {
    this.speedo = $('#speedo'); this.sg = this.speedo.getContext('2d');
    this.routePts = null; this.chainT = 0; this.lastCount = null;
    this.onStart = null;
    $('#offer').onclick = () => this.onStart?.(this.offered);
  }
  profile(s, need) {
    for (const [l, x, c] of [['#h-lvl', '#h-xp', '#h-cr'], ['#m-lvl', '#m-xp', '#m-cr']]) {
      $(l).textContent = s.level; $(x).style.width = `${Math.min(100, (s.xp / need) * 100)}%`;
      $(c).textContent = c === '#h-cr' ? `${nf.format(Math.floor(s.cr))} cr` : nf.format(Math.floor(s.cr));
    }
  }
  chain(c) {
    const el = $('#chain');
    el.className = '';
    $('#c-name').textContent = c.label;
    $('#c-pts').textContent = nf.format(Math.round(c.pts));
    $('#c-mult').textContent = `x${c.mult.toFixed(1)}`;
  }
  chainEnd(c, ok, total) {
    const el = $('#chain');
    el.className = ok ? 'bank' : 'broke';
    $('#c-name').textContent = ok ? 'HABILIDADE' : 'BATEU! COMBO PERDIDO';
    $('#c-pts').textContent = ok ? `+${nf.format(total)}` : nf.format(Math.round(c.pts));
    $('#c-mult').textContent = ok ? `${c.count} manobras` : 'x0';
    clearTimeout(this.chainT);
    this.chainT = setTimeout(() => { el.className = 'hide'; }, 2200);
  }
  notify(title, sub = '', color = '#ff2d78', ms = 3200) {
    const n = document.createElement('div');
    n.className = 'note'; n.style.borderLeftColor = color;
    n.innerHTML = `<b></b><small></small>`; n.querySelector('b').textContent = title; n.querySelector('small').textContent = sub;
    const box = $('#notes'); box.prepend(n);
    const max = Math.min(innerWidth, innerHeight) < 500 ? 2 : 3;
    while (box.children.length > max) box.lastChild.remove();
    setTimeout(() => { n.classList.add('out'); setTimeout(() => n.remove(), 400); }, ms);
  }
  levelUp(level, cr) { this.notify(`NÍVEL ${level}!`, `+${nf.format(cr)} créditos`, '#ffc533', 4200); }
  radar(name, kmh, st, best) { this.notify(`${name}  ${Math.round(kmh)} km/h`, `${stars(st)}  ·  recorde ${Math.round(best)} km/h`, '#2fa8ff'); }
  offer(e) {
    if (e === this.offered) return;
    this.offered = e;
    $('#offer').hidden = !e;
    if (e) { $('#o-name').textContent = e.name; $('#o-sub').textContent = e.sub || ''; }
  }
  zone(E, done) {
    const el = $('#zone');
    if (done) {
      el.hidden = true;
      this.notify(`${done.name.replace('Zona de Drift · ', 'DRIFT · ')}  ${nf.format(done.score)}`, `${stars(done.stars)}  ·  recorde ${nf.format(Math.round(done.best))}`, '#b44dff', 4000);
      return;
    }
    el.hidden = !E;
    if (!E) return;
    $('#z-name').textContent = E.name;
    $('#z-score').textContent = nf.format(Math.round(E.score));
    $('#z-stars').textContent = stars(E.targets.filter((t) => E.score >= t).length);
  }
  race(E, veh) {
    const el = $('#race'), ct = $('#count');
    if (!E) { el.hidden = true; ct.hidden = true; this.lastCount = null; return; }
    el.hidden = false;
    if (E.state === 'count') {
      const n = Math.ceil(E.count);
      ct.hidden = false;
      if (n !== this.lastCount) { ct.textContent = n > 0 ? n : 'JÁ!'; ct.classList.remove('pop'); void ct.offsetWidth; ct.classList.add('pop'); this.lastCount = n; }
      $('#r-time').textContent = '0:00.00';
      $('#r-info').textContent = E.name;
      $('#r-target').textContent = `Ouro: ${fmtT(E.targets[2])}`;
      return;
    }
    if (this.lastCount !== 'go') { this.lastCount = 'go'; ct.textContent = 'JÁ!'; ct.classList.remove('pop'); void ct.offsetWidth; ct.classList.add('pop'); setTimeout(() => { ct.hidden = true; }, 900); }
    $('#r-time').textContent = fmtT(E.t);
    const c = E.cps[E.idx];
    $('#r-info').textContent = `Ponto ${E.idx + 1}/${E.cps.length} · ${Math.round(Math.hypot(c.x - veh.x, c.z - veh.z))} m`;
    // meta da medalha que ainda dá para pegar (projeção pelo ritmo até aqui)
    const frac = (E.idx + 1) / E.cps.length, proj = E.idx ? E.t / (E.idx / E.cps.length) : E.targets[2];
    const m = E.targets.filter((x) => proj <= x).length;
    const tgt = $('#r-target');
    tgt.textContent = m ? `Ritmo de ${MEDALS[m]}` : 'Acelere! Fora do ritmo de medalha';
    tgt.style.color = ['#ff6b6b', '#e0a070', '#dfe6ee', '#ffc533'][m];
    void frac;
    const ang = Math.atan2(c.x - veh.x, c.z - veh.z) - veh.heading;
    $('#arrow').style.transform = `rotate(${-ang - Math.PI / 2}rad)`;
  }
  result(r) {
    const el = $('#result'); el.hidden = false;
    $('#res-ev').textContent = r.name;
    const md = $('#res-medal'); md.className = `medal m${r.medal}`; md.textContent = r.medal ? '★' : '–';
    $('#res-time').textContent = fmtT(r.t);
    $('#res-best').textContent = `${r.medal ? 'Medalha de ' + MEDALS[r.medal] : 'Sem medalha'} · recorde ${fmtT(r.best)}${r.record ? ' · NOVO RECORDE!' : ''}`;
    $('#res-rew').textContent = `+${nf.format(r.cr)} créditos · +${nf.format(r.xp)} XP`;
  }
  route(pts) { this.routePts = pts; }

  // velocímetro em arco
  drawSpeedo(kmh, rpm, redline, gear, nitro = 0) {
    const c = this.sg, W = 300, H = 190, cx = W / 2, cy = 160, R = 128;
    c.clearRect(0, 0, W, H);
    const a0 = Math.PI * 0.82, a1 = Math.PI * 2.18;
    c.lineCap = 'round';
    c.lineWidth = 12; c.strokeStyle = 'rgba(10,12,20,0.55)'; c.beginPath(); c.arc(cx, cy, R, a0, a1); c.stroke();
    const f = Math.min(1, rpm / redline);
    const gr = c.createLinearGradient(cx - R, 0, cx + R, 0); gr.addColorStop(0, '#ff8a1f'); gr.addColorStop(1, '#ff2d78');
    c.lineWidth = 8; c.strokeStyle = f > 0.9 ? '#ff3b3b' : gr; c.beginPath(); c.arc(cx, cy, R, a0, a0 + (a1 - a0) * f); c.stroke();
    // marcas
    c.strokeStyle = 'rgba(255,255,255,0.5)'; c.lineWidth = 2;
    for (let k = 0; k <= 8; k++) { const a = a0 + ((a1 - a0) * k) / 8; c.beginPath(); c.moveTo(cx + Math.cos(a) * (R - 14), cy + Math.sin(a) * (R - 14)); c.lineTo(cx + Math.cos(a) * (R - 22), cy + Math.sin(a) * (R - 22)); c.stroke(); }
    c.fillStyle = '#fff'; c.textAlign = 'center';
    c.font = 'italic 900 64px system-ui, sans-serif'; c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 10;
    c.fillText(Math.round(kmh), cx, cy - 22);
    c.shadowBlur = 0;
    c.font = '700 14px system-ui, sans-serif'; c.fillStyle = 'rgba(255,255,255,0.7)'; c.fillText('km/h', cx, cy);
    c.font = 'italic 900 26px system-ui, sans-serif'; c.fillStyle = '#ff2d78'; c.fillText(gear, cx, cy + 28 > H ? cy - 92 : cy - 92);
    void nitro;
  }

  // minimapa com rota e eventos
  drawMini(mini, base, veh, world, events, boards, gpsTarget) {
    const mg = mini.getContext('2d'), W = mini.width, k = base.k, zoom = 1.5 + Math.min(1.4, veh.kmh / 110);
    mg.save(); mg.clearRect(0, 0, W, W);
    mg.beginPath(); mg.arc(W / 2, W / 2, W / 2 - 2, 0, Math.PI * 2); mg.clip();
    mg.translate(W / 2, W / 2); mg.rotate(Math.PI + veh.heading); mg.scale(2 / zoom, 2 / zoom);
    mg.drawImage(base, -(veh.x + world.HALF) * k, -(veh.z + world.HALF) * k);
    const P = (x, z) => [(x - veh.x) * k, (z - veh.z) * k];
    const pts = this.routePts || gpsTarget?.pts;
    if (pts) {
      mg.strokeStyle = this.routePts ? '#ff2d78' : '#b44dff'; mg.lineWidth = 5 * k; mg.lineJoin = 'round'; mg.lineCap = 'round';
      mg.beginPath(); for (const [x, z] of pts) mg.lineTo(...P(x, z)); mg.stroke();
    }
    const dot = (x, z, col, r) => { const [px, py] = P(x, z); mg.fillStyle = col; mg.beginPath(); mg.arc(px, py, r * zoom / 2, 0, Math.PI * 2); mg.fill(); mg.strokeStyle = '#fff'; mg.lineWidth = zoom / 2; mg.stroke(); };
    if (!this.routePts) for (const e of events) dot(e.mx, e.mz, e.type === 'race' ? '#ff2d78' : e.type === 'radar' ? '#2fa8ff' : '#b44dff', 5);
    for (const b of boards) if (!b.found) dot(b.x, b.z, '#ff8a1f', 2.6);
    mg.restore();
    mg.fillStyle = '#ff2d78'; mg.strokeStyle = '#fff'; mg.lineWidth = 2;
    mg.beginPath(); mg.moveTo(W / 2, W / 2 - 10); mg.lineTo(W / 2 + 7, W / 2 + 8); mg.lineTo(W / 2, W / 2 + 3); mg.lineTo(W / 2 - 7, W / 2 + 8); mg.closePath(); mg.fill(); mg.stroke();
  }
}
