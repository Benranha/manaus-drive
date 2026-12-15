// Tira prédios de cima das ruas.
// Os contornos de prédios do OpenStreetMap às vezes entram na pista (dados imprecisos ou ruas alargadas no jogo).
// Para cada contorno: se boa parte dele está sobre a pista, o prédio sai; se só alguns cantos invadem, eles são empurrados para fora.
const CELL = 20;

export function makeRoadClearance(map, margin = 0.5) {
  const grid = new Map();
  const K = (i, j) => i * 4096 + j;
  for (const e of map.edges) {
    const hw = e.w / 2 + margin;
    for (let k = 0; k + 3 < e.p.length; k += 2) {
      const s = [e.p[k], e.p[k + 1], e.p[k + 2], e.p[k + 3], hw];
      const i0 = Math.floor((Math.min(s[0], s[2]) - hw) / CELL), i1 = Math.floor((Math.max(s[0], s[2]) + hw) / CELL);
      const j0 = Math.floor((Math.min(s[1], s[3]) - hw) / CELL), j1 = Math.floor((Math.max(s[1], s[3]) + hw) / CELL);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const kk = K(i, j); if (!grid.has(kk)) grid.set(kk, []); grid.get(kk).push(s); }
    }
  }
  // penetração máxima na pista neste ponto: { pen, dx, dz } (dx,dz = direção para fora do eixo da rua) ou null
  return (x, z) => {
    const a = grid.get(K(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!a) return null;
    let best = null;
    for (const [x1, z1, x2, z2, hw] of a) {
      const dx = x2 - x1, dz = z2 - z1, L = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / L));
      const px = x - (x1 + t * dx), pz = z - (z1 + t * dz), d = Math.hypot(px, pz);
      if (d < hw && (!best || hw - d > best.pen)) {
        // no eixo exato não há direção: usa a normal da rua
        const ux = d > 1e-6 ? px / d : -dz / Math.sqrt(L), uz = d > 1e-6 ? pz / d : dx / Math.sqrt(L);
        best = { pen: hw - d, dx: ux, dz: uz };
      }
    }
    return best;
  };
}

const polyArea = (p) => { let a = 0; for (let k = 0; k < p.length; k++) { const [x, z] = p[k], [x2, z2] = p[(k + 1) % p.length]; a += x * z2 - x2 * z; } return a / 2; };
function inside(p, x, z) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, zi] = p[i], [xj, zj] = p[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

// devolve { pts, status } com status: 'ok' | 'moved' | 'removed'
export function clearFootprint(pts, roadAt) {
  const area0 = Math.abs(polyArea(pts));
  if (area0 < 1) return { pts, status: 'ok' };
  // 1) quanto do prédio está sobre a pista (amostras em grade de 1,5 m)
  let xs = Infinity, xe = -Infinity, zs = Infinity, ze = -Infinity;
  for (const [x, z] of pts) { xs = Math.min(xs, x); xe = Math.max(xe, x); zs = Math.min(zs, z); ze = Math.max(ze, z); }
  const step = Math.max(1.5, Math.sqrt(((xe - xs) * (ze - zs)) / 600));
  let tot = 0, onRoad = 0;
  for (let x = xs + step / 2; x < xe; x += step) for (let z = zs + step / 2; z < ze; z += step) {
    if (!inside(pts, x, z)) continue;
    tot++; if (roadAt(x, z)) onRoad++;
  }
  if (tot && onRoad / tot > 0.4) return { pts, status: 'removed' };
  // 2) empurra os cantos que invadem a pista (até 3 passadas, pois o canto pode tocar duas ruas)
  let moved = false;
  const out = pts.map(([x, z]) => [x, z]);
  for (const v of out) for (let it = 0; it < 3; it++) {
    const r = roadAt(v[0], v[1]);
    if (!r) break;
    v[0] += r.dx * (r.pen + 0.15); v[1] += r.dz * (r.pen + 0.15); moved = true;
  }
  if (!moved) return { pts, status: 'ok' };
  // o contorno não pode inverter nem encolher demais
  const a1 = polyArea(out);
  if (Math.sign(a1) !== Math.sign(polyArea(pts)) || Math.abs(a1) < area0 * 0.45) return { pts, status: 'removed' };
  // lado que cruza a pista sem ter canto dentro (prédio atravessando a rua)
  for (let k = 0; k < out.length; k++) {
    const [x1, z1] = out[k], [x2, z2] = out[(k + 1) % out.length];
    const len = Math.hypot(x2 - x1, z2 - z1);
    for (let q = 1; q < Math.max(2, Math.floor(len / 2)); q++) {
      const f = q / Math.max(2, Math.floor(len / 2));
      if (roadAt(x1 + (x2 - x1) * f, z1 + (z2 - z1) * f)) return { pts, status: 'removed' };
    }
  }
  return { pts: out, status: 'moved' };
}
