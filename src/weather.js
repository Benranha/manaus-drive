import * as THREE from 'three';
import { nightUniform } from './buildings.js';

// Horário do dia, clima e luzes. Tudo é contínuo: night (0..1), warm (pôr do sol), overcast, rain.
export const TIMES = ['dia', 'tarde', 'noite', 'ciclo'];
export const WEATHERS = ['limpo', 'nublado', 'chuva'];

const C = (h) => new THREE.Color(h);
const FOG_DAY = C('#b9c8d6'), FOG_NIGHT = C('#070b14'), FOG_DUSK = C('#d9a279'), FOG_GREY = C('#8e98a0');
const SUN_DAY = C('#fff1dc'), SUN_DUSK = C('#ff9a4a'), MOON = C('#6f86c8');
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class Weather {
  constructor({ scene, renderer, hemi, sunLight, sky, fogColor, world, traffic, baseFar, post }) {
    Object.assign(this, { scene, renderer, hemi, sunLight, sky, fogColor, world, traffic, baseFar, post });
    this.time = 'dia'; this.weather = 'limpo'; this.hour = 10;
    this.night = 0; this.warm = 0; this.over = 0; this.rain = 0; this.rainT = 0; this.wet = 0;
    this.tgtOver = 0; this.tgtRain = 0;
    this.baseEnv = scene.environmentIntensity ?? 0.85;
    this.buildRain();
    // faróis do jogador
    this.head = new THREE.SpotLight(0xfff2d8, 0, 85, 0.5, 0.65, 1.2);
    this.head.castShadow = false;
    scene.add(this.head, this.head.target);
    this.headOn = false;
  }
  buildRain() {
    const N = this.renderer.capabilities.maxVertexUniforms ? 1800 : 1200;
    const pos = new Float32Array(N * 2 * 3), end = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) {
      const x = Math.random() * 40, y = Math.random() * 26, z = Math.random() * 40;
      for (let k = 0; k < 2; k++) { pos.set([x, y, z], (i * 2 + k) * 3); end[i * 2 + k] = k; }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('e', new THREE.BufferAttribute(end, 1));
    this.rainMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { t: { value: 0 }, cam: { value: new THREE.Vector3() }, amt: { value: 0 }, wind: { value: new THREE.Vector3() }, col: { value: new THREE.Color('#c9d6e2') } },
      vertexShader: `attribute float e; uniform float t; uniform vec3 cam; uniform vec3 wind; varying float va;
        void main(){
          vec3 p = position;
          p.y = mod(p.y - t * 22.0, 26.0);
          p.x = mod(p.x - cam.x + wind.x * p.y * 0.02, 40.0) - 20.0 + cam.x;
          p.z = mod(p.z - cam.z + wind.z * p.y * 0.02, 40.0) - 20.0 + cam.z;
          p.y += cam.y - 4.0;
          p += e * (vec3(wind.x * 0.05, 0.9, wind.z * 0.05));
          va = 1.0 - e * 0.6;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `uniform float amt; uniform vec3 col; varying float va; void main(){ gl_FragColor = vec4(col, 0.34 * amt * va); }`,
    });
    this.rainMesh = new THREE.LineSegments(g, this.rainMat);
    this.rainMesh.frustumCulled = false; this.rainMesh.visible = false; this.rainMesh.renderOrder = 5;
    this.scene.add(this.rainMesh);
  }
  set(time, weather) {
    if (time) { this.time = time; if (time === 'dia') this.hour = 10; if (time === 'tarde') this.hour = 17.6; if (time === 'noite') this.hour = 22; }
    if (weather) {
      this.weather = weather;
      this.tgtOver = weather === 'limpo' ? 0 : weather === 'nublado' ? 0.7 : 1;
      this.tgtRain = weather === 'chuva' ? 1 : 0;
    }
  }
  snap() { this.over = this.tgtOver; this.rain = this.tgtRain; this.wet = this.tgtRain; this.night = this.time === 'noite' ? 1 : 0; this.warm = this.time === 'tarde' ? 1 : 0; }
  // fator de noite e de pôr do sol para a hora (0..24)
  curve(h) {
    const night = 1 - sm(5.2, 6.6, h) + sm(18.2, 19.6, h);
    const warm = Math.max(sm(5.0, 6.2, h) * (1 - sm(6.4, 8.2, h)), sm(15.8, 17.6, h) * (1 - sm(18.2, 19.4, h)));
    return [Math.min(1, night), warm];
  }
  update(dt, veh, camera, headlightsOn = true) {
    if (this.time === 'ciclo') this.hour = (this.hour + dt * 0.05) % 24; // ~8 min por dia
    // clima suave
    this.over += (this.tgtOver - this.over) * Math.min(1, dt * 0.6);
    this.rain += (this.tgtRain - this.rain) * Math.min(1, dt * 0.5);
    this.wet += ((this.tgtRain > 0 ? 1 : 0) - this.wet) * Math.min(1, dt * (this.tgtRain > 0 ? 0.25 : 0.04));
    const [n, w] = this.curve(this.hour);
    const tn = this.time === 'noite' ? 1 : this.time === 'dia' ? 0 : this.time === 'tarde' ? 0 : n;
    const tw = this.time === 'tarde' ? 1 : this.time === 'dia' || this.time === 'noite' ? 0 : w;
    this.night += (tn - this.night) * Math.min(1, dt * 1.5);
    this.warm += (tw - this.warm) * Math.min(1, dt * 1.5);
    const N = this.night, Wm = this.warm, O = this.over, R = this.rain;

    // fog / céu
    const fog = this.fogColor;
    fog.copy(FOG_DAY).lerp(FOG_DUSK, Wm * 0.7).lerp(FOG_GREY, O * 0.8).lerp(FOG_NIGHT, N);
    this.scene.fog.color.copy(fog);
    this.scene.fog.near = 120 - 80 * R - 40 * O * 0.5;
    this.scene.fog.far = this.baseFar * (1 - 0.45 * O - 0.3 * R) * (1 - 0.35 * N);
    const su = this.sky.material.uniforms;
    su.night.value = N; su.over.value = O; su.warm.value = Wm;

    // luzes
    this.sunLight.color.copy(SUN_DAY).lerp(SUN_DUSK, Wm).lerp(MOON, N);
    this.sunLight.intensity = (2.6 * (1 - 0.25 * Wm) * (1 - N) + 0.5 * N) * (1 - 0.72 * O);
    this.hemi.intensity = (0.35 * (1 - N) + 0.16 * N) * (1 - 0.15 * O);
    this.hemi.color.set(0xcfe3ff).lerp(C('#3a4c7a'), N); this.hemi.groundColor.set(0x6b5e4a).lerp(C('#14161c'), N);
    this.scene.environmentIntensity = this.baseEnv * (1 - 0.93 * N) * (1 - 0.35 * O) * (1 + 0.2 * Wm);
    this.renderer.toneMappingExposure = 0.95 + 0.25 * N;

    // faróis e luzes
    const lamps = N > 0.35 || O > 0.85 || R > 0.5;
    const on = headlightsOn && (N > 0.2 || O > 0.8 || R > 0.5);
    this.headOn = on;
    this.head.intensity = on ? 90 * Math.max(N, 0.5 * O, 0.6 * R) : 0;
    if (on) {
      const sh = Math.sin(veh.heading), ch = Math.cos(veh.heading);
      this.head.position.set(veh.x + sh * 2.0, veh.y + 0.75, veh.z + ch * 2.0);
      this.head.target.position.set(veh.x + sh * 32, veh.y - 0.2, veh.z + ch * 32);
    }
    this.world.nightFx.visible = N > 0.04 || O > 0.85;
    this.world.poolMat.opacity = Math.min(1, N + 0.5 * O * (1 - N)) * (1 - 0.15 * R);
    nightUniform.value = Math.min(1, N + 0.25 * O * (1 - N));
    const T = this.traffic;
    if (T) T.lampM.color.setScalar(0.6 + 2.4 * Math.max(N, 0.5 * O));

    // chuva
    this.rainMesh.visible = R > 0.02;
    this.rainT += dt;
    const ru = this.rainMat.uniforms;
    ru.t.value = this.rainT; ru.amt.value = R; ru.cam.value.copy(camera.position);
    ru.wind.value.set(Math.sin(this.rainT * 0.1) * 6 + 4, 0, Math.cos(this.rainT * 0.07) * 3);
    ru.col.value.set('#c9d6e2').lerp(C('#6d7c93'), N);

    // pista molhada
    for (const m of this.world.wetMats) {
      if (m.userData.r0 === undefined) { m.userData.r0 = m.roughness; m.userData.c0 = m.color.clone(); m.userData.e0 = m.envMapIntensity ?? 1; }
      m.roughness = m.userData.r0 * (1 - 0.72 * this.wet);
      m.color.copy(m.userData.c0).multiplyScalar(1 - 0.38 * this.wet);
      m.envMapIntensity = m.userData.e0 * (1 + 1.4 * this.wet);
    }
    return { night: N, rain: R, lamps };
  }
}
