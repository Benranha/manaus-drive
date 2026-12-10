import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { buildWorld } from './world.js';
import { createCamaro } from './car.js';
import { loadCamaroModel } from './camaromodel.js';
import { Vehicle } from './vehicle.js';
import { Input } from './input.js';
import { CarAudio } from './audio.js';
import { Traffic } from './traffic.js';
import './style.css';

const $ = (s) => document.querySelector(s);
const isMobile = matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad/i.test(navigator.userAgent);
const quality = { mobile: isMobile, maxDpr: isMobile ? 1.5 : 2, dpr: Math.min(devicePixelRatio, isMobile ? 1.25 : 1.75) };
document.body.classList.toggle('touch', isMobile);

// ---------------- renderizador ----------------
const renderer = new THREE.WebGLRenderer({ canvas: $('#c'), antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(quality.dpr);
// celular em pé: o jogo gira a tela sozinho e fica deitado (o iPhone não deixa travar a orientação)
const rotMode = () => isMobile && innerHeight > innerWidth;
const viewSize = () => (rotMode() ? [innerHeight, innerWidth] : [innerWidth, innerHeight]);
function applyRot() {
  const de = document.documentElement;
  de.classList.toggle('rot', rotMode());
  de.style.setProperty('--W', innerWidth + 'px'); de.style.setProperty('--H', innerHeight + 'px');
}
applyRot();
renderer.setSize(...viewSize());
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const FOG = new THREE.Color('#b9c8d6');
scene.fog = new THREE.Fog(FOG, 120, isMobile ? 900 : 1300);
const camera = new THREE.PerspectiveCamera(62, viewSize()[0] / viewSize()[1], 0.15, 6000);

const progress = (p) => { $('#bar').style.width = `${Math.round(p * 100)}%`; };

// ---------------- céu e luz ----------------
const sun = await fetch('map/sun.json').then((r) => r.json());
const sunDir = new THREE.Vector3();
{
  // mesma convenção da textura equiretangular do three.js
  const u = sun.u, v = 1 - sun.v;
  const phi = (u - 0.5) * 2 * Math.PI, el = (v - 0.5) * Math.PI;
  sunDir.set(Math.cos(el) * Math.cos(phi), Math.sin(el), Math.cos(el) * Math.sin(phi)).normalize();
  sunDir.x = -sunDir.x; // three espelha o eixo X na amostragem do fundo
}
const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x6b5e4a, 0.35);
scene.add(hemi);
const sunLight = new THREE.DirectionalLight(0xfff1dc, 2.6);
sunLight.castShadow = true;
const SH = isMobile ? 1024 : 2048;
sunLight.shadow.mapSize.set(SH, SH);
const sc = sunLight.shadow.camera;
sc.left = -55; sc.right = 55; sc.top = 55; sc.bottom = -55; sc.near = 1; sc.far = 400;
sunLight.shadow.bias = -0.0004; sunLight.shadow.normalBias = 0.05;
scene.add(sunLight, sunLight.target);

const pmrem = new THREE.PMREMGenerator(renderer);
const hdrP = new HDRLoader().loadAsync('tex/sky_1k.hdr').then((hdr) => {
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  const env = pmrem.fromEquirectangular(hdr).texture;
  scene.environment = env;
  scene.environmentIntensity = 0.85;
  hdr.dispose();
});
const skyP = new THREE.TextureLoader().loadAsync('tex/sky_bg.jpg').then((t) => {
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; // evita a emenda vertical
  t.wrapS = THREE.RepeatWrapping;
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: t }, fogC: { value: FOG } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*p; gl_Position.z = gl_Position.w*0.99999; }`,
    fragmentShader: `uniform sampler2D map; uniform vec3 fogC; varying vec3 vDir;
      void main(){ vec3 d = normalize(vDir);
        float u = atan(d.z, -d.x) / 6.2831853 + 0.5;
        float el = asin(clamp(d.y, -1.0, 1.0));
        float v = el / 1.5707963; // a textura guarda só a metade de cima (v=1 no zênite)
        vec3 c = texture2D(map, vec2(u, clamp(v, 0.004, 0.996))).rgb;
        float h = smoothstep(0.0, 0.22, d.y);
        c = mix(fogC, c, h);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  mat.toneMapped = false;
  const sky = new THREE.Mesh(new THREE.SphereGeometry(5000, 48, 24), mat);
  sky.renderOrder = -1;
  sky.frustumCulled = false;
  scene.add(sky);
  return sky;
});

// ---------------- mundo ----------------
let world;
try {
  world = await buildWorld(scene, renderer, progress, quality);
  await Promise.all([hdrP, skyP]);
} catch (e) {
  $('#loadtxt').textContent = 'Não foi possível carregar o mapa. Recarregue a página.';
  throw e;
}
progress(0.92);
const sky = await skyP;

// ---------------- carro ----------------
const COLORS = [
  { name: 'Vermelho', c: '#b8111a' }, { name: 'Amarelo', c: '#f2b705' }, { name: 'Preto', c: '#0d0e10' },
  { name: 'Branco', c: '#f1f1ee' }, { name: 'Azul', c: '#1d4fb8' }, { name: 'Verde', c: '#1d6b3c' }, { name: 'Laranja', c: '#e0561b' },
];
const saved = (() => { try { return JSON.parse(localStorage.getItem('md-settings') || '{}'); } catch { return {}; } })();
const settings = { color: saved.color ?? 0, stripes: saved.stripes ?? true, tilt: false, assist: saved.assist ?? true, traffic: saved.traffic ?? true, mute: false };
const save = () => { try { localStorage.setItem('md-settings', JSON.stringify(settings)); } catch {} };

const camaroModel = await loadCamaroModel().catch(() => null);
const car = createCamaro(COLORS[settings.color].c, settings.stripes, camaroModel);
scene.add(car.root);
const veh = new Vehicle(world);
const traffic = new Traffic(scene, world, isMobile ? 16 : 26);
traffic.addParked(scene, world);
world.dynamic = (x, z) => (settings.traffic ? traffic.near(x, z) : []);

// ponto de partida: Av. Eduardo Ribeiro, em frente ao Teatro Amazonas
const POI = world.map.meta.pois;
const START = (() => {
  const t = POI['Teatro Amazonas'] || [0, -480];
  const r = world.nearestRoad(t[0], t[1] + 70, 8) || world.nearestRoad(0, 0, 6);
  return { x: r.x, z: r.z, h: r.heading };
})();
veh.place(START.x, START.z, START.h);
traffic.spawnAll(veh.x, veh.z);

// ---------------- modo corrida: tour pelos marcos do Centro ----------------
const TOUR = ['Teatro Amazonas', 'Palácio da Justiça', 'Praça Cinco de Setembro (Praça da Saudade)', 'Praça do Congresso', 'Praça São Sebastião',
  'Paço da Liberdade', 'Catedral Metropolitana de Manaus - Nossa Senhora da Conceição', 'Praça Tenreiro Aranha', 'Praça Heliodoro Balbi',
  'Centro Cultural Usina Chaminé', 'Praça Monte Cristo', 'Teatro Amazonas'];
const SHORT = { 'Praça Cinco de Setembro (Praça da Saudade)': 'Praça da Saudade', 'Catedral Metropolitana de Manaus - Nossa Senhora da Conceição': 'Catedral (Igreja da Matriz)' };
const checkpoints = TOUR.filter((n) => POI[n]).map((n) => {
  const [x, z] = POI[n]; const r = world.nearestRoad(x, z, 6);
  return { name: SHORT[n] || n, x: r.x, z: r.z };
}).filter((c, i, a) => i === 0 || Math.hypot(c.x - a[i - 1].x, c.z - a[i - 1].z) > 60);
const race = { on: false, idx: 0, t: 0, best: Number(localStorage.getItem('md-best') || 0) };
const beacon = new THREE.Group();
{
  const g = new THREE.CylinderGeometry(4.5, 4.5, 60, 32, 1, true);
  const m = new THREE.MeshBasicMaterial({ color: 0xffc533, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false, fog: false });
  const beam = new THREE.Mesh(g, m); beam.position.y = 30;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(4.6, 0.18, 8, 48), new THREE.MeshBasicMaterial({ color: 0xffc533, fog: false }));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.5;
  beacon.add(beam, ring); beacon.visible = false; scene.add(beacon);
}

// ---------------- entrada, áudio ----------------
const input = new Input();
input.bindTouch($('#touch'));
const audio = new CarAudio();
let camMode = 0, paused = true, lodT = 0;
const CAMS = ['Perseguição', 'Longe', 'Capô', 'Drone'];
input.onAction = (a) => {
  if (a === 'camera') { camMode = (camMode + 1) % CAMS.length; toast(`Câmera: ${CAMS[camMode]}`); }
  if (a === 'reset') resetCar();
  if (a === 'mute') { settings.mute = !settings.mute; audio.setMuted(settings.mute); toast(settings.mute ? 'Som desligado' : 'Som ligado'); }
  if (a === 'pause') setPaused(!paused);
};
$('#btn-cam').onclick = () => input.onAction('camera');
$('#btn-reset').onclick = () => input.onAction('reset');
$('#btn-pause').onclick = () => input.onAction('pause');

function resetCar() {
  const r = world.nearestRoad(veh.x, veh.z, 5);
  veh.place(r.x, r.z, Math.abs(Math.atan2(Math.sin(r.heading - veh.heading), Math.cos(r.heading - veh.heading))) > Math.PI / 2 ? r.heading + Math.PI : r.heading);
}

// ---------------- menu ----------------
const sw = $('#colors');
COLORS.forEach((c, i) => {
  const b = document.createElement('button');
  b.className = 'sw'; b.style.background = c.c; b.title = c.name; b.setAttribute('aria-label', c.name);
  b.onclick = () => { settings.color = i; car.setColor(c.c, settings.stripes); markSel(); save(); };
  sw.appendChild(b);
});
const markSel = () => {
  [...sw.children].forEach((b, i) => b.classList.toggle('sel', i === settings.color));
  $('#opt-stripes').classList.toggle('on', settings.stripes); $('#opt-assist').classList.toggle('on', settings.assist);
  $('#opt-traffic').classList.toggle('on', settings.traffic); $('#opt-tilt').classList.toggle('on', settings.tilt);
};
$('#opt-stripes').onclick = () => { settings.stripes = !settings.stripes; car.setColor(COLORS[settings.color].c, settings.stripes); markSel(); save(); };
$('#opt-assist').onclick = () => { settings.assist = !settings.assist; markSel(); save(); };
$('#opt-traffic').onclick = () => { settings.traffic = !settings.traffic; markSel(); save(); };
$('#opt-tilt').onclick = async () => {
  if (!settings.tilt) { settings.tilt = await input.enableTilt(); if (!settings.tilt) toast('Inclinação não disponível neste aparelho'); }
  else { settings.tilt = false; input.tilt = false; }
  markSel();
};
markSel();
$('#best').textContent = race.best ? `Recorde: ${fmt(race.best)}` : '';

function begin(mode) {
  audio.start(); audio.setMuted(settings.mute);
  if (isMobile && document.documentElement.requestFullscreen && !document.fullscreenElement) {
    document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {});
  }
  if (mode === 'race') {
    veh.place(START.x, START.z, START.h);
    race.on = true; race.idx = 1; race.t = 0; beacon.visible = true;
    toast(`Tour do Centro: ${checkpoints.length - 1} pontos. Primeiro: ${checkpoints[1].name}`, 3500);
  } else if (mode === 'free') { race.on = false; beacon.visible = false; $('#race').hidden = true; }
  setPaused(false);
}
$('#play-free').onclick = () => begin('free');
$('#play-race').onclick = () => begin('race');
$('#resume').onclick = () => setPaused(false);
function setPaused(p) {
  paused = p;
  $('#menu').hidden = !p;
  $('#hud').hidden = p; $('#touch').hidden = p;
  $('#resume').hidden = !started; started = true;
  if (!p) audio.start();
}
let started = false;

// ---------------- HUD e minimapa ----------------
const mini = $('#mini'), mg = mini.getContext('2d');
const MM = 2.0; // pixels por metro na imagem base (metade da resolução real)
const base = document.createElement('canvas');
{
  const S = Math.round(world.HALF * 2 * MM * 0.5);
  base.width = base.height = S;
  const g = base.getContext('2d');
  const k = S / (world.HALF * 2);
  g.fillStyle = '#1f2a33'; g.fillRect(0, 0, S, S);
  // rio
  const img = g.getImageData(0, 0, S, S);
  for (let j = 0; j < S; j += 1) for (let i = 0; i < S; i += 1) {
    if (world.isWater(i / k - world.HALF, j / k - world.HALF)) { const o = (j * S + i) * 4; img.data[o] = 18; img.data[o + 1] = 40; img.data[o + 2] = 66; }
  }
  g.putImageData(img, 0, 0);
  g.fillStyle = '#34505a';
  for (const a of world.map.areas) if (a.k === 1) { g.beginPath(); for (let q = 0; q < a.p.length; q += 2) g.lineTo((a.p[q] + world.HALF) * k, (a.p[q + 1] + world.HALF) * k); g.fill(); }
  g.fillStyle = '#3a454f';
  for (const b of world.map.buildings) { g.beginPath(); for (let q = 0; q < b.p.length; q += 2) g.lineTo((b.p[q] + world.HALF) * k, (b.p[q + 1] + world.HALF) * k); g.fill(); }
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const pass of [0, 1]) for (const e of world.map.edges) {
    g.strokeStyle = pass ? (e.w >= 9 ? '#f1d27a' : '#cfd6dc') : '#11181e';
    g.lineWidth = Math.max(1.2, e.w * k * (pass ? 0.9 : 1.4));
    g.beginPath(); for (let q = 0; q < e.p.length; q += 2) g.lineTo((e.p[q] + world.HALF) * k, (e.p[q + 1] + world.HALF) * k); g.stroke();
  }
  base.k = k;
}
function drawMini() {
  const W = mini.width, k = base.k, zoom = 1.6 + Math.min(1.2, veh.kmh / 120);
  mg.save();
  mg.clearRect(0, 0, W, W);
  mg.beginPath(); mg.arc(W / 2, W / 2, W / 2 - 2, 0, Math.PI * 2); mg.clip();
  mg.translate(W / 2, W / 2);
  mg.rotate(Math.PI + veh.heading);
  mg.scale(1 / zoom * 2, 1 / zoom * 2);
  mg.drawImage(base, -(veh.x + world.HALF) * k, -(veh.z + world.HALF) * k);
  if (race.on && checkpoints[race.idx]) {
    const c = checkpoints[race.idx];
    mg.fillStyle = '#ffc533'; mg.beginPath(); mg.arc((c.x - veh.x) * k, (c.z - veh.z) * k, 6 * zoom / 2, 0, Math.PI * 2); mg.fill();
  }
  mg.restore();
  mg.fillStyle = '#ff3b30'; mg.strokeStyle = '#fff'; mg.lineWidth = 2;
  mg.beginPath(); mg.moveTo(W / 2, W / 2 - 9); mg.lineTo(W / 2 + 6, W / 2 + 7); mg.lineTo(W / 2, W / 2 + 3); mg.lineTo(W / 2 - 6, W / 2 + 7); mg.closePath(); mg.fill(); mg.stroke();
}
function fmt(t) { const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(2).padStart(5, '0')}`; }
let toastT;
function toast(msg, ms = 1800) { const el = $('#toast'); el.textContent = msg; el.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), ms); }

// ---------------- câmera ----------------
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), tmpV = new THREE.Vector3();
let camInit = false, camYaw = 0;
function updateCamera(dt) {
  const fwd = new THREE.Vector3(Math.sin(veh.heading), 0, Math.cos(veh.heading));
  const spd = Math.abs(veh.u);
  // a câmera acompanha a direção do movimento (fica bonita em derrapagens)
  const velH = spd > 3 ? Math.atan2(Math.sin(veh.heading) * veh.u + Math.cos(veh.heading) * veh.v, Math.cos(veh.heading) * veh.u - Math.sin(veh.heading) * veh.v) : veh.heading;
  const targetYaw = veh.u < -1 ? veh.heading : velH * 0.35 + veh.heading * 0.65 + (Math.abs(velH - veh.heading) > Math.PI ? Math.PI * 0.35 * Math.sign(veh.heading - velH) * 2 : 0);
  let dy = targetYaw - camYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  camYaw += dy * Math.min(1, dt * (camMode === 0 ? 4.5 : 3.5));
  const back = new THREE.Vector3(-Math.sin(camYaw), 0, -Math.cos(camYaw));
  let dist = 6.2, hgt = 2.1, look = 1.1, fov = 60;
  if (camMode === 1) { dist = 10; hgt = 3.6; look = 1.2; fov = 55; }
  if (camMode === 3) { dist = 14; hgt = 16; look = 0; fov = 55; }
  if (camMode === 9) { // depuração: vista frontal 3/4
    const side = new THREE.Vector3(Math.cos(veh.heading), 0, -Math.sin(veh.heading));
    const da = window.__dbgAng ?? 0.49, dd = window.__dbgDist ?? 5.9; camera.position.set(veh.x, veh.y + (window.__dbgH ?? 1.3), veh.z).addScaledVector(fwd, Math.cos(da) * dd).addScaledVector(side, Math.sin(da) * dd);
    camera.lookAt(veh.x, veh.y + 0.6, veh.z); camera.fov = 45; camera.updateProjectionMatrix(); return;
  }
  if (camMode === 2) {
    // capô
    tmpV.set(0, 1.2, 0.25).applyEuler(new THREE.Euler(-veh.pitch - veh.bodyPitch, veh.heading, veh.roll - veh.bodyRoll, 'YXZ'));
    camera.position.set(veh.x, veh.y, veh.z).add(tmpV);
    camera.lookAt(camera.position.x + fwd.x * 10, camera.position.y - 0.25 + Math.sin(veh.pitch) * 10, camera.position.z + fwd.z * 10);
    camera.fov = 70 + Math.min(12, spd * 0.18); camera.updateProjectionMatrix();
    camInit = false; return;
  }
  dist += Math.min(1.6, spd * 0.03);
  const want = new THREE.Vector3(veh.x, veh.y, veh.z).addScaledVector(back, dist); want.y += hgt;
  // não atravessa prédios: aproxima a câmera se houver parede no caminho
  const hitT = rayWalls(veh.x, veh.z, want.x, want.z);
  if (hitT < 1) { const t = Math.max(0.25, hitT - 0.08); want.x = veh.x + (want.x - veh.x) * t; want.z = veh.z + (want.z - veh.z) * t; want.y += (1 - t) * 1.5; }
  want.y = Math.max(want.y, world.heightAt(want.x, want.z) + 0.6);
  if (!camInit) { camPos.copy(want); camInit = true; }
  camPos.lerp(want, Math.min(1, dt * (camMode === 3 ? 3 : 9)));
  const lk = new THREE.Vector3(veh.x, veh.y + look, veh.z).addScaledVector(fwd, camMode === 3 ? 4 : 2.5);
  camLook.lerp(lk, Math.min(1, dt * 12));
  camera.position.copy(camPos);
  // tremida em batidas e em alta velocidade
  const shake = veh.impact * 0.35 + Math.max(0, spd - 30) * 0.0016;
  camera.position.x += (Math.random() - 0.5) * shake; camera.position.y += (Math.random() - 0.5) * shake;
  camera.lookAt(camLook);
  camera.fov = fov + Math.min(14, spd * 0.22);
  camera.updateProjectionMatrix();
}
const rayTmp = [];
function rayWalls(x1, z1, x2, z2) {
  let best = 1;
  const steps = 4;
  for (let s = 0; s <= steps; s++) {
    const cx = x1 + ((x2 - x1) * s) / steps, cz = z1 + ((z2 - z1) * s) / steps;
    for (const w of world.query(cx, cz, 3, rayTmp)) {
      if (w.length !== 4) continue;
      const t = segInt(x1, z1, x2, z2, w[0], w[1], w[2], w[3]);
      if (t !== null && t < best) best = t;
    }
  }
  return best;
}
function segInt(ax, az, bx, bz, cx, cz, dx, dz) {
  const rx = bx - ax, rz = bz - az, sx = dx - cx, sz = dz - cz, den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((cx - ax) * sz - (cz - az) * sx) / den, u = ((cx - ax) * rz - (cz - az) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

// ---------------- qualidade adaptativa ----------------
let fpsAcc = 0, fpsN = 0, fpsT = 0;
function adapt(dt) {
  fpsAcc += dt; fpsN++; fpsT += dt;
  if (fpsT < 2) return;
  const fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; fpsT = 0;
  let d = quality.dpr;
  if (fps < 40 && d > 0.7) d = Math.max(0.7, d - 0.15);
  else if (fps > 57 && d < Math.min(devicePixelRatio, quality.maxDpr)) d = Math.min(Math.min(devicePixelRatio, quality.maxDpr), d + 0.1);
  if (d !== quality.dpr) { quality.dpr = d; renderer.setPixelRatio(d); }
  $('#fps').textContent = `${Math.round(fps)} fps`;
}

const onResize = () => { applyRot(); const [w, h] = viewSize(); renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); };
addEventListener('resize', onResize);
screen.orientation?.addEventListener?.('change', () => setTimeout(onResize, 120));
document.addEventListener('visibilitychange', () => { if (document.hidden && !paused) setPaused(true); });

// ---------------- laço principal ----------------
const clock = new THREE.Clock();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
let lastImpact = 0;
const gearEl = $('#gear'), spdEl = $('#spd'), rpmEl = $('#rpmfill');
progress(1);
$('#loading').classList.add('done');
setTimeout(() => $('#loading').remove(), 600);
$('#menu').hidden = false;

renderer.setAnimationLoop(() => {
  const dt = Math.min(0.05, clock.getDelta());
  const inp = input.update(dt);
  veh.assist = settings.assist;
  if (!paused) {
    veh.update(dt, inp);
    if (settings.traffic) traffic.update(dt, veh);
  } else {
    veh.updateHeight(dt);
  }
  traffic.setVisible(settings.traffic);
  if (veh.impact > lastImpact + 0.05) { audio.crash(veh.impact); if (navigator.vibrate) navigator.vibrate(Math.round(30 + veh.impact * 80)); }
  lastImpact = veh.impact;

  // pose do carro
  car.root.position.set(veh.x, veh.y, veh.z);
  car.root.rotation.copy(euler.set(-veh.pitch, veh.heading, veh.roll));
  car.body.rotation.set(-veh.bodyPitch, 0, -veh.bodyRoll);
  car.body.position.y = 0.0 + Math.abs(veh.bodyRoll) * 0.1;
  for (const [i, w] of car.wheels.entries()) {
    w.spin.rotation.x = w.mirror ? -veh.wheelRot : veh.wheelRot;
    if (w.front) w.pivot.rotation.y = veh.steer;
    // suspensão: cada roda acompanha o chão
    const idx = (w.front ? 0 : 2) + (w.side > 0 ? 0 : 1);
    const local = veh.wheelH[idx] - veh.y;
    w.pivot.position.y = w.baseY + Math.max(-0.08, Math.min(0.08, local));
  }
  car.setLights(inp.brake > 0.1 && !veh.reverse || (veh.reverse && inp.throttle > 0.1 ? false : inp.brake > 0.1), veh.reverse);

  // sol acompanha o carro (sombras nítidas por perto)
  sunLight.position.set(veh.x + sunDir.x * 150, veh.y + sunDir.y * 150, veh.z + sunDir.z * 150);
  sunLight.target.position.set(veh.x, veh.y, veh.z);
  // estabiliza a sombra (evita tremido) alinhando à grade de texels
  const texel = 110 / SH;
  sunLight.position.x = Math.round(sunLight.position.x / texel) * texel; sunLight.position.z = Math.round(sunLight.position.z / texel) * texel;
  sunLight.target.position.x = Math.round(sunLight.target.position.x / texel) * texel; sunLight.target.position.z = Math.round(sunLight.target.position.z / texel) * texel;

  if (!window.__freeCam) updateCamera(dt);
  sky.position.copy(camera.position);
  const t = clock.elapsedTime;
  world.waterMat.normalMap.offset.set(t * 0.012, t * 0.008);

  // corrida
  if (race.on && !paused) {
    race.t += dt;
    const c = checkpoints[race.idx];
    beacon.position.set(c.x, world.heightAt(c.x, c.z), c.z);
    const d = Math.hypot(veh.x - c.x, veh.z - c.z);
    if (d < 9) {
      audio.beep(race.idx === checkpoints.length - 1 ? 1320 : 880);
      race.idx++;
      if (race.idx >= checkpoints.length) {
        race.on = false; beacon.visible = false;
        const rec = !race.best || race.t < race.best;
        if (rec) { race.best = race.t; try { localStorage.setItem('md-best', String(race.t)); } catch {} }
        toast(`Tour completo em ${fmt(race.t)}${rec ? ' · novo recorde!' : ''}`, 5000);
        $('#best').textContent = `Recorde: ${fmt(race.best)}`;
      } else toast(`${c.name} ✓  Próximo: ${checkpoints[race.idx].name}`, 2200);
    }
    $('#race').hidden = !race.on;
    if (race.on) {
      const n = checkpoints[race.idx];
      $('#rt').textContent = fmt(race.t);
      $('#rn').textContent = `${race.idx}/${checkpoints.length - 1} · ${n.name}`;
      const ang = Math.atan2(n.x - veh.x, n.z - veh.z) - veh.heading;
      $('#arrow').style.transform = `rotate(${-ang - Math.PI / 2}rad)`;
      $('#rd').textContent = `${Math.round(Math.hypot(n.x - veh.x, n.z - veh.z))} m`;
    }
  }

  // HUD
  if (!paused) {
    spdEl.textContent = Math.round(veh.kmh);
    gearEl.textContent = veh.reverse ? 'R' : veh.kmh < 1 && inp.throttle < 0.1 ? 'N' : String(veh.gear);
    rpmEl.style.width = `${Math.min(100, (veh.rpm / 6500) * 100)}%`;
    rpmEl.classList.toggle('red', veh.rpm > 5900);
    drawMini();
  }
  audio.update(veh, paused ? 0 : inp.throttle, paused);
  adapt(dt);
  if (world && (lodT = (lodT || 0) + 1) % 15 === 1) world.updateLod(camera.position.x, camera.position.z);
  renderer.render(scene, camera);
});

// depuração (console): window.__md.go(x, z, heading)
window.__md = { veh, world, camera, renderer, traffic, go: (x, z, h = 0, snap = true) => { if (snap) { const r = world.nearestRoad(x, z, 6); x = r.x; z = r.z; } veh.place(x, z, h); camInit = false; }, setCam: (m) => { camMode = m; },
  showTypes: () => { // depuração: enfileira um carro de cada tipo ao lado do jogador
    const sh = Math.sin(veh.heading), ch = Math.cos(veh.heading);
    traffic.types.forEach((tp, k) => {
      const g = new THREE.Group(), lx = 4.2, lz = (k - 2) * 6;
      const pm = traffic.paintM.clone(); pm.color.set(['#c9ccd0', '#7b1418', '#1f3c6b', '#f3f3f1', '#2e4a37'][k]); g.add(new THREE.Mesh(tp.body, pm), new THREE.Mesh(tp.detail, traffic.detailM));
      for (const az of tp.axles) for (const ax of [tp.track, -tp.track]) { const w = new THREE.Mesh(traffic.wheelG, traffic.wheelMat); w.scale.setScalar(tp.R); w.position.set(ax, tp.R, az); g.add(w); }
      const x = veh.x + ch * lx + sh * lz, z = veh.z - sh * lx + ch * lz;
      g.position.set(x, world.heightAt(x, z) + 0.1, z); g.rotation.y = veh.heading; scene.add(g);
    });
    window.__freeCam = true;
    camera.position.set(veh.x - ch * 6 + sh * 2, veh.y + 2.4, veh.z + sh * 6 + ch * 2);
    camera.lookAt(veh.x + ch * 4.2, veh.y + 0.8, veh.z - sh * 4.2);
  },
  look: (ox, oy, oz, tx, ty, tz) => { window.__freeCam = true; camera.position.set(veh.x + ox, veh.y + oy, veh.z + oz); camera.lookAt(veh.x + tx, veh.y + ty, veh.z + tz); camera.fov = 50; camera.updateProjectionMatrix(); } };
