// Som sintetizado: ronco de V8, pneus cantando, vento e batidas.
export class CarAudio {
  constructor() { this.ctx = null; this.muted = false; this.prof = { pitch: 1, rough: 0.25, bright: 1 }; }
  // timbre de cada carro
  setCar(id) { this.prof = { camaro: { pitch: 1, rough: 0.25, bright: 1 }, classic: { pitch: 0.9, rough: 0.45, bright: 0.8 }, amg: { pitch: 1.08, rough: 0.3, bright: 1.25 }, urus: { pitch: 1.05, rough: 0.18, bright: 1.15 } }[id] || this.prof; if (this.lfoG) this.lfoG.gain.value = this.prof.rough; }
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    const master = (this.master = ctx.createGain()); master.gain.value = this.muted ? 0 : 0.55; master.connect(ctx.destination);
    const comp = ctx.createDynamicsCompressor(); comp.connect(master);

    // motor: dente-de-serra na frequência de explosão + sub-harmônico (o "borbulhar" do V8)
    const eng = ctx.createGain(); eng.gain.value = 0.0;
    const shaper = ctx.createWaveShaper(); shaper.curve = this.curve(2.2);
    const lp = (this.lp = ctx.createBiquadFilter()); lp.type = 'lowpass'; lp.frequency.value = 600; lp.Q.value = 2.5;
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth';
    const o2 = ctx.createOscillator(); o2.type = 'square';
    const o3 = ctx.createOscillator(); o3.type = 'sawtooth';
    const g1 = ctx.createGain(), g2 = ctx.createGain(), g3 = ctx.createGain();
    g1.gain.value = 0.5; g2.gain.value = 0.35; g3.gain.value = 0.18;
    o1.connect(g1).connect(shaper); o2.connect(g2).connect(shaper); o3.connect(g3).connect(shaper);
    // irregularidade do V8 cross-plane
    const lfo = ctx.createOscillator(); lfo.type = 'sine'; const lfoG = (this.lfoG = ctx.createGain()); lfoG.gain.value = this.prof.rough;
    const am = ctx.createGain(); am.gain.value = 0.75;
    lfo.connect(lfoG).connect(am.gain);
    shaper.connect(am).connect(lp).connect(eng).connect(comp);
    [o1, o2, o3, lfo].forEach((o) => o.start());
    Object.assign(this, { eng, o1, o2, o3, lfo });

    // ruído (pneu e vento)
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = nb.getChannelData(0);
    for (let k = 0; k < d.length; k++) d[k] = Math.random() * 2 - 1;
    const mkNoise = () => { const s = ctx.createBufferSource(); s.buffer = nb; s.loop = true; s.start(); return s; };
    const tbp = ctx.createBiquadFilter(); tbp.type = 'bandpass'; tbp.frequency.value = 1100; tbp.Q.value = 6;
    const tg = (this.tireG = ctx.createGain()); tg.gain.value = 0;
    mkNoise().connect(tbp).connect(tg).connect(comp);
    const tbp2 = ctx.createBiquadFilter(); tbp2.type = 'bandpass'; tbp2.frequency.value = 1650; tbp2.Q.value = 9;
    mkNoise().connect(tbp2).connect(tg);
    const wlp = ctx.createBiquadFilter(); wlp.type = 'lowpass'; wlp.frequency.value = 500;
    const wg = (this.windG = ctx.createGain()); wg.gain.value = 0;
    mkNoise().connect(wlp).connect(wg).connect(comp);
    this.noiseBuf = nb; this.comp = comp;
  }
  curve(k) {
    const n = 1024, c = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / n) * 2 - 1; c[i] = Math.tanh(k * x); }
    return c;
  }
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.55, this.ctx.currentTime, 0.05); }
  update(v, throttle, paused) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const f = (v.rpm / 60) * 4 * this.prof.pitch; // 8 cilindros, 4 tempos → 4 explosões por volta
    const red = v.P?.redline || 6500;
    this.o1.frequency.setTargetAtTime(f, t, 0.03);
    this.o2.frequency.setTargetAtTime(f / 2, t, 0.03);
    this.o3.frequency.setTargetAtTime(f * 1.5, t, 0.03);
    this.lfo.frequency.setTargetAtTime(v.rpm / 60 / 2, t, 0.05);
    this.lp.frequency.setTargetAtTime((380 + throttle * 1300 + v.rpm * 0.12) * this.prof.bright, t, 0.05);
    this.eng.gain.setTargetAtTime(paused ? 0 : 0.16 + throttle * 0.2 + (v.rpm / red) * 0.08, t, 0.06);
    const spd = Math.abs(v.u);
    this.tireG.gain.setTargetAtTime(paused ? 0 : Math.min(0.32, Math.max(0, v.slip - 0.12) * 0.55) * Math.min(1, spd / 4), t, 0.05);
    this.windG.gain.setTargetAtTime(paused ? 0 : Math.min(0.3, (spd * spd) / 3500), t, 0.2);
  }
  crash(strength) {
    if (!this.ctx || strength < 0.05) return;
    const ctx = this.ctx, s = ctx.createBufferSource(); s.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700 + strength * 1500;
    const g = ctx.createGain(); const t = ctx.currentTime;
    g.gain.setValueAtTime(Math.min(1, 0.25 + strength), t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35 + strength * 0.4);
    s.connect(f).connect(g).connect(this.comp); s.start(t, Math.random()); s.stop(t + 1);
    // baque grave
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(35, t + 0.25);
    const og = ctx.createGain(); og.gain.setValueAtTime(0.6 * strength, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(og).connect(this.comp); o.start(t); o.stop(t + 0.35);
  }
  beep(freq = 880) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.frequency.value = freq; g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    o.connect(g).connect(this.comp); o.start(t); o.stop(t + 0.3);
  }
  tone(freq, dur, type = 'sine', vol = 0.2, at = 0, slide = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + at, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.comp); o.start(t); o.stop(t + dur + 0.05);
  }
  noise(dur, freq, vol, q = 1, at = 0) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime + at, s = ctx.createBufferSource(); s.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(this.comp); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  // pontos guardados
  chime() { [784, 988, 1319].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.18, i * 0.07)); }
  // subiu de nível, terminou corrida
  fanfare() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.5, 'square', 0.09, i * 0.1)); this.tone(1047, 0.9, 'triangle', 0.14, 0.42); }
  // carro passou raspando
  whoosh() { this.noise(0.45, 900, 0.35, 0.7); }
  // placa bônus quebrando
  smash() { this.noise(0.5, 2400, 0.5, 0.6); this.noise(0.3, 600, 0.4, 0.8); this.tone(180, 0.25, 'sawtooth', 0.15, 0, 0.4); }
  // radar: clique de câmera
  camera() { this.noise(0.06, 3000, 0.4, 2); this.noise(0.08, 2200, 0.3, 2, 0.09); this.tone(1760, 0.12, 'sine', 0.1, 0.05); }
}
