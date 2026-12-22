// 路線バス運転モード: 系統（経路と停留所）・待っているお客さん・乗降・得点
import * as THREE from 'three';
import { M, linkPos, laneOff, nextLinks, turnOf } from './map.js';
import { busStopTexture, mulberry32 } from './util.js';

const LAT0 = 35.171, LON0 = 136.933;
const ll = (lat, lon) => [(lon - LON0) * Math.cos(LAT0 * Math.PI / 180) * 111320, -(lat - LAT0) * 110574];
// 地名（地下鉄駅など）: 停留所名に使う
const PLACES = [
  ['名古屋駅', 35.1709, 136.8815], ['国際センター', 35.1735, 136.8888], ['丸の内', 35.1764, 136.8981], ['浅間町', 35.1814, 136.8901], ['伏見', 35.1691, 136.8977],
  ['栄', 35.1696, 136.9083], ['久屋大通', 35.1736, 136.9085], ['市役所', 35.1808, 136.9060], ['名城公園', 35.1883, 136.9055], ['黒川', 35.1975, 136.9101],
  ['志賀本通', 35.2050, 136.9136], ['平安通', 35.2015, 136.9256], ['大曽根', 35.1914, 136.9365], ['ナゴヤドーム前矢田', 35.1884, 136.9453], ['砂田橋', 35.1874, 136.9548],
  ['茶屋ヶ坂', 35.1823, 136.9621], ['自由ヶ丘', 35.1759, 136.9666], ['東大手', 35.1856, 136.9139], ['清水口', 35.1925, 136.9150], ['高岳', 35.1757, 136.9161],
  ['車道', 35.1740, 136.9282], ['新栄町', 35.1700, 136.9196], ['千種', 35.1703, 136.9318], ['今池', 35.1665, 136.9367], ['池下', 35.1661, 136.9459],
  ['覚王山', 35.1665, 136.9532], ['本山', 35.1630, 136.9625], ['東山公園', 35.1593, 136.9715], ['星ヶ丘', 35.1621, 136.9853], ['名古屋大学', 35.1544, 136.9661],
  ['八事日赤', 35.1449, 136.9625], ['八事', 35.1386, 136.9639], ['いりなか', 35.1428, 136.9549], ['川名', 35.1449, 136.9449], ['御器所', 35.1471, 136.9341],
  ['桜山', 35.1428, 136.9327], ['吹上', 35.1588, 136.9341], ['荒畑', 35.1499, 136.9238], ['鶴舞', 35.1561, 136.9174], ['上前津', 35.1590, 136.9055],
  ['矢場町', 35.1622, 136.9074], ['大須観音', 35.1605, 136.8983], ['東別院', 35.1500, 136.9031], ['金山', 35.1435, 136.9010], ['西高蔵', 35.1361, 136.9036],
  ['熱田神宮西', 35.1287, 136.9045], ['新栄', 35.1665, 136.9230], ['葵', 35.1720, 136.9235], ['徳川園', 35.1856, 136.9330], ['名古屋城', 35.1840, 136.8990],
].map(([n, a, b]) => { const [x, z] = ll(a, b); return { n, x, z }; });
const P = (n) => PLACES.find((p) => p.n === n);

export const ROUTES = [
  { id: '幹名駅1', title: '名古屋駅 → 市役所 → 大曽根 → ナゴヤドーム前矢田', color: '#e2403a', via: ['名古屋駅', '国際センター', '丸の内', '市役所', '東大手', '清水口', '大曽根', 'ナゴヤドーム前矢田'] },
  { id: '栄758', title: '栄 → 千種 → 今池 → 本山 → 星ヶ丘', color: '#2f8a3c', via: ['栄', '新栄町', '千種', '今池', '池下', '覚王山', '本山', '東山公園', '星ヶ丘'] },
  { id: '名駅13', title: '名古屋駅 → 伏見 → 栄 → 上前津 → 金山', color: '#e08a1e', via: ['名古屋駅', '伏見', '栄', '矢場町', '上前津', '東別院', '金山'] },
  { id: '金山14', title: '金山 → 鶴舞 → 吹上 → 今池', color: '#2d6fd2', via: ['金山', '東別院', '鶴舞', '吹上', '今池'] },
  { id: '八事11', title: '本山 → 名古屋大学 → 八事 → 御器所 → 鶴舞', color: '#8a49c8', via: ['本山', '名古屋大学', '八事', 'いりなか', '川名', '御器所', '荒畑', '鶴舞'] },
  { id: '栄21', title: '栄 → 市役所 → 名城公園 → 黒川 → 志賀本通', color: '#c8327a', via: ['栄', '久屋大通', '市役所', '名城公園', '黒川', '志賀本通'] },
];

// ---------- 経路探索（リンク単位のダイクストラ） ----------
class Heap { constructor() { this.a = []; } push(k, v) { const a = this.a; a.push([k, v]); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } } pop() { const a = this.a, t = a[0], l = a.pop(); if (a.length) { a[0] = l; let i = 0; for (;;) { const L = i * 2 + 1, R = L + 1; let m = i; if (L < a.length && a[L][0] < a[m][0]) m = L; if (R < a.length && a[R][0] < a[m][0]) m = R; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } } return t; } get size() { return this.a.length; } }
const busOK = (lk) => lk.ai && !lk.e.elev && lk.e.cls !== 'motorway' && lk.e.cls !== 'motorway_link' && lk.e.cls !== 'ring' && lk.e.cls !== 'service' && lk.rank >= 3;
const costOf = (lk) => lk.L * (lk.rank >= 6 ? 1 : lk.rank >= 5 ? 1.2 : lk.rank >= 4 ? 1.7 : 3);
function linksNear(x, z, r) {
  const out = new Set(), g = M.G;
  for (let gx = Math.floor((x - r) / g); gx <= Math.floor((x + r) / g); gx++) for (let gz = Math.floor((z - r) / g); gz <= Math.floor((z + r) / g); gz++)
    for (const [e, k] of M.grid.get(M.gk(gx, gz)) || []) { if (k < 0) continue; for (const lk of e._links || (e._links = M.links.filter((l) => l.e === e))) if (busOK(lk)) out.add(lk); }
  return [...out];
}
function route(srcs, dstSet) {
  const dist = new Map(), prev = new Map(), h = new Heap();
  for (const s of srcs) { dist.set(s, 0); h.push(0, s); }
  while (h.size) {
    const [d, lk] = h.pop();
    if (d > dist.get(lk)) continue;
    if (dstSet.has(lk) && !srcs.includes(lk)) { const path = [lk]; let c = lk; while (prev.has(c)) { c = prev.get(c); path.push(c); } return path.reverse(); }
    for (const { lk: nx, turn } of nextLinks(lk)) {
      if (!busOK(nx)) continue;
      const nd = d + costOf(nx) + (turn === 'S' ? 0 : 30) + (turn === 'U' ? 500 : 0);
      if (nd < (dist.get(nx) ?? Infinity)) { dist.set(nx, nd); prev.set(nx, lk); h.push(nd, nx); }
    }
  }
  return null;
}
// 停留所名
function stopName(x, z, lk) {
  let best = null, bd = 1e9; for (const p of PLACES) { const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = p; } }
  if (bd < 420) return best.n;
  const node = M.nodes[lk.to], own = M.names[lk.e.name];
  const cross = [...node.inL, ...node.outL].map((l) => M.names[l.e.name]).find((n) => n && n !== own);
  if (cross) return cross.replace(/通$/, '通') + (own ? '' : '');
  const dir = Math.abs(x - best.x) > Math.abs(z - best.z) ? (x > best.x ? '東' : '西') : (z > best.z ? '南' : '北');
  return best.n + dir;
}

export function buildRoute(R) {
  const pts = R.via.map(P);
  const cands = pts.map((p) => linksNear(p.x, p.z, 90));
  const links = [], fails = [];
  let cur = cands[0];
  for (let i = 1; i < pts.length; i++) {
    // 次の経由地の方向へ向かうリンクを優先（行き過ぎて引き返す遠回りを防ぐ）
    const nx = pts[i + 1] || pts[i], pv = pts[i + 1] ? pts[i] : pts[i - 1];
    const dx = nx.x - pv.x, dz = nx.z - pv.z, dl = Math.hypot(dx, dz) || 1;
    const dir = cands[i].filter((lk) => { const q = linkPos(lk, (lk.s0 + lk.s1) / 2, 0, {}); return (q.tx * dx + q.tz * dz) / dl > 0.35; });
    let seg = dir.length ? route(cur, new Set(dir)) : null;
    if (!seg) seg = route(cur, new Set(cands[i]));
    if (!seg) seg = route(cur, new Set(linksNear(pts[i].x, pts[i].z, 220)));
    if (!seg) { fails.push(R.via[i]); continue; }
    if (links.length) seg.shift(); // 直前の終端と重複
    links.push(...seg);
    cur = [links[links.length - 1]];
  }
  if (!links.length) return null;
  // ポリライン（5m 間隔）と曲がり角
  const poly = [], turns = []; let D = 0;
  links.forEach((lk, i) => {
    const s0 = i === 0 ? lk.s0 : lk.s0, s1 = lk.s1;
    lk._rd = D - s0;
    for (let s = s0; s <= s1; s += 5) { const p = linkPos(lk, s, laneOff(lk, lk.n - 1), {}); poly.push({ x: p.x, z: p.z, d: D + (s - s0), lk, s }); }
    D += s1 - s0 + 14; // 交差点内の概算
    if (i < links.length - 1) { const t = turnOf(lk, links[i + 1]); if (t !== 'S') turns.push({ d: D - 14, t }); }
  });
  // 停留所（OSM のバス停を経路上で拾う）
  const cand = [];
  for (const lk of links) for (const s of lk.busS) if (s > lk.s0 + 8 && s < lk.s1 - 8) cand.push({ lk, s, d: lk._rd + s });
  cand.sort((a, b) => a.d - b.d);
  const stops = [];
  const add = (c) => { const pp = linkPos(c.lk, c.s, laneOff(c.lk, c.lk.n - 1), {}), pole = linkPos(c.lk, c.s + 4, c.lk.e.w / 2 + 1.1, {}); stops.push({ ...c, x: pp.x, z: pp.z, tx: pp.tx, tz: pp.tz, px: pole.x, pz: pole.z, name: '' }); };
  // 経由地の近くは必ず停める
  const forced = pts.map((p) => {
    let b = null, bd = 1e9; for (const c of cand) { const q = linkPos(c.lk, c.s, 0, {}); const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; b = c; } }
    if (bd < 320) return b;
    // 近くに OSM のバス停が無ければ、経路上の最寄り地点に停留所を置く
    let bp = null; bd = 1e9; for (const q of poly) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd && q.s > q.lk.s0 + 10 && q.s < q.lk.s1 - 10) { bd = d; bp = q; } }
    if (!bp || bd > 400) return null;
    const c = { lk: bp.lk, s: bp.s, d: bp.lk._rd + bp.s }; cand.push(c); return c;
  });
  cand.sort((a, b) => a.d - b.d);
  let last = -1e9;
  for (const c of cand) {
    const isF = forced.includes(c);
    if (isF || (c.d - last > 380 && c.d > 120)) { if (stops.length && c.d - last < 120) { if (isF) stops.pop(); else continue; } add(c); last = c.d; }
  }
  // 名前（重複は 東西南北 を付ける）
  const used = new Map();
  for (const st of stops) {
    let n = stopName(st.x, st.z, st.lk);
    const pl = P(n);
    if (used.has(n)) { const b = pl || used.get(n); const dir = Math.abs(st.x - b.x) > Math.abs(st.z - b.z) ? (st.x > b.x ? '東' : '西') : (st.z > b.z ? '南' : '北'); n = n + dir; }
    if (!used.has(n)) used.set(n, { x: st.x, z: st.z });
    st.name = n;
  }
  return { R, links, poly, turns, stops, len: D, fails };
}

// ---------- 全バス停の標識（常時表示） ----------
export function buildBusStopSigns(scene) {
  const poleG = new THREE.CylinderGeometry(0.05, 0.05, 2.6, 6); poleG.translate(0, 1.3 + 0.15, 0);
  const signG = new THREE.CircleGeometry(0.3, 20); signG.translate(0, 2.55, 0.06);
  const baseG = new THREE.CylinderGeometry(0.22, 0.25, 0.2, 10); baseG.translate(0, 0.25, 0);
  const sm = new THREE.MeshStandardMaterial({ map: busStopTexture(), roughness: 0.5, side: THREE.DoubleSide });
  const pm = new THREE.MeshStandardMaterial({ color: 0xc9ccd0, roughness: 0.4, metalness: 0.6 }), bm = new THREE.MeshStandardMaterial({ color: 0x5a5d60, roughness: 0.8 });
  const list = [];
  for (const lk of M.links) for (const s of lk.busS) { const p = linkPos(lk, Math.min(lk.L, s + 4), lk.e.w / 2 + 1.1, {}); list.push([p.x, p.z, Math.atan2(-p.tx, -p.tz)]); }
  const mk = (g, m) => { const im = new THREE.InstancedMesh(g, m, list.length); const o = new THREE.Object3D(); list.forEach(([x, z, r], i) => { o.position.set(x, 0, z); o.rotation.set(0, r + Math.PI / 2, 0); o.updateMatrix(); im.setMatrixAt(i, o.matrix); }); im.castShadow = true; scene.add(im); };
  mk(poleG, pm); mk(signG, sm); mk(baseG, bm);
}

// ---------- モード本体 ----------
const BODY = new THREE.CapsuleGeometry(0.21, 0.78, 3, 8); BODY.translate(0, 0.62, 0);
const HEAD = new THREE.SphereGeometry(0.12, 10, 8); HEAD.translate(0, 1.42, 0);
const LEGS = new THREE.CylinderGeometry(0.16, 0.12, 0.5, 6); LEGS.translate(0, 0.25, 0);
export class BusMode {
  constructor(scene) {
    this.scene = scene; this.active = false; this.max = 320;
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
    this.body = new THREE.InstancedMesh(BODY, mat, this.max); this.head = new THREE.InstancedMesh(HEAD, new THREE.MeshStandardMaterial({ color: 0xe0b896, roughness: 0.7 }), this.max); this.legs = new THREE.InstancedMesh(LEGS, new THREE.MeshStandardMaterial({ color: 0x2d3036, roughness: 0.9 }), this.max);
    for (const m of [this.body, this.head, this.legs]) { m.count = 0; m.castShadow = true; m.frustumCulled = false; scene.add(m); }
    // 次の停留所の目印
    const bg = new THREE.CylinderGeometry(1.6, 1.6, 30, 24, 1, true); bg.translate(0, 15, 0);
    this.beacon = new THREE.Mesh(bg, new THREE.MeshBasicMaterial({ color: 0x2fe0b8, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }));
    this.beacon.visible = false; scene.add(this.beacon);
    this.o = new THREE.Object3D(); this.col = new THREE.Color();
  }
  start(idx) {
    const R = ROUTES[idx];
    const r = buildRoute(R); if (!r || r.stops.length < 2) return null;
    this.r = r; this.idx = idx; this.active = true;
    this.score = 0; this.onboard = []; this.next = 0; this.door = false; this.served = 0; this.carried = 0; this.left = 0; this.penal = 0;
    this.prog = 0; this.cool = {}; this.queue = []; this.walkers = []; this.done = false; this.dwell = 0;
    const rnd = mulberry32(idx * 977 + 13);
    r.stops.forEach((st, i) => {
      st.wait = []; st.done = false;
      const big = PLACES.some((p) => p.n === st.name);
      const n = i === r.stops.length - 1 ? 0 : Math.floor(rnd() * 4) + (big ? 3 : 1);
      for (let k = 0; k < n; k++) st.wait.push(this.person(rnd, i, r.stops.length));
    });
    // 出発位置: 最初の停留所の 70m 手前
    const s0 = r.stops[0], back = r.poly.filter((p) => p.d < s0.d - 60).pop() || r.poly[0];
    const ahead = r.poly.find((p) => p.d > back.d + 4) || r.poly[1];
    return { x: back.x, z: back.z, yaw: Math.atan2(ahead.x - back.x, ahead.z - back.z) };
  }
  person(rnd, i, n) {
    const shirts = [0x2b3a55, 0x6b2b2b, 0xd9d5cc, 0x3f5f3a, 0x8a7a5a, 0x1e1e22, 0xb05a2a, 0x5a4a7a, 0xc0c4c8, 0x2a6f8f];
    return { dest: Math.min(n - 1, i + 1 + Math.floor(rnd() * Math.max(1, n - i - 1))), col: shirts[Math.floor(rnd() * shirts.length)], h: 0.9 + rnd() * 0.18, ox: rnd() * 2.6, oz: rnd() * 1.4 - 0.2, ph: rnd() * 6 };
  }
  stop() { this.active = false; this.beacon.visible = false; for (const m of [this.body, this.head, this.legs]) m.count = 0; }
  // 経路上の進み具合
  progress(x, z) {
    const P = this.r.poly; let best = this.prog, bd = 1e9, bi = 0;
    for (let i = 0; i < P.length; i++) { const p = P[i]; if (p.d < this.prog - 60 || p.d > this.prog + 260) continue; const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < bd) { bd = d; best = p.d; bi = i; } }
    return { d: best, off: Math.sqrt(bd), i: bi };
  }
  toggleDoor(player) {
    if (!this.active || this.done) return null;
    if (!this.door && Math.abs(player.speed) > 0.6) return '走行中はドアを開けられません';
    this.door = !this.door; return this.door ? 'ドアを開けました' : 'ドアを閉めました';
  }
  update(dt, t, player, ev) {
    if (!this.active) return;
    const r = this.r, pr = this.progress(player.x, player.z);
    if (pr.off < 40) this.prog = Math.max(this.prog, pr.d - 2);
    this.offRoute = pr.off > 45;
    const st = r.stops[this.next];
    const fx = Math.sin(player.yaw), fz = Math.cos(player.yaw);
    const doorX = player.x + fx * (player.sp.L / 2 - 1.6) + fz * (player.sp.W / 2 + 0.4), doorZ = player.z + fz * (player.sp.L / 2 - 1.6) - fx * (player.sp.W / 2 + 0.4);
    // 乗り心地
    const ax = Math.abs(player.rideAx || 0), lat = Math.abs((player.u || 0) * (player.r || 0));
    if (this.onboard.length && (ax > 3.4 || lat > 3.2) && t - (this.cool.jerk || -9) > 3) { this.cool.jerk = t; this.add(-20); ev.push({ t: ax > 3.4 ? '急ブレーキ・急発進！ お客様がよろけました（−20）' : '急ハンドル！ お客様がよろけました（−20）', k: 'warn', always: true }); }
    if (this.door && Math.abs(player.speed) > 1.2) { this.door = false; this.add(-100); ev.push({ t: 'ドアを開けたまま発車しました（−100）', k: 'bad', always: true }); }
    if (st) {
      const dStop = Math.hypot(st.x - player.x, st.z - player.z);
      const atStop = dStop < 14 && Math.abs(player.speed) < 0.4;
      if (atStop && this.door && !st.done) {
        this.dwell += dt;
        if (!st.arrived) { st.arrived = true; const prec = Math.hypot(st.x - (player.x + fx * (player.sp.L / 2 - 2)), st.z - (player.z + fz * (player.sp.L / 2 - 2))); const b = prec < 2.5 ? 50 : prec < 6 ? 20 : 0; if (b) { this.add(b); ev.push({ t: `停車位置ぴったり（+${b}）`, k: 'good', always: true }); } }
        if (this.dwell > 0.75) {
          this.dwell = 0;
          const off = this.onboard.findIndex((p) => p.dest <= this.next);
          if (off >= 0) { const p = this.onboard.splice(off, 1)[0]; this.carried++; this.add(60); this.walkers.push({ p, x: doorX, z: doorZ, tx: st.px + (Math.random() - 0.5) * 6, tz: st.pz + (Math.random() - 0.5) * 6, t: 0, out: true }); }
          else if (st.wait.length && this.onboard.length < 60) { const p = st.wait.shift(); this.add(100); this.walkers.push({ p, x: st.px + p.ox * fx * -1, z: st.pz + p.ox * fz * -1, tx: doorX, tz: doorZ, t: 0, out: false }); }
          else if (!this.walkers.some((w) => !w.out)) {
            st.done = true; this.served++;
            if (this.next === r.stops.length - 1) { this.finish(ev); return; }
            ev.push({ t: '乗降が終わりました。ドアを閉めて発車してください（O）', k: 'info', always: true });
          }
        }
      }
      // 停留所を過ぎた
      if (this.prog > st.d + 22 || (st.done && !this.door && dStop > 16)) {
        if (!st.done) {
          const lost = st.wait.length, drop = this.onboard.filter((p) => p.dest <= this.next).length;
          if (lost || drop) { this.add(-50 * (lost + drop)); this.left += lost; ev.push({ t: `「${st.name}」を通過してしまいました（乗り残し${lost}人・降り損ね${drop}人 −${50 * (lost + drop)}）`, k: 'bad', always: true }); }
          for (const p of this.onboard) if (p.dest <= this.next) p.dest = this.next + 1;
          st.wait.length = 0; st.done = true;
        }
        this.next++; st.arrived = false;
        const nx = r.stops[this.next];
        if (nx) ev.push({ t: `次は、${nx.name}、${nx.name}です。`, k: 'info', always: true, announce: true });
        else this.finish(ev);
      }
    }
    // 歩く人
    for (const w of this.walkers) { const dx = w.tx - w.x, dz = w.tz - w.z, d = Math.hypot(dx, dz); const v = Math.min(d, dt * 1.6); if (d > 0.05) { w.x += dx / d * v; w.z += dz / d * v; } w.t += dt; w.yaw = Math.atan2(dx, dz); if (d < 0.2) { if (!w.out) this.onboard.push(w.p); w.gone = true; } if (w.out && w.t > 6) w.gone = true; }
    this.walkers = this.walkers.filter((w) => !w.gone);
    this.draw(player, t);
  }
  add(v) { this.score = Math.max(0, this.score + v); if (v < 0) this.penal += -v; }
  finish(ev) {
    if (this.done) return; this.done = true; this.door = false;
    const bonus = this.served * 30;
    this.add(bonus);
    ev.push({ t: `終点「${this.r.stops[this.r.stops.length - 1].name}」に到着しました！`, k: 'good', always: true, finish: true });
  }
  draw(player, t) {
    const o = this.o; let n = 0;
    const put = (x, z, yaw, p, walk) => {
      if (n >= this.max) return;
      const bob = walk ? Math.abs(Math.sin(t * 8 + p.ph)) * 0.04 : Math.sin(t * 1.3 + p.ph) * 0.01;
      o.position.set(x, 0.15 + bob, z); o.rotation.set(0, yaw, 0); o.scale.set(1, p.h, 1); o.updateMatrix();
      this.body.setMatrixAt(n, o.matrix); this.body.setColorAt(n, this.col.set(p.col)); this.legs.setMatrixAt(n, o.matrix); this.head.setMatrixAt(n, o.matrix); n++;
    };
    const r = this.r;
    for (let i = this.next; i < r.stops.length; i++) {
      const st = r.stops[i];
      if (Math.abs(st.px - player.x) > 350 || Math.abs(st.pz - player.z) > 350) continue;
      const ax = st.tx, az = st.tz, nx = st.tz, nz = -st.tx; // 進行方向・左
      st.wait.forEach((p) => put(st.px - ax * p.ox + nx * (0.6 + p.oz), st.pz - az * p.ox + nz * (0.6 + p.oz), Math.atan2(-nx, -nz) + Math.sin(p.ph) * 0.6, p, false));
    }
    for (const w of this.walkers) put(w.x, w.z, w.yaw || 0, w.p, true);
    for (const m of [this.body, this.head, this.legs]) { m.count = n; m.instanceMatrix.needsUpdate = true; }
    if (this.body.instanceColor) this.body.instanceColor.needsUpdate = true;
    const st = r.stops[this.next];
    this.beacon.visible = !!st && !this.done;
    if (st) { this.beacon.position.set(st.x, 0, st.z); this.beacon.material.opacity = 0.1 + 0.08 * Math.sin(t * 3); }
  }
  // HUD 用
  info(player) {
    const r = this.r, st = r.stops[this.next];
    const dist = st ? Math.max(0, st.d - this.prog) : 0;
    const turn = r.turns.find((x) => x.d > this.prog + 5 && x.d < this.prog + 320);
    return { route: r.R, stop: st, after: r.stops[this.next + 1], dist, onboard: this.onboard.length, score: this.score, door: this.door, turn: turn ? { d: turn.d - this.prog, t: turn.t } : null, off: this.offRoute, idx: this.next, n: r.stops.length };
  }
}
