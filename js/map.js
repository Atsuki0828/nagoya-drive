// 名古屋の道路網データ: 読み込み・幾何問い合わせ・信号制御
export const M = {};

const RANK = [9, 8, 8, 7, 7, 6, 6, 5, 5, 4, 3, 3, 2, 1, 0, 6];
export async function loadMap(base = 'map/', onProgress = () => {}) {
  onProgress('道路データを読み込み中…');
  const net = await (await fetch(base + 'net.json')).json();
  onProgress('建物データを読み込み中…');
  const bj = await (await fetch(base + 'bld.json')).json();
  const bin = atob(bj.b64), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const bld = bytes.buffer;
  onProgress('街区データを読み込み中…');
  M.props = await (await fetch(base + 'props.json')).json();
  M.chunkData = await (await fetch(base + 'chunks.json')).json();
  try { M.l2 = await (await fetch(base + 'l2index.json')).json(); } catch (e) { M.l2 = null; }
  M.half = net.half; M.names = net.names; M.classes = net.classes;
  M.nodes = net.nodes.map(([x, z, h, r], i) => ({ id: i, x, z, h, r, inL: [], outL: [], cl: -1, deg: 0 }));
  M.edges = net.edges.map((a, i) => {
    const [na, nb, c, lf, lb, w, med, sp, name, flags, P, H, sf, sb, stf, stb, ow, spF, spB] = a;
    const n = H.length, px = new Float32Array(n), pz = new Float32Array(n), ph = new Float32Array(n), cum = new Float32Array(n);
    for (let k = 0; k < n; k++) { px[k] = P[k * 2] / 10; pz[k] = P[k * 2 + 1] / 10; ph[k] = H[k] / 10; if (k) cum[k] = cum[k - 1] + Math.hypot(px[k] - px[k - 1], pz[k] - pz[k - 1]); }
    const cls = net.classes[c];
    const sh = RANK[c] >= 5 ? 0.75 : 0.45;
    const lanes = lf + lb;
    const lw = Math.max(1.8, (w - med - 2 * sh) / Math.max(1, lanes));
    return { id: i, a: na, b: nb, c, cls, rank: RANK[c], lf, lb, w, med, sp, name, ai: !!(flags & 1), elev: !!(flags & 2), px, pz, ph, cum, L: cum[n - 1], sigF: sf || null, sigB: sb || null, stopF: !!stf, stopB: !!stb, ow: !!ow, lw, sh, stopPos: { 1: spF ?? -1, '-1': spB ?? -1 } };
  });
  for (const e of M.edges) { M.nodes[e.a].deg++; M.nodes[e.b].deg++; }
  // 有向リンク
  M.links = [];
  for (const e of M.edges) {
    for (const d of [1, -1]) {
      const n = d > 0 ? e.lf : e.lb;
      if (n <= 0) continue;
      const from = d > 0 ? e.a : e.b, to = d > 0 ? e.b : e.a;
      const L = e.L;
      let s0 = Math.min(M.nodes[from].r, L * 0.45), s1 = L - Math.min(M.nodes[to].r, L * 0.45);
      const sig = d > 0 ? e.sigF : e.sigB, stop = d > 0 ? e.stopF : e.stopB;
      const lk = { id: M.links.length, e, d, from, to, n, L, s0, s1, sig, stop, rank: e.rank, sp: e.sp, ai: e.ai, busS: [], occ: [] };
      const sp2 = e.stopPos[d];
      lk.stopS = sp2 >= 0 ? Math.min(s1 - 0.5, Math.max(s0 + 1, sp2)) : Math.max(s0 + 1, s1 - (sig ? 3.5 : 1.2));
      M.links.push(lk);
      M.nodes[from].outL.push(lk); M.nodes[to].inL.push(lk);
    }
  }
  // 信号クラスタ
  M.clusters = net.clusters.map((c, i) => {
    const big = c.r[0] >= 7 && c.r[1] >= 7;
    let tm;
    if (c.ped) tm = { g: [40, 0], Y: 3, A: 0, AR: 2, ped: 16 };
    else {
      const g0 = c.r[0] > c.r[1] ? 32 : c.r[0] < c.r[1] ? 20 : 26, g1 = c.r[1] > c.r[0] ? 32 : c.r[1] < c.r[0] ? 20 : 26;
      tm = { g: [g0, g1], Y: 3, A: big ? 5 : 0, AR: 2 };
    }
    const cycle = tm.ped ? tm.g[0] + tm.Y + tm.AR + tm.ped : tm.g[0] + tm.g[1] + 2 * (tm.Y + tm.A + tm.AR);
    for (const v of c.n) M.nodes[v].cl = i;
    return { id: i, x: c.x, z: c.z, ped: !!c.ped, tm, cycle, offset: ((c.x * 0.37 + c.z * 0.61) / 13 % cycle + cycle) % cycle, nodes: c.n, apps: [] };
  });
  for (const lk of M.links) if (lk.sig) { const [ci, ax] = lk.sig; lk.cl = M.clusters[ci]; lk.axis = ax; lk.cl.apps.push(lk); }
  // バス停
  for (const [ei, s, side] of net.busstops) {
    const e = M.edges[ei];
    for (const lk of M.links) if (lk.e === e && lk.d === side) lk.busS.push(lk.d > 0 ? s : e.L - s);
  }
  M.crossings = net.crossings; M.areas = net.areas; M.rails = net.rails;
  // 道路セグメントのグリッド
  M.G = 20; M.grid = new Map();
  const gk = (gx, gz) => gx * 100003 + gz;
  M.gk = gk;
  const addCell = (gx, gz, item) => { const k = gk(gx, gz); let a = M.grid.get(k); if (!a) M.grid.set(k, (a = [])); a.push(item); };
  for (const e of M.edges) {
    for (let k = 0; k < e.px.length - 1; k++) {
      const pad = e.w / 2 + 1;
      const x0 = Math.min(e.px[k], e.px[k + 1]) - pad, x1 = Math.max(e.px[k], e.px[k + 1]) + pad;
      const z0 = Math.min(e.pz[k], e.pz[k + 1]) - pad, z1 = Math.max(e.pz[k], e.pz[k + 1]) + pad;
      for (let gx = Math.floor(x0 / M.G); gx <= Math.floor(x1 / M.G); gx++) for (let gz = Math.floor(z0 / M.G); gz <= Math.floor(z1 / M.G); gz++) addCell(gx, gz, [e, k]);
    }
  }
  for (const n of M.nodes) if (n.r > 0) {
    for (let gx = Math.floor((n.x - n.r) / M.G); gx <= Math.floor((n.x + n.r) / M.G); gx++) for (let gz = Math.floor((n.z - n.r) / M.G); gz <= Math.floor((n.z + n.r) / M.G); gz++) addCell(gx, gz, [n, -1]);
  }
  // 建物（250mチャンク別）
  onProgress('建物を解析中…');
  const dv = new DataView(bld); let o = 0;
  const nb = dv.getUint32(o, true); o += 4;
  M.CH = M.chunkData.ch; M.NCH = M.chunkData.n;
  M.blds = []; M.bldCh = new Map(); M.bldTall = [];
  for (let i = 0; i < nb; i++) {
    const n = dv.getUint16(o, true), h = dv.getUint16(o + 2, true) / 10, u = dv.getUint8(o + 4), st = dv.getUint8(o + 5); o += 6;
    const p = new Float32Array(n * 2);
    let cx = 0, cz = 0;
    for (let k = 0; k < n; k++) { p[k * 2] = dv.getInt16(o, true) / 4; p[k * 2 + 1] = dv.getInt16(o + 2, true) / 4; cx += p[k * 2]; cz += p[k * 2 + 1]; o += 4; }
    cx /= n; cz /= n;
    const b = { p, h, u, st, mh: 0, cx, cz, key: Math.floor((cx + M.half) / M.CH) + ',' + Math.floor((cz + M.half) / M.CH) };
    M.blds.push(b);
    let a = M.bldCh.get(b.key); if (!a) M.bldCh.set(b.key, (a = [])); a.push(b);
    if (h >= 16) M.bldTall.push(b);
  }
  // LOD2 で置き換える建物・ランドマークで隠す建物
  if (M.l2) {
    for (const k in M.l2.cov) for (const i of M.l2.cov[k]) if (M.blds[i]) M.blds[i].l2 = k;
    for (const i of M.l2.lm) if (M.blds[i]) M.blds[i].hide = true;
  }
  // 当たり判定用の壁（水辺・外周は常時、建物は読み込み済みチャンクのみ）
  M.cmask = new Map();
  M.WG = 25; M.walls = new Map();
  const addWall = (x0, z0, x1, z1, kind, top, tag = null) => {
    const item = [x0, z0, x1, z1, kind, top, tag];
    const cells = [];
    for (let gx = Math.floor(Math.min(x0, x1) / M.WG); gx <= Math.floor(Math.max(x0, x1) / M.WG); gx++)
      for (let gz = Math.floor(Math.min(z0, z1) / M.WG); gz <= Math.floor(Math.max(z0, z1) / M.WG); gz++) {
        const k = gk(gx, gz); let a = M.walls.get(k); if (!a) M.walls.set(k, (a = [])); a.push(item); cells.push(k);
      }
    return cells;
  };
  // 円柱は地上の自車用。幹と街灯は描画区画に合わせて登録・解除する。
  M.posts = new Map();
  M.addPosts = (trees, lights) => indexPosts(M.posts, trees, lights);
  M.removePosts = entries => {
    for (const [k,post] of entries) {
      const set=M.posts.get(k);
      set.delete(post); if (!set.size) M.posts.delete(k);
    }
  };
  indexPosts(M.posts, [], [], M.props.signals, M.props.signs);
  M.wallCells = new Map();
  M.addChunkWalls = (key) => {
    if (M.wallCells.has(key)) return;
    const cells = new Set();
    for (const b of M.bldCh.get(key) || []) { const p = b.p, n = p.length / 2; for (let k = 0; k < n; k++) { const j = (k + 1) % n; for (const c of addWall(p[k * 2], p[k * 2 + 1], p[j * 2], p[j * 2 + 1], 0, b.h, key)) cells.add(c); } }
    M.wallCells.set(key, cells);
  };
  M.removeChunkWalls = (key) => {
    const cells = M.wallCells.get(key); if (!cells) return;
    for (const c of cells) { const a = M.walls.get(c); if (a) M.walls.set(c, a.filter((w) => w[6] !== key)); }
    M.wallCells.delete(key);
  };
  for (const a of M.areas) if (a[0] === 2) { const p = a[1], n = p.length / 2; for (let k = 0; k < n; k++) { const j = (k + 1) % n; addWall(p[k * 2], p[k * 2 + 1], p[j * 2], p[j * 2 + 1], 1, 0); } }
  // 外周の壁
  const H = M.half + 9;
  addWall(-H, -H, H, -H, 2, 3); addWall(H, -H, H, H, 2, 3); addWall(H, H, -H, H, 2, 3); addWall(-H, H, -H, -H, 2, 3);
  M.aiLinks = M.links.filter((l) => l.ai && l.L > 25 && l.s1 - l.s0 > 15);
  return M;
}

// ---------- リンク上の位置 ----------
function segIndex(e, es) {
  const c = e.cum; let lo = 0, hi = c.length - 1;
  if (es <= 0) return 0; if (es >= c[hi]) return hi - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= es) lo = m; else hi = m; }
  return lo;
}
const _p = { x: 0, y: 0, z: 0, tx: 0, tz: 1 };
export function linkPos(lk, s, lat, out = _p) {
  const e = lk.e, es = lk.d > 0 ? s : e.L - s;
  const k = segIndex(e, es), L = e.cum[k + 1] - e.cum[k] || 1e-6, t = Math.min(1, Math.max(0, (es - e.cum[k]) / L));
  const dx = (e.px[k + 1] - e.px[k]) / L * lk.d, dz = (e.pz[k + 1] - e.pz[k]) / L * lk.d;
  out.x = e.px[k] + (e.px[k + 1] - e.px[k]) * t + dz * lat;
  out.z = e.pz[k] + (e.pz[k + 1] - e.pz[k]) * t - dx * lat;
  out.y = e.ph[k] + (e.ph[k + 1] - e.ph[k]) * t;
  out.tx = dx; out.tz = dz;
  return out;
}
export function laneOff(lk, k) {
  const e = lk.e;
  if (e.lb > 0 && e.lf > 0) return e.med / 2 + (k + 0.5) * e.lw;
  return (k - (lk.n - 1) / 2) * e.lw;
}
// 次のリンク候補とターン種別
export function turnOf(a, b) {
  const p = linkPos(a, a.s1, 0, {}), q = linkPos(b, b.s0 + 0.5, 0, {});
  const cr = p.tx * q.tz - p.tz * q.tx, dt = p.tx * q.tx + p.tz * q.tz;
  const ang = Math.atan2(cr, dt);
  if (Math.abs(ang) < 0.5) return 'S';
  if (Math.abs(ang) > 2.6) return 'U';
  return ang > 0 ? 'R' : 'L';
}
export function nextLinks(lk) {
  if (lk._next) return lk._next;
  const outs = M.nodes[lk.to].outL.filter((o) => o.ai && o.e !== lk.e);
  lk._next = outs.map((o) => ({ lk: o, turn: turnOf(lk, o) })).filter((x) => x.turn !== 'U');
  if (!lk._next.length) lk._next = M.nodes[lk.to].outL.filter((o) => o.ai).map((o) => ({ lk: o, turn: o.e === lk.e ? 'U' : turnOf(lk, o) }));
  return lk._next;
}

// 交差点内の遷移パス（3次ベジェ）
const pathCache = new Map();
export function getPath(a, ka, b, kb) {
  const key = a.id * 64 + ka * 8 + kb + b.id * 4096;
  let p = pathCache.get(key); if (p) return p;
  const P0 = linkPos(a, a.s1, laneOff(a, ka), {}), P3 = linkPos(b, b.s0, laneOff(b, kb), {});
  const dx = P3.x - P0.x, dz = P3.z - P0.z, D = Math.hypot(dx, dz);
  const turn = turnOf(a, b);
  const c1 = turn === 'S' ? D / 3 : Math.max(1, Math.abs(dx * P0.tx + dz * P0.tz)) * 0.55;
  const c2 = turn === 'S' ? D / 3 : Math.max(1, Math.abs(dx * P3.tx + dz * P3.tz)) * 0.55;
  const P1 = { x: P0.x + P0.tx * c1, z: P0.z + P0.tz * c1 }, P2 = { x: P3.x - P3.tx * c2, z: P3.z - P3.tz * c2 };
  const ev = (t) => { const u = 1 - t; return { x: u * u * u * P0.x + 3 * u * u * t * P1.x + 3 * u * t * t * P2.x + t * t * t * P3.x, z: u * u * u * P0.z + 3 * u * u * t * P1.z + 3 * u * t * t * P2.z + t * t * t * P3.z, y: P0.y + (P3.y - P0.y) * t }; };
  const n = 16, lut = [0]; let prev = P0, len = 0;
  for (let i = 1; i <= n; i++) { const q = ev(i / n); len += Math.hypot(q.x - prev.x, q.z - prev.z); lut.push(len); prev = q; }
  p = { a, b, ka, kb, turn, node: a.to, len: Math.max(len, 0.3), lut, n, ev, P0, P3 };
  p.waitD = turn === 'R' ? p.len * 0.45 : 0;
  pathCache.set(key, p);
  return p;
}
export function pathAt(p, d, out = {}) {
  const L = p.lut; let lo = 0, hi = p.n;
  d = Math.max(0, Math.min(p.len - 1e-4, d));
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (L[m] < d) lo = m; else hi = m; }
  const t = (lo + (d - L[lo]) / (L[hi] - L[lo] || 1)) / p.n;
  const a = p.ev(t), b = p.ev(Math.min(1, t + 0.02)), c = p.ev(Math.max(0, t - 0.02));
  out.x = a.x; out.z = a.z; out.y = a.y; out.yaw = Math.atan2(b.x - c.x, b.z - c.z);
  return out;
}

// ---------- 信号 ----------
export function signalState(cl, axis, t) {
  const m = cl.tm; let p = (t + cl.offset) % cl.cycle;
  if (cl.ped) {
    if (p < m.g[0]) return 'G'; p -= m.g[0];
    if (p < m.Y) return 'Y'; return 'R';
  }
  const ph = (g) => { if (p < g) return 'G'; p -= g; if (p < m.Y) return 'Y'; p -= m.Y; if (p < m.A) return 'RA'; return 'R'; };
  const half = m.g[0] + m.Y + m.A + m.AR;
  if (p < half) { const s = ph(m.g[0]); return axis === 0 ? s : 'R'; }
  p -= half; const s = ph(m.g[1]); return axis === 1 ? s : 'R';
}

// ---------- 路面の問い合わせ ----------
// (x,z) で yRef に最も近い路面を返す
const _s = { y: 0, onRoad: false, e: null, s: 0, lat: 0, tx: 0, tz: 0, elev: false };
export function surfaceAt(x, z, yRef, out = _s) {
  const cell = M.grid.get(M.gk(Math.floor(x / M.G), Math.floor(z / M.G)));
  out.onRoad = false; out.e = null; out.y = 0; out.elev = false;
  if (!cell) { if (!onCarriage(x, z)) out.y = 0.15; return out; }
  let best = 1e9;
  for (const [o, k] of cell) {
    let y, lat = 0, s = 0, tx = 0, tz = 0, ok = false;
    if (k < 0) {
      const d = Math.hypot(x - o.x, z - o.z);
      if (d <= o.r) { y = o.h; ok = true; }
    } else {
      const e = o, ax = e.px[k], az = e.pz[k], bx = e.px[k + 1], bz = e.pz[k + 1];
      const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1e-9;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
      const qx = ax + dx * t, qz = az + dz * t, L = Math.sqrt(L2);
      const d = Math.hypot(x - qx, z - qz);
      if (d <= e.w / 2 + 0.2) {
        y = e.ph[k] + (e.ph[k + 1] - e.ph[k]) * t; ok = true;
        tx = dx / L; tz = dz / L; s = e.cum[k] + L * t;
        lat = (x - qx) * tz - (z - qz) * tx; // 左が正
      }
    }
    if (!ok) continue;
    const dy = Math.abs(y - yRef);
    if (dy > 3.2) continue;
    if (dy < best) { best = dy; out.y = y; out.onRoad = true; out.e = k < 0 ? null : o; out.s = s; out.lat = lat; out.tx = tx; out.tz = tz; out.elev = y > 2.5; }
  }
  if (Math.abs(out.y) < 0.4 && !onCarriage(x, z)) out.y = 0.15;
  return out;
}
// 地上の車道か（チャンク未読み込みなら true）
export function onCarriage(x, z) {
  const k = Math.floor((x + M.half) / M.CH) + ',' + Math.floor((z + M.half) / M.CH), m = M.cmask && M.cmask.get(k);
  if (!m) return true;
  const ix = Math.floor((x - m.x0) / 0.5), iz = Math.floor((z - m.z0) / 0.5);
  if (ix < 0 || iz < 0 || ix >= m.N || iz >= m.N) return true;
  return m.a[iz * m.N + ix] === 1;
}
// 最寄りの高架セグメント（ガードレール判定用）
export function nearestElevated(x, z, yRef) {
  const cell = M.grid.get(M.gk(Math.floor(x / M.G), Math.floor(z / M.G)));
  let best = null, bd = 1e9;
  if (!cell) return null;
  for (const [e, k] of cell) {
    if (k < 0 || !e.elev) continue;
    const ax = e.px[k], az = e.pz[k], dx = e.px[k + 1] - ax, dz = e.pz[k + 1] - az, L2 = dx * dx + dz * dz || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
    const y = e.ph[k] + (e.ph[k + 1] - e.ph[k]) * t;
    if (Math.abs(y - yRef) > 3.5) continue;
    const qx = ax + dx * t, qz = az + dz * t, d = Math.hypot(x - qx, z - qz) - e.w / 2;
    if (d < bd) { bd = d; best = { e, qx, qz, d, y, nx: (x - qx) / (Math.hypot(x - qx, z - qz) || 1), nz: (z - qz) / (Math.hypot(x - qx, z - qz) || 1) }; }
  }
  return best;
}
export function wallsNear(x, z) { return M.walls.get(M.gk(Math.floor(x / M.WG), Math.floor(z / M.WG))) || []; }


export function indexPosts(grid, trees=[], lights=[], signals=[], signs=[]) {
  const entries=[];
  function add(x,z,r) {
    const post={x,z,r};
    for(let i=Math.floor((x-r)/M.WG);i<=Math.floor((x+r)/M.WG);i++)
      for(let j=Math.floor((z-r)/M.WG);j<=Math.floor((z+r)/M.WG);j++) {
        const key=M.gk(i,j);
        if(!grid.has(key)) grid.set(key,new Set());
        grid.get(key).add(post);
        entries.push([key,post]);
      }
  }
  for(const [x,z] of trees) add(x,z,0.18);
  for(const [x,z] of lights) add(x,z,0.09);
  for(const [,,,,x,z] of signals) add(x,z,0.13);
  for(const [,,x,z] of signs) add(x,z,0.04);
  return entries;
}
