// 高精細な手続き型車体（ロフト形状）と変形処理
import * as THREE from 'three';
import { SPECS } from './carspecs.js';

// 単調3次補間
function interp(pts, z) {
  const n = pts.length;
  if (z <= pts[0][0]) return pts[0][1];
  if (z >= pts[n - 1][0]) return pts[n - 1][1];
  let i = 0; while (i < n - 2 && z > pts[i + 1][0]) i++;
  const [z0, y0] = pts[i], [z1, y1] = pts[i + 1];
  const h = z1 - z0, t = (z - z0) / h;
  const sl = (k) => { const a = pts[Math.max(0, k - 1)], b = pts[Math.min(n - 1, k + 1)]; return (b[1] - a[1]) / (b[0] - a[0] || 1); };
  let m0 = sl(i), m1 = sl(i + 1);
  const d = (y1 - y0) / h;
  if (d === 0) { m0 = m1 = 0; } else { if (m0 * d <= 0) m0 = 0; if (m1 * d <= 0) m1 = 0; m0 = Math.min(Math.abs(m0), 3 * Math.abs(d)) * Math.sign(d); m1 = Math.min(Math.abs(m1), 3 * Math.abs(d)) * Math.sign(d); }
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m0 + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * m1;
}

// 断面（片側, 底中央→天頂中央）: 17点
function section(sp, z, z0, z1, SN = 3) {
  const W = sp.W / 2;
  const er = sp.endRound;
  const uf = Math.max(0, (z - (z1 - er)) / er), ur = Math.max(0, ((z0 + er) - z) / er);
  const u = Math.max(uf, ur);
  const w = W * (1 - 0.14 * Math.pow(u, 2.2)) * (1 - 0.012 * Math.abs(z) / (sp.L / 2));
  let yb = interp(sp.bottom, z);
  // ホイールアーチ
  const fa = sp.L / 2 - sp.fo, ra = fa - sp.wb, R = sp.wr + 0.075;
  for (const az of [fa, ra]) { const d = Math.abs(z - az); if (d < R) yb = Math.max(yb, sp.wr + Math.sqrt(R * R - d * d) - 0.02); }
  const yt = interp(sp.top, z);
  let yl = Math.min(interp(sp.belt, z), yt - 0.004);
  const P = [];
  P.push([0, yb], [w * 0.55, yb], [w * 0.88, yb + 0.012], [w * 0.975, yb + 0.05]);
  for (let j = 1; j <= SN; j++) { const t = j / SN; P.push([w * (0.975 + 0.025 * Math.sin(Math.PI * (0.25 + t * 0.6))), yb + 0.05 + (yl - yb - 0.05) * t]); }
  const gh = yt - yl > 0.1;
  if (gh) {
    const wg = w - sp.tumble * 0.35, wt = w - sp.tumble;
    const roofEdge = yt - sp.crown, wr = W * sp.roofW * (1 - 0.1 * u);
    P.push([wg, yl + 0.012], [wt, yl + 0.032]);
    for (let j = 1; j <= 3; j++) { const t = j / 3; P.push([wt + (wr - wt) * Math.pow(t, 1.15), yl + 0.032 + (roofEdge - yl - 0.032) * t]); }
    for (let j = 1; j <= 5; j++) { const th = j / 5 * Math.PI / 2; P.push([wr * Math.pow(Math.cos(th), 2 / 2.6), roofEdge + sp.crown * Math.pow(Math.sin(th), 2 / 2.6)]); }
  } else {
    const a = w * 0.985, b = yt - yl;
    for (let j = 1; j <= 10; j++) { const th = j / 10 * Math.PI / 2; P.push([a * Math.pow(Math.cos(th), 2 / 3.2), yl + b * Math.pow(Math.sin(th), 2 / 3.2)]); }
  }
  P[P.length - 1][0] = 0;
  return { P, w, yl, yt, gh };
}

const CLASSES = ['paint', 'glass', 'trim', 'head', 'tail', 'ambL', 'ambR', 'grille', 'plate', 'dark'];

// 面の分類
function classify(sp, cx, cy, cz, r, gh, side, z0, z1, w, yl, SN) {
  const TR = 4 + SN, G0 = 5 + SN, G1 = 7 + SN, RF = 8 + SN;
  const Z = sp.zones, Lm = sp.lamps, ax = Math.abs(cx), fz = z1 - cz, rz = cz - z0;
  const xf = ax / (sp.W / 2);
  const inR = (a, lo, hi) => a >= lo && a <= hi;
  // ランプ類
  if (r <= 1 && cy < 0.45) return 'dark';
  // 後面ガラス（ハッチ）
  if (Z.back && rz < 0.28 && cy > yl + 0.06 && xf < 0.82 && cy < sp.top[sp.top.length > 3 ? 3 : 1][1] - 0.04) return 'glass';
  if (!gh) {
    if ((fz < 0.3 && cy < Lm.bumperF && cy > Lm.bumperF - 0.12) || (rz < 0.25 && cy < Lm.bumperR && cy > Lm.bumperR - 0.1)) return cy < 0.3 ? 'dark' : 'paint';
    return 'paint';
  }
  const sideZ = Z.side || [Z.rw[1], Z.ws[0]];
  if (r === TR) return 'trim';
  if (r >= G0 && r <= G1) {
    if (inR(cz, Z.ws[0], Z.ws[1])) return 'glass';
    if (inR(cz, Z.rw[0], Z.rw[1])) return Z.cp > 0.1 ? 'paint' : 'glass';
    if (inR(cz, sideZ[0], sideZ[1])) {
      for (const b of Z.bp) if (Math.abs(cz - b) < 0.055) return 'trim';
      if (cz < sideZ[0] + Z.cp) return 'paint';
      return 'glass';
    }
    return 'paint';
  }
  if (r >= RF) {
    if (inR(cz, Z.ws[0], Z.ws[1])) return r === RF && Z.ap ? 'paint' : 'glass';
    if (inR(cz, Z.rw[0], Z.rw[1]) && !Z.back) return r <= RF + (Z.cp > 0.3 ? 1 : 0) ? 'paint' : 'glass';
    return 'paint';
  }
  return 'paint';
}

// 車体を生成 → { geos: {class: BufferGeometry}, detach: {bumperF, bumperR, mirrorL, mirrorR}, wheels: [...] }
export function buildCar(type, hi = true) {
  const sp = SPECS[type];
  const NS = hi ? 56 : 22, SN = hi ? 7 : 3;
  const z1 = sp.L / 2, z0 = sp.cab ? sp.top[0][0] : -sp.L / 2;
  const st = [];
  for (let i = 0; i < NS; i++) { const t = i / (NS - 1); st.push(z0 + (z1 - z0) * (0.5 - 0.5 * Math.cos(Math.PI * t))); }
  const secs = st.map((z) => section(sp, z, z0, z1, SN));
  const H = secs[0].P.length, RN = 2 * H - 2;
  // リング点
  const ring = (s) => {
    const P = secs[s].P, out = [];
    for (let k = 0; k < H; k++) out.push([P[k][0], P[k][1], st[s]]);
    for (let k = H - 2; k >= 1; k--) out.push([-P[k][0], P[k][1], st[s]]);
    return out;
  };
  const rings = st.map((_, s) => ring(s));
  const buckets = {}; for (const c of [...CLASSES, 'bumperF', 'bumperR']) buckets[c] = { pos: [], idx: [], map: new Map() };
  const vtx = (b, key, p) => { let i = b.map.get(key); if (i === undefined) { i = b.pos.length / 3; b.pos.push(p[0], p[1], p[2]); b.map.set(key, i); } return i; };
  const Lm = sp.lamps;
  const quad = (cls, ka, pa, kb, pb, kc, pc, kd, pd) => {
    const b = buckets[cls];
    const a = vtx(b, ka, pa), bb = vtx(b, kb, pb), c = vtx(b, kc, pc), d = vtx(b, kd, pd);
    b.idx.push(a, bb, c, a, c, d);
  };
  for (let s = 0; s < NS - 1; s++) {
    for (let r = 0; r < RN; r++) {
      const r2 = (r + 1) % RN;
      const p00 = rings[s][r], p01 = rings[s][r2], p10 = rings[s + 1][r], p11 = rings[s + 1][r2];
      const cx = (p00[0] + p01[0] + p10[0] + p11[0]) / 4, cy = (p00[1] + p01[1] + p10[1] + p11[1]) / 4, cz = (p00[2] + p10[2]) / 2;
      const side = r < H - 1 ? 1 : -1, rr = side > 0 ? r : RN - 1 - r;
      const gh = secs[s].gh && secs[s + 1].gh;
      let cls = classify(sp, cx, cy, cz, rr, gh, side, z0, z1, secs[s].w, secs[s].yl, SN);
      const fz = z1 - cz, rz = cz - z0;
      if ((cls === 'paint' || cls === 'grille' || cls === 'plate' || cls === 'dark') && !sp.cab) {
        if (fz < 0.36 && cy < Lm.bumperF + 0.01) cls = 'bumperF';
        else if (rz < 0.32 && cy < Lm.bumperR + 0.01) cls = 'bumperR';
      }
      // 外向きの巻き順（左側 x>0 は r→r2 が上向き）
      quad(cls, s * RN + r, p00, s * RN + r2, p01, (s + 1) * RN + r2, p11, (s + 1) * RN + r, p10);
    }
  }
  // 端のキャップ
  for (const [s, dir] of [[0, -1], [NS - 1, 1]]) {
    const R = rings[s]; let cx = 0, cy = 0; for (const p of R) { cy += p[1]; } cy /= R.length;
    const c = [0, cy, st[s]];
    for (let r = 0; r < RN; r++) {
      const r2 = (r + 1) % RN, a = R[r], b = R[r2];
      const my = (a[1] + b[1] + cy) / 3, mx = Math.abs(a[0] + b[0]) / 3;
      let cls = 'paint';
      if (dir < 0 && sp.zones.back && my > secs[s].yl + 0.05) cls = 'glass';
      if (cls === 'paint' && !sp.cab) { if (dir > 0 && my < Lm.bumperF) cls = 'bumperF'; if (dir < 0 && my < Lm.bumperR) cls = 'bumperR'; }
      const bk = buckets[cls];
      const ia = vtx(bk, s * RN + r, a), ib = vtx(bk, s * RN + r2, b), ic = vtx(bk, 'c' + s, c);
      if (dir > 0) bk.idx.push(ia, ib, ic); else bk.idx.push(ia, ic, ib);
    }
  }
  const mk = (b) => { if (!b.idx.length) return null; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3)); g.setIndex(b.idx); g.computeVertexNormals(); return g; };
  const geos = {}; for (const c of CLASSES) geos[c] = mk(buckets[c]);
  const detach = { bumperF: mk(buckets.bumperF), bumperR: mk(buckets.bumperR) };
  // 追加の部品
  const extra = { dark: [], paint: [], deco: [], tail: [], glass: [], head: [], grille: [], plate: [], ambL: [], ambR: [] };
  const fa = sp.L / 2 - sp.fo, ra = fa - sp.wb;
  // ホイールハウス内側と床下
  for (const az of [fa, ra]) for (const sx of [-1, 1]) { const g = new THREE.BoxGeometry(0.34, sp.wr * 1.3, (sp.wr + 0.08) * 2); g.translate(sx * (sp.W / 2 - 0.22), sp.wr + 0.12, az); extra.dark.push(g); }
  { const g = new THREE.BoxGeometry(sp.W * 0.86, 0.05, (z1 - z0) * 0.8); g.translate(0, sp.clear + 0.03, (z0 + z1) / 2); extra.dark.push(g); }
  // ミラー
  const mirror = (sx) => {
    const zM = sp.zones.ws[0] + 0.06 + (sp.zones.ws[1] - sp.zones.ws[0]) * 0.05;
    const yM = interp(sp.belt, zM) + 0.1, xM = sx * (sp.W / 2 + 0.06);
    const g = new THREE.BoxGeometry(0.1, 0.13, 0.2); const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { if (p.getZ(i) > 0) p.setX(i, p.getX(i) * 0.7); }
    g.translate(xM, yM, zM); g.computeVertexNormals();
    const arm = new THREE.BoxGeometry(0.1, 0.04, 0.06); arm.translate(sx * (sp.W / 2 - 0.02), yM - 0.03, zM + 0.04);
    return mergeGeos([g, arm]);
  };
  if (type !== 'bus') { detach.mirrorL = mirror(1); detach.mirrorR = mirror(-1); }
  // 荷台（トラック）
  if (sp.cab) {
    const bx = new THREE.BoxGeometry(sp.W + 0.1, 2.15, 2.95 + (z0 - (-sp.L / 2)) - 0.15, 2, 2, 2); bx.translate(0, 0.62 + 2.15 / 2, (-sp.L / 2 + z0 - 0.1) / 2); extra.deco.push(bx);
    const ch = new THREE.BoxGeometry(0.9, 0.22, sp.L - 0.4); ch.translate(0, 0.45, 0); extra.dark.push(ch);
    for (const sx of [-1, 1]) { const t = new THREE.BoxGeometry(0.22, 0.16, 0.05); t.translate(sx * (sp.W / 2 - 0.15), 0.62, -sp.L / 2 + 0.01); extra.tail.push(t); }
    const bump = new THREE.BoxGeometry(sp.W - 0.1, 0.12, 0.1); bump.translate(0, 0.42, -sp.L / 2 + 0.05); extra.dark.push(bump);
  }
  // ランプ（車体の端の曲面に沿った帯）
  const surfZ = (xa, front) => {
    const W2 = sp.W / 2, er = sp.endRound, xf = Math.min(0.985, xa / W2);
    const lim = 0.86 * (1 - 0.012);
    if (xf <= lim || sp.cab) return front ? z1 : z0;
    const u = Math.pow(Math.max(0, (1 - xf / (1 - 0.012)) / 0.14), 1 / 2.2);
    return front ? z1 - er + u * er : z0 + er - u * er;
  };
  const band = (xa0, xa1, y0, y1, front, sx) => {
    const pos = [], idx = [], N = 7;
    for (let i = 0; i <= N; i++) {
      const xa = xa0 + (xa1 - xa0) * i / N, z = surfZ(xa, front) + (front ? 0.008 : -0.008);
      const xo = sx * (xa + (xa / (sp.W / 2) > 0.86 ? 0.008 : 0));
      pos.push(xo, y0, z, xo, y1, z);
      if (i < N) { const a = i * 2; if ((front ? 1 : -1) * sx > 0) idx.push(a, a + 2, a + 3, a, a + 3, a + 1); else idx.push(a, a + 3, a + 2, a, a + 1, a + 3); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    return g;
  };
  const W2 = sp.W / 2;
  extra.head.push(band(W2 * Lm.head[1], W2 * 0.965, Lm.head[2], Lm.head[3], true, 1), band(W2 * Lm.head[1], W2 * 0.965, Lm.head[2], Lm.head[3], true, -1));
  if (Lm.tail[2] < 5) extra.tail.push(band(W2 * Lm.tail[1], W2 * 0.975, Lm.tail[2], Lm.tail[3], false, 1), band(W2 * Lm.tail[1], W2 * 0.975, Lm.tail[2], Lm.tail[3], false, -1));
  extra.ambL.push(band(W2 * Lm.ambF[1], W2 * 0.975, Lm.ambF[2], Lm.ambF[3], true, 1));
  extra.ambR.push(band(W2 * Lm.ambF[1], W2 * 0.975, Lm.ambF[2], Lm.ambF[3], true, -1));
  if (Lm.ambR[2] < 5) { extra.ambL.push(band(W2 * Lm.ambR[1], W2 * 0.98, Lm.ambR[2], Lm.ambR[3], false, 1)); extra.ambR.push(band(W2 * Lm.ambR[1], W2 * 0.98, Lm.ambR[2], Lm.ambR[3], false, -1)); }
  // グリル・ナンバープレート
  if (!sp.cab || true) {
    const gw = sp.W * Lm.grille[1], gh2 = Lm.grille[3] - Lm.grille[2];
    const g = new THREE.BoxGeometry(gw, gh2, 0.05); g.translate(0, (Lm.grille[2] + Lm.grille[3]) / 2, z1 - 0.01); extra.grille = [g];
    for (let k = 1; k < 4; k++) { const sl = new THREE.BoxGeometry(gw * 0.94, 0.012, 0.02); sl.translate(0, Lm.grille[2] + gh2 * k / 4, z1 + 0.02); extra.dark.push(sl); }
    const pf = new THREE.BoxGeometry(0.33, Lm.plateF[1] - Lm.plateF[0], 0.02); pf.translate(0, (Lm.plateF[0] + Lm.plateF[1]) / 2, z1 + 0.02);
    extra.plate = [pf];
    if (Lm.plateR[0] < 5) { const pr = new THREE.BoxGeometry(0.33, Lm.plateR[1] - Lm.plateR[0], 0.02); pr.translate(0, (Lm.plateR[0] + Lm.plateR[1]) / 2, -sp.L / 2 - 0.015); extra.plate.push(pr); }
    else { const pr = new THREE.BoxGeometry(0.33, 0.16, 0.02); pr.translate(0, 0.62, -sp.L / 2 - 0.02); extra.plate.push(pr); }
  }
  // 屋根上の装備
  if (sp.deco === 'lantern') { const g = new THREE.BoxGeometry(0.42, 0.18, 0.16); const p = g.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setZ(i, p.getZ(i) * 0.4); g.computeVertexNormals(); g.translate(0, interp(sp.top, -0.2) + 0.08, -0.2); extra.deco.push(g); }
  if (sp.deco === 'lightbar') { const g = new THREE.BoxGeometry(1.2, 0.13, 0.3); g.translate(0, interp(sp.top, -0.1) + 0.065, -0.1); extra.deco.push(g); }
  if (sp.deco === 'busstripe') {
    const B = (w, h, d, x, y, z, list) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); list.push(g); };
    for (const sx of [1, -1]) B(0.03, 0.32, sp.L - 0.3, sx * (sp.W / 2 + 0.012), 0.78, 0, extra.deco); // 緑の帯
    B(sp.W - 0.2, 0.32, 0.03, 0, 0.78, -sp.L / 2 - 0.012, extra.deco);
    for (const sx of [1, -1]) B(0.03, 0.12, sp.L - 0.6, sx * (sp.W / 2 + 0.012), 2.62, 0, extra.deco); // 窓上の細い帯
    B(1.5, 0.25, 0.03, 0, 2.75, sp.L / 2 + 0.005, extra.head); // 行先表示
    B(0.03, 0.18, 1.1, sp.W / 2 + 0.01, 2.45, sp.L / 2 - 1.4, extra.head); // 側面の行先表示
    // 乗降ドア（左側＝進行方向左）: 前扉・中扉
    for (const [z0, z1] of [[sp.L / 2 - 1.15, sp.L / 2 - 2.15], [0.55, -0.75]]) {
      B(0.03, 2.1, Math.abs(z1 - z0), sp.W / 2 + 0.012, 0.35 + 1.05, (z0 + z1) / 2, extra.dark);
      B(0.035, 2.1, 0.04, sp.W / 2 + 0.016, 1.4, (z0 + z1) / 2, extra.paint); // 扉の合わせ目
    }
    B(sp.W * 0.62, 0.28, 2.8, 0, interp(sp.top, -1.2) + 0.12, -1.2, extra.paint); // 屋根の冷房装置
    B(sp.W * 0.5, 0.2, 1.2, 0, interp(sp.top, -4.2) + 0.1, -4.2, extra.paint);
    B(sp.W + 0.03, 0.22, 0.6, 0, 0.42, sp.L / 2 - 1.1, extra.dark); // 前輪のフェンダー陰
  }
  for (const k in extra) if (extra[k].length) geos[k] = geos[k] ? mergeGeos([geos[k], ...extra[k]]) : mergeGeos(extra[k]);
  // ホイール
  const wheels = [];
  for (const az of [fa, ra]) for (const sx of [1, -1]) wheels.push({ x: sx * (sp.W / 2 - sp.tw / 2 - 0.04), y: sp.wr, z: az, r: sp.wr, front: az === fa, side: sx });
  return { sp, geos, detach, wheels };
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
export function wheelGeo(r, w, hi = true) {
  const seg = hi ? 28 : 12;
  const prof = [];
  const rr = 0.045;
  const pts = [[r * 0.66, -w / 2], [r - rr, -w / 2], [r, -w / 2 + rr], [r, w / 2 - rr], [r - rr, w / 2], [r * 0.66, w / 2]];
  for (const [x, y] of pts) prof.push(new THREE.Vector2(x, y));
  const tire = new THREE.LatheGeometry(prof, seg); tire.rotateZ(Math.PI / 2);
  const rim = new THREE.CylinderGeometry(r * 0.67, r * 0.67, w * 0.82, seg, 1, false); rim.rotateZ(Math.PI / 2);
  const parts = [rim];
  if (hi) {
    for (let k = 0; k < 5; k++) { const sp = new THREE.BoxGeometry(0.03, r * 1.2, r * 0.13); sp.rotateX(k / 5 * Math.PI * 2); sp.translate(w * 0.42, 0, 0); parts.push(sp); }
    const hub = new THREE.CylinderGeometry(r * 0.16, r * 0.16, w * 0.9, 10); hub.rotateZ(Math.PI / 2); parts.push(hub);
  }
  return { tire, rim: mergeGeos(parts) };
}

// ---------- 変形 ----------
// geos: BufferGeometry の配列（同じ車体ローカル座標）。c: 接触点, d: 押し込み方向(単位), depth: 押し込み量[m]
export function deform(geos, c, d, depth, radius, seed = 1) {
  for (const g of geos) {
    if (!g) continue;
    const p = g.attributes.position;
    let moved = false;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const dx = x - c.x, dy = (y - c.y) * 0.75, dz = z - c.z;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (dist > radius) continue;
      const f = 1 - dist / radius, w = f * f * (3 - 2 * f);
      const n = 0.7 + 0.6 * Math.abs(Math.sin(x * 37.1 * seed + y * 23.3 + z * 41.7));
      const k = depth * w * n;
      p.setXYZ(i, x + d.x * k, Math.max(0.05, y + d.y * k - Math.abs(k) * 0.12), z + d.z * k);
      moved = true;
    }
    if (moved) { p.needsUpdate = true; g.computeVertexNormals(); g.computeBoundingSphere(); }
  }
}
