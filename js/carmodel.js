import { crosstrek } from './crosstrek.js';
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
  const w = W * (1 - (sp.cab || sp.L > 8 ? 0.045 : 0.11) * Math.pow(u, 2.2)) * (1 - 0.012 * Math.abs(z) / (sp.L / 2));
  let yb = interp(sp.bottom, z);
  // ホイールアーチ
  const fa = sp.L / 2 - sp.fo, ra = fa - sp.wb, R = sp.wr + 0.075;
  for (const az of [fa, ra]) { const d = Math.abs(z - az); if (d < R) yb = Math.max(yb, sp.wr + Math.sqrt(R * R - d * d) - 0.02); }
  // ランプを取り付けられる面を確保。ハッチは最後端まで窓の高さを残す。
  const rear = z < 0 && !sp.cab;
  const shelf = rear ? sp.lamps.tail[3] : sp.lamps.head[3];
  const hatch = rear && sp.zones.back;
  const yt = Math.max(interp(sp.top, z), hatch ? interp(sp.top, z0 + 0.09) : 0, shelf + 0.035);
  const yl = Math.min(Math.max(interp(sp.belt, z), yb + 0.082, hatch ? 0 : shelf + 0.015), yt - 0.004);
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
    if (inR(cz, Z.ws[0], Z.ws[1])) return r === G1 && Z.ap ? 'paint' : 'glass';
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
  if(type==='crosstrek') return crosstrek(sp,hi,mergeGeos);
  const samples = hi ? 68 : 22, SN = hi ? 7 : 3;
  const z1 = sp.L / 2, z0 = sp.cab ? sp.top[0][0] : -sp.L / 2;
  const st = [];
  for (let i = 0; i < samples; i++) { const t = i / (samples - 1); st.push(z0 + (z1 - z0) * (0.5 - 0.5 * Math.cos(Math.PI * t))); }
  // 窓枠とタイヤ開口部をサンプル点に含め、低詳細でもピラーを落とさない。
  const fa = z1 - sp.fo, ra = fa - sp.wb;
  const radius = sp.wr + 0.075;
  const anchors = [...sp.zones.ws, ...sp.zones.rw, ...sp.zones.bp.flatMap(z => [z - 0.055, z + 0.055])];
  for (const axle of [fa, ra]) {
    const count = hi ? 14 : 6;
    for (let i = 0; i <= count; i++) anchors.push(axle + radius * Math.cos(Math.PI * i / count));
    anchors.push(axle - radius - 0.015, axle + radius + 0.015);
  }
  for (const z of anchors) if (z > z0 && z < z1 && !st.some(t => Math.abs(z - t) < 0.003)) st.push(z);
  st.sort((a,b) => a - b);
  const NS = st.length;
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
    // 高さごとに帯で閉じて、バスとハッチの窓下端・バンパーを水平にする。
    const points = secs[s].P;
    const glazed = dir < 0 ? sp.zones.back : type === 'bus';
    for (let i = 0; i < H - 1; i++) {
      const [x0, y0] = points[i], [x1, y1] = points[i+1];
      if (Math.abs(y1 - y0) < 1e-6) continue;
      const mid = (y0 + y1) * 0.5;
      const glass = glazed && mid > secs[s].yl + 0.046 && mid < secs[s].yt - sp.crown;
      let cls = 'paint';
      if (!sp.cab && mid < (dir > 0 ? Lm.bumperF : Lm.bumperR)) cls = dir > 0 ? 'bumperF' : 'bumperR';
      const edge = type === 'bus' ? 0.9 : 0.78;
      const split = glass ? [-1, -edge, edge, 1] : [-1, 1];
      for (let j = 1; j < split.length; j++) {
        const l = dir * split[j-1], r = dir * split[j], k = 'cap' + s + ':';
        quad(glass && j === 2 ? 'glass' : cls,
          k+i+':'+l, [x0*l,y0,st[s]], k+i+':'+r, [x0*r,y0,st[s]],
          k+(i+1)+':'+r, [x1*r,y1,st[s]], k+(i+1)+':'+l, [x1*l,y1,st[s]]);
      }
    }
  }
  const mk = (b) => { if (!b.idx.length) return null; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3)); g.setIndex(b.idx); g.computeVertexNormals(); return g; };
  const geos = {}; for (const c of CLASSES) geos[c] = mk(buckets[c]);
  const detach = { bumperF: mk(buckets.bumperF), bumperR: mk(buckets.bumperR) };
  // 追加の部品
  const extra = { reverse: [], trim: [], dark: [], paint: [], deco: [], tail: [], glass: [], head: [], grille: [], plate: [], ambL: [], ambR: [] };
  const box = (key, w, h, d, x, y, z, rx = 0) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.rotateX(rx); g.translate(x, y, z); extra[key].push(g);
  };
  // ホイールハウス内側と床下
  for (const az of [fa, ra]) for (const sx of [-1, 1]) { const g = new THREE.BoxGeometry(0.12, sp.wr * 1.3, (sp.wr + 0.06) * 2); g.translate(sx * (sp.W / 2 - sp.tw - 0.10), sp.wr + 0.12, az); extra.dark.push(g); }
  { const g = new THREE.BoxGeometry(sp.W * 0.86, 0.05, (z1 - z0) * 0.8); g.translate(0, sp.clear + 0.03, (z0 + z1) / 2); extra.dark.push(g); }
  // ミラー
  const mirror = (sx) => {
    const zM = sp.zones.ws[0] + 0.06 + (sp.zones.ws[1] - sp.zones.ws[0]) * 0.05;
    const yM = interp(sp.belt, zM) + 0.1, xM = sx * (sp.W / 2 + 0.06);
    const g = new THREE.BoxGeometry(0.18, 0.115, 0.135); const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { if (p.getZ(i) > 0) p.setX(i, p.getX(i) * 0.7); }
    g.translate(xM, yM, zM); g.computeVertexNormals();
    const arm = new THREE.BoxGeometry(0.1, 0.04, 0.06); arm.translate(sx * (sp.W / 2 - 0.02), yM - 0.03, zM + 0.04);
    if (!hi) return mergeGeos([g, arm]);
    // 筐体と鏡面を同じ部品にすることで、衝突で脱落したときも一緒に動く。
    const rim = new THREE.BoxGeometry(0.182, 0.117, 0.014);
    rim.translate(xM, yM, zM - 0.067);
    const pane = new THREE.PlaneGeometry(0.16, 0.095);
    pane.rotateY(Math.PI); pane.translate(xM, yM, zM - 0.075);
    const result = mergeGeos([g, arm, rim, pane]);
    const housing = g.index.count, trim = arm.index.count + rim.index.count;
    result.addGroup(0, housing, 0);
    result.addGroup(housing, trim, 1);
    result.addGroup(housing + trim, pane.index.count, 2);
    return result;
  };
  detach.mirrorL = mirror(1); detach.mirrorR = mirror(-1);
  // 荷台（トラック）
  if (sp.cab) {
    const back = -sp.L / 2, depth = z0 - 0.09 - back;
    box('deco', sp.W, 2.04, depth, 0, 1.75, back + depth / 2);
    box('dark', 0.9, 0.22, sp.L - 0.4, 0, 0.45, 0);
    box('dark', sp.W - 0.1, 0.12, 0.1, 0, 0.35, back + 0.05);
    box('grille', 0.023, 2.04, 0.025, 0, 1.75, back);
    for (const sx of [-1, 1]) {
      box('tail', 0.26, 0.12, 0.08, sx * 0.55, 0.565, back);
      box(sx > 0 ? 'ambL' : 'ambR', 0.1, 0.12, 0.08, sx * 0.735, 0.565, back);
      box('grille', 0.035, 1.93, 0.04, sx * 0.24, 1.74, back - 0.024);
      if (hi) {
        for (const h of [0.92, 1.72, 2.55]) box('grille', 0.15, 0.065, 0.035, sx * 0.77, h, back);
        for (let n = 0; n < 16; n++) box('deco', 0.018, 0.04, depth, sx * sp.W / 2, 0.83 + n * 0.12, back + depth / 2);
      }
    }
  }
  // ランプ（車体の端の曲面に沿った帯）
  const surfZ = (xa, front) => {
    const W2 = sp.W / 2, er = sp.endRound, xf = Math.min(0.985, xa / W2);
    const round = sp.cab || sp.L > 8 ? 0.045 : 0.11;
    const lim = (1 - round) * (1 - 0.012);
    if (xf <= lim) return front ? z1 : z0;
    const u = Math.pow(Math.max(0, (1 - xf / (1 - 0.012)) / round), 1 / 2.2);
    return front ? z1 - er + u * er : z0 + er - u * er;
  };
  const band = (xa0, xa1, y0, y1, front, sx, offset = 0.02) => {
    const pos = [], idx = [], N = hi ? 14 : 6;
    for (let i = 0; i <= N; i++) {
      const xa = xa0 + (xa1 - xa0) * i / N, z = surfZ(xa, front) + (front ? offset : -offset);
      const xo = sx * (xa + (xa / (sp.W / 2) > 0.86 ? 0.008 : 0));
      const lift = (sp.zones.back || sp.cab ? 0 : 0.028) * (i / N - 1);
      pos.push(xo, y0 + lift, z, xo, y1 + lift * 0.35, z);
      if (i < N) { const a = i * 2; if ((front ? 1 : -1) * sx > 0) idx.push(a, a + 2, a + 3, a, a + 3, a + 1); else idx.push(a, a + 3, a + 2, a, a + 1, a + 3); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    return g;
  };
  const W2 = sp.W / 2;
  // ランプの縁、上下の発光帯、縦長テールを車種ごとに作る。
  for (const sx of [-1, 1]) for (const front of [true, false]) {
    if (!front && sp.cab) continue;
    const [, start, lo, high] = front ? Lm.head : Lm.tail;
    const [, amber, bot, top] = front ? Lm.ambF : Lm.ambR;
    const from = W2 * start, to = W2 * 0.968;
    const key = front ? 'head' : 'tail';
    extra.grille.push(band(from - 0.025, to + 0.008, lo - 0.023, high + 0.02, front, sx, 0.012));
    if (hi) {
      extra[key].push(band(from, to, lo, lo + (high - lo) * 0.48, front, sx));
      extra[key].push(band(from, to, lo + (high - lo) * 0.58, high, front, sx));
    } else extra[key].push(band(from, to, lo, high, front, sx));
    extra[sx === 1 ? 'ambL' : 'ambR'].push(band(W2 * amber, to, bot, top, front, sx, 0.024));
  }
  // グリル・ナンバープレート
  {
    const gw = sp.W * Lm.grille[1], gh2 = Lm.grille[3] - Lm.grille[2];
    const g = new THREE.BoxGeometry(gw, gh2, 0.05); g.translate(0, (Lm.grille[2] + Lm.grille[3]) / 2, z1 - 0.01); extra.grille = [g];
    for (let k = 1; k < 4; k++) { const sl = new THREE.BoxGeometry(gw * 0.94, 0.012, 0.02); sl.translate(0, Lm.grille[2] + gh2 * k / 4, z1 + 0.02); extra.dark.push(sl); }
    const pf = new THREE.BoxGeometry(0.33, Lm.plateF[1] - Lm.plateF[0], 0.02); pf.translate(0, (Lm.plateF[0] + Lm.plateF[1]) / 2, z1 + 0.02);
    extra.plate = [pf];
    if (Lm.plateR[0] < 5) { const pr = new THREE.BoxGeometry(0.33, Lm.plateR[1] - Lm.plateR[0], 0.02); pr.translate(0, (Lm.plateR[0] + Lm.plateR[1]) / 2, -sp.L / 2 - 0.015); extra.plate.push(pr); }
    else { const pr = new THREE.BoxGeometry(0.33, 0.16, 0.02); pr.translate(0, 0.62, -sp.L / 2 - 0.02); extra.plate.push(pr); }
  }
  // バックランプ。トラックとバスは後端のバンパーに配置する。
  if (hi) {
    const working = sp.cab || type === 'bus';
    const y = working ? 0.47 : Lm.plateR[0] + 0.065;
    for (const side of [-1, 1]) {
      const x = side * (working ? 0.65 : 0.29);
      box('trim', 0.138, 0.059, 0.03, x, y, -sp.L / 2 - 0.018);
      box('reverse', 0.12, 0.041, 0.014, x, y, -sp.L / 2 - 0.035);
    }
  }
  // サイドシル、ドアの境目、バンパー下部の樹脂と排気口。
  if (!sp.cab && type !== 'bus') {
    const rearZ = -sp.L / 2;
    const bottom = sp.bottom[0][1];
    const hatch = sp.zones.back;
    box('dark', sp.W * 0.83, 0.115, 0.16, 0, bottom + 0.027, rearZ + 0.064);
    box('grille', sp.W * (Lm.tail[1] - 0.008), 0.022, 0.035, 0, Lm.plateR[1] + 0.045, rearZ - 0.009);
    box('grille', 0.38, 0.195, 0.018, 0, (Lm.plateR[0] + Lm.plateR[1]) / 2, rearZ - 0.006);
    box('dark', sp.W * 0.7, 0.085, 0.09, 0, sp.bottom.at(-1)[1] + 0.04, z1 - 0.033);
    if (hatch) {
      box('paint', sp.W * 0.79, 0.052, 0.18, 0, secs[0].yt, rearZ + 0.022);
      box('tail', 0.36, 0.035, 0.037, 0, secs[0].yt - 0.019, rearZ - 0.064);
      box('trim', 0.54, 0.024, 0.032, -0.11, secs[0].yl + 0.1, rearZ - 0.027);
    } else {
      box('paint', sp.W * 0.83, 0.042, 0.125, 0, secs[0].yt + 0.002, rearZ + 0.035);
      if (hi) {
        box('tail', 0.35, 0.027, 0.062, 0, interp(sp.top, sp.zones.rw[0]) + 0.04, sp.zones.rw[0] + 0.045);
        box('grille', sp.W * 0.76, 0.012, 0.018, 0, Lm.bumperR - 0.167, rearZ - 0.006);
        for (const sx of [-1, 1]) box('tail', 0.152, 0.025, 0.018, sx * W2 * 0.73, bottom + 0.146, rearZ - 0.008);
      }
      if (type === 'sports') {
        box('dark', sp.W * 0.84, 0.048, 0.22, 0, 1.105, rearZ + 0.16, 0.1);
        for (const sx of [-1, 1]) box('trim', 0.035, 0.14, 0.09, sx * 0.44, 1.036, rearZ + 0.16);
      }
    }
    for (const sx of [-1, 1]) {
      box('trim', 0.072, 0.064, sp.wb - 2 * radius, sx * (W2 - 0.048), sp.clear + 0.064, (fa + ra) / 2);
      if (hi) {
        const doorZ = type === 'sports' ? [-0.71] : [sp.zones.bp[0], ra + 0.12];
        for (const z of doorZ) {
          box('grille', 0.035, 0.03, 0.16, sx * (W2 - 0.008), interp(sp.belt, z) - 0.093, z + 0.145);
          const sec = section(sp, z, z0, z1, SN);
          const points = sec.P.slice(3, 4 + SN).map(([x,y]) => new THREE.Vector3(sx * (x + 0.002), y, z));
          extra.grille.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 7, 0.0045, 4));
        }
        if (sx > 0 || type === 'sports' || type === 'suv') {
          const x = sx * W2 * 0.66;
          const rim = new THREE.TorusGeometry(0.043, 0.009, 6, 18);
          rim.translate(x, bottom + 0.013, rearZ - 0.034); extra.grille.push(rim);
          const hole = new THREE.CylinderGeometry(0.039, 0.039, 0.048, 18);
          hole.rotateX(Math.PI / 2); hole.translate(x, bottom + 0.013, rearZ - 0.008); extra.dark.push(hole);
        }
      }
      if (type === 'suv') box('trim', 0.049, 0.05, 1.87, sx * W2 * 0.77, 1.66, -0.6);
    }
  }
  // 屋根上の装備
  if (sp.deco === 'lantern') { const g = new THREE.BoxGeometry(0.42, 0.18, 0.16); const p = g.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setZ(i, p.getZ(i) * 0.4); g.computeVertexNormals(); g.translate(0, interp(sp.top, -0.2) + 0.08, -0.2); extra.deco.push(g); }
  if (sp.deco === 'lightbar') { const g = new THREE.BoxGeometry(1.2, 0.13, 0.3); g.translate(0, interp(sp.top, -0.1) + 0.065, -0.1); extra.deco.push(g); }
  if (sp.deco === 'busstripe') {
    const B = (w, h, d, x, y, z, list) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); list.push(g); };
    // 緑の帯はタイヤを覆わないように3分割
    for (const sx of [1, -1]) for (const [lo, high] of [[z0 + 0.15, ra - radius], [ra + radius, fa - radius], [fa + radius, z1 - 0.15]]) {
      B(0.03, 0.32, high - lo, sx * (sp.W / 2 + 0.012), 0.78, (lo + high) / 2, extra.deco);
    }
    B(sp.W - 0.2, 0.32, 0.03, 0, 0.78, -sp.L / 2 - 0.012, extra.deco);
    for (const sx of [1, -1]) B(0.03, 0.12, sp.L - 0.6, sx * (sp.W / 2 + 0.012), 2.62, 0, extra.deco); // 窓上の細い帯
    B(1.5, 0.25, 0.03, 0, 2.75, sp.L / 2 + 0.005, extra.head); // 行先表示
    B(0.03, 0.18, 1.1, sp.W / 2 + 0.01, 2.45, sp.L / 2 - 1.4, extra.head); // 側面の行先表示
    // 乗降ドア（左側＝進行方向左）: 前扉・中扉
    for (const [z0, z1] of [[sp.L / 2 - 0.38, sp.L / 2 - 1.53], [0.55, -0.75]]) {
      B(0.03, 2.1, Math.abs(z1 - z0), sp.W / 2 + 0.012, 0.35 + 1.05, (z0 + z1) / 2, extra.dark);
      B(0.035, 2.1, 0.04, sp.W / 2 + 0.016, 1.4, (z0 + z1) / 2, extra.paint); // 扉の合わせ目
    }
    B(sp.W * 0.62, 0.28, 2.8, 0, interp(sp.top, -1.2) + 0.12, -1.2, extra.paint); // 屋根の冷房装置
    B(sp.W * 0.5, 0.2, 1.2, 0, interp(sp.top, -4.2) + 0.1, -4.2, extra.paint);
    for (let i = 0; i < 6; i++) B(1.1, 0.038, 0.038, 0, 0.94 + i * 0.06, -sp.L / 2 - 0.024, extra.grille);
    B(1.64, 0.33, 0.06, 0, 2.63, -sp.L / 2, extra.dark);
  }
  for (const k in extra) if (extra[k].length) geos[k] = geos[k] ? mergeGeos([geos[k], ...extra[k]]) : mergeGeos(extra[k]);
  // 前後両プレートで文字が正立するよう、車体座標からUVを割り当てる。
  const vertices = geos.plate.attributes.position, uv = [];
  for (let i = 0; i < vertices.count; i++) {
    const front = vertices.getZ(i) > 0;
    const [lo, high] = front ? Lm.plateF : sp.cab ? [0.54, 0.7] : Lm.plateR;
    uv.push(0.5 + (front ? 1 : -1) * vertices.getX(i) / 0.33, (vertices.getY(i) - lo) / (high - lo));
  }
  geos.plate.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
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
export function wheelGeo(r, w, hi = true, limited = false) {
  const seg = limited ? 56 : hi ? 28 : 12;
  const prof = [];
  const rr = limited ? 0.026 : 0.045;
  const pts = [[r * 0.66, -w / 2], [r - rr, -w / 2], [r, -w / 2 + rr], [r, w / 2 - rr], [r - rr, w / 2], [r * 0.66, w / 2]];
  for (const [x, y] of pts) prof.push(new THREE.Vector2(x, y));
  const tire = new THREE.LatheGeometry(prof, seg); tire.rotateZ(Math.PI / 2);
  const rim = new THREE.CylinderGeometry(r * 0.67, r * 0.67, w * 0.78, seg, 1, hi);
  rim.rotateZ(Math.PI / 2);
  const parts = [rim];
  if (hi) {
    const lip = new THREE.TorusGeometry(r * 0.64, r * 0.033, 6, seg);
    lip.rotateY(Math.PI / 2); lip.translate(w * 0.448, 0, 0); parts.push(lip);
    for (let i = 0; i < 5; i++) for (const side of [-1, 1]) {
      const spoke = new THREE.BoxGeometry(0.028, r * 0.56, r * 0.068);
      spoke.translate(w * 0.425, r * 0.38, 0);
      spoke.rotateX(i * Math.PI * 0.4 + side * (limited ? .255 : .105)); parts.push(spoke);
    }
    if(limited) for(let i=0;i<5;i++){
      const a=i*Math.PI*.4;
      parts.push(new THREE.BoxGeometry(.023,.104,.042).translate(.091,.103,0).rotateX(a));
      parts.push(new THREE.CylinderGeometry(.009,.009,.011,10).rotateZ(Math.PI/2).translate(.108,.041,0).rotateX(a));
    }
    const hub = new THREE.CylinderGeometry(r * 0.16, r * 0.16, w * 0.94, 16);
    hub.rotateZ(Math.PI / 2); parts.push(hub);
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
