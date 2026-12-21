// ランドマーク（自作モデル）: 名古屋城天守・小天守、中部電力 MIRAI TOWER、ナゴヤドーム
import { buildStreetDetails } from './streets.js';
import * as THREE from 'three';
import { mergeGeos } from './carmodel.js';
import { tex } from './util.js';

// ---- 形状ビルダー（位置・UV・法線、材質ごとに分ける） ----
class B {
  constructor() { this.parts = new Map(); }
  arr(m) { let a = this.parts.get(m); if (!a) this.parts.set(m, (a = { p: [], u: [] })); return a; }
  // 四角形（a,b,c,d 反時計回り＝外向き）。UVは幅・高さ(m)を単位 su,sv で割る
  quad(m, a, b, c, d, su = 4, sv = 4) {
    const A = this.arr(m), w = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), h = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    A.p.push(...a, ...b, ...c, ...a, ...c, ...d);
    A.u.push(0, 0, w / su, 0, w / su, h / sv, 0, 0, w / su, h / sv, 0, h / sv);
  }
  tri(m, a, b, c) { const A = this.arr(m); A.p.push(...a, ...b, ...c); A.u.push(0, 0, 1, 0, 0.5, 1); }
  // 矩形の錐台（底 hw0×hd0 @y0 → 上 hw1×hd1 @y1）。側面＋上面(cap)
  frustum(m, cx, cz, rot, y0, hw0, hd0, y1, hw1, hd1, { cap = null, su = 4, sv = 4, bottom = false } = {}) {
    const c = Math.cos(rot), s = Math.sin(rot);
    const P = (x, y, z) => [cx + x * c + z * s, y, cz - x * s + z * c];
    const b = [P(-hw0, y0, -hd0), P(hw0, y0, -hd0), P(hw0, y0, hd0), P(-hw0, y0, hd0)];
    const t = [P(-hw1, y1, -hd1), P(hw1, y1, -hd1), P(hw1, y1, hd1), P(-hw1, y1, hd1)];
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; this.quad(m, b[j], b[i], t[i], t[j], su, sv); }
    if (cap) { this.quad(cap, t[0], t[3], t[2], t[1], 4, 4); }
    if (bottom) this.quad(m, b[0], b[1], b[2], b[3], 4, 4);
  }
  // 2点間の細い角材
  beam(m, a, b, t) {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), L = d.length(); if (L < 1e-3) return;
    d.normalize();
    const up = Math.abs(d.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const u = new THREE.Vector3().crossVectors(d, up).normalize().multiplyScalar(t / 2), v = new THREE.Vector3().crossVectors(u, d).normalize().multiplyScalar(t / 2);
    const C = (p, su, sv) => [p[0] + u.x * su + v.x * sv, p[1] + u.y * su + v.y * sv, p[2] + u.z * su + v.z * sv];
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; this.quad(m, C(a, ...corners[i]), C(a, ...corners[j]), C(b, ...corners[j]), C(b, ...corners[i]), t, L); }
  }
  meshes(mats) {
    const out = [];
    for (const [m, A] of this.parts) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(A.p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(A.u, 2));
      g.computeVertexNormals(); g.computeBoundingSphere();
      const me = new THREE.Mesh(g, mats[m]); me.castShadow = me.receiveShadow = true; out.push(me);
    }
    return out;
  }
}

function canvasTex(w, h, draw, rep = true) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return tex(c, { repeat: rep }); }

// ---------- 名古屋城 ----------
function castleMaterials() {
  const wall = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#f2f0ea'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(120,115,105,${Math.random() * 0.05})`; g.fillRect(Math.random() * w, Math.random() * h, 3, 3); }
    // 窓（格子）
    g.fillStyle = '#1c1c1e'; g.fillRect(70, 96, 116, 70);
    g.strokeStyle = '#d9d6cf'; g.lineWidth = 4; for (let x = 82; x < 186; x += 14) { g.beginPath(); g.moveTo(x, 96); g.lineTo(x, 166); g.stroke(); }
    g.fillStyle = '#2a2b2d'; g.fillRect(0, 224, w, 32); // 腰の黒い板
  });
  const stone = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#8a8478'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 22) for (let x = -(y % 44); x < w; x += 46) { const v = 110 + Math.random() * 60 | 0; g.fillStyle = `rgb(${v},${v - 6},${v - 16})`; g.fillRect(x + 2, y + 2, 42, 18); }
  });
  const roof = canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#5f8f80'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 8) { g.fillStyle = 'rgba(30,60,55,0.35)'; g.fillRect(x, 0, 2, h); }
    for (let y = 0; y < h; y += 32) { g.fillStyle = 'rgba(200,230,220,0.18)'; g.fillRect(0, y, w, 3); }
  });
  return {
    wall: new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, map: wall, roughness: 0.85 }),
    stone: new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, map: stone, roughness: 0.95 }),
    roof: new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, map: roof, roughness: 0.55, metalness: 0.35 }),
    gold: new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, color: 0xffbf31, roughness: 0.29, metalness: 0.65, emissive: 0x503009 }),
    dark: new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, color: 0x2b2c2e, roughness: 0.8 }),
  };
}
// 入隅から軒先へ勾配を緩め、隅だけを跳ね上げる。各辺の端は同じ座標を共有する。
function curvedRoof(b, P, y, w, d, top, tw, td) {
  for (let face = 0; face < 4; face++) {
    const at = (u, t) => {
      const x = w + (tw - w) * t, z = d + (td - d) * t;
      const h = y + (top - y) * (0.56 * t + 0.44 * t * t) + 0.88 * u ** 4 * (1 - t);
      return [() => P(u*x, h, -z), () => P(x, h, u*z), () => P(-u*x, h, z), () => P(-x, h, -u*z)][face]();
    };
    for (let i = -6; i < 6; i++) {
      const a = i / 6, c = (i + 1) / 6;
      const low = p => [p[0], p[1] - 0.27, p[2]];
      b.quad('dark', low(at(a,0)), low(at(c,0)), at(c,0), at(a,0));
      for (let j = 0; j < 4; j++) {
        const t = j / 4, t1 = (j + 1) / 4;
        b.quad('roof', at(a,t), at(a,t1), at(c,t1), at(c,t), 2.5, 2.5);
        if (i === -6) b.beam('roof', at(a,t), at(a,t1), 0.41);
      }
    }
  }
  b.quad('roof', P(-tw,top,-td), P(-tw,top,td), P(tw,top,td), P(tw,top,-td));
}

// 棟の両端の金鯱。頭から反った胴、背びれ、二股の尾へと絞る。
function shachi(b, P, sx, x, y, scale) {
  const p = (u,h,z) => P(sx * (x + u * scale), y + h * scale, z * scale);
  const rings = [[0,0,0.5], [0.07,0.68,0.61], [-0.23,1.16,0.4], [-0.54,1.58,0.22], [-0.38,2.02,0.12]];
  const point = (i,k) => {
    const [u,h,r] = rings[i], a = Math.PI * k / 4;
    return p(u + Math.cos(a) * r,h,Math.sin(a) * r * 0.7);
  };
  for (let i = 0; i < 4; i++) for (let k = 0; k < 8; k++)
    b.quad('gold',point(i,k),point(i,k+1),point(i+1,k+1),point(i+1,k));
  for (const side of [-1,1]) {
    b.tri('gold',p(-0.5,1.86,0),p(-0.38 + side * 0.74,2.64,0),p(-0.21,2.22,0));
    b.tri('gold',p(0.4,0.45,side * 0.23),p(1,0.62,0),p(0.34,0.87,side * 0.22));
    b.tri('gold',p(0,0.58,side * 0.34),p(-0.8,1.12,side * 0.68),p(-0.35,1.08,side * 0.15));
  }
}

// 天守を作る（tiers: [半幅, 半奥行, 階高]）
function keep(b, cx, cz, rot, baseH, base0, base1, tiers, topH) {
  b.frustum('stone', cx, cz, rot, 0, base0[0], base0[1], baseH, base1[0], base1[1], { su: 6, sv: 6, cap: 'stone' });
  const c = Math.cos(rot), s = Math.sin(rot);
  const P = (x,yy,z) => [cx + x*c + z*s, yy, cz - x*s + z*c];
  let y = baseH;
  tiers.forEach(([hw, hd, th], i) => {
    const last = i === tiers.length - 1;
    b.frustum('wall', cx, cz, rot, y, hw, hd, y + th, hw, hd, { su: 4.2, sv: th });
    const ov = last ? 2.6 : 2.4, top = y + th;
    if (!last) {
      const [nw, nd] = tiers[i + 1];
      curvedRoof(b, P, top - 1.6, hw + ov, hd + ov, top + 0.5, nw + 0.3, nd + 0.3);
      // 千鳥破風
      if (i === 1 || i === 2 || tiers.length === 2) {
        for (const [nx, nz] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
          const tx = -nz, tz = nx, half = nx ? hw : hd, side = nx ? hd : hw;
          const e = half + ov * 0.5, gw = Math.min(5, side * 0.4), e2 = e - 4.5;
          const at = (d, t, yy) => P(nx * d + tx * t, yy, nz * d + tz * t);
          const A = at(e, -gw, top - 0.7), Bp = at(e, gw, top - 0.7), T = at(e, 0, top + 2.4), In = at(e2, 0, top + 2.4), Ai = at(e2, -gw, top - 0.7), Bi = at(e2, gw, top - 0.7);
          if ((i === 1 && nx) || (i === 2 && nz)) continue;
          b.beam('dark', A, T, 0.3); b.beam('dark', T, Bp, 0.3);
          b.tri('wall', A, Bp, T); b.quad('roof', A, T, In, Ai, 3, 3); b.quad('roof', T, Bp, Bi, In, 3, 3);
        }
      }
    } else {
      // 最上層: 入母屋屋根
      curvedRoof(b, P, top - 1.4, hw + ov, hd + ov, top + 1.2, hw + 0.6, hd + 0.4);
      const rH = topH, ry = top + 1.2;
      // 長辺方向に棟
      const L = hw + 0.6, D = hd + 0.4;
      const r1 = P(-L * 0.55, ry + rH, 0), r2 = P(L * 0.55, ry + rH, 0);
      b.quad('roof', P(-L, ry, -D), P(L, ry, -D), r2, r1, 3, 3);
      b.quad('roof', P(L, ry, D), P(-L, ry, D), r1, r2, 3, 3);
      b.tri('roof', P(-L, ry, D), P(-L, ry, -D), r1); b.tri('roof', P(L, ry, -D), P(L, ry, D), r2);
      b.tri('wall', P(-L * 0.8, ry + 0.4, D * 0.5), P(-L * 0.8, ry + 0.4, -D * 0.5), P(-L * 0.62, ry + rH * 0.85, 0));
      b.beam('dark', r1, r2, 0.6);
      // 金の鯱
      for (const sx of [-1, 1]) shachi(b, P, sx, L * 0.55, ry + rH, tiers.length === 5 ? 1 : 0.66);
    }
    y = top + (last ? 0 : 0.5);
  });
}
function buildCastle(scene) {
  const mats = castleMaterials(), b = new B();
  const r0 = 0.095;
  // 大天守（-3086.4,-1612.3）。石垣 19.5m + 5層
  keep(b, -3086.4, -1612.3, r0, 19.5, [24.5, 26.5], [18.5, 20.5], [[17, 19, 6.6], [15, 17, 5.8], [12.2, 13.6, 5.2], [9.6, 10.8, 4.8], [7.4, 8.2, 4.6]], 4.6);
  // 小天守（-3068.1,-1562.9）
  keep(b, -3068.1, -1562.9, r0, 12.5, [14.5, 10.5], [12, 8.5], [[11, 7.6, 5.4], [8.2, 5.6, 4.6]], 3.4);
  // 橋台（つなぎの石垣）
  b.frustum('stone', -3077, -1588, r0, 0, 5, 6, 10, 4, 5, { cap: 'stone', su: 6, sv: 6 });
  b.frustum('stone', -3074, -1577, r0, 0, 5.4, 10, 11, 4, 9, { cap: 'stone', su: 6, sv: 6 });
  b.frustum('wall', -3075, -1580, r0, 10, 3, 15, 14, 3, 15, { su: 4, sv: 4 });
  b.frustum('roof', -3075, -1580, r0, 13.8, 4.2, 16, 16, 0.25, 14, { cap: 'roof' });
  for (const m of b.meshes(mats)) scene.add(m);
  return mats;
}

// ---------- 中部電力 MIRAI TOWER ----------
function buildTower(scene) {
  const steel = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, color: 0xb9bdc2, roughness: 0.45, metalness: 0.75, emissive: 0xffe2b0, emissiveIntensity: 0 });
  const glass = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, color: 0x23303a, roughness: 0.08, metalness: 0.6, emissive: 0xfff0d0, emissiveIntensity: 0 });
  const dark = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, color: 0x474b50, roughness: 0.6, metalness: 0.5 });
  const red = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, color: 0xc8341f, roughness: 0.6 });
  const b = new B();
  const cx = -2244.5, cz = -148, rot = Math.atan2(-3, -35) + Math.PI, c = Math.cos(rot), s = Math.sin(rot);
  const P = (x, y, z) => [cx + x * c + z * s, y, cz - x * s + z * c];
  const hw = (y) => y <= 90 ? 3.2 + 14.3 * Math.pow(1 - y / 90, 1.55) : y <= 135 ? 3.2 - (y - 90) / 45 * 1.6 : 1.6;
  const levels = []; for (let y = 0; y <= 135; y += y < 30 ? 7.5 : y < 90 ? 10 : 9) levels.push(Math.min(135, y));
  if (levels[levels.length - 1] !== 135) levels.push(135);
  const corner = (y, i) => { const w = hw(y), sx = i === 0 || i === 3 ? -1 : 1, sz = i < 2 ? -1 : 1; return P(sx * w, y, sz * w); };
  for (let k = 0; k < levels.length - 1; k++) {
    const y0 = levels[k], y1 = levels[k + 1];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      b.beam('steel', corner(y0, i), corner(y1, i), y0 < 40 ? 1.1 : 0.7); // 脚
      b.beam('steel', corner(y1, i), corner(y1, j), 0.45); // 水平材
      b.beam('steel', corner(y0, i), corner(y1, j), 0.3); b.beam('steel', corner(y0, j), corner(y1, i), 0.3); // X 筋交い
    }
  }
  // 低層のガラス張りの建物と中央の昇降路。
  b.frustum('dark', cx, cz, rot, 0, 3.8, 3.8, 88, 1.55, 1.55);
  b.frustum('glass', cx, cz, rot, 10.5, 14, 14, 22, 12.5, 12.5, { bottom: true, cap: 'dark' });
  const edge = (face,w,y,t) => [P(t*w,y,-w), P(w,y,t*w), P(-t*w,y,w), P(-w,y,-t*w)][face];
  for (let i = 0; i < 4; i++) {
    // 曲線の脚元アーチ
    const arch = t => edge(i, 15, 6 + 4.5 * (1 - t*t), t);
    for (let j = -8; j < 8; j++) b.beam('steel', arch(j/8), arch((j+1)/8), 0.68);
    // 階ごとの梁、展望窓の縦桟、展望台下の逆錐形の支え。
    for (const [lo,hi,w0,w1,n] of [[10.5,22,14.1,12.6,14],[86.5,93.5,7.32,7.92,12],[98.5,101.5,5.72,5.72,10]]) {
      for (let j = 0; j < n; j++) {
        const t = 2*j/n - 1;
        b.beam('steel', edge(i,w0,lo,t), edge(i,w1,hi,t), 0.16);
      }
      for (const [w,y] of [[w0,lo],[w1,hi],[(w0+w1)/2,(lo+hi)/2]])
        b.beam('steel', edge(i,w,y,-1), edge(i,w,y,1), y === hi ? 0.54 : 0.34);
    }
    b.beam('steel', corner(78,i), edge(i,7.3,86.5,-1), 0.58);
    b.beam('steel', corner(78,i), edge(i,7.3,86.5,0), 0.38);
    for (let y = 105; y < 146; y += 10) {
      b.beam('steel', edge(i,hw(y)+0.6,y,-1), edge(i,hw(y)+0.6,y,1), 0.32);
    }
  }
  // 展望台（90m スカイデッキ、100m スカイバルコニー）
  b.frustum('glass', cx, cz, rot, 86.5, 7.2, 7.2, 93.5, 7.8, 7.8, { cap: 'dark', bottom: true });
  b.frustum('dark', cx, cz, rot, 93.5, 7.8, 7.8, 94.3, 7.8, 7.8, { cap: 'dark' });
  b.frustum('glass', cx, cz, rot, 98.5, 5.6, 5.6, 101.5, 5.6, 5.6, { cap: 'dark', bottom: true });
  // アンテナ
  b.frustum('steel', cx, cz, rot, 135, 1.1, 1.1, 165, 0.55, 0.55, { cap: 'steel' });
  for (let y = 165; y < 180; y += 3) b.frustum(((y - 165) / 3) % 2 ? 'red' : 'steel', cx, cz, rot, y, 0.45, 0.45, y + 3, 0.38, 0.38, { cap: 'steel' });
  for (const m of b.meshes({ steel, glass, dark, red })) scene.add(m);
  return { steel, glass, top: P(0, 180, 0) };
}

// ---------- ナゴヤドーム ----------
function buildDome(scene) {
  const cx = 1310.3, cz = -1652;
  const roof = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, color: 0xdfe3e6, roughness: 0.32, metalness: 0.65, flatShading: true });
  const con = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, color: 0xb8b4aa, roughness: 0.9 });
  const band = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, color: 0x2b3640, roughness: 0.2, metalness: 0.6, emissive: 0xfff0d0, emissiveIntensity: 0 });
  const g = [];
  // 外周のコンコース（低い円盤）
  const pod = new THREE.CylinderGeometry(112, 114, 9, 72, 1, false); pod.translate(0, 4.6, 0); g.push([pod, con]);
  // 外壁（ガラス帯）
  const wall = new THREE.CylinderGeometry(95, 97, 16, 72, 1, true); wall.translate(0, 9 + 8, 0); g.push([wall, band]);
  // 屋根（扁平な球面）: 半径 R の球の一部で、高さ 25→67.8
  const Rr = 95, H = 67.8 - 25, R = (Rr * Rr + H * H) / (2 * H), th = Math.asin(Rr / R);
  const cap = new THREE.SphereGeometry(R, 72, 18, 0, Math.PI * 2, 0, th); cap.translate(0, 67.8 - R, 0); g.push([cap, roof]);
  // 放射状のリブ
  const ribs = [];
  for (let i = 0; i < 36; i++) {
    const a = i / 36 * Math.PI * 2, pts = [];
    for (let k = 0; k <= 12; k++) { const t = k / 12 * th; pts.push(new THREE.Vector3(Math.sin(t) * R * Math.cos(a), 67.8 - R + Math.cos(t) * R + 0.25, Math.sin(t) * R * Math.sin(a))); }
    const tg = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, 0.35, 4); ribs.push(tg);
  }
  g.push([mergeGeos(ribs), con]);
  // ガラス外壁に沿う方立と、外周コンコースの柱、8つの入場ゲート。
  const columns = [], frames = [], gates = [];
  const radialBox = (list,w,h,depth,angle,r,y) => {
    const box = new THREE.BoxGeometry(w,h,depth);
    box.rotateY(angle); box.translate(r * Math.sin(angle), y, r * Math.cos(angle)); list.push(box);
  };
  for (let i = 0; i < 96; i++) {
    const a = i * Math.PI / 48;
    radialBox(frames, 0.55, 16, 2.3, a, 96.3, 17);
    radialBox(columns, 1.35, 9, 2.5, a, 113, 4.5);
    if (i % 12 === 0) {
      radialBox(gates, 22, 6.4, 3, a, 113.4, 3.3);
      radialBox(columns, 25, 0.95, 9, a, 114, 7.1);
      for (let k = -4; k <= 4; k++) radialBox(columns, 0.22, 6.6, 1.5, a+k*0.022, 115.1, 3.3);
    }
  }
  for (const [y,r,h] of [[9.4,112.4,0.8], [17,96.6,0.7], [25,97,2.2]]) {
    const edge = new THREE.CylinderGeometry(r,r,h,96,1,false); edge.translate(0,y,0); columns.push(edge);
  }
  // 屋根の緯線と頂部の採光部。
  const seams = [];
  for (let i = 1; i < 7; i++) {
    const a = th * i / 7;
    const ring = new THREE.TorusGeometry(R*Math.sin(a), i === 2 ? 0.63 : 0.18, 4, 96);
    ring.rotateX(Math.PI / 2); ring.translate(0, 67.8 - R + R*Math.cos(a) + 0.15, 0); seams.push(ring);
  }
  const skylight = new THREE.SphereGeometry(R + 0.35, 72, 6, 0, Math.PI*2, 0, th*2/7);
  skylight.translate(0,67.8-R,0);
  g.push([mergeGeos([...columns,...frames,...seams]),con], [mergeGeos(gates),band],
    [skylight,new THREE.MeshStandardMaterial({ color: 0xb8d2dc, roughness: 0.19, metalness: 0.28 })]);
  for (const [geo, m] of g) { const me = new THREE.Mesh(geo, m); me.position.set(cx, 0.1, cz); me.castShadow = me.receiveShadow = true; scene.add(me); }
  return { band };
}

// サンシャインサカエ東面。市の公表値（直径40m・28基）から簡略化。
// 位置は PLATEAU c5_10 の建物東端に合わせた概算。
export function buildSkyBoat(scene) {
  const group = new THREE.Group();
  group.name = '栄・スカイボート';
  group.position.set(-2404,31,84);
  group.rotation.y = Math.PI/2 + 0.085;
  const steel = new THREE.MeshStandardMaterial({color:0xe1e7ee, metalness:0.32, roughness:0.38, emissive:0x91b9ff, emissiveIntensity:0});
  const glass = new THREE.MeshStandardMaterial({color:0x284456, metalness:0.38, roughness:0.21});
  const light = new THREE.MeshStandardMaterial({color:0xfafafa, emissive:0xffffff, emissiveIntensity:0});
  const frame = [], cabins = [], lamps = [];
  function bar(a,b,r) {
    const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r,r,d.length(),6);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize()));
    const c = a.clone().lerp(b,0.5);
    frame.push(g.translate(c.x,c.y,c.z));
  }
  const point = (i,r,z) => new THREE.Vector3(r*Math.cos(i*Math.PI/14),r*Math.sin(i*Math.PI/14),z);
  for (const z of [-1,1]) {
    for (const r of [18.6,20]) frame.push(new THREE.TorusGeometry(r,0.145,6,112).translate(0,0,z));
    for (let i=0;i<28;i++) {
      bar(point(i,18.6,z),point(i+0.5,20,z),0.085);
      bar(point(i+0.5,20,z),point(i+1,18.6,z),0.085);
      bar(point(i,1,z),point(i,18.6,z),0.065);
    }
  }
  for (const x of [-12,12]) bar(new THREE.Vector3(x,-25,-6),new THREE.Vector3(0,0,-1),0.66);
  frame.push(new THREE.CylinderGeometry(2.15,2.15,6,24).rotateX(Math.PI/2).translate(0,0,-1));
  for (let i=0;i<28;i++) {
    const {x,y} = point(i,20,0);
    cabins.push(new THREE.SphereGeometry(1.15,10,7).scale(1,1.08,1.15).translate(x,y,0));
    frame.push(new THREE.TorusGeometry(1.18,0.09,5,16).translate(x,y,0));
    lamps.push(new THREE.CylinderGeometry(0.91,0.69,0.36,10).translate(x,y-1,0));
  }
  for (const [parts,m] of [[frame,steel],[cabins,glass],[lamps,light]]) group.add(new THREE.Mesh(mergeGeos(parts),m));
  scene.add(group);
  return k => { steel.emissiveIntensity = 0.52*k; light.emissiveIntensity = 1.85*k; light.emissive.setHex(0x50ccff); };
}

export function buildLandmarks(scene) {
  const wheelNight = buildSkyBoat(scene);
  const streetNight = buildStreetDetails(scene);
  const castle = buildCastle(scene), tower = buildTower(scene), dome = buildDome(scene);
  // 夜間のライトアップ
  const glow = [];
  glow.push({ x: tower.top[0], y: 181, z: tower.top[2], c: [1, 0.1, 0.05], s: 3, night: 1 });
  return {
    glow,
    setNight(k) {
      wheelNight(k);
      streetNight(k);
      tower.steel.emissiveIntensity = k * 0.38; tower.glass.emissiveIntensity = k * 0.32; dome.band.emissiveIntensity = k * 0.29;
      castle.wall.emissive.setRGB(1, 0.92, 0.8).multiplyScalar(k * 0.35); castle.roof.emissive.setRGB(0.3, 0.5, 0.45).multiplyScalar(k * 0.25);
    },
  };
}