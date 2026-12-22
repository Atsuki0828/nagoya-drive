// 車体成形。単位 m、x=左、y=上、z=前。
// 車体下部は平面図の外周に沿って巻いた1枚の曲面、ボンネットと荷室のふたと屋根は4辺を結ぶ曲面、
// 窓まわりは窓台から屋根へ立ち上がる曲面で作る。灯火や樹脂部品は曲面に沿わせて貼る。
import * as T from 'three';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;

// 単調な3次補間。制御点は [位置, 値] の昇順。
export function curve(pts) {
  const n = pts.length;
  const d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0] || 1));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] || 0 : i === n - 1 ? d[n - 2] || 0 : d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]));
  return x => {
    if (n === 1 || x <= pts[0][0]) return pts[0][1];
    if (x >= pts[n - 1][0]) return pts[n - 1][1];
    let i = 0; while (x > pts[i + 1][0]) i++;
    const h = pts[i + 1][0] - pts[i][0], t = (x - pts[i][0]) / h, a = t * t, b = a * t;
    return (2 * b - 3 * a + 1) * pts[i][1] + (b - 2 * a + t) * h * m[i] + (3 * a - 2 * b) * pts[i + 1][1] + (b - a) * h * m[i + 1];
  };
}

// 添字付きの形状をまとめる。材質ごとに1つのバッファになる。
class Bucket {
  constructor() { this.p = []; this.n = []; this.i = []; }
  add(pos, nor, idx) {
    const base = this.p.length / 3;
    for (const v of pos) this.p.push(v); for (const v of nor) this.n.push(v); for (const k of idx) this.i.push(k + base);
  }
  geometry() {
    if (!this.i.length) return null;
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3));
    g.setIndex(this.i);
    return g;
  }
}

export class Body {
  constructor(d, hi) {
    this.d = d; this.hi = hi; this.b = {};
    this.belt = curve(d.belt); this.sill = curve(d.sill); this.half = curve(d.width);
    this.side = curve(d.side); this.front = curve(d.front); this.rear = curve(d.rear);
    this.plan();
  }
  bucket(k) { return this.b[k] ??= new Bucket(); }
  // three.js の部品を材質 k に加える
  add(k, g) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const c = g.attributes.position.count;
    this.bucket(k).add(g.attributes.position.array, g.attributes.normal.array, g.index ? g.index.array : Array.from({ length: c }, (_, i) => i));
    return g;
  }
  box(k, x, y, z, w, h, l, rx = 0, ry = 0) { this.add(k, new T.BoxGeometry(w, h, l).rotateX(rx).rotateY(ry).translate(x, y, z)); }
  // 角の丸い箱
  pad(k, x, y, z, w, h, l, e = 0.35, rx = 0) {
    const s = this.hi ? 14 : 6, g = new T.SphereGeometry(1, s, Math.ceil(s * 0.7)), p = g.attributes.position;
    const f = v => Math.sign(v) * Math.abs(v) ** e;
    for (let i = 0; i < p.count; i++) p.setXYZ(i, f(p.getX(i)) * w / 2, f(p.getY(i)) * h / 2, f(p.getZ(i)) * l / 2);
    g.computeVertexNormals(); this.add(k, g.rotateX(rx).translate(x, y, z));
  }
  tube(k, pts, r, closed = false) {
    const c = new T.CatmullRomCurve3(pts.map(p => new T.Vector3(...p)), closed, 'catmullrom', 0.2);
    this.add(k, new T.TubeGeometry(c, (pts.length - 1) * (this.hi ? 6 : 2), r, this.hi ? 8 : 4, closed));
  }
  // ---------- 平面図の外周 ----------
  plan() {
    const { d } = this, pts = [];
    const end = (z, bow, rx, rz, dir) => {
      const zc = z - dir * (bow + rz), w = this.half(zc), xc = w - rx, out = [];
      for (let i = 0; i <= 20; i++) { const x = xc * i / 20; out.push([x, z - dir * bow * (x / xc) ** 2]); }
      const e = 2 / (d.round ?? 2.2);
      for (let i = 1; i <= 28; i++) { const t = i / 28 * Math.PI / 2; out.push([xc + rx * Math.sin(t) ** e, zc + dir * rz * Math.max(0, Math.cos(t)) ** e]); }
      return { out, zc };
    };
    const F = end(d.zf, d.bowF, d.cornerF[0], d.cornerF[1], 1), R = end(d.zr, d.bowR, d.cornerR[0], d.cornerR[1], -1);
    pts.push(...F.out);
    for (let i = 1; i < 90; i++) { const z = mix(F.zc, R.zc, i / 90); pts.push([this.half(z), z]); }
    pts.push(...R.out.reverse());
    const s = [0];
    for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    this.pts = pts; this.s = s; this.total = s.at(-1);
    this.sF = s[F.out.length - 1]; this.sR = this.total - (s.at(-1) - s[pts.length - R.out.length]);
    this.zF = F.zc; this.zR = R.zc;
  }
  raw(s) {
    const { pts, s: S } = this;
    let lo = 0, hi = S.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] <= s) lo = m; else hi = m; }
    const t = clamp((s - S[lo]) / (S[hi] - S[lo] || 1), 0, 1);
    return [mix(pts[lo][0], pts[hi][0], t), mix(pts[lo][1], pts[hi][1], t)];
  }
  at(s) {
    const m = Math.sign(s) || 1, a = Math.min(Math.abs(s), this.total);
    const q = v => v < 0 ? (([x, z]) => [-x, z])(this.raw(-v)) : v > this.total ? (([x, z]) => [-x, z])(this.raw(2 * this.total - v)) : this.raw(v);
    const [x, z] = this.raw(a), A = q(a - 0.012), B = q(a + 0.012);
    const tx = B[0] - A[0], tz = B[1] - A[1], l = Math.hypot(tx, tz) || 1;
    return { x: x * m, z, nx: -tz / l * m, nz: tx / l };
  }
  // 側面の z に対応する外周上の位置
  sAt(z) {
    const { pts, s } = this;
    for (let i = 1; i < pts.length; i++) if (pts[i][1] <= z) return mix(s[i - 1], s[i], clamp((pts[i - 1][1] - z) / (pts[i - 1][1] - pts[i][1] || 1), 0, 1));
    return this.total;
  }
  // 前後の面では高さをそろえる
  top(z) { const { d } = this; return this.belt(clamp(z, d.zr + d.bowR, d.zf - d.bowF)); }
  // ---------- 車体下部の曲面 ----------
  F(s, y) {
    const { d } = this, c = this.at(s);
    const f = c.nz > 0 ? c.nz ** 2 : 0, r = c.nz < 0 ? c.nz ** 2 : 0, side = 1 - f - r;
    let inset = side * this.side(y) + f * this.front(y) + r * this.rear(y);
    // 折れ線。線のすぐ下をえぐって影を作る。
    for (const k of d.creases || []) {
      const lineY = k.y(c.z), under = lineY - y;
      if (under > -0.012 && under < k.w) {
        const fade = smooth((c.z - k.z[0]) / 0.25) * smooth((k.z[1] - c.z) / 0.25) * side;
        inset += k.h * fade * (under < 0 ? 1 + under / 0.012 : 1 - smooth(under / k.w)) ;
      }
    }
    // フェンダーの張り出し
    for (const a of d.arches) {
      const q = Math.hypot(c.z - a.z, y - a.y);
      inset -= a.flare * side * (q < a.r ? 1 : Math.exp(-(((q - a.r) / a.w) ** 2)));
    }
    // 肩の丸み
    const t = this.top(c.z) - y, rd = d.shoulder ?? 0.05;
    if (t < rd) { const k = clamp(rd - t, 0, rd); inset += (rd - Math.sqrt(Math.max(0, rd * rd - k * k))) * 0.9; }
    return [c.x - c.nx * inset, y, c.z - c.nz * inset];
  }
  N(s, y) {
    const e = 0.006, z = this.at(s).z, hi = Math.min(y + e, this.top(z) - 0.0005), lo = Math.min(y - e, hi - e);
    const a = this.F(s - e, Math.min(y, hi)), b = this.F(s + e, Math.min(y, hi)), c = this.F(s, lo), g = this.F(s, hi);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [g[0] - c[0], g[1] - c[1], g[2] - c[2]];
    let n = [u[2] * v[1] - u[1] * v[2], u[0] * v[2] - u[2] * v[0], u[1] * v[0] - u[0] * v[1]];
    const q = this.at(s);
    if (n[0] * q.nx + n[2] * q.nz < 0) n = n.map(x => -x);
    const l = Math.hypot(...n) || 1;
    return n.map(x => x / l);
  }
  shell() {
    const { d, hi } = this, cols = [];
    const span = (a, b, n) => { for (let i = 0; i <= n; i++) cols.push({ s: mix(a, b, i / n) }); };
    span(0, this.sF, hi ? 30 : 9); span(this.sR, this.total, hi ? 30 : 9);
    const zs = [];
    const n = hi ? 34 : 7;
    for (let i = 1; i < n; i++) zs.push(mix(this.zF, this.zR, i / n));
    for (const c of [d.bumperF, d.bumperR]) if (c) zs.push(c.z);
    for (const z of zs) if (!d.arches.some(a => Math.abs(z - a.z) < a.r + 0.012)) cols.push({ s: this.sAt(z) });
    for (const a of d.arches) {
      const k = hi ? 26 : 8;
      for (let i = 0; i <= k; i++) { const t = Math.PI * i / k; cols.push({ s: this.sAt(a.z + a.r * Math.cos(t)), low: a.y + a.r * Math.sin(t) * (a.flat ?? 1) }); }
      for (const m of [-1, 1]) cols.push({ s: this.sAt(a.z + m * (a.r + 0.0015)) });
    }
    cols.sort((a, b) => a.s - b.s);
    const cc = cols.filter((c, i) => !i || c.s - cols[i - 1].s > 1e-5);
    // 折れ線の高さにも格子の線を通す。[区間の行数, 材質]
    const [c1, c2] = d.creases || [], M = [d.low ?? 'paint', d.mid ?? 'paint', d.high ?? 'paint'];
    const plan = hi ? [[4, M[0]], [5, M[1]], [5, M[1]], [9, M[2]], [2, M[2]], [11, M[2]]] : [[1, M[0]], [1, M[1]], [1, M[1]], [1, M[2]], [1, M[2]], [2, M[2]]];
    const grid = cc.map(c => {
      const z = this.at(c.s).z, top = this.top(z) - 0.0005;
      let low = c.low;
      for (const w of d.arches) if (low === undefined && Math.abs(z - w.z) < w.r) low = w.y + Math.sqrt(w.r ** 2 - (z - w.z) ** 2) * (w.flat ?? 1);
      const base = low ?? this.sill(z), l2 = d.split2?.(z) ?? base + 0.2;
      const want = [d.split1?.(z) ?? base + 0.02, c2 ? c2.y(z) : l2 - 0.1, l2, c1 ? c1.y(z) - 0.0005 : (l2 + top) / 2, c1 ? c1.y(z) + 0.013 : (l2 + top) / 2 + 0.01];
      const L = [base]; want.forEach((y, i) => L.push(clamp(y, L[i] + 0.0004, top - 0.003 * (5 - i)))); L.push(top);
      const col = [];
      for (const [k, [m]] of plan.entries()) for (let i = 0; i <= m; i++) {
        let t = i / m; if (k === 5) t = 1 - (1 - t) ** 1.7;
        const y = mix(L[k], L[k + 1], t);
        col.push({ p: this.F(c.s, y), n: this.N(c.s, y), band: k, i });
      }
      return { col, z, s: c.s };
    });
    for (let j = 1; j < grid.length; j++) {
      const A = grid[j - 1], B = grid[j], z = (A.z + B.z) / 2;
      const zone = z > (d.bumperF?.z ?? 99) - 1e-4 ? 'bumperF' : z < (d.bumperR?.z ?? -99) + 1e-4 ? 'bumperR' : null;
      for (let i = 1; i < A.col.length; i++) {
        const a = A.col[i - 1], b = A.col[i]; if (a.band !== b.band) continue;
        let k = plan[a.band][1];
        if (hi && zone && a.band < 3) k = zone + ':' + k;
        const c = B.col[i], e = B.col[i - 1];
        for (const m of [1, -1]) {
          const P = [a, b, c, e];
          this.bucket(k).add(P.flatMap(v => [v.p[0] * m, v.p[1], v.p[2]]), P.flatMap(v => [v.n[0] * m, v.n[1], v.n[2]]), m > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]);
        }
      }
    }
    // タイヤハウス
    for (const a of d.arches) for (const m of [1, -1]) {
      const k = hi ? 26 : 8, inner = a.inner ?? 0.55;
      const lip = [], out = [], deep = [];
      for (let i = 0; i <= k; i++) {
        const t = Math.PI * i / k, z = a.z + a.r * Math.cos(t), y = a.y + a.r * Math.sin(t) * (a.flat ?? 1), p = this.F(this.sAt(z), y);
        out.push([p[0] * m, y, z]); lip.push([(p[0] - 0.045) * m, y + 0.004, z]); deep.push([inner * m, y + 0.01, z]);
      }
      this.sheet(a.lip ?? 'trim', [out, lip], [a.z, a.y]); this.sheet('dark', [lip, deep], [a.z, a.y]);
      for (let i = 1; i <= k; i++) this.tri('dark', [[inner * m, a.y, a.z], deep[i - 1], deep[i]], [m, 0, 0]);
      // 開口部の下側（前後の壁）
      for (const e of [0, k]) { const p = out[e], y0 = this.sill(p[2]); this.quad('dark', [p, deep[e], [deep[e][0], y0, p[2]], [p[0], y0, p[2]]], [0, 0, e ? 1 : -1]); }
    }
  }
  tri(k, p, n) { const a = new T.Vector3(...p[0]), c = new T.Vector3().crossVectors(new T.Vector3(...p[1]).sub(a), new T.Vector3(...p[2]).sub(a)); const f = c.dot(new T.Vector3(...n)) < 0; c.normalize(); if (f) c.negate(); this.bucket(k).add(p.flat(), [...c, ...c, ...c], f ? [0, 2, 1] : [0, 1, 2]); }
  quad(k, p, n) { this.tri(k, [p[0], p[1], p[2]], n); this.tri(k, [p[0], p[2], p[3]], n); }
  // 2本の線の間を、車輪中心を向く面でふさぐ
  sheet(k, [A, B], [cz, cy]) { for (let i = 1; i < A.length; i++) { const z = (A[i][2] + A[i - 1][2]) / 2, y = (A[i][1] + A[i - 1][1]) / 2; this.quad(k, [A[i - 1], A[i], B[i], B[i - 1]], [0, cy - y, cz - z]); } }
  // なめらかな格子面。P[u][v] は点、mat(u,v) は材質（null は穴）、up はおおよその外向き。
  mesh(P, mat, up) {
    const nu = P.length, nv = P[0].length, g = new T.BufferGeometry(), idx = [];
    g.setAttribute('position', new T.Float32BufferAttribute(P.flat(2), 3));
    for (let u = 1; u < nu; u++) for (let v = 1; v < nv; v++) { const a = (u - 1) * nv + v - 1, b = a + 1, c = u * nv + v, e = c - 1; idx.push(a, b, c, a, c, e); }
    g.setIndex(idx); g.computeVertexNormals();
    const p = g.attributes.position.array, n = g.attributes.normal.array;
    let dot = 0; for (let i = 0; i < n.length; i += 3) { const w = up([p[i], p[i + 1], p[i + 2]]); dot += n[i] * w[0] + n[i + 1] * w[1] + n[i + 2] * w[2]; }
    if (dot < 0) for (let i = 0; i < n.length; i++) n[i] = -n[i];
    for (let i = 0; i < p.length; i += 3) if (Math.abs(p[i]) < 1e-6) { n[i] = 0; const l = Math.hypot(n[i + 1], n[i + 2]) || 1; n[i + 1] /= l; n[i + 2] /= l; }
    const groups = {};
    for (let u = 1; u < nu; u++) for (let v = 1; v < nv; v++) { const k = mat(u - 1, v - 1); if (!k) continue; const a = (u - 1) * nv + v - 1, b = a + 1, c = u * nv + v, e = c - 1; (groups[k] ??= []).push(...(dot < 0 ? [a, c, b, a, e, c] : [a, b, c, a, c, e])); }
    return { p, n, groups };
  }
  put(m, mirror = false) {
    for (const [k, idx] of Object.entries(m.groups)) for (const s of mirror ? [1, -1] : [1]) {
      const used = new Map(), P = [], N = [], I = [];
      for (const i of idx) { let j = used.get(i); if (j === undefined) { j = used.size; used.set(i, j); P.push(m.p[i * 3] * s, m.p[i * 3 + 1], m.p[i * 3 + 2]); N.push(m.n[i * 3] * s, m.n[i * 3 + 1], m.n[i * 3 + 2]); } I.push(j); }
      if (s < 0) for (let i = 0; i < I.length; i += 3) [I[i + 1], I[i + 2]] = [I[i + 2], I[i + 1]];
      const name = k === 'glass:side' ? s > 0 ? 'glass:left' : 'glass:right' : k;
      this.bucket(name).add(P, N, I);
    }
  }
  edge(s) { const z = this.at(s).z; return this.F(s, this.top(z) - 0.0005); }
  // 窓台の線。p は左右 -1〜1。
  cowl(p) { const g = this.d.gh, e = this.edge(this.sAt(g.base[1])); return [e[0] * p, e[1] + g.rise[1] * (1 - p * p), g.base[1] + g.bow[1] * (1 - p * p)]; }
  tail(p) { const g = this.d.gh, e = this.edge(this.sAt(g.base[0])); return [e[0] * p, e[1] + g.rise[0] * (1 - p * p), g.base[0] - g.bow[0] * (1 - p * p)]; }
  // ボンネット（dir=1）と荷室のふた（dir=-1）
  deck(dir, mat = 'paint') {
    const { d, hi } = this, o = dir > 0 ? d.hood : d.trunk, g = d.gh, inner = p => dir > 0 ? this.cowl(p) : this.tail(p);
    const sc = dir > 0 ? this.sF * (o.corner ?? 0.8) : this.total - (this.total - this.sR) * (o.corner ?? 0.8);
    const sm = this.sAt(g.base[dir > 0 ? 1 : 0]);
    const outer = p => { const s = dir > 0 ? sc * Math.abs(p) : this.total - (this.total - sc) * Math.abs(p), e = this.edge(s); return [e[0] * (Math.sign(p) || 1), e[1], e[2]]; };
    const sideE = (q, m) => { const e = this.edge(mix(sc, sm, q)); return [e[0] * m, e[1], e[2]]; };
    const nu = hi ? 30 : 8, nv = hi ? 22 : 5, P = [];
    const c00 = outer(-1), c10 = outer(1), c01 = inner(-1), c11 = inner(1);
    for (let u = 0; u <= nu; u++) {
      const p = u / nu * 2 - 1, t = u / nu, a = outer(p), b = inner(p), col = [];
      for (let v = 0; v <= nv; v++) {
        const q = v / nv, l = sideE(q, -1), r = sideE(q, 1);
        const x = [0, 1, 2].map(i => mix(a[i], b[i], q) + mix(l[i], r[i], t) - mix(mix(c00[i], c10[i], t), mix(c01[i], c11[i], t), q));
        const bell = Math.sin(Math.PI * q);
        x[1] += (o.crown ?? 0.03) * (1 - p ** 4) * bell;
        if (o.ridge) x[1] += o.ridge * bell * smooth((0.78 - Math.abs(p)) / 0.16);
        if (o.lip) x[1] += o.lip * Math.exp(-((q / 0.13) ** 2)) * (1 - p ** 8);
        col.push(x);
      }
      P.push(col);
    }
    this.put(this.mesh(P, () => mat, () => [0, 1, 0]));
  }
  // 窓まわりと屋根
  cabin() {
    const { d, hi } = this, g = d.gh, rail = curve(g.roofY), rw = curve(g.roofW);
    const zf = g.roof[1], zr = g.roof[0];
    const head = p => [rw(zf) * p, rail(zf) + g.crown * (1 - p ** 4), zf + g.topBow[1] * (1 - p * p)];
    const back = p => [rw(zr) * p, rail(zr) + g.crown * (1 - p ** 4), zr - g.topBow[0] * (1 - p * p)];
    const cols = [];
    const v0 = g.rows ?? [0.05, 0.93];
    const add = (lo, up, mat, frame, bulge, rows) => cols.push({ lo, up, mat, frame, bulge, rows });
    const face = (lo, up, breaks, rev, rows, bulge, frame) => {
      const seq = [];
      for (let i = 1; i < breaks.length; i++) { const [a] = breaks[i - 1], [b, m] = breaks[i], n = Math.max(1, Math.ceil((b - a) * (hi ? 16 : 4))); for (let j = i === 1 ? 0 : 1; j <= n; j++) seq.push([mix(a, b, j / n), m]); }
      if (rev) { const r = []; for (let i = seq.length - 1; i >= 0; i--) r.push([seq[i][0], i < seq.length - 1 ? seq[i + 1][1] : null]); seq.length = 0; seq.push(...r); }
      for (const [p, m] of seq) add(lo(p), up(p), m, frame, bulge, rows);
    };
    // 前：中央から左へ
    const wf = g.pillarF ?? 0.93, wb = g.pillarR ?? 0.86;
    face(p => this.cowl(p), head, [[0], [wf, 'glass:front'], [1, g.matA ?? 'paint']], false, v0, g.bulge?.[1] ?? 0.015, 'trim');
    // 横：前から後ろへ [下のz, 上のz, 手前の区間の材質]
    const base = z => { const e = this.edge(this.sAt(z)); return [e[0] - (g.inset ?? 0.012) * smooth(Math.min(g.base[1] - z, z - g.base[0]) / 0.1), e[1] + 0.004, z]; };
    const upper = z => [rw(z), rail(z), z];
    const S = [[g.base[1], zf, null], ...g.side, [g.base[0], zr, g.matC ?? 'paint']];
    for (let i = 1; i < S.length; i++) {
      const [a0, a1] = S[i - 1], [b0, b1, m] = S[i], n = Math.max(1, Math.ceil(Math.max(Math.abs(b0 - a0), Math.abs(b1 - a1)) * (hi ? 9 : 2)));
      for (let j = 1; j <= n; j++) add(base(mix(a0, b0, j / n)), upper(mix(a1, b1, j / n)), m === 'glass' ? 'glass:side' : m, g.frame ?? 'trim', g.bulge?.[2] ?? 0.025, g.sideRows ?? v0);
    }
    // 後：左から中央へ
    const seqStart = cols.length;
    face(p => this.tail(p), back, [[0], [wb, 'glass:rear'], [1, g.matC ?? 'paint']], true, g.rearRows ?? v0, g.bulge?.[0] ?? 0.015, g.rearFrame ?? 'trim');
    cols.splice(seqStart, 1);
    const nv = hi ? 10 : 3, build = c => {
      const [a, b] = c.rows, V = [0, a, ...Array.from({ length: nv - 1 }, (_, i) => mix(a, b, (i + 1) / nv)), b, 1];
      const nx = c.lo[0] - 0, w = Math.hypot(c.lo[0], 0.001);
      return V.map(v => {
        const k = 4 * v * (1 - v) * c.bulge, front = c.front;
        return [mix(c.lo[0], c.up[0], v) + (front ? 0 : k * (nx / w)), mix(c.lo[1], c.up[1], v) + (front ? k * 0.4 : 0), mix(c.lo[2], c.up[2], v) + (front || 0) * k];
      });
    };
    for (const [i, c] of cols.entries()) c.front = c.mat === 'glass:front' || i === 0 ? 1 : i > seqStart ? -1 : 0;
    const P = cols.map(build), last = nv + 1;
    this.put(this.mesh(P, (u, v) => {
      const c = cols[u + 1], m = c.mat;
      if (v === last && !c.front && !g.topMat) return 'paint';
      if (!m?.startsWith('glass')) return m === 'paint' && v === 0 ? 'paint' : m;
      if (v === 0) return c.frame; if (v === last) return m === 'glass:side' ? g.topMat ?? 'paint' : c.frame;
      return m;
    }, p => [p[0], 0.3, p[2] > (g.roof[1]) ? 1 : p[2] < g.roof[0] ? -1 : 0]), true);
    // 屋根
    const nu = hi ? 28 : 6, nq = hi ? 26 : 5, R = [];
    for (let u = 0; u <= nu; u++) {
      const p = Math.sin((u / nu * 2 - 1) * Math.PI / 2), A = head(p), B = back(p), col = [];
      for (let q = 0; q <= nq; q++) { const t = q / nq, zz = mix(zf, zr, t); col.push([rw(zz) * p, rail(zz) + g.crown * (1 - p ** 4), mix(A[2], B[2], t)]); }
      R.push(col);
    }
    this.put(this.mesh(R, () => g.roofMat ?? 'paint', () => [0, 1, 0]));
    this.rail = rail; this.roofW = rw;
  }
  // 屋根の後端から伸びるひさし
  visor(len, drop = 0.02, w = 0.9, k = 'paint') {
    const g = this.d.gh, zr = g.roof[0], n = this.hi ? 20 : 4, top = [], under = [];
    for (let i = 0; i <= n; i++) {
      const p = (i / n * 2 - 1) * w, y = this.rail(zr) + g.crown * (1 - p ** 4), x = this.roofW(zr) * p, z = zr - g.topBow[0] * (1 - p * p), l = len * (1 - 0.25 * p * p);
      const col = [[x, y + 0.003, z + 0.06], [x, y + 0.004, z], [x, y - drop * 0.5, z - l * 0.6], [x * 0.98, y - drop, z - l], [x * 0.98, y - drop - 0.022, z - l + 0.004]];
      top.push(col); under.push([col[4], [x, y - 0.045, z - 0.01]]);
    }
    this.put(this.mesh(top, () => k, () => [0, 1, 0])); this.put(this.mesh(under, () => 'trim', () => [0, -1, 0]));
    const y = this.rail(zr) + g.crown - drop; this.box('tail', 0, y - 0.012, zr - g.topBow[0] - len - 0.001, 0.3, 0.014, 0.006);
  }
  // ---------- 曲面に沿う部品 ----------
  // view: f=前（中央からの距離, 高さ） r=後ろ s=横（z, 高さ）
  map(view, a, y, off) {
    const s = view === 'f' ? a : view === 'r' ? this.total - Math.abs(a) : this.sAt(a);
    const m = view === 'r' && a < 0 ? -1 : 1, q = Math.min(y, this.top(this.at(s).z) - 0.002);
    const p = this.F(s, q), n = this.N(s, q);
    if (!this.hi) off += 0.016; // 軽量版は面が粗いので、埋もれないよう浮かせる
    return { p: [(p[0] + n[0] * off) * m, p[1] + n[1] * off + (y - q), p[2] + n[2] * off], n: [n[0] * m, n[1], n[2]] };
  }
  patch(k, view, poly, off = 0.004, { both = true, thick = 0, fine } = {}) {
    const step = fine ?? (this.hi ? 0.05 : 0.2);
    const V = poly.map(p => new T.Vector2(...p));
    if (T.ShapeUtils.isClockWise(V)) V.reverse();
    let tris = T.ShapeUtils.triangulateShape(V, []).map(t => t.map(i => [V[i].x, V[i].y]));
    const longest = Math.max(...tris.flatMap(t => t.map((a, i) => Math.hypot(a[0] - t[(i + 1) % 3][0], (a[1] - t[(i + 1) % 3][1]) * 0.6))));
    for (let n = Math.min(this.hi ? 6 : 2, Math.ceil(Math.log2(longest / step))); n > 0; n--) {
      tris = tris.flatMap(([a, b, c]) => { const m = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], d = m(a, b), e = m(b, c), f = m(c, a); return [[a, d, f], [d, b, e], [f, e, c], [d, e, f]]; });
    }
    for (const m of both ? [1, -1] : [1]) {
      const P = [], N = [], I = [], seen = new Map();
      const id = q => { const key = q[0].toFixed(5) + ',' + q[1].toFixed(5); let i = seen.get(key); if (i === undefined) { i = seen.size; seen.set(key, i); const v = this.map(view, q[0], q[1], off); P.push(v.p[0] * m, v.p[1], v.p[2]); N.push(v.n[0] * m, v.n[1], v.n[2]); } return i; };
      for (const t of tris) {
        const [a, b, c] = t.map(id), g = i => new T.Vector3(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
        const w = g(b).sub(g(a)).cross(g(c).sub(g(a))), n = new T.Vector3(N[a * 3], N[a * 3 + 1], N[a * 3 + 2]);
        I.push(...(w.dot(n) >= 0 ? [a, b, c] : [a, c, b]));
      }
      const name = k.replace('*', m > 0 ? 'L' : 'R');
      this.bucket(name).add(P, N, I);
      if (thick) for (let i = 0; i < V.length; i++) {
        const a = V[i], b = V[(i + 1) % V.length], parts = Math.max(1, Math.ceil(a.distanceTo(b) / step));
        for (let j = 0; j < parts; j++) {
          const A = a.clone().lerp(b, j / parts), B = a.clone().lerp(b, (j + 1) / parts);
          const q = [this.map(view, A.x, A.y, off), this.map(view, B.x, B.y, off), this.map(view, B.x, B.y, off - thick), this.map(view, A.x, A.y, off - thick)].map(v => [v.p[0] * m, v.p[1], v.p[2]]);
          const mid = V.reduce((s, v) => [s[0] + v.x / V.length, s[1] + v.y / V.length], [0, 0]), c = this.map(view, ...mid, off).p;
          this.quad(name, q, [q[0][0] - c[0] * m, q[0][1] - c[1], q[0][2] - c[2]]);
        }
      }
    }
  }
  // 細い帯。閉じた線にもできる。
  strip(k, view, line, w, off = 0.006, opt = {}) {
    // 長い区間は曲面に沿うよう先に分け、帯1本あたりの面を少なくする。
    const step = opt.fine ?? (this.hi ? 0.05 : 0.3), pts = [];
    line.forEach((a, i) => { pts.push(a); const b = line[i + 1]; if (!b) return; const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step); for (let j = 1; j < n; j++) pts.push([mix(a[0], b[0], j / n), mix(a[1], b[1], j / n)]); });
    opt = { ...opt, fine: 9 };
    const p = opt.closed ? [...pts, pts[0]] : pts, d = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], A = opt.closed && i === 0 ? pts.at(-1) : a, B = opt.closed && i === p.length - 1 ? pts[1] : b;
      const x = B[0] - A[0], y = B[1] - A[1], l = Math.hypot(x, y) || 1; d.push([-y / l * w / 2, x / l * w / 2]);
    }
    for (let i = 1; i < p.length; i++) this.patch(k, view, [[p[i - 1][0] - d[i - 1][0], p[i - 1][1] - d[i - 1][1]], [p[i][0] - d[i][0], p[i][1] - d[i][1]], [p[i][0] + d[i][0], p[i][1] + d[i][1]], [p[i - 1][0] + d[i - 1][0], p[i - 1][1] + d[i - 1][1]]], off, opt);
  }
  // ドアなどの隙間
  gap(view, pts, w = 0.007, opt) { if (this.hi) this.strip('dark', view, pts, w, 0.0028, { fine: 0.03, ...opt }); }
  // 輪の内側・外側をつなぐ（樹脂のフェンダー縁）
  ring(k, a, outer, off, thick) {
    const n = this.hi ? 24 : 8, y0 = a.y - (a.drop ?? 0.02);
    for (let i = 0; i < n; i++) {
      const q = [i, i + 1].map(j => { const t = Math.PI * j / n; return [t, Math.cos(t), Math.sin(t)]; });
      const o = t => outer(t);
      const p = [[a.z + q[0][1] * a.r, a.y + q[0][2] * a.r * (a.flat ?? 1)], [a.z + q[1][1] * a.r, a.y + q[1][2] * a.r * (a.flat ?? 1)],
        [a.z + q[1][1] * (a.r + o(q[1][0])), a.y + q[1][2] * (a.r + o(q[1][0]))], [a.z + q[0][1] * (a.r + o(q[0][0])), a.y + q[0][2] * (a.r + o(q[0][0]))]];
      this.patch(k, 's', p, off, { fine: 0.08 });
      const lipA = this.map('s', ...p[3], off), lipB = this.map('s', ...p[2], off), inA = this.map('s', ...p[3], 0), inB = this.map('s', ...p[2], 0);
      for (const m of [1, -1]) this.quad(k, [lipA, lipB, inB, inA].map(v => [v.p[0] * m, v.p[1], v.p[2]]), [0, q[0][2] + 0.01, q[0][1]]);
    }
    for (const t of [0, Math.PI]) {
      const c = Math.cos(t), z0 = a.z + c * a.r, z1 = a.z + c * (a.r + outer(t)), low = this.sill((z0 + z1) / 2);
      if (low < a.y) this.patch(k, 's', [[z0, low], [z1, low], [z1, a.y], [z0, a.y]], off, { thick });
    }
  }
  // ナンバー。uv を付けるため別に作る。
  plate(z, y, dir, tilt = 0) { if (!this.hi) z += dir * 0.022; (this.plates ??= []).push([z, y, dir, tilt]); }
  mirror(x, y, z, { w = 0.2, h = 0.13, l = 0.12, cap = 'paint', arm = 0.1 } = {}) {
    const out = {};
    for (const m of [1, -1]) {
      const s = this.hi ? 16 : 6, g = new T.SphereGeometry(1, s, Math.ceil(s * 0.7)), p = g.attributes.position, f = v => Math.sign(v) * Math.abs(v) ** 0.62;
      for (let i = 0; i < p.count; i++) { const zz = p.getZ(i); p.setXYZ(i, f(p.getX(i)) * w / 2 * (zz > 0 ? 1 - zz * 0.12 : 1), f(p.getY(i)) * h / 2, zz > 0 ? f(zz) * l : Math.max(-0.02, zz * 0.05)); }
      g.computeVertexNormals(); g.translate(m * (x + arm + w / 2), y, z);
      const stem = new T.BoxGeometry(arm + 0.08, 0.035, 0.06).translate(m * (x + arm / 2), y - h * 0.38, z + 0.03);
      const pane = new T.PlaneGeometry(w * 0.86, h * 0.78).rotateY(Math.PI).translate(m * (x + arm + w / 2), y, z - 0.022);
      out[m > 0 ? 'mirrorL' : 'mirrorR'] = [[cap, g], ['trim', stem], ['mirror', pane]];
    }
    this.mirrors = out;
  }
  // 結果を { geos, detach, glassParts } にまとめる
  result() {
    const geos = {}, detach = {}, glassParts = {};
    const groups = {};
    for (const [k, b] of Object.entries(this.b)) {
      const [a, c] = k.split(':');
      if (a === 'bumperF' || a === 'bumperR') (groups[a] ??= []).push([c, b.geometry()]);
      else if (a === 'glass') glassParts[c] = b.geometry();
      else geos[a] = b.geometry();
    }
    const join = (list, tagged) => {
      const g = new T.BufferGeometry(), P = [], N = [], I = [], mats = [];
      for (const [m, q] of list) {
        const base = P.length / 3, start = I.length, idx = q.index ? q.index.array : Array.from({ length: q.attributes.position.count }, (_, i) => i);
        for (const v of q.attributes.position.array) P.push(v); for (const v of q.attributes.normal.array) N.push(v); for (const i of idx) I.push(i + base);
        if (tagged) { g.addGroup(start, idx.length, mats.length); mats.push(m); }
      }
      g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(N, 3)); g.setIndex(I);
      if (tagged) g.userData.mats = mats;
      return g;
    };
    if (this.hi) for (const [k, list] of Object.entries({ ...groups, ...this.mirrors })) detach[k] = join(list, true);
    else for (const list of Object.values(this.mirrors || {})) for (const [m, g] of list) { const k = m === 'mirror' ? 'trim' : m; geos[k] = geos[k] ? join([['', geos[k]], ['', g]]) : g; }
    geos.glass = join(Object.values(glassParts).filter(Boolean).map(g => ['', g]));
    if (this.plates) {
      const list = this.plates.map(([z, y, dir, tilt]) => {
        const g = new T.PlaneGeometry(0.33, 0.165, this.hi ? 6 : 1, this.hi ? 3 : 1); if (dir < 0) g.rotateY(Math.PI);
        return g.rotateX(tilt).translate(0, y, z);
      });
      const uv = list.flatMap(g => Array.from(g.attributes.uv.array));
      geos.plate = join(list.map(g => ['', g])); geos.plate.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    }
    for (const k of Object.keys(geos)) if (!geos[k]) delete geos[k];
    return { geos, detach, glassParts };
  }
}
