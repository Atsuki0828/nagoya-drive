// AI交通（実在の道路網上）: 車線追従・信号・優先関係・右折待ち・バス/タクシー・衝突で物理挙動へ移行
import * as THREE from 'three';
import { SPECS } from './carspecs.js';
import { buildCar, wheelGeo, mergeGeos, deform } from './carmodel.js';
import { M, linkPos, laneOff, nextLinks, getPath, pathAt, signalState, wallsNear, surfaceAt } from './map.js';
import { rand, R, pick, clamp } from './util.js';

const TYPES = ['sedan', 'kei', 'van', 'suv', 'taxi', 'truck', 'bus', 'sports', 'police'];
const CAP = { sedan: 90, kei: 90, van: 60, suv: 50, taxi: 80, truck: 40, bus: 18, sports: 14, police: 3 };
const MASS = { sedan: 1500, kei: 900, van: 1650, suv: 1750, taxi: 1400, truck: 3200, bus: 11000, sports: 1450, police: 1600 };
const PRIVATE = [[0xf1f1ec, 30], [0x121315, 17], [0xb9bdc1, 17], [0x5c6066, 8], [0x1d2c48, 5], [0x7d1a1c, 4], [0xc8b796, 3], [0x5a4535, 3], [0x2f4f3a, 2]];
const KEI = [[0xf1f1ec, 26], [0x121315, 10], [0xb9bdc1, 12], [0xa9d2c4, 8], [0xe7d7a8, 8], [0x9fb8d2, 8], [0xd88e8e, 6], [0x6b5a48, 5], [0xe6a23c, 3]];
const TAXI = [[0x1b2340, 40], [0x0f1012, 20], [0xe2bb2e, 12], [0x2a6a4c, 10], [0xd2722a, 6], [0xf0f0ea, 8], [0x8a1c22, 4]];
const SPORT = [[0xc81f1f, 3], [0x1d3f8a, 2], [0xf2f2f2, 2], [0x101010, 2], [0xe7b51d, 1]];
const wpick = (arr) => { let t = 0; for (const a of arr) t += a[1]; let r = rand() * t; for (const a of arr) { r -= a[1]; if (r <= 0) return a[0]; } return arr[0][0]; };

export class Traffic {
  constructor(scene, mats) {
    this.scene = scene; this.mats = mats;
    this.lamp = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.headMat = new THREE.MeshStandardMaterial({ color: 0xdfe6ee, metalness: 0.7, roughness: 0.1, emissive: 0xffffff, emissiveIntensity: 0 });
    this.paint = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0.4, roughness: 0.36, clearcoat: 1, clearcoatRoughness: 0.06 });
    this.light = new THREE.MeshStandardMaterial({ color: 0xdedfda, metalness: 0.5, roughness: 0.4 });
    this.inst = {}; this.geos = {};
    for (const t of TYPES) {
      const c = buildCar(t, false); this.geos[t] = c;
      const g = c.geos, wg = wheelGeo(c.sp.wr, c.sp.tw, false, c.sp.rim);
      const wheelT = [], wheelR = [];
      for (const w of c.wheels) { const a = wg.tire.clone(), b = wg.rim.clone(); if (w.side < 0) { a.rotateY(Math.PI); b.rotateY(Math.PI); } a.translate(w.x, w.y, w.z); b.translate(w.x, w.y, w.z); wheelT.push(a); wheelR.push(b); }
      const parts = {
        paint: [mergeGeos([g.paint, c.detach.bumperF, c.detach.bumperR, c.detach.mirrorL, c.detach.mirrorR]), this.paint, true],
        glass: [mergeGeos([g.glass, g.glassD]), mats.glassOpaque, false],
        dark: [mergeGeos([g.trim, g.grille, g.dark, ...wheelT]), mats.trim, false],
        light: [mergeGeos([g.plate, g.silver, g.reverse, ...wheelR]), this.light, false],
        head: [g.head, this.headMat, false],
        tail: [g.tail, this.lamp, true], ambL: [g.ambL, this.lamp, true], ambR: [g.ambR, this.lamp, true],
      };
      if (g.dest) parts.dest = [g.dest, mats.dest, false];
      if (g.deco) parts.deco = [g.deco, c.sp.deco === 'lightbar' ? this.lamp : c.sp.deco ? mats.deco[c.sp.deco] : mats.deco.box, c.sp.deco === 'lightbar'];
      const cap = CAP[t], M2 = {};
      for (const k in parts) {
        const [geo, mat, colored] = parts[k];
        if (!geo) continue;
        const im = new THREE.InstancedMesh(geo, mat, cap);
        im.count = 0; im.frustumCulled = false;
        im.castShadow = k === 'paint' || k === 'glass' || k === 'dark'; im.receiveShadow = k === 'paint';
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        if (colored) { im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); im.instanceColor.setUsage(THREE.DynamicDrawUsage); }
        scene.add(im); M2[k] = im;
      }
      this.inst[t] = { M: M2, cap };
    }
    this.vs = []; this.wrecks = []; this.count = {}; this.started = false;
    this.SIM = 500; this.center = { x: 0, z: 0 };
    // 辺の曲率による速度上限
    for (const e of M.edges) {
      const n = e.px.length; e.vc = new Float32Array(n).fill(40);
      for (let k = 1; k < n - 1; k++) {
        const ax = e.px[k] - e.px[k - 1], az = e.pz[k] - e.pz[k - 1], bx = e.px[k + 1] - e.px[k], bz = e.pz[k + 1] - e.pz[k];
        const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz), th = Math.acos(clamp((ax * bx + az * bz) / (la * lb || 1), -1, 1));
        if (th > 0.05) e.vc[k] = clamp(Math.sqrt(3.2 * Math.min(la, lb) / th * 1.6), 4, 40);
      }
    }
  }
  colorFor(t) { return t === 'taxi' ? wpick(TAXI) : t === 'kei' ? wpick(KEI) : t === 'sports' ? wpick(SPORT) : t === 'bus' ? 0xf3f3ef : t === 'police' ? 0xf4f4f2 : t === 'truck' ? (rand() < 0.75 ? 0xf2f2f0 : 0x2f5d8a) : wpick(PRIVATE); }
  pickType() {
    const r = rand();
    if (r < 0.04 && (this.count.bus || 0) < CAP.bus - 2) return 'bus';
    if (r < 0.1) return 'truck';
    if (r < 0.27) return 'taxi';
    if (r < 0.48) return 'kei';
    if (r < 0.6) return 'van';
    if (r < 0.7) return 'suv';
    if (r < 0.725 && (this.count.sports || 0) < CAP.sports - 2) return 'sports';
    return 'sedan';
  }
  make(type) {
    const sp = SPECS[type];
    return { type, len: sp.L, wid: sp.W, mass: MASS[type], amax: (type === 'bus' || type === 'truck' ? 1.0 : type === 'sports' ? 2.4 : 1.6) * R(0.85, 1.15), color: this.colorFor(type), drv: R(0.95, 1.15) * (type === 'taxi' ? 1.05 : 1),
      x: 0, y: 0, z: 0, yaw: 0, fx: 0, fz: 1, v: 0, a: 0, state: 'link', s: 0, lat: 0, latT: 0, latRate: 0, blink: null, blinkT: 0, dwell: 0, stuckT: 0, stopT: 0, k: 0 };
  }
  plan(v, lk) {
    let opts = nextLinks(lk);
    if (!opts.length) return null;
    if (v.type === 'bus' || v.type === 'truck') { const a = opts.filter((o) => o.lk.rank >= 5); if (a.length) opts = a; }
    const w = opts.map((o) => (o.turn === 'S' ? 0.6 : o.turn === 'U' ? 0.02 : 0.2) * (o.lk.rank >= lk.rank - 1 ? 1.3 : 0.7) * (lk.e.cls === 'motorway' && o.lk.e.cls === 'motorway' ? 5 : 1) * (o.lk.e.cls === 'motorway_link' && lk.e.cls !== 'motorway' ? 1.6 : 1));
    let r = rand() * w.reduce((a, b) => a + b, 0), pickd = opts[0];
    for (let i = 0; i < opts.length; i++) { r -= w[i]; if (r <= 0) { pickd = opts[i]; break; } }
    const n = lk.n;
    let lane = 0;
    if (n > 1) lane = pickd.turn === 'R' ? 0 : pickd.turn === 'L' ? n - 1 : (v.type === 'bus' || v.type === 'truck' || v.type === 'taxi' ? n - 1 : (rand() * n) | 0);
    return { next: pickd.lk, turn: pickd.turn, lane };
  }
  enterLink(v, lk, plan, s) {
    v.state = 'link'; v.lk = lk; v.s = s; v.plan = plan; v.k = plan.lane;
    v.lat = v.latT = laneOff(lk, v.k);
    v.passed = false; v.goYellow = false; v.stopDone = false; v.stopT = 0; v.stopAt = null; v.path = null;
    const outer = v.k === lk.n - 1;
    if (v.type === 'bus' && outer) { const b = lk.busS.find((x) => x > s + 10 && x < lk.stopS - 10); if (b) v.stopAt = b; }
    else if (v.type === 'taxi' && outer && lk.rank >= 4 && lk.stopS - lk.s0 > 50 && rand() < 0.12) v.stopAt = R(lk.s0 + 15, lk.stopS - 20);
    if (v.stopAt != null && linkPos(lk, v.stopAt, 0).y > 2) v.stopAt = null;
  }
  // シミュレーション範囲（自車中心の1km四方）内のリンク候補
  pool() {
    const c = this.center, H = this.SIM;
    if (this._pool && Math.hypot(c.x - this._pool.x, c.z - this._pool.z) < 60) return this._pool;
    const inside = (p) => Math.abs(p.x - c.x) < H && Math.abs(p.z - c.z) < H;
    const mk = (arr) => { const a = [], cc = []; let t = 0; for (const l of arr) { a.push(l); t += l.s1 - l.s0; cc.push(t); } return { arr: a, c: cc, t }; };
    const all = [], el = [];
    for (const l of M.aiLinks) {
      const e = l.e;
      // 粗い判定（端点の外接矩形）
      const x0 = Math.min(e.px[0], e.px[e.px.length - 1]), x1 = Math.max(e.px[0], e.px[e.px.length - 1]), z0 = Math.min(e.pz[0], e.pz[e.pz.length - 1]), z1 = Math.max(e.pz[0], e.pz[e.pz.length - 1]);
      if (x1 < c.x - H - 200 || x0 > c.x + H + 200 || z1 < c.z - H - 200 || z0 > c.z + H + 200) continue;
      if (!inside(linkPos(l, (l.s0 + l.s1) / 2, 0, {})) && !inside(linkPos(l, l.s0, 0, {})) && !inside(linkPos(l, l.s1, 0, {}))) continue;
      all.push(l); if (e.elev) el.push(l);
    }
    this._pool = { x: c.x, z: c.z, all: mk(all), el: mk(el) };
    return this._pool;
  }
  inSim(x, z, pad = 0) { return Math.abs(x - this.center.x) < this.SIM + pad && Math.abs(z - this.center.z) < this.SIM + pad; }
  spawn(type, far = null) {
    const v = this.make(type), P = this.pool();
    const minD = far ? [260, 160, 70] : [0, 0, 0];
    for (let tries = 0; tries < 60; tries++) {
      const pl = (type !== 'bus' && type !== 'police' && P.el.t > 0 && rand() < 0.22) ? P.el : P.all;
      if (!pl.t) return null;
      let r = rand() * pl.t, lo = 0, hi = pl.c.length - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (pl.c[m] < r) lo = m + 1; else hi = m; }
      const lk = pl.arr[lo];
      if ((type === 'bus' || type === 'truck') && lk.rank < 5) continue;
      if (lk.stopS - lk.s0 < 14) continue;
      const plan = this.plan(v, lk); if (!plan) continue;
      const s = R(lk.s0 + 4, lk.stopS - 6);
      const p = linkPos(lk, s, laneOff(lk, plan.lane), {});
      if (!this.inSim(p.x, p.z)) continue;
      if (far && Math.hypot(p.x - far.x, p.z - far.z) < minD[Math.min(2, tries / 20 | 0)]) continue;
      if (lk.occ.some((u) => u.k === plan.lane && Math.abs(u.s - s) < (u.len + v.len) / 2 + 5)) continue;
      this.enterLink(v, lk, plan, s);
      v.v = lk.sp / 3.6 * 0.5;
      this.place(v); lk.occ.push(v);
      return v;
    }
    return null;
  }
  setDensity(n, player) {
    while (this.vs.length < n) {
      const type = !this.count.police ? 'police' : this.pickType();
      const v = this.spawn(type, this.started ? player : null); if (!v) break;
      this.vs.push(v); this.count[type] = (this.count[type] || 0) + 1;
    }
    if (this.vs.length > n) {
      this.vs.sort((a, b) => Math.hypot(b.x - player.x, b.z - player.z) - Math.hypot(a.x - player.x, a.z - player.z));
      while (this.vs.length > n) { const i = this.vs.findIndex((u) => u.type !== 'police' && u.state !== 'wreck'); if (i < 0) break; const v = this.vs.splice(i, 1)[0]; this.count[v.type]--; }
    }
  }

  // ---------- 判定 ----------
  exitBlocked(v) {
    const nx = v.plan.next;
    for (const u of nx.occ) if (u.s - u.len / 2 < nx.s0 + v.len + 1.5 && u.v < 2.5) return true;
    return false;
  }
  crossClear(v, lk) {
    const node = M.nodes[lk.to];
    for (const o of node.inL) {
      if (o.e === lk.e) continue;
      for (const u of o.occ) if (o.s1 - (u.s + u.len / 2) < 40 && u.v > 0.8) return false;
    }
    for (const u of this.inNode.get(lk.to) || []) if (u !== v) return false;
    return true;
  }
  mustYield(lk) {
    if (lk._yield !== undefined) return lk._yield;
    const node = M.nodes[lk.to];
    let y = false;
    if (!lk.sig && node.deg >= 3) { for (const o of node.inL) if (o.e !== lk.e && o.rank > lk.rank) y = true; }
    lk._yield = lk.stop ? 'stop' : y ? 'yield' : false;
    return lk._yield;
  }
  oncoming(p, v) {
    const lk = p.a; if (!lk.cl) return false;
    const me = linkPos(lk, lk.s1, 0, {});
    for (const o of lk.cl.apps) {
      if (o === lk || o.axis !== lk.axis) continue;
      const q = linkPos(o, o.s1, 0, {});
      if (me.tx * q.tx + me.tz * q.tz > -0.6) continue;
      for (const u of o.occ) if (o.s1 - (u.s + u.len / 2) < 50 && u.v > 1.0 && u.plan.turn !== 'R') return true;
    }
    for (const n of lk.cl.nodes) for (const u of this.inNode.get(n) || []) if (u !== v && u.path && u.path.turn !== 'R' && u.path.a.cl === lk.cl && u.path.a.axis === lk.axis && u.path.a !== lk && u.pd < u.path.len * 0.8) return true;
    return false;
  }

  update(dt, time, player) {
    this.time = time;
    if (player) { this.center.x = player.x; this.center.z = player.z; }
    const vs = this.vs;
    for (const v of vs) if (!this.inSim(v.x, v.z, 40)) this.respawn(v, player || null);
    for (const lk of M.links) if (lk.occ.length) lk.occ.length = 0;
    this.inNode = new Map();
    for (const v of vs) {
      if (v.state === 'link') v.lk.occ.push(v);
      else if (v.state === 'path') { const n = v.path.node; let a = this.inNode.get(n); if (!a) this.inNode.set(n, (a = [])); a.push(v); }
    }
    const P = player ? { x: player.x, y: player.y, z: player.z, fx: Math.sin(player.yaw), fz: Math.cos(player.yaw), v: Math.abs(player.u), len: player.sp.L, wid: player.sp.W, isPlayer: true, state: 'p' } : null;
    // 近傍探索用のグリッド
    const grid = new Map(), GC = 40;
    for (const o of vs) { const k = Math.floor(o.x / GC) * 1000 + Math.floor(o.z / GC); let a = grid.get(k); if (!a) grid.set(k, (a = [])); a.push(o); }
    for (const v of vs) {
      if (v.state === 'phys' || v.state === 'wreck') continue;
      let acc = Infinity;
      const a = v.amax, b = 2.6, s0 = 2.2, Tg = 1.25;
      let v0 = 10;
      const obst = (gap, vl, virt = false) => {
        const g = Math.max(virt ? gap + s0 - 0.5 : gap, 0.1);
        const ss = s0 + Math.max(0, v.v * Tg + v.v * (v.v - vl) / (2 * Math.sqrt(a * b)));
        const r = a * (1 - Math.pow(v.v / Math.max(v0, 0.5), 4) - (ss / g) * (ss / g));
        if (r < acc) acc = r;
      };
      if (v.state === 'link') {
        const lk = v.lk, front = v.s + v.len / 2;
        v0 = lk.sp / 3.6 * v.drv * (lk.rank <= 3 ? 0.9 : 1);
        // カーブ
        const e = lk.e, es = lk.d > 0 ? v.s : e.L - v.s;
        for (let k = 1; k < e.px.length - 1; k++) {
          const dist = (e.cum[k] - es) * lk.d;
          if (dist < -2 || dist > 45) continue;
          if (e.vc[k] < v0) v0 = Math.min(v0, Math.sqrt(e.vc[k] * e.vc[k] + 2 * 1.8 * Math.max(0, dist)));
        }
        if (v.plan.turn !== 'S') {
          const vt = v.plan.turn === 'L' ? 3.8 : v.plan.turn === 'U' ? 2.5 : 5.2;
          v0 = Math.min(v0, Math.sqrt(vt * vt + 2 * 1.5 * Math.max(0, lk.s1 - front)));
          if (lk.s1 - front < 32 && v.plan.turn !== 'U') v.blink = v.plan.turn;
        }
        if (!v.passed) {
          const yl = this.mustYield(lk);
          const controlled = lk.sig || yl;
          const dStop = (controlled ? lk.stopS : lk.s1 - 0.5) - front;
          if (dStop < -0.3) v.passed = true;
          else {
            let stop = false;
            if (lk.sig) {
              const st = signalState(lk.cl, lk.axis, time);
              if (st === 'R') stop = true;
              else if (st === 'RA') stop = v.plan.turn !== 'R';
              else if (st === 'Y' && !v.goYellow) { if (dStop > v.v * v.v / 7 + 1.5) stop = true; else v.goYellow = true; }
            } else if (yl && !v.stopDone) {
              if (yl === 'stop') { stop = true; if (dStop < 2.2 && v.v < 0.35) { v.stopT += dt; if (v.stopT > 0.9 && this.crossClear(v, lk)) { v.stopDone = true; stop = false; } } }
              else if (dStop < 9) { if (this.crossClear(v, lk)) v.stopDone = true; else stop = true; }
            }
            if (!stop && dStop < 14 && !v.goYellow && this.exitBlocked(v)) stop = true;
            if (stop) obst(dStop, 0, true);
          }
        }
        if (v.stopAt != null) {
          const d = v.stopAt - v.s;
          if (v.dwell > 0) {
            v.dwell -= dt; acc = Math.min(acc, -3);
            if (v.dwell <= 0) { v.stopAt = null; v.blink = 'R'; v.blinkT = 2.5; v.latT = laneOff(lk, v.k); }
          } else if (d < 45 && d > -2) {
            v.blink = v.type === 'taxi' && d < 6 ? 'H' : 'L';
            if (d < 25) v.latT = laneOff(lk, v.k) + (v.type === 'bus' ? 0.8 : 0.7);
            obst(d, 0, true);
            if (d < 1.2 && v.v < 0.3) { v.dwell = v.type === 'bus' ? R(8, 14) : R(6, 14); if (v.type === 'taxi') v.blink = 'H'; }
          } else if (d <= -2) v.stopAt = null;
        }
      } else if (v.state === 'path') {
        const p = v.path;
        v0 = p.turn === 'S' ? p.b.sp / 3.6 * v.drv : p.turn === 'L' ? 3.8 : p.turn === 'U' ? 2.5 : 5.2;
        v.blink = p.turn === 'S' || p.turn === 'U' ? null : p.turn;
        if (p.turn === 'R' && !v.yieldDone) {
          const st = p.a.cl ? signalState(p.a.cl, p.a.axis, time) : 'G';
          if (st !== 'RA' && p.a.cl && this.oncoming(p, v)) obst(p.waitD - (v.pd + v.len / 2), 0, true);
          else v.yieldDone = true;
        }
      }
      // 先行車
      const fx = v.fx, fz = v.fz;
      const vProg = v.state === 'path' ? v.pd / v.path.len : -1;
      const creep = v.state === 'path' && v.stuckT > 6;
      const scan = (o) => {
        if (Math.abs(o.y - v.y) > 2.5) return;
        const dx = o.x - v.x, dz = o.z - v.z;
        if (dx * dx + dz * dz > 3600) return;
        const along = dx * fx + dz * fz; if (along <= 0) return;
        const lat = -dx * fz + dz * fx, hd = fx * o.fx + fz * o.fz, hw = (v.wid + o.wid) / 2;
        if (hd > 0.3) { if (Math.abs(lat) < hw * 0.8 + 0.25) obst(along - (v.len + o.len) / 2, (o.v || 0) * hd); return; }
        if (along > (v.len + o.len) / 2 + 3 + v.v * 0.7 || Math.abs(lat) > hw + 0.45) return;
        if (!o.isPlayer && o.state !== 'phys' && o.state !== 'wreck') {
          if (o.state === 'link' && !o.passed && o.v < 0.5) return;
          if (vProg >= 0 && o.state === 'path' && o.path.node === v.path.node && vProg > o.pd / o.path.len) return;
          if (creep) return;
        }
        obst(along - v.len / 2 - Math.max(o.wid, o.len * Math.abs(hd)) / 2 - 0.6, 0);
      };
      const gx = Math.floor(v.x / GC), gz = Math.floor(v.z / GC);
      for (let ix = gx - 1; ix <= gx + 1; ix++) for (let iz = gz - 1; iz <= gz + 1; iz++) { const c = grid.get(ix * 1000 + iz); if (c) for (const o of c) if (o !== v) scan(o); }
      if (P) scan(P);
      if (acc === Infinity) acc = a * (1 - Math.pow(v.v / Math.max(v0, 0.5), 4));
      v.a = clamp(acc, -9, a);
    }
    for (const v of vs) {
      if (v.state === 'phys' || v.state === 'wreck') { this.physStep(v, dt); if (v.physT > 90 && (!P || Math.hypot(v.x - P.x, v.z - P.z) > 160)) this.respawn(v, P); continue; }
      v.v = Math.max(0, v.v + v.a * dt);
      const ds = v.v * dt;
      if (v.state === 'link') {
        const lk = v.lk;
        v.s += ds;
        const dl = v.latT - v.lat, st = Math.min(Math.abs(dl), (0.6 + v.v * 0.08) * dt);
        v.latRate = Math.sign(dl) * st / dt; v.lat += Math.sign(dl) * st;
        if (v.blinkT > 0) { v.blinkT -= dt; if (v.blinkT <= 0) v.blink = null; }
        else if (v.stopAt == null && v.dwell <= 0 && lk.s1 - v.s > 34) v.blink = null;
        this.maybeChangeLane(v);
        if (v.s >= lk.s1) {
          const np = this.plan(v, v.plan.next);
          if (!np) { this.respawn(v, P); continue; }
          v.path = getPath(lk, v.k, v.plan.next, np.lane); v.nextPlan = np;
          v.state = 'path'; v.pd = v.s - lk.s1; v.yieldDone = false;
        }
      } else if (v.state === 'path') {
        v.pd += ds;
        if (v.pd >= v.path.len) { const out = v.path.b; this.enterLink(v, out, v.nextPlan, out.s0 + (v.pd - v.path.len)); v.blink = null; }
      }
      v.stuckT = v.v < 0.1 ? v.stuckT + dt : 0;
      if (v.stuckT > 50 && (!P || Math.hypot(v.x - P.x, v.z - P.z) > 160)) { this.respawn(v, P); continue; }
      this.place(v);
    }
  }
  respawn(v, P) {
    const n = this.spawn(v.type === 'police' ? 'police' : v.type, P);
    if (n) { if (v.wreckGroup) { this.scene.remove(v.wreckGroup); this.wrecks = this.wrecks.filter((w) => w !== v); } for (const k of Object.keys(v)) delete v[k]; Object.assign(v, n); }
    else v.stuckT = 0;
  }
  maybeChangeLane(v) {
    const lk = v.lk;
    if (lk.n < 2 || v.stopAt != null || v.type === 'bus' || v.s > lk.stopS - 28 || Math.abs(v.lat - v.latT) > 0.1) return;
    let block = null;
    for (const u of lk.occ) if (u !== v && u.k === v.k && u.s > v.s && u.s - v.s < 22 && (u.dwell > 0 || (u.stopAt != null && u.v < 1.5) || u.state === 'wreck')) block = u;
    if (!block) return;
    const target = v.k > 0 ? v.k - 1 : v.k + 1;
    for (const u of lk.occ) if (u !== v && u.k === target && u.s > v.s - 12 - v.v && u.s < v.s + 10) return;
    v.blink = target < v.k ? 'R' : 'L'; v.blinkT = 2.2;
    v.k = target; v.latT = laneOff(lk, target);
    v.plan.lane = target;
  }
  place(v) {
    if (v.state === 'link') {
      const p = linkPos(v.lk, v.s, v.lat);
      v.x = p.x; v.z = p.z; v.y = p.y;
      const sp = Math.max(v.v, 0.5);
      v.yaw = Math.atan2(p.tx * sp + p.tz * v.latRate, p.tz * sp - p.tx * v.latRate);
    } else if (v.state === 'path') {
      const q = pathAt(v.path, v.pd); v.x = q.x; v.z = q.z; v.y = q.y; v.yaw = q.yaw;
    }
    v.fx = Math.sin(v.yaw); v.fz = Math.cos(v.yaw);
  }

  // ---------- 物理モード（衝突後） ----------
  toPhys(v) {
    if (v.state === 'phys' || v.state === 'wreck') return;
    v.state = 'phys'; v.vx = v.fx * v.v; v.vz = v.fz * v.v; v.w = 0; v.physT = 0; v.blink = 'H';
    v.Iz = v.mass * (v.len * v.len + v.wid * v.wid) / 12;
  }
  physStep(v, dt) {
    v.physT += dt;
    const sn = Math.sin(v.yaw), cs = Math.cos(v.yaw);
    let u = v.vx * sn + v.vz * cs, l = v.vx * cs - v.vz * sn;
    const du = Math.min(Math.abs(u), 6 * dt), dl = Math.min(Math.abs(l), 9 * dt);
    u -= Math.sign(u) * du; l -= Math.sign(l) * dl;
    v.w *= Math.pow(0.15, dt);
    v.yaw += v.w * dt;
    v.vx = u * Math.sin(v.yaw) + l * Math.cos(v.yaw); v.vz = u * Math.cos(v.yaw) - l * Math.sin(v.yaw);
    v.x += v.vx * dt; v.z += v.vz * dt;
    v.v = Math.hypot(v.vx, v.vz);
    v.fx = Math.sin(v.yaw); v.fz = Math.cos(v.yaw);
    const s = surfaceAt(v.x, v.z, v.y); v.y = s.onRoad || v.y <= 2.5 ? s.y : v.y;
    // 壁
    if (v.y < 2.5) {
      for (const w of wallsNear(v.x, v.z)) {
        const [x0, z0, x1, z1, kind] = w; if (kind === 1) continue;
        const dx = x1 - x0, dz = z1 - z0, L2 = dx * dx + dz * dz || 1e-9;
        const t = clamp(((v.x - x0) * dx + (v.z - z0) * dz) / L2, 0, 1);
        const qx = x0 + dx * t, qz = z0 + dz * t, d = Math.hypot(v.x - qx, v.z - qz), rr = v.wid / 2;
        if (d < rr && d > 1e-4) { const nx = (v.x - qx) / d, nz = (v.z - qz) / d; v.x += nx * (rr - d); v.z += nz * (rr - d); const vn = v.vx * nx + v.vz * nz; if (vn < 0) { v.vx -= 1.2 * vn * nx; v.vz -= 1.2 * vn * nz; } }
      }
    }
    if (v.state === 'phys' && v.physT > 2 && v.v < 0.3) {
      if ((v.damage || 0) < 0.06) this.resnap(v); else v.state = 'wreck';
    }
    v.stuckT = (v.stuckT || 0) + dt;
  }
  resnap(v) {
    // 近くのリンクへ戻る
    let best = null, bd = 6;
    for (const lk of M.aiLinks) {
      const e = lk.e;
      if (Math.abs(e.px[0] - v.x) > 400 && Math.abs(e.px[e.px.length - 1] - v.x) > 400) continue;
      for (let s = lk.s0 + 2; s < lk.stopS - 2; s += 4) {
        const p = linkPos(lk, s, laneOff(lk, lk.n - 1));
        const d = Math.hypot(p.x - v.x, p.z - v.z);
        if (d < bd && p.tx * v.fx + p.tz * v.fz > 0.6 && Math.abs(p.y - v.y) < 2) { bd = d; best = { lk, s }; }
      }
    }
    if (!best) { v.state = 'wreck'; return; }
    const plan = this.plan(v, best.lk); if (!plan) { v.state = 'wreck'; return; }
    plan.lane = best.lk.n - 1;
    this.enterLink(v, best.lk, plan, best.s); v.v = 0; v.blink = null; v.stuckT = 0;
  }
  // 自車との衝突
  collidePlayer(pc) {
    const pcs = pc.circles(), rP = pc.sp.W / 2;
    for (const v of this.vs) {
      if (Math.abs(v.x - pc.x) > 14 || Math.abs(v.z - pc.z) > 14 || Math.abs(v.y - pc.y) > 2) continue;
      const n = Math.max(2, Math.round(v.len / 2.2)), rV = v.wid / 2;
      for (let i = 0; i < n; i++) {
        const t = (i / (n - 1) - 0.5) * (v.len - v.wid);
        const ox = v.x + v.fx * t, oz = v.z + v.fz * t;
        for (const [cx, cz] of pcs) {
          let nx = cx - ox, nz = cz - oz; const d = Math.hypot(nx, nz);
          if (d >= rP + rV || d < 1e-4) continue;
          nx /= d; nz /= d;
          const pen = rP + rV - d;
          const px = ox + nx * rV, pz = oz + nz * rV;
          this.toPhys(v);
          // 2体インパルス
          const ma = pc.perf.mass, Ia = pc.Iz, mb = v.mass, Ib = v.Iz;
          const rax = px - pc.x, raz = pz - pc.z, rbx = px - v.x, rbz = pz - v.z;
          const vax = pc.vx + pc.r * raz, vaz = pc.vz - pc.r * rax, vbx = v.vx + v.w * rbz, vbz = v.vz - v.w * rbx;
          const vn = (vax - vbx) * nx + (vaz - vbz) * nz;
          const tot = ma + mb;
          pc.x += nx * pen * mb / tot; pc.z += nz * pen * mb / tot; v.x -= nx * pen * ma / tot; v.z -= nz * pen * ma / tot;
          if (vn >= 0) continue;
          const ca = raz * nx - rax * nz, cb = rbz * nx - rbx * nz;
          const j = -(1 + 0.15) * vn / (1 / ma + 1 / mb + ca * ca / Ia + cb * cb / Ib);
          pc.vx += j * nx / ma; pc.vz += j * nz / ma; pc.r += ca * j / Ia;
          v.vx -= j * nx / mb; v.vz -= j * nz / mb; v.w -= cb * j / Ib;
          pc.impact(px, pz, nx, nz, j, 0, 4);
          this.damageAI(v, px, pz, -nx, -nz, j);
        }
      }
    }
  }
  damageAI(v, px, pz, nx, nz, j) {
    const dv = j / v.mass;
    if (dv < 1.2) return;
    const depth = clamp((dv - 1.2) * 0.05, 0, 0.45);
    v.damage = (v.damage || 0) + depth;
    if (!v.wreckGroup) this.makeWreck(v);
    const sn = Math.sin(v.yaw), cs = Math.cos(v.yaw), rx = px - v.x, rz = pz - v.z;
    const c = { x: clamp(rx * cs - rz * sn, -v.wid / 2, v.wid / 2), y: 0.55, z: clamp(rx * sn + rz * cs, -v.len / 2, v.len / 2) };
    const d = { x: -(nx * cs - nz * sn), y: 0, z: -(nx * sn + nz * cs) };
    if (!v._lastDef || performance.now() - v._lastDef > 60) { v._lastDef = performance.now(); deform(v.wreckGroup.userData.geos, c, d, depth, 0.45 + depth * 1.8, Math.random() + 0.5); }
  }
  makeWreck(v) {
    const c = this.geos[v.type], g = c.geos;
    const grp = new THREE.Group();
    const mat = this.paint.clone(); mat.color.set(v.color);
    const geos = [];
    const add = (geo, m) => { if (!geo) return; const gg = geo.clone(); geos.push(gg); const me = new THREE.Mesh(gg, m); me.castShadow = true; grp.add(me); };
    add(mergeGeos([g.paint, c.detach.bumperF, c.detach.bumperR, c.detach.mirrorL, c.detach.mirrorR]), mat);
    add(g.glass, this.mats.shattered); add(g.trim, this.mats.trim); add(g.grille, this.mats.grille); add(g.dark, this.mats.dark); add(g.plate, this.mats.plate);
    add(g.silver, this.mats.rim); add(g.reverse, this.mats.rim); add(g.dest, this.mats.dest); add(g.glassD, this.mats.shattered); add(g.head, this.headMat); add(g.tail, this.mats.trim); add(g.deco, c.sp.deco ? this.mats.deco[c.sp.deco] : this.mats.deco.box);
    const wg = wheelGeo(c.sp.wr, c.sp.tw, false, c.sp.rim);
    for (const w of c.wheels) { const t = new THREE.Mesh(wg.tire, this.mats.tire), r = new THREE.Mesh(wg.rim, this.mats.rim); for (const m of [t, r]) { m.position.set(w.x, w.y, w.z); if (w.side < 0) m.rotation.y = Math.PI; grp.add(m); } }
    grp.userData.geos = geos;
    v.wreckGroup = grp; this.scene.add(grp);
    this.wrecks.push(v);
    if (this.wrecks.length > 14) { const old = this.wrecks.shift(); if (old.wreckGroup) { this.scene.remove(old.wreckGroup); old.wreckGroup = null; } }
  }

  // ---------- 描画 ----------
  render(night, time, glowPush) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), Y = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
    const n = {}; for (const t in this.inst) n[t] = 0;
    const phase = Math.floor(time * 2.7) % 2 === 0;
    this.headMat.emissiveIntensity = night * 2.2;
    for (const v of this.vs) {
      const braking = v.a < -0.7 || (v.v < 0.15 && v.state === 'link');
      const bl = v.blink, onL = phase && (bl === 'L' || bl === 'H'), onR = phase && (bl === 'R' || bl === 'H');
      if (v.wreckGroup) { v.wreckGroup.position.set(v.x, v.y, v.z); v.wreckGroup.rotation.set(0, v.yaw, 0); }
      else {
        const I = this.inst[v.type]; const i = n[v.type]++;
        if (i >= I.cap) continue;
        q.setFromAxisAngle(Y, v.yaw); m.compose(pos.set(v.x, v.y, v.z), q, one);
        for (const k in I.M) I.M[k].setMatrixAt(i, m);
        I.M.paint.setColorAt(i, c.set(v.color));
        const tl = braking ? [2.2, 0.06, 0.03] : night > 0.3 ? [0.8, 0.03, 0.02] : [0.25, 0.02, 0.02];
        if (I.M.tail) I.M.tail.setColorAt(i, c.setRGB(tl[0], tl[1], tl[2]));
        if (I.M.ambL) I.M.ambL.setColorAt(i, onL ? c.setRGB(2.0, 0.85, 0.05) : c.setRGB(0.4, 0.22, 0.05));
        if (I.M.ambR) I.M.ambR.setColorAt(i, onR ? c.setRGB(2.0, 0.85, 0.05) : c.setRGB(0.4, 0.22, 0.05));
        if (I.M.deco && I.M.deco.instanceColor) I.M.deco.setColorAt(i, v.lightOn ? (Math.floor(time * 6) % 2 ? c.setRGB(2.5, 0.05, 0.05) : c.setRGB(0.6, 0.02, 0.02)) : c.setRGB(0.35, 0.03, 0.03));
      }
      if (glowPush && v.state !== 'wreck') {
        const cs = Math.cos(v.yaw), sn = Math.sin(v.yaw), y = v.y;
        const W = (lx, ly, lz, r, g, b, s) => glowPush(v.x + lx * cs + lz * sn, y + ly, v.z - lx * sn + lz * cs, r, g, b, s);
        const hx = v.wid / 2 - 0.35, fz = v.len / 2 + 0.05;
        if (night > 0.05) { W(hx, 0.72, fz, night, night * 0.95, night * 0.85, 2.6); W(-hx, 0.72, fz, night, night * 0.95, night * 0.85, 2.6); }
        const tg = braking ? 1 : night * 0.55;
        if (tg > 0.05) { W(hx, 0.85, -fz, tg, 0.05 * tg, 0.02 * tg, braking ? 1.8 : 1.2); W(-hx, 0.85, -fz, tg, 0.05 * tg, 0.02 * tg, braking ? 1.8 : 1.2); }
        if (onL) { W(v.wid / 2 - 0.08, 0.65, fz, 1, 0.5, 0, 1.3); W(v.wid / 2 - 0.08, 0.8, -fz, 1, 0.5, 0, 1.3); }
        if (onR) { W(-v.wid / 2 + 0.08, 0.65, fz, 1, 0.5, 0, 1.3); W(-v.wid / 2 + 0.08, 0.8, -fz, 1, 0.5, 0, 1.3); }
        if (v.lightOn && Math.floor(time * 6) % 2) W(0, 1.55, -0.1, 1, 0.05, 0.05, 4);
      }
    }
    for (const t in this.inst) {
      const I = this.inst[t], k = Math.min(n[t], I.cap);
      for (const p in I.M) { const im = I.M[p]; im.count = k; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; }
    }
  }
}
