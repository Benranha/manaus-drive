import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

// marcas de pneu no asfalto (anel de quadriláteros reaproveitados)
export class Skids {
  constructor(scene, max = 900) {
    this.max = max; this.n = 0;
    const pos = new Float32Array(max * 4 * 3), alpha = new Float32Array(max * 4), idx = new Uint32Array(max * 6);
    for (let i = 0; i < max; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2], i * 6);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('a', new THREE.BufferAttribute(alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      vertexShader: 'attribute float a; varying float va; void main(){ va = a; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float va; void main(){ gl_FragColor = vec4(0.03, 0.03, 0.035, va * 0.62); }',
    });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = 1;
    scene.add(this.mesh);
    this.last = new Map();
  }
  // chamada por roda: id, ponto no chão, direção lateral (para a largura), intensidade 0..1
  mark(id, x, y, z, sx, sz, k) {
    const prev = this.last.get(id);
    if (k <= 0.05) { this.last.delete(id); return; }
    if (!prev) { this.last.set(id, { x, y, z, sx, sz, k }); return; }
    if (Math.hypot(x - prev.x, z - prev.z) < 0.35) return;
    const i = this.n % this.max, P = this.mesh.geometry.attributes.position.array, A = this.mesh.geometry.attributes.a.array, w = 0.13;
    const pts = [[prev.x - prev.sx * w, prev.y, prev.z - prev.sz * w], [prev.x + prev.sx * w, prev.y, prev.z + prev.sz * w], [x - sx * w, y, z - sz * w], [x + sx * w, y, z + sz * w]];
    pts.forEach((p, j) => { P.set(p, (i * 4 + j) * 3); A[i * 4 + j] = j < 2 ? prev.k : k; });
    this.n++;
    this.mesh.geometry.attributes.position.needsUpdate = true; this.mesh.geometry.attributes.a.needsUpdate = true;
    this.last.set(id, { x, y, z, sx, sz, k });
  }
}

// fumaça dos pneus
export class Smoke {
  constructor(scene, max = 160) {
    this.max = max; this.i = 0;
    this.p = Array.from({ length: max }, () => ({ x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0, life: 0, max: 1, s: 1 }));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('a', new THREE.BufferAttribute(new Float32Array(max * 2), 2).setUsage(THREE.DynamicDrawUsage));
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const c = cv.getContext('2d'), gr = c.createRadialGradient(32, 32, 2, 32, 32, 31);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.45)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = gr; c.fillRect(0, 0, 64, 64);
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { map: { value: new THREE.CanvasTexture(cv) }, scale: { value: 600 } },
      vertexShader: 'attribute vec2 a; uniform float scale; varying float va; void main(){ va = a.x; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = a.y * scale / -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform sampler2D map; varying float va; void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vec3(0.86), t.a * va * 0.5); }',
    });
    this.points = new THREE.Points(g, m); this.points.frustumCulled = false;
    scene.add(this.points);
  }
  emit(x, y, z, vx, vz, k) {
    const q = this.p[this.i++ % this.max];
    Object.assign(q, { x, y: y + 0.25, z, vx: vx * 0.25 + (Math.random() - 0.5), vy: 0.6 + Math.random() * 0.6, vz: vz * 0.25 + (Math.random() - 0.5), life: 0, max: 1.4 + Math.random() * 1.2, s: 1.2 + k });
  }
  update(dt, height) {
    const P = this.points.geometry.attributes.position.array, A = this.points.geometry.attributes.a.array;
    this.points.material.uniforms.scale.value = height * 0.9;
    this.p.forEach((q, j) => {
      q.life += dt;
      const t = q.life / q.max;
      if (t >= 1) { A[j * 2] = 0; return; }
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; q.vx *= 0.97; q.vz *= 0.97;
      P[j * 3] = q.x; P[j * 3 + 1] = q.y; P[j * 3 + 2] = q.z;
      A[j * 2] = (1 - t) * Math.min(1, q.life * 6); A[j * 2 + 1] = q.s * (1 + t * 3.5);
    });
    this.points.geometry.attributes.position.needsUpdate = true; this.points.geometry.attributes.a.needsUpdate = true;
  }
}

// pós-processamento: brilho nas luzes e leve vinheta com correção de cor
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, vig: { value: 0.28 }, sat: { value: 1.12 }, speed: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float vig, sat, speed; varying vec2 vUv;
    void main(){
      vec2 d = vUv - 0.5;
      // desfoque radial leve nas bordas em alta velocidade
      vec4 c = texture2D(tDiffuse, vUv);
      if (speed > 0.01) { vec4 acc = c; for (int i = 1; i <= 4; i++) acc += texture2D(tDiffuse, vUv - d * speed * 0.012 * float(i)); c = mix(c, acc / 5.0, smoothstep(0.12, 0.5, length(d))); }
      float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
      c.rgb = mix(vec3(l), c.rgb, sat);
      c.rgb *= 1.0 - vig * smoothstep(0.35, 0.85, length(d * vec2(1.25, 1.0)));
      gl_FragColor = c;
    }`,
};
export class Post {
  constructor(renderer, scene, camera) {
    this.renderer = renderer; this.scene = scene; this.camera = camera;
    this.composer = null; this.enabled = false;
  }
  enable(on, size) {
    this.enabled = on;
    if (!on) return;
    if (!this.composer) {
      const c = new EffectComposer(this.renderer);
      c.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(size[0] / 2, size[1] / 2), 0.32, 0.55, 0.88);
      c.addPass(this.bloom);
      c.addPass(new OutputPass());
      this.grade = new ShaderPass(GradeShader);
      c.addPass(this.grade);
      this.composer = c;
    }
    this.setSize(size);
  }
  setSize([w, h]) { if (this.composer) { this.composer.setPixelRatio(this.renderer.getPixelRatio()); this.composer.setSize(w, h); } }
  render(speed = 0) {
    if (this.enabled && this.composer) { this.grade.uniforms.speed.value = speed; this.composer.render(); }
    else this.renderer.render(this.scene, this.camera);
  }
}
