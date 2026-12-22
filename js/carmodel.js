// 高精細な手続き型車体（ロフト形状）と変形処理
import * as THREE from 'three';
import { SPECS } from './carspecs.js';
import { buildBody } from './bodies.js';

// 車体を生成 → { geos: {材質: 形状}, detach: {bumperF, bumperR, mirrorL, mirrorR}, glassParts, wheels: [...] }
// hi=true は自車用の高精細版、false は周囲の車用の軽量版。
export function buildCar(type, hi = true) {
  const sp = SPECS[type];
  const shape = buildBody(type, sp, hi), body = shape.result(), g = shape.d.gh;
  // 運転席の配置に使う窓の位置と窓台の高さ
  const cabin = { ws: [g.roof[1], g.base[1]], rw: [g.base[0], g.roof[0]], belt: shape.belt, half: z => shape.edge(shape.sAt(z))[0], cowl: shape.cowl(1), roof: [shape.roofW(g.roof[1]), shape.rail(g.roof[1]), g.roof[1]], height: Math.max(...g.roofY.map(p => p[1])) + g.crown };
  const fa = sp.L / 2 - sp.fo, wheels = [];
  for (const z of [fa, fa - sp.wb]) for (const side of [1, -1]) wheels.push({ x: side * (sp.track ? sp.track[z === fa ? 0 : 1] / 2 : sp.W / 2 - sp.tw / 2 - 0.022), y: sp.wr, z, r: sp.wr, front: z === fa, side });
  return { sp, ...body, cabin, wheels };
}

export function mergeGeos(list) {
  const arr = list.filter(Boolean).map((g) => (g.index ? g.toNonIndexed() : g));
  let n = 0; for (const g of arr) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3); let o = 0;
  for (const g of arr) { if (!g.attributes.normal) g.computeVertexNormals(); pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); o += g.attributes.position.count; }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}

// タイヤ+ホイール
export function wheelGeo(r, w, hi = true, style = 'five') {
  const seg = hi ? 56 : 12, h = w / 2;
  // 側面のふくらみと、接地面の縦溝
  const pts = hi ? [[r * 0.665, -h * 0.86], [r * 0.72, -h * 0.98], [r * 0.82, -h * 1.03], [r * 0.93, -h * 0.98], [r - 0.012, -h * 0.9], [r - 0.002, -h * 0.76]] : [[r * 0.66, -h], [r - 0.04, -h], [r, -h + 0.04], [r, h - 0.04], [r - 0.04, h], [r * 0.66, h]];
  if (hi) {
    for (const c of [-0.45, -0.15, 0.15, 0.45]) pts.push([r, h * (c - 0.055)], [r - 0.008, h * (c - 0.04)], [r - 0.008, h * (c + 0.04)], [r, h * (c + 0.055)]);
    pts.push([r - 0.002, h * 0.76], [r - 0.012, h * 0.9], [r * 0.93, h * 0.98], [r * 0.82, h * 1.03], [r * 0.72, h * 0.98], [r * 0.665, h * 0.86]);
  }
  const tire = new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg); tire.rotateZ(Math.PI / 2);
  const R = r * 0.67, parts = [];
  if (!hi) {
    const rim = [new THREE.CylinderGeometry(R, R * 0.9, w * 0.12, seg, 1, true).rotateZ(-Math.PI / 2).translate(w * 0.43, 0, 0)];
    if (style === 'steel') rim.push(new THREE.CircleGeometry(R * 0.86, seg).rotateY(Math.PI / 2).translate(w * 0.3, 0, 0));
    else for (let i = 0; i < 5; i++) rim.push(new THREE.PlaneGeometry(R * 0.32, R).translate(0, R * 0.5, 0).rotateY(Math.PI / 2).translate(w * 0.36, 0, 0).rotateX(i * Math.PI * 0.4));
    return { tire: mergeGeos([tire, new THREE.CircleGeometry(R, seg).rotateY(Math.PI / 2).translate(w * 0.24, 0, 0)]), rim: mergeGeos(rim) };
  }
  const lathe = (pts, n = 40) => new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), n).rotateZ(-Math.PI / 2);
  // 縁と筒。鉄のホイールは円盤、合金のホイールは本数と形の違う脚を付ける。
  parts.push(lathe([[R * 0.9, -w * 0.42], [R * 0.9, w * 0.3], [R * 0.95, w * 0.43], [R * 1.0, w * 0.455], [R * 1.03, w * 0.44], [R * 1.03, w * 0.4]]));
  const face = w * 0.4;
  if (style === 'steel') {
    parts.push(lathe([[0.001, face * 0.72], [R * 0.24, face * 0.72], [R * 0.3, face * 0.35], [R * 0.5, face * 0.1], [R * 0.72, face * 0.3], [R * 0.92, face * 0.2]]));
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; parts.push(new THREE.CylinderGeometry(R * 0.055, R * 0.055, 0.03, 6).rotateZ(Math.PI / 2).translate(face * 0.5, R * 0.4 * Math.cos(a), R * 0.4 * Math.sin(a))); }
  } else {
    const [n, twin, wide, thin, sweep] = { five: [5, 0.12, 0.05, 0.036, 0], ten: [10, 0, 0.05, 0.032, 0], aero: [6, 0, 0.21, 0.13, 0.12], mesh: [7, 0.075, 0.032, 0.026, 0], rough: [5, 0.17, 0.055, 0.05, 0] }[style] ?? [5, 0.12, 0.05, 0.036, 0];
    const arm = (a, lean) => {
      const S = new THREE.Shape(), x0 = R * 0.16, x1 = R * 0.95;
      const y0 = r * (wide * 0.72), y1 = r * (style === 'aero' ? wide : thin * 1.25), m = lean * r;
      S.moveTo(x0, -y0); S.quadraticCurveTo(R * 0.5, -r * thin + m * 0.45, x1, m - y1); S.lineTo(x1, m + y1); S.quadraticCurveTo(R * 0.5, r * thin + m * 0.45, x0, y0);
      const g = new THREE.ExtrudeGeometry(S, { depth: 0.016, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.005, bevelSegments: 2, curveSegments: 5 });
      // 中心をくぼませた立体的な面にする
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { const q = p.getX(i) / R; p.setZ(i, p.getZ(i) + face - 0.03 - 0.02 * (1 - q) ** 2 - (q > 0.85 ? (q - 0.85) * 0.1 : 0)); }
      g.computeVertexNormals();
      return g.rotateZ(a).applyMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0)));
    };
    for (let i = 0; i < n; i++) { const a = i * 2 * Math.PI / n; if (twin) parts.push(arm(a, twin), arm(a, -twin)); else parts.push(arm(a, sweep)); }
    parts.push(lathe([[0.001, face], [R * 0.13, face], [R * 0.17, face - 0.008], [R * 0.26, face - 0.03], [R * 0.27, face - 0.06]], 24));
    for (let i = 0; i < 5; i++) { const a = (i + 0.5) * 2 * Math.PI / 5; parts.push(new THREE.CylinderGeometry(0.0085, 0.0085, 0.014, 6).rotateZ(Math.PI / 2).translate(face - 0.022, R * 0.215 * Math.cos(a), R * 0.215 * Math.sin(a))); }
  }
  return { tire, rim: mergeGeos(parts) };
}

// ---------- 変形 ----------
// geos: BufferGeometry の配列（同じ車体ローカル座標）。c: 接触点, d: 押し込み方向(単位), depth: 押し込み量[m]
export function deform(geos, c, d, depth, radius, seed = 1) {
  for (const g of geos) {
    if (!g) continue;
    const p = g.attributes.position, n = g.attributes.normal, touched = [];
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const dx = x - c.x, dy = (y - c.y) * 0.75, dz = z - c.z;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (dist > radius) continue;
      const f = 1 - dist / radius, w = f * f * (3 - 2 * f);
      // 鉄板のしわ。大きな波と小さな波を重ね、重なった部品が同じだけ動くようにする。
      const fold = Math.sin(x * 13 * seed + y * 9 + z * 11) + 0.5 * Math.sin(y * 23 - x * 17 + z * 19 * seed);
      const k = depth * w * (0.92 + 0.13 * fold);
      p.setXYZ(i, x + d.x * k, Math.max(0.05, y + d.y * k - Math.abs(k) * 0.12 + depth * w * 0.05 * fold), z + d.z * k);
      touched.push(i);
    }
    if (!touched.length) continue;
    p.needsUpdate = true;
    // 向きを計算し直すのは動いた頂点だけ。ほかの面の滑らかさを保つ。
    const old = n ? n.array.slice() : null;
    g.computeVertexNormals();
    if (old) {
      const now = g.attributes.normal.array, fresh = touched.map(i => [now[i * 3], now[i * 3 + 1], now[i * 3 + 2]]);
      now.set(old); touched.forEach((i, k) => now.set(fresh[k], i * 3)); g.attributes.normal.needsUpdate = true;
    }
    g.computeBoundingSphere();
  }
}
