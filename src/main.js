import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { buildWorld } from './world.js';
import { createCamaro, createCarFromModel } from './car.js';
import { loadCar, trafficTypeFromModel } from './carmodel.js';
import { CARS, carById } from './cars.js';
import { Vehicle } from './vehicle.js';
import { Input } from './input.js';
import { CarAudio } from './audio.js';
import { Traffic } from './traffic.js';
import { Router } from './route.js';
import { Festival, loadSave, MEDALS, short } from './festival.js';
import { UI, fmtT } from './ui.js';
import { Weather, TIMES, WEATHERS } from './weather.js';
import { Store, CATALOG, billingAvailable } from './store.js';
import { Skids, Smoke, Post } from './fx.js';
import './style.css';

const $ = (s) => document.querySelector(s);
const nf = new Intl.NumberFormat('pt-BR');
const isMobile = matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad/i.test(navigator.userAgent);
const save = loadSave();
const S = save.settings;
S.gfx ||= isMobile ? 'mid' : 'high';
// celular: começa em resolução segura e sobe sozinho até 1.75x enquanto o FPS aguentar (ver adapt())
const quality = { mobile: isMobile, maxDpr: isMobile ? 1.75 : 2, dpr: Math.min(devicePixelRatio, isMobile ? 1 : 1.75) };
if (S.gfx === 'low') { quality.maxDpr = 1; quality.dpr = Math.min(1, devicePixelRatio); }
if (S.gfx === 'high' && isMobile) quality.maxDpr = 2;
document.body.classList.toggle('touch', isMobile);

// ---------------- renderizador ----------------
const renderer = new THREE.WebGLRenderer({ canvas: $('#c'), antialias: S.gfx !== 'high' || !isMobile, powerPreference: 'high-performance', stencil: false, alpha: false });
renderer.setPixelRatio(quality.dpr);
// Android pode derrubar o contexto WebGL em segundo plano ou com pouca memória: recarrega em vez de ficar com tela preta
$('#c').addEventListener('webglcontextlost', (e) => e.preventDefault());
$('#c').addEventListener('webglcontextrestored', () => location.reload());
// celular em pé: o jogo gira a tela sozinho e fica deitado (o iPhone não deixa travar a orientação)
const rotMode = () => isMobile && innerHeight > innerWidth;
const viewSize = () => { const cs = getComputedStyle(document.documentElement), W = parseFloat(cs.getPropertyValue('--W')) || innerWidth, H = parseFloat(cs.getPropertyValue('--H')) || innerHeight; return rotMode() ? [H, W] : [innerWidth, innerHeight]; };
// mede a área visível de verdade (no iPhone o innerHeight muda com as barras do Safari)
const probe = Object.assign(document.createElement('div'), { style: 'position:fixed;left:0;top:0;width:100vw;height:100dvh;pointer-events:none;visibility:hidden' });
document.documentElement.appendChild(probe);
function applyRot() {
  const de = document.documentElement;
  de.classList.toggle('rot', rotMode());
  const r = probe.getBoundingClientRect(), W = Math.round(Math.min(r.width || innerWidth, innerWidth)), H = Math.round(Math.max(innerHeight, r.height || 0));
  de.style.setProperty('--W', W + 'px'); de.style.setProperty('--H', H + 'px');
  window.scrollTo(0, 0);
}
addEventListener('scroll', () => { if (scrollX || scrollY) window.scrollTo(0, 0); }, { passive: true });
visualViewport?.addEventListener('resize', () => setTimeout(() => dispatchEvent(new Event('resize')), 60));
applyRot();
renderer.setSize(...viewSize());
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = S.gfx !== 'low';
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const FOG = new THREE.Color('#b9c8d6');
const FOG_FAR = isMobile ? 900 : 1300;
scene.fog = new THREE.Fog(FOG, 120, FOG_FAR);
const camera = new THREE.PerspectiveCamera(62, viewSize()[0] / viewSize()[1], 0.15, 6000);
const progress = (p) => { $('#bar').style.width = `${Math.round(p * 100)}%`; };

// ---------------- céu e luz ----------------
const sun = await fetch(`${import.meta.env.BASE_URL}map/sun.json`).then((r) => r.json());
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
const SH = S.gfx === "high" && !isMobile ? 2048 : 1024;
sunLight.shadow.mapSize.set(SH, SH);
const sc = sunLight.shadow.camera;
// celular: área de sombra menor com o mesmo mapa = sombras mais nítidas em volta do carro
const SHR = isMobile ? 42 : 55;
sc.left = -SHR; sc.right = SHR; sc.top = SHR; sc.bottom = -SHR; sc.near = 1; sc.far = 400;
sunLight.shadow.bias = -0.0004; sunLight.shadow.normalBias = 0.05;
scene.add(sunLight, sunLight.target);

const pmrem = new THREE.PMREMGenerator(renderer);
const hdrP = new HDRLoader().loadAsync(`${import.meta.env.BASE_URL}tex/sky_1k.hdr`).then((hdr) => {
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  const env = pmrem.fromEquirectangular(hdr).texture;
  scene.environment = env;
  scene.environmentIntensity = 0.85;
  hdr.dispose();
});
const skyP = new THREE.TextureLoader().loadAsync(`${import.meta.env.BASE_URL}tex/sky_bg.jpg`).then((t) => {
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; // evita a emenda vertical
  t.wrapS = THREE.RepeatWrapping;
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: t }, fogC: { value: FOG }, night: { value: 0 }, over: { value: 0 }, warm: { value: 0 } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix*vec4(position,1.0); gl_Position = projectionMatrix*p; gl_Position.z = gl_Position.w*0.99999; }`,
    fragmentShader: `uniform sampler2D map; uniform vec3 fogC; uniform float night; uniform float over; uniform float warm; varying vec3 vDir;
      float h21(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main(){ vec3 d = normalize(vDir);
        float u = atan(d.z, -d.x) / 6.2831853 + 0.5;
        float el = asin(clamp(d.y, -1.0, 1.0));
        float v = el / 1.5707963; // a textura guarda só a metade de cima (v=1 no zênite)
        vec3 c = texture2D(map, vec2(u, clamp(v, 0.004, 0.996))).rgb;
        float h = smoothstep(0.0, 0.22, d.y);
        c = mix(c, c * vec3(1.15, 0.78, 0.62) + vec3(0.12, 0.05, 0.0) * (1.0 - h), warm * 0.8);
        c = mix(c, fogC * 1.08, over * 0.88);
        vec3 nsky = mix(vec3(0.012, 0.02, 0.05), vec3(0.03, 0.05, 0.1), 1.0 - clamp(d.y, 0.0, 1.0));
        vec2 sp = vec2(atan(d.z, d.x) * 140.0, d.y * 140.0);
        float st = step(0.9975, h21(floor(sp))) * (0.5 + 0.5 * h21(floor(sp) + 3.0)) * smoothstep(0.08, 0.4, d.y) * (1.0 - over);
        c = mix(c, nsky + vec3(st), night);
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
progress(0.9);
const sky = await skyP;
$('#loadtxt').textContent = 'Preparando a garagem…';

// ---------------- carros ----------------
const models = {};
await Promise.all(CARS.map((c) => loadCar(c.id).then((m) => { models[c.id] = m; }).catch(() => {})));
progress(0.96);
if (!save.owned.includes(save.car)) save.car = 'camaro';
const colorOf = (spec) => spec.colors[save.paint[spec.id] ?? 0] || spec.colors[0];
let car = null, carSpec = null;
function buildPlayerCar(id) {
  const spec = carById(id);
  const m = models[id];
  const c = m ? createCarFromModel(m, spec, colorOf(spec), save.stripes) : createCamaro(colorOf(spec), save.stripes);
  if (car) { scene.remove(car.root); car.dispose?.(); }
  car = c; carSpec = spec;
  scene.add(car.root);
  veh.setSpec(spec);
  audio.setCar(id);
  rearAxle = m ? (m.wheels.LB || m.wheels.RB) : { x: 0.8, z: -1.39 };
}
let rearAxle;
const veh = new Vehicle(world);
const audio = new CarAudio();
const ui = new UI();
buildPlayerCar(save.car);

// trânsito: carros comuns + os modelos reais, mais raros
const extra = [];
for (const [id, w] of [['camaro', 3], ['classic', 3], ['amg', 2], ['urus', 2]]) if (models[id]) extra.push({ type: trafficTypeFromModel(models[id], { accent: carById(id).accent?.startsWith?.('#') ? carById(id).accent : null, caliper: carById(id).caliper }), w });
const traffic = new Traffic(scene, world, isMobile ? 18 : 28, extra);
traffic.addParked(scene, world);
world.dynamic = (x, z) => (S.traffic ? traffic.near(x, z) : []);

// ponto de partida: Av. Eduardo Ribeiro, em frente ao Teatro Amazonas
const POI = world.map.meta.pois;
const START = (() => {
  const t = POI['Teatro Amazonas'] || [0, -480];
  const r = world.nearestRoad(t[0], t[1] + 70, 8) || world.nearestRoad(0, 0, 6);
  return { x: r.x, z: r.z, h: r.heading };
})();
if (save.pos && !world.isWater(save.pos[0], save.pos[1])) { const r = world.nearestRoad(save.pos[0], save.pos[1], 5); veh.place(r.x, r.z, save.pos[2] ?? r.heading); }
else veh.place(START.x, START.z, START.h);
traffic.spawnAll(veh.x, veh.z);

// ---------------- festival, efeitos, entrada ----------------
const router = new Router(world.map);
const fest = new Festival({ scene, world, router, audio, ui, save });
ui.profile(save, fest.xpFor(save.level));
const skids = new Skids(scene), smoke = new Smoke(scene);
const post = new Post(renderer, scene, camera);
post.enable(S.gfx === 'high', viewSize());
const weather = new Weather({ scene, renderer, hemi, sunLight, sky, fogColor: FOG, world, traffic, baseFar: FOG_FAR, post });
weather.set(S.time || 'dia', S.weather || 'limpo'); weather.snap();
veh.driveMode = S.drive || 'auto';
const input = new Input();
input.bindTouch($('#touch'));
let camMode = S.cam || 0, paused = true, lodT = 0, inMenu = true, gps = null;
const CAMS = ['Perseguição', 'Longe', 'Capô', 'Drone'];
input.onAction = (a) => {
  if (a === 'camera' && tut) tut.cam = true;
  if (a === 'drive') { const o = ['auto', 'rwd', 'awd', 'fwd']; const nx = o[(o.indexOf(S.drive || 'auto') + 1) % 4]; S.drive = nx; veh.driveMode = nx; fest.persist(); markSettings(); ui.notify('TRAÇÃO', { auto: 'Original do carro', rwd: 'Traseira', awd: 'Integral', fwd: 'Dianteira' }[nx], '#2fa8ff', 2200); if (tut) tut.drv = true; return; }
  if (a === 'camera') { camMode = (camMode + 1) % CAMS.length; S.cam = camMode; fest.persist(); toast(`Câmera: ${CAMS[camMode]}`); }
  if (a === 'reset') resetCar();
  if (a === 'mute') { S.mute = !S.mute; audio.setMuted(S.mute); toast(S.mute ? 'Som desligado' : 'Som ligado'); fest.persist(); markSettings(); }
  if (a === 'pause') setPaused(!paused);
};
addEventListener('keydown', (e) => { if (e.code === 'Enter' && !paused && ui.offered) startEvent(ui.offered); });
$('#btn-cam').onclick = () => input.onAction('camera');
$('#btn-reset').onclick = () => input.onAction('reset');
$('#btn-pause').onclick = () => input.onAction('pause');
ui.onStart = (e) => e && startEvent(e);
function startEvent(e) { gps = null; fest.startRace(e, veh, { resetCamera: () => { camInit = false; } }); traffic.spawnAll(veh.x, veh.z); }
function resetCar() {
  const r = world.nearestRoad(veh.x, veh.z, 5);
  veh.place(r.x, r.z, Math.abs(Math.atan2(Math.sin(r.heading - veh.heading), Math.cos(r.heading - veh.heading))) > Math.PI / 2 ? r.heading + Math.PI : r.heading);
  camInit = false;
}

// ---------------- menu do festival ----------------
const tabs = [...document.querySelectorAll('.tab')];
let tab = 'drive';
function showTab(t) {
  tab = t;
  tabs.forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
  document.querySelectorAll('.m-body section').forEach((s) => s.classList.toggle('on', s.dataset.panel === t));
  if (t !== 'garage' && gIdx !== CARS.findIndex((c) => c.id === save.car)) { gIdx = CARS.findIndex((c) => c.id === save.car); buildPlayerCar(save.car); }
  if (t === 'garage') renderGarage();
  if (t === 'events') renderEvents();
  if (t === 'shop') renderShop();
  if (t === 'drive') renderDrive();
}
tabs.forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));
function renderDrive() {
  const medals = Object.entries(save.best).filter(([k]) => fest.events.find((e) => e.id === k && e.type === 'race')).reduce((a, [, v]) => a + (v.medal || 0), 0);
  const starsN = Object.entries(save.best).filter(([k]) => !fest.events.find((e) => e.id === k && e.type === 'race')).reduce((a, [, v]) => a + (v.stars || 0), 0);
  const races = fest.events.filter((e) => e.type === 'race').length, other = fest.events.length - races;
  const cards = [[`${fest.boardCount()}/${fest.boards.length}`, 'placas bônus'], [`${save.found.length}/${fest.discover.length}`, 'descobertas'], [`${medals}/${races * 3}`, 'medalhas'],
    [`${starsN}/${other * 3}`, 'estrelas'], [`${save.owned.length}/${CARS.length}`, 'carros'], [`${save.stats.km.toFixed(1)} km`, 'rodados']];
  $('#d-cards').innerHTML = cards.map(([b, s]) => `<div class="card"><b>${b}</b><small>${s}</small></div>`).join('');
  $('#d-title').textContent = save.stats.km > 0.2 ? `Nível ${save.level} · ${carSpec.name}` : 'Bem-vindo ao Festival';
  $('#b-drive').textContent = started ? 'Continuar' : 'Dirigir';
  $('#b-abort').hidden = !fest.event;
}
$('#b-drive').onclick = () => begin();
$('#b-abort').onclick = () => { fest.abort(); renderDrive(); };
// garagem
let gIdx = CARS.findIndex((c) => c.id === save.car);
function renderGarage() {
  const c = CARS[gIdx], owned = save.owned.includes(c.id);
  if (carSpec.id !== c.id) buildPlayerCar(c.id);
  $('#g-tag').textContent = c.tag; $('#g-name').textContent = c.name; $('#g-year').textContent = `${c.year} · ${c.hp} cv · 0 a 100 em ${c.kmh0to100} s · ${c.top} km/h`;
  $('#g-stats').innerHTML = [['Velocidade', c.stats.vel], ['Aceleração', c.stats.acel], ['Controle', c.stats.ctrl]]
    .map(([n, v]) => `<span>${n}</span><div class="bar"><i style="width:${v * 100}%"></i></div><b>${(v * 10).toFixed(1)}</b>`).join('');
  const sw = $('#colors'); sw.innerHTML = '';
  c.colors.forEach((col, i) => {
    const b = document.createElement('button'); b.className = 'sw' + ((save.paint[c.id] ?? 0) === i ? ' sel' : ''); b.style.background = col;
    b.onclick = () => { save.paint[c.id] = i; car.setColor(col, save.stripes); fest.persist(); renderGarage(); };
    sw.appendChild(b);
  });
  $('#opt-stripes').hidden = c.accent !== 'stripe'; $('#opt-stripes').classList.toggle('on', save.stripes);
  const act = $('#g-act');
  if (save.car === c.id) { act.textContent = 'Em uso'; act.disabled = true; }
  else if (owned) { act.textContent = 'Usar este carro'; act.disabled = false; }
  else if (save.cr >= c.price) { act.textContent = `Comprar · ${nf.format(c.price)} cr`; act.disabled = false; }
  else { act.textContent = `Faltam ${nf.format(c.price - save.cr)} cr`; act.disabled = true; }
}
$('#g-prev').onclick = () => { gIdx = (gIdx + CARS.length - 1) % CARS.length; renderGarage(); };
$('#g-next').onclick = () => { gIdx = (gIdx + 1) % CARS.length; renderGarage(); };
$('#opt-stripes').onclick = () => { save.stripes = !save.stripes; car.setColor(colorOf(carSpec), save.stripes); fest.persist(); renderGarage(); };
$('#g-act').onclick = () => {
  const c = CARS[gIdx];
  if (!save.owned.includes(c.id)) { if (!fest.buy(c.id)) return; ui.notify(`${c.name.toUpperCase()} NA GARAGEM!`, 'Carro comprado', '#ffc533'); audio.fanfare(); }
  save.car = c.id; fest.persist(); renderGarage();
};
// eventos
function renderEvents() {
  const icon = { race: ['🏁', '#ff2d78'], radar: ['📷', '#2fa8ff'], drift: ['〰', '#b44dff'] };
  const list = $('#ev-list'); list.innerHTML = '';
  for (const e of fest.events) {
    const b = save.best[e.id];
    const res = e.type === 'race' ? (b ? `${MEDALS[b.medal] || 'Concluída'}<br><small>${fmtT(b.t)}</small>` : '<small>nova</small>')
      : b ? `${'★'.repeat(b.stars)}${'☆'.repeat(3 - b.stars)}<br><small>${e.type === 'radar' ? Math.round(b.v) + ' km/h' : nf.format(Math.round(b.v))}</small>` : '<small>☆☆☆</small>';
    const sub = e.type === 'race' ? `${(e.L / 1000).toFixed(1)} km · ${e.sub}` : e.type === 'radar' ? `Passe pelo radar acima de ${e.targets[2]} km/h` : `Derrape dentro da zona: ${nf.format(e.targets[2])} pontos`;
    const el = document.createElement('button'); el.className = 'ev';
    el.innerHTML = `<i style="background:${icon[e.type][1]}">${icon[e.type][0]}</i><div><b></b><small></small></div><div class="res">${res}</div>`;
    el.querySelector('b').textContent = e.name; el.querySelector('small').textContent = sub + ' · toque para marcar no GPS';
    el.onclick = () => { setGps(e); begin(); toast(`GPS: ${e.name}`); };
    list.appendChild(el);
  }
}
function setGps(e) {
  const pts = router.path(veh.x, veh.z, e.mx, e.mz);
  gps = pts ? { e, pts, t: 0 } : null;
}
// loja
const store = new Store(save, (p) => { fest.persist(); ui.profile(save, fest.xpFor(save.level)); renderDrive(); if (tab === 'shop') renderShop(); });
store.init().then(() => { if (tab === 'shop') renderShop(); });
function renderShop() {
  const on = billingAvailable() && store.ready;
  $('#shop-note').textContent = on ? 'Créditos e carros para o seu Festival. As compras são feitas pela Google Play.' : 'A loja funciona no app instalado pela Google Play.';
  const list = $('#shop-list'); list.innerHTML = '';
  for (const p of CATALOG) {
    const owned = p.kind === 'unlock' && save.unlockedAll;
    const el = document.createElement('div'); el.className = 'shop-item';
    el.innerHTML = `${p.tag ? `<span class="tg">${p.tag}</span>` : ''}<b></b><small></small><button class="px"></button>`;
    el.querySelector('b').textContent = p.name; el.querySelector('small').textContent = p.desc;
    const b = el.querySelector('button'); b.textContent = owned ? 'Já é seu' : store.price(p.id); b.disabled = owned || !on;
    b.onclick = async () => {
      const r = await store.buy(p.id);
      if (r.ok) { audio.fanfare(); ui.notify(p.kind === 'credits' ? `+${nf.format(p.amount)} CRÉDITOS` : 'GARAGEM COMPLETA', 'Obrigado por apoiar o jogo!', '#ffc533'); renderShop(); }
      else toast(r.msg);
    };
    list.appendChild(el);
  }
}
$('#shop-restore').onclick = async () => { if (!store.ready) return toast('Loja indisponível no momento'); await store.restore(); renderShop(); toast('Compras verificadas'); };
// ajustes
function seg(id, get, set) {
  const el = $(id);
  const mark = () => el.querySelectorAll('button').forEach((b) => b.classList.toggle('on', String(get()) === b.dataset.v));
  el.querySelectorAll('button').forEach((b) => (b.onclick = async () => { await set(b.dataset.v); mark(); fest.persist(); }));
  mark(); return mark;
}
const marks = [
  seg('#s-assist', () => (S.assist ? 1 : 0), (v) => { S.assist = v === '1'; }),
  seg('#s-traffic', () => (S.traffic ? 1 : 0), (v) => { S.traffic = v === '1'; }),
  seg('#s-gfx', () => S.gfx, (v) => { S.gfx = v; toast('Gráficos aplicados ao recarregar a página', 2600); setTimeout(() => location.reload(), 900); }),
  seg('#s-time', () => S.time || 'dia', (v) => { S.time = v; weather.set(v, null); }),
  seg('#s-weather', () => S.weather || 'limpo', (v) => { S.weather = v; weather.set(null, v); }),
  seg('#s-drive', () => S.drive || 'auto', (v) => { S.drive = v; veh.driveMode = v; }),
  seg('#s-mute', () => (S.mute ? 1 : 0), (v) => { S.mute = v === '1'; audio.setMuted(S.mute); }),
  seg('#s-tilt', () => (input.tilt ? 1 : 0), async (v) => { if (v === '1') { if (!(await input.enableTilt())) toast('Inclinação não disponível neste aparelho'); } else input.tilt = false; }),
];
function markSettings() { marks.forEach((m) => m()); }
let resetArm = 0;
$('#s-reset').onclick = () => {
  if (Date.now() - resetArm < 3000) { localStorage.removeItem('md-save-v2'); location.reload(); return; }
  resetArm = Date.now(); toast('Toque de novo para apagar todo o progresso', 2800);
};
// resultado
$('#res-ok').onclick = () => { $('#result').hidden = true; };
$('#res-again').onclick = () => { $('#result').hidden = true; const e = fest.events.find((x) => x.id === lastResult?.id); if (e) startEvent(e); };
let lastResult = null;
const origResult = ui.result.bind(ui);
ui.result = (r) => { lastResult = r; origResult(r); };

function begin() {
  audio.start(); audio.setMuted(S.mute);
  if (isMobile && document.documentElement.requestFullscreen && !document.fullscreenElement) {
    document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {});
  }
  setPaused(false);
  if (!save.tutorial) { save.tutorial = 1; fest.persist(); setTimeout(() => startTutorial(), 700); }
}
// ---------------- tutorial guiado ----------------
const tutEl = $('#tut');
let tut = null;
const TUT = [
  { t: 'Acelere', d: () => (isMobile ? 'Segure o botão verde para acelerar.' : 'Segure W ou ↑ para acelerar.'), ok: () => input.state.throttle > 0.3 && veh.kmh > 20 && !veh.reverse, need: 1.2 },
  { t: 'Vire', d: () => (isMobile ? 'Deslize o volante para os lados em movimento.' : 'Use A / D ou ← / → para virar.'), ok: () => Math.abs(input.state.steer) > 0.3 && veh.kmh > 12, need: 1.3 },
  { t: 'Freie', d: () => (isMobile ? 'Toque no freio até quase parar. Parado, ele engata a ré.' : 'Segure S ou ↓ para frear. Parado, engata a ré.'), ok: () => input.state.brake > 0.4 && veh.kmh < 12 && tut.maxv > 25, need: 0.2 },
  { t: 'Derrape com o freio de mão', d: () => (isMobile ? 'Segure o botão de freio de mão em curva rápida.' : 'Em velocidade, vire e segure ESPAÇO.'), ok: () => input.state.handbrake && veh.kmh > 25, need: 0.4 },
  { t: 'Troque a câmera', d: () => (isMobile ? 'Toque no botão de câmera.' : 'Aperte C para alternar a câmera.'), ok: () => tut.cam, need: 0 },
  { t: 'Modo de tração', d: () => (isMobile ? 'Em Ajustes você escolhe tração traseira, integral ou dianteira.' : 'Aperte T para trocar entre traseira, integral e dianteira.'), ok: () => tut.drv, need: 0, soft: true },
  { t: 'Feixes de luz são eventos', d: () => 'Rosa: corrida · azul: radar · roxo: drift. Siga o mapa até um deles.', ok: () => true, need: 4.5 },
  { t: 'Pronto!', d: () => 'Em Ajustes você muda horário, clima e tração, e pode rever este tutorial.', ok: () => true, need: 4 },
];
function showTut() {
  const s = TUT[tut.i];
  $('#tut-n').textContent = `Tutorial · ${tut.i + 1}/${TUT.length}`;
  $('#tut-t').textContent = s.t; $('#tut-d').textContent = s.d();
  tutEl.classList.remove('done'); $('#tut-bar').style.width = '0%';
}
function startTutorial() {
  tut = { i: 0, acc: 0, wait: 0, maxv: 0, cam: false, drv: false, flash: 0 };
  tutEl.hidden = false; showTut();
}
function endTutorial() { tut = null; tutEl.hidden = true; }
$('#tut-skip').onclick = endTutorial;
$('#s-tut').onclick = () => { setPaused(false); startTutorial(); };
function tutUpdate(dt) {
  if (!tut || paused) return;
  const s = TUT[tut.i];
  tut.maxv = Math.max(tut.maxv, veh.kmh);
  if (tut.flash > 0) { tut.flash -= dt; if (tut.flash <= 0) { tut.i++; tut.acc = 0; tut.wait = 0; if (tut.i >= TUT.length) return endTutorial(); showTut(); } return; }
  tut.wait += dt;
  if (s.ok()) tut.acc += dt; else if (s.need > 0 && tut.acc > 0) tut.acc = Math.max(0, tut.acc - dt * 0.5);
  const prog = s.need > 0 ? tut.acc / s.need : tut.acc > 0 ? 1 : 0;
  $('#tut-bar').style.width = `${Math.min(100, prog * 100)}%`;
  // passo travado por mais de 25 s: segue em frente
  if (prog >= 1 || (tut.wait > 25 && s.soft !== false)) { tutEl.classList.add('done'); $('#tut-bar').style.width = '100%'; tut.flash = 0.8; audio.tick?.(); }
}
let started = false;
function setPaused(p) {
  paused = p; inMenu = p;
  $('#menu').hidden = !p;
  $('#hud').hidden = p; $('#touch').hidden = p;
  if (p) { showTab('drive'); $('#result').hidden = true; } else { started = true; audio.start(); camInit = false; }
  if (!p && save.car !== carSpec.id) buildPlayerCar(save.car);
}
markSettings();
renderDrive();

// ---------------- minimapa ----------------
const mini = $('#mini');
const MM = 2.0;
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
let toastT;
function toast(msg, ms = 1800) { const el = $('#toast'); el.textContent = msg; el.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), ms); }

// ---------------- câmera ----------------
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), tmpV = new THREE.Vector3();
let camInit = false, camYaw = 0, orbit = 0;
function updateCamera(dt) {
  const fwd = new THREE.Vector3(Math.sin(veh.heading), 0, Math.cos(veh.heading));
  const spd = Math.abs(veh.u);
  if (inMenu) {
    // vitrine: a câmera gira devagar em volta do carro
    orbit += dt * 0.18;
    const a = veh.heading + 2.4 + orbit, L = (car.length || 4.8) * 1.25;
    const want = new THREE.Vector3(veh.x + Math.sin(a) * L, veh.y + 1.45, veh.z + Math.cos(a) * L);
    const hitT = rayWalls(veh.x, veh.z, want.x, want.z);
    if (hitT < 1) { want.x = veh.x + (want.x - veh.x) * Math.max(0.45, hitT - 0.1); want.z = veh.z + (want.z - veh.z) * Math.max(0.45, hitT - 0.1); }
    camera.position.lerp(want, camInit ? Math.min(1, dt * 3) : 1); camInit = true;
    // carro deslocado para a direita da tela (menu ocupa a esquerda)
    const side = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a));
    camera.lookAt(veh.x - side.x * 1.5, veh.y + 0.55, veh.z - side.z * 1.5);
    camera.fov = 48; camera.updateProjectionMatrix();
    return;
  }
  const velH = spd > 3 ? Math.atan2(Math.sin(veh.heading) * veh.u + Math.cos(veh.heading) * veh.v, Math.cos(veh.heading) * veh.u - Math.sin(veh.heading) * veh.v) : veh.heading;
  const targetYaw = veh.u < -1 ? veh.heading : velH * 0.35 + veh.heading * 0.65 + (Math.abs(velH - veh.heading) > Math.PI ? Math.PI * 0.35 * Math.sign(veh.heading - velH) * 2 : 0);
  let dy = targetYaw - camYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  if (!camInit) camYaw = targetYaw; else camYaw += dy * Math.min(1, dt * (camMode === 0 ? 4.5 : 3.5));
  const back = new THREE.Vector3(-Math.sin(camYaw), 0, -Math.cos(camYaw));
  const Lc = (car.length || 4.8) / 4.8;
  let dist = 6.0 * Lc, hgt = 1.95, look = 1.05, fov = 60;
  if (camMode === 1) { dist = 9.5 * Lc; hgt = 3.4; look = 1.2; fov = 55; }
  if (camMode === 3) { dist = 14; hgt = 16; look = 0; fov = 55; }
  if (camMode === 9) { // depuração: vista em volta do carro
    const side = new THREE.Vector3(Math.cos(veh.heading), 0, -Math.sin(veh.heading));
    const da = window.__dbgAng ?? 0.49, dd = window.__dbgDist ?? 5.9; camera.position.set(veh.x, veh.y + (window.__dbgH ?? 1.3), veh.z).addScaledVector(fwd, Math.cos(da) * dd).addScaledVector(side, Math.sin(da) * dd);
    camera.lookAt(veh.x, veh.y + 0.6, veh.z); camera.fov = 45; camera.updateProjectionMatrix(); return;
  }
  if (camMode === 2) {
    tmpV.set(0, 1.18, 0.3).applyEuler(new THREE.Euler(-veh.pitch - veh.bodyPitch, veh.heading, veh.roll - veh.bodyRoll, 'YXZ'));
    camera.position.set(veh.x, veh.y, veh.z).add(tmpV);
    camera.lookAt(camera.position.x + fwd.x * 10, camera.position.y - 0.25 + Math.sin(veh.pitch) * 10, camera.position.z + fwd.z * 10);
    camera.fov = 70 + Math.min(12, spd * 0.18); camera.updateProjectionMatrix();
    camInit = false; return;
  }
  // em alta velocidade a câmera recua e desce um pouco (sensação de velocidade)
  dist += Math.min(1.8, spd * 0.032); hgt -= Math.min(0.35, spd * 0.006);
  const want = new THREE.Vector3(veh.x, veh.y, veh.z).addScaledVector(back, dist); want.y += hgt;
  const hitT = rayWalls(veh.x, veh.z, want.x, want.z);
  if (hitT < 1) { const t = Math.max(0.25, hitT - 0.08); want.x = veh.x + (want.x - veh.x) * t; want.z = veh.z + (want.z - veh.z) * t; want.y += (1 - t) * 1.5; }
  want.y = Math.max(want.y, world.heightAt(want.x, want.z) + 0.6);
  if (!camInit) { camPos.copy(want); camLook.set(veh.x, veh.y + look, veh.z); camInit = true; }
  camPos.lerp(want, Math.min(1, dt * (camMode === 3 ? 3 : 9)));
  const lk = new THREE.Vector3(veh.x, veh.y + look, veh.z).addScaledVector(fwd, camMode === 3 ? 4 : 2.5);
  camLook.lerp(lk, Math.min(1, dt * 12));
  camera.position.copy(camPos);
  const shake = veh.impact * 0.35 + Math.max(0, spd - 30) * 0.0014;
  camera.position.x += (Math.random() - 0.5) * shake; camera.position.y += (Math.random() - 0.5) * shake;
  camera.lookAt(camLook);
  camera.fov = fov + Math.min(16, spd * 0.24);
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
// 1) ajusta a resolução (dpr) entre 0.7 e o máximo do aparelho
// 2) se mesmo na resolução mínima o FPS continua baixo, desliga sombras e depois o brilho (bloom)
// 3) ignora os primeiros segundos (compilação de shaders) e janelas com a aba em segundo plano
let fpsAcc = 0, fpsN = 0, fpsT = 0, warm = 4, upOk = 0, lowTier = 0;
const dprCap = () => Math.min(devicePixelRatio, quality.maxDpr);
function adapt(dt) {
  if (paused) { fpsAcc = fpsN = fpsT = 0; return; }
  if (warm > 0) { warm -= dt; return; }
  fpsAcc += dt; fpsN++; fpsT += dt;
  if (fpsT < 2) return;
  const fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; fpsT = 0;
  let d = quality.dpr;
  if (fps < 40) {
    upOk = 0;
    if (d > 0.71) d = Math.max(0.7, d - (fps < 28 ? 0.25 : 0.15));
    else if (fps < 34 && lowTier < 2) {
      lowTier++;
      if (lowTier === 1) sunLight.castShadow = false;
      else if (post.enabled) post.enable(false, viewSize());
    }
  } else if (fps > 56 && d < dprCap() - 0.01) {
    // só sobe depois de 2 janelas boas seguidas, para não ficar oscilando
    if (++upOk >= 2) { d = Math.min(dprCap(), d + 0.1); upOk = 0; }
  } else upOk = 0;
  if (d !== quality.dpr) { quality.dpr = d; renderer.setPixelRatio(d); post.setSize(viewSize()); }
  $('#fps').textContent = `${Math.round(fps)} fps`;
}
const onResize = () => { applyRot(); const [w, h] = viewSize(); renderer.setSize(w, h); post.setSize([w, h]); camera.aspect = w / h; camera.updateProjectionMatrix(); };
addEventListener('resize', onResize);
screen.orientation?.addEventListener?.('change', () => setTimeout(onResize, 120));
document.addEventListener('visibilitychange', () => { if (document.hidden && !paused) setPaused(true); });
// guarda posição e progresso de tempos em tempos
setInterval(() => { save.pos = [veh.x, veh.z, veh.heading]; fest.persist(); }, 5000);

// ---------------- laço principal ----------------
const clock = new THREE.Clock();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
let lastImpact = 0;
progress(1);
$('#loading').classList.add('done');
setTimeout(() => $('#loading').remove(), 600);
$('#menu').hidden = false;

renderer.setAnimationLoop(() => {
  const dt = Math.min(0.05, clock.getDelta());
  const inp = input.update(dt);
  veh.assist = S.assist;
  if (!paused) {
    veh.update(dt, inp);
    if (S.traffic) traffic.update(dt, veh);
    fest.updateSkills(dt, veh, traffic, S.traffic);
    fest.update(dt, veh, {});
  } else veh.updateHeight(dt);
  traffic.setVisible(S.traffic);
  if (veh.impact > lastImpact + 0.05) { audio.crash(veh.impact); if (navigator.vibrate) navigator.vibrate(Math.round(30 + veh.impact * 80)); }
  lastImpact = veh.impact;

  // pose do carro
  car.root.position.set(veh.x, veh.y, veh.z);
  car.root.rotation.copy(euler.set(-veh.pitch, veh.heading, veh.roll));
  car.body.rotation.set(-veh.bodyPitch, 0, -veh.bodyRoll);
  car.body.position.y = Math.abs(veh.bodyRoll) * 0.1;
  for (const w of car.wheels) {
    w.spin.rotation.x = w.mirror ? -veh.wheelRot : veh.wheelRot;
    if (w.front) w.pivot.rotation.y = veh.steer;
    const idx = (w.front ? 0 : 2) + (w.side > 0 ? 0 : 1);
    w.pivot.position.y = w.baseY + Math.max(-0.08, Math.min(0.08, veh.wheelH[idx] - veh.y));
  }
  tutUpdate(dt);
  const wx = weather.update(dt, veh, camera);
  car.setHead?.(wx.lamps);
  car.setLights(inp.brake > 0.1 && !veh.reverse || (veh.reverse && inp.throttle > 0.1 ? false : inp.brake > 0.1), veh.reverse);

  // marcas de pneu e fumaça nas rodas traseiras
  if (!paused) {
    const sh = Math.sin(veh.heading), ch = Math.cos(veh.heading);
    const beta = Math.abs(Math.atan2(veh.v, Math.abs(veh.u) + 0.01));
    const k = Math.max(Math.min(1, (beta - 0.12) * 4), veh.slip > 0.55 ? Math.min(1, veh.slip - 0.3) : 0, inp.handbrake && veh.kmh > 15 ? 0.8 : 0) * (veh.kmh > 8 ? 1 : 0);
    for (const s of [1, -1]) {
      const lx = s * Math.abs(rearAxle.x), lz = rearAxle.z;
      const x = veh.x + ch * lx + sh * lz, z = veh.z - sh * lx + ch * lz, y = world.heightAt(x, z) + 0.03;
      skids.mark(s, x, y, z, ch, -sh, k);
      if (k > 0.35 && Math.random() < k * 0.9) smoke.emit(x, y, z, sh * veh.u, ch * veh.u, k);
    }
  }
  smoke.update(dt, renderer.domElement.height);

  // sol acompanha o carro (sombras nítidas por perto)
  sunLight.position.set(veh.x + sunDir.x * 150, veh.y + sunDir.y * 150, veh.z + sunDir.z * 150);
  sunLight.target.position.set(veh.x, veh.y, veh.z);
  const texel = (SHR * 2) / SH;
  sunLight.position.x = Math.round(sunLight.position.x / texel) * texel; sunLight.position.z = Math.round(sunLight.position.z / texel) * texel;
  sunLight.target.position.x = Math.round(sunLight.target.position.x / texel) * texel; sunLight.target.position.z = Math.round(sunLight.target.position.z / texel) * texel;

  if (!window.__freeCam) updateCamera(dt);
  sky.position.copy(camera.position);
  const t = clock.elapsedTime;
  world.waterMat.normalMap.offset.set(t * 0.012, t * 0.008);

  // GPS: recalcula se o jogador sair da rota
  if (gps && !paused) {
    gps.t += dt;
    const d = Math.hypot(gps.e.mx - veh.x, gps.e.mz - veh.z);
    if (d < 12) { gps = null; toast('Você chegou ao evento'); }
    else if (gps.t > 1.5) {
      gps.t = 0;
      let near = Infinity; for (const [x, z] of gps.pts) near = Math.min(near, Math.hypot(x - veh.x, z - veh.z));
      if (near > 35) setGps(gps.e);
    }
  }

  // HUD
  if (!paused) {
    const gear = veh.reverse ? 'R' : veh.kmh < 1 && inp.throttle < 0.1 ? 'N' : String(veh.gear);
    ui.drawSpeedo(veh.kmh, veh.rpm, veh.P.redline, gear);
    ui.drawMini(mini, base, veh, world, fest.events, fest.boards, gps);
  }
  audio.update(veh, paused ? 0 : inp.throttle, paused);
  adapt(dt);
  if (world && (lodT = (lodT || 0) + 1) % 15 === 1) { world.updateLod(camera.position.x, camera.position.z); traffic.updateParked(camera.position.x, camera.position.z); }
  post.render(paused ? 0 : Math.max(0, (veh.kmh - 130) / 160));
});

// depuração (console)
window.__md = { weather, input, startTutorial, tutState: () => tut && tut.i, tris: () => { const m = {}; scene.traverse((o) => { if (!o.isMesh || !o.visible) return; let n = o.geometry.index ? o.geometry.index.count / 3 : o.geometry.attributes.position.count / 3; n *= o.isInstancedMesh ? o.count : 1; let vis = true; o.traverseAncestors((a) => { if (!a.visible) vis = false; }); if (!vis) return; const k = (o.name || o.parent?.name || o.material?.name || o.material?.color?.getHexString?.() || '?') + (o.isInstancedMesh ? '[I' + o.count + 'x' + Math.round(n / o.count) + ']' : ''); m[k] = (m[k] || 0) + n; }); return Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 18).map(([k, v]) => k + ':' + Math.round(v / 1000) + 'k'); }, scene, veh, world, camera, renderer, traffic, fest, save, models, setCar: (id) => { save.car = id; buildPlayerCar(id); },
  go: (x, z, h = 0, snap = true) => { if (snap) { const r = world.nearestRoad(x, z, 6); x = r.x; z = r.z; } veh.place(x, z, h); camInit = false; }, setCam: (m) => { camMode = m; },
  look: (ox, oy, oz, tx, ty, tz) => { window.__freeCam = true; camera.position.set(veh.x + ox, veh.y + oy, veh.z + oz); camera.lookAt(veh.x + tx, veh.y + ty, veh.z + tz); camera.fov = 50; camera.updateProjectionMatrix(); } };
