// Controles: toque (botões), teclado, controle (gamepad) e inclinação do celular.
// steer: +1 = esquerda, -1 = direita.
export class Input {
  constructor() {
    this.state = { steer: 0, throttle: 0, brake: 0, handbrake: false };
    this.keys = new Set();
    this.touch = { left: false, right: false, gas: false, brake: false, hand: false };
    this.tilt = false; this.tiltValue = 0; this.tiltZero = null;
    this.digitalSteer = 0;
    this.onAction = () => {};
    addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (!e.repeat) {
        if (e.code === 'KeyC') this.onAction('camera');
        if (e.code === 'KeyR') this.onAction('reset');
        if (e.code === 'KeyT') this.onAction('drive');
        if (e.code === 'KeyM') this.onAction('mute');
        if (e.code === 'Escape' || e.code === 'KeyP') this.onAction('pause');
      }
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); for (const k in this.touch) this.touch[k] = false; });
  }

  bindTouch(root) {
    // cada dedo controla o botão sob ele; deslizar de ◀ para ▶ funciona sem levantar o dedo
    const pointers = new Map();
    const refresh = () => {
      for (const k in this.touch) this.touch[k] = false;
      for (const k of pointers.values()) if (k) this.touch[k] = true;
      root.querySelectorAll('[data-ctl]').forEach((el) => el.classList.toggle('on', !!this.touch[el.dataset.ctl]));
    };
    const at = (x, y) => { const el = document.elementFromPoint(x, y); const b = el && el.closest('[data-ctl]'); return b ? b.dataset.ctl : null; };
    // volante deslizante: posição do dedo ao longo da barra vira valor analógico
    const wheelEl = root.querySelector('[data-ctl=wheel]');
    const wheelVal = (e) => {
      const r = wheelEl.getBoundingClientRect(), rot = document.documentElement.classList.contains('rot');
      const f = rot ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
      let v = (f - 0.5) / 0.36;
      v = Math.max(-1, Math.min(1, v));
      return Math.abs(v) < 0.06 ? 0 : v;
    };
    const setWheel = (v) => { this.wheel = v; wheelEl?.style.setProperty('--k', v.toFixed(3)); };
    this.wheelPointer = null;
    const down = (e) => {
      const c = at(e.clientX, e.clientY);
      if (!c) return;
      e.preventDefault();
      if (c === 'wheel') { this.wheelPointer = e.pointerId; setWheel(wheelVal(e)); }
      pointers.set(e.pointerId, c);
      try { e.target.releasePointerCapture?.(e.pointerId); } catch {}
      refresh();
      if (navigator.vibrate && (c === 'hand')) navigator.vibrate(8);
    };
    const move = (e) => {
      if (!pointers.has(e.pointerId)) return;
      if (e.pointerId === this.wheelPointer) { setWheel(wheelVal(e)); return; }
      const c = at(e.clientX, e.clientY);
      const prev = pointers.get(e.pointerId);
      // só troca entre botões do mesmo grupo (direção / pedais)
      const grp = (k) => (k === 'left' || k === 'right' ? 's' : 'p');
      if (c && prev && grp(c) === grp(prev) && c !== prev) { pointers.set(e.pointerId, c); refresh(); }
    };
    const up = (e) => { if (e.pointerId === this.wheelPointer) { this.wheelPointer = null; setWheel(0); } if (pointers.delete(e.pointerId)) refresh(); };
    root.addEventListener('pointerdown', down, { passive: false });
    addEventListener('pointermove', move, { passive: true });
    addEventListener('pointerup', up); addEventListener('pointercancel', up);
    root.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  async enableTilt() {
    try {
      if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) {
        const r = await DeviceOrientationEvent.requestPermission();
        if (r !== 'granted') return false;
      }
    } catch { return false; }
    this.tiltZero = null;
    if (!this._tiltBound) {
      this._tiltBound = true;
      addEventListener('deviceorientation', (e) => {
        const angle = document.documentElement.classList.contains('rot') ? 90 : (screen.orientation && screen.orientation.angle) || window.orientation || 0;
        // em paisagem, girar o celular como volante = beta
        let v = Math.abs(angle) === 90 ? (angle === 90 ? e.beta : -e.beta) : e.gamma;
        if (v == null) return;
        if (this.tiltZero === null) this.tiltZero = 0;
        this.tiltValue = v;
      });
    }
    this.tilt = true;
    return true;
  }

  update(dt) {
    const k = this.keys, t = this.touch;
    let left = k.has('ArrowLeft') || k.has('KeyA') || t.left, right = k.has('ArrowRight') || k.has('KeyD') || t.right;
    let gas = k.has('ArrowUp') || k.has('KeyW') || t.gas, brk = k.has('ArrowDown') || k.has('KeyS') || t.brake;
    let hand = k.has('Space') || t.hand;
    let analog = null, aGas = 0, aBrake = 0;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p) continue;
      const ax = p.axes[0] || 0;
      if (Math.abs(ax) > 0.12) analog = -ax;
      aGas = Math.max(aGas, p.buttons[7]?.value || 0, p.buttons[0]?.pressed ? 1 : 0);
      aBrake = Math.max(aBrake, p.buttons[6]?.value || 0, p.buttons[2]?.pressed ? 1 : 0);
      if (p.buttons[1]?.pressed) hand = true;
    }
    // direção digital suavizada (rampa) para não ficar brusca no toque
    const want = (left ? 1 : 0) - (right ? 1 : 0);
    const rate = want === 0 ? 7 : (Math.sign(want) !== Math.sign(this.digitalSteer) ? 9 : 3.2);
    this.digitalSteer += Math.max(-rate * dt, Math.min(rate * dt, want - this.digitalSteer));
    let steer = this.digitalSteer;
    if (analog !== null) steer = analog * Math.abs(analog);
    if (this.wheelPointer !== null) {
      // resposta suave perto do centro, cheia nas pontas
      const w = -(this.wheel || 0), tgt = Math.sign(w) * Math.pow(Math.abs(w), 1.35);
      this.wheelSmooth = (this.wheelSmooth || 0) + (tgt - (this.wheelSmooth || 0)) * Math.min(1, dt * 14);
      steer = this.wheelSmooth;
    } else if (this.wheelSmooth) { this.wheelSmooth *= Math.max(0, 1 - dt * 10); if (Math.abs(this.wheelSmooth) < 0.01) this.wheelSmooth = 0; if (!left && !right) steer = this.wheelSmooth; }
    if (this.tilt && !left && !right) {
      const v = Math.max(-1, Math.min(1, -this.tiltValue / 28));
      steer = Math.abs(v) < 0.05 ? 0 : v;
    }
    const s = this.state;
    s.steer = steer;
    s.throttle = Math.max(gas ? 1 : 0, aGas);
    s.brake = Math.max(brk ? 1 : 0, aBrake);
    s.handbrake = hand;
    return s;
  }
}
