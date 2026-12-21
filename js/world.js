// 街の描画（周囲だけ詳細に生成するチャンク方式）
import * as THREE from 'three';
import { M, linkPos, laneOff } from './map.js';
import { asphaltTextures, paverTexture, lotTexture, roadTextTexture, tex, R, rand } from './util.js';
import { asphaltMaterial } from './reflections.js';
import { buildingGeometry, treeInst, lightInst } from './build.js';

export const shared = { uWet: { value: 0 }, uNight: { value: 0 } };
const off = (f) => ({ polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: f });

export function makeWorldMaterials() {
  const asp = asphaltTextures();
  const pav = paverTexture(); const lot = lotTexture();
  const grassC = document.createElement('canvas'); grassC.width = grassC.height = 128;
  { const g = grassC.getContext('2d'); g.fillStyle = '#4c6b32'; g.fillRect(0, 0, 128, 128); for (let i = 0; i < 2500; i++) { const v = R(-25, 25); g.fillStyle = `rgb(${76 + v},${107 + v},${50 + v * 0.6})`; g.fillRect(rand() * 128, rand() * 128, 2, 2); } }
  return {
    road: asphaltMaterial(asp, shared.uWet),
    lot: new THREE.MeshStandardMaterial({ map: lot, roughness: 0.92, color: 0xd0cdc6 }),
    walk: new THREE.MeshStandardMaterial({ map: pav, roughness: 0.85, color: 0xd8d2c8, ...off(-1) }),
    curb: new THREE.MeshStandardMaterial({ color: 0xbab7b0, roughness: 0.8, side: THREE.DoubleSide }),
    grass: new THREE.MeshStandardMaterial({ map: tex(grassC), roughness: 0.95, ...off(-2) }),
    parking: new THREE.MeshStandardMaterial({ map: asp.map, roughness: 0.9, color: 0xa8a8a8, ...off(-2) }),
    white: new THREE.MeshStandardMaterial({ color: 0xdedcd6, roughness: 0.7, ...off(-4) }),
    yellow: new THREE.MeshStandardMaterial({ color: 0xd59a10, roughness: 0.7, ...off(-4) }),
    water: new THREE.MeshStandardMaterial({ color: 0x2b4a4f, roughness: 0.06, metalness: 0.1, envMapIntensity: 1.6 }),
    concrete: new THREE.MeshStandardMaterial({ color: 0x9b9890, roughness: 0.88, side: THREE.DoubleSide }),
    deck: new THREE.MeshStandardMaterial({ color: 0x8d8b85, roughness: 0.85, side: THREE.DoubleSide }),
    far: new THREE.MeshStandardMaterial({ color: 0x7c7a75, roughness: 0.95 }),
  };
}

// 平面ジオメトリを積むビルダー
class Flat {
  constructor() { this.p = []; }
  tri(a, b, c) { this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); }
  quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }
  // polys: [[outer(dm int flat), hole...], ...]
  polys(list, y) {
    for (const poly of list) {
      const rings = poly.map((r) => { const a = []; for (let i = 0; i < r.length; i += 2) a.push(new THREE.Vector2(r[i] / 10, r[i + 1] / 10)); return a; });
      let tris;
      try { tris = THREE.ShapeUtils.triangulateShape(rings[0], rings.slice(1)); } catch (e) { continue; }
      const all = rings.flat();
      for (const [i, j, k] of tris) { const A = all[i], B = all[j], C = all[k]; this.tri([A.x, y, A.y], [C.x, y, C.y], [B.x, y, B.y]); }
    }
  }
  mesh(mat, { uv = true, up = true, shadow = false, receive = true, order = 0 } = {}) {
    if (!this.p.length) return null;
    if (up) windUp(this.p);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    if (uv) { const u = new Float32Array(this.p.length / 3 * 2); for (let i = 0, j = 0; i < this.p.length; i += 3, j += 2) { u[j] = this.p[i] / 7; u[j + 1] = this.p[i + 2] / 7; } g.setAttribute('uv', new THREE.BufferAttribute(u, 2)); }
    if (up) { const n = new Float32Array(this.p.length); for (let i = 1; i < n.length; i += 3) n[i] = 1; g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); } else g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.receiveShadow = receive; m.castShadow = shadow; m.renderOrder = order;
    return m;
  }
}

// ---------- チャンク ----------
export class ChunkManager {
  constructor(scene, mats, fac) {
    this.scene = scene; this.mats = mats; this.fac = fac;
    this.loaded = new Map(); this.radius = 900; this.queue = [];
    // 樹木・街灯をチャンクへ振り分け
    const key = (x, z) => Math.floor((x + M.half) / M.CH) + ',' + Math.floor((z + M.half) / M.CH);
    this.treeCh = new Map(); this.lightCh = new Map();
    for (const t of M.props.trees) { const k = key(t[0], t[1]); (this.treeCh.get(k) || this.treeCh.set(k, []).get(k)).push(t); }
    for (const l of M.props.lights) { const k = key(l[0], l[1]); (this.lightCh.get(k) || this.lightCh.set(k, []).get(k)).push(l); }
    this.glowLights = []; // [x,y,z] 夜間の街灯
  }
  keyOf(ix, iz) { return ix + ',' + iz; }
  cellOf(k) { const [i, j] = k.split(',').map(Number); return (i >> 1) + ',' + (j >> 1); }
  update(px, pz, maxBuild = 2) {
    const CH = M.CH, r = this.radius;
    const want = new Set();
    const i0 = Math.max(0, Math.floor((px - r + M.half) / CH)), i1 = Math.min(M.NCH - 1, Math.floor((px + r + M.half) / CH));
    const j0 = Math.max(0, Math.floor((pz - r + M.half) / CH)), j1 = Math.min(M.NCH - 1, Math.floor((pz + r + M.half) / CH));
    const cand = [];
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const cx = -M.half + (i + 0.5) * CH, cz = -M.half + (j + 0.5) * CH, d = Math.hypot(cx - px, cz - pz);
      if (d > r + CH * 0.7) continue;
      const k = this.keyOf(i, j); want.add(k);
      if (!this.loaded.has(k)) cand.push([d, k]);
    }
    cand.sort((a, b) => a[0] - b[0]);
    let built = 0; const t0 = performance.now();
    for (const [, k] of cand) { if (built >= maxBuild && performance.now() - t0 > 6) break; this.build(k); built++; if (performance.now() - t0 > 14) break; }
    for (const [k, ch] of this.loaded) {
      const [i, j] = k.split(',').map(Number), cx = -M.half + (i + 0.5) * CH, cz = -M.half + (j + 0.5) * CH;
      if (Math.hypot(cx - px, cz - pz) > r + CH * 1.6) this.unload(k);
    }
    return cand.length;
  }
  build(k) {
    const d = M.chunkData.chunks[k];
    const grp = new THREE.Group(); grp.name = 'chunk ' + k;
    const ch = { grp, lights: [] };
    this.loaded.set(k, ch);
    M.addChunkWalls(k);
    if (this.l2) this.l2.acquire(this.cellOf(k));
    if (d) {
      const [i, j] = k.split(',').map(Number), CH = M.CH, x0 = -M.half + i * CH, z0 = -M.half + j * CH, x1 = x0 + CH, z1 = z0 + CH;
      const add = (m) => { if (m) grp.add(m); };
      rasterMask(k, d.c, x0, z0);
      const road = new Flat(); road.polys(d.c, 0.02); add(road.mesh(this.mats.road, { order: 1 }));
      const lot = new Flat(); lot.polys(d.n, 0.15); add(lot.mesh(this.mats.lot));
      const walk = new Flat(); walk.polys(d.s, 0.152); add(walk.mesh(this.mats.walk, { order: 2 }));
      const gr = new Flat(); gr.polys(d.g, 0.16); add(gr.mesh(this.mats.grass, { order: 2 }));
      const pk = new Flat(); pk.polys(d.p, 0.155); add(pk.mesh(this.mats.parking, { order: 2 }));
      // 縁石（車道の輪郭、チャンク境界は除く）
      const curb = new Flat();
      const onB = (x, z) => Math.abs(x - x0) < 0.06 || Math.abs(x - x1) < 0.06 || Math.abs(z - z0) < 0.06 || Math.abs(z - z1) < 0.06;
      for (const poly of d.c) for (const r of poly) {
        const n = r.length / 2;
        for (let a = 0; a < n; a++) {
          const b = (a + 1) % n, ax = r[a * 2] / 10, az = r[a * 2 + 1] / 10, bx = r[b * 2] / 10, bz = r[b * 2 + 1] / 10;
          if (onB(ax, az) && onB(bx, bz)) continue;
          curb.quad([ax, 0.0, az], [bx, 0.0, bz], [bx, 0.15, bz], [ax, 0.15, az]);
        }
      }
      add(curb.mesh(this.mats.curb, { uv: false, up: false }));
      // 区画線
      const W = new Flat(), Y = new Flat();
      const strip = (F, ax, az, bx, bz, w, y = 0.035) => {
        const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1, nx = dz / L * w / 2, nz = -dx / L * w / 2;
        F.quad([ax - nx, y, az - nz], [bx - nx, y, bz - nz], [bx + nx, y, bz + nz], [ax + nx, y, az + nz]);
      };
      for (const style in d.m) {
        for (const ln of d.m[style]) {
          const F = style === 'Y' ? Y : W;
          let acc = 0;
          for (let q = 0; q < ln.length - 2; q += 2) {
            const ax = ln[q] / 100, az = ln[q + 1] / 100, bx = ln[q + 2] / 100, bz = ln[q + 3] / 100, L = Math.hypot(bx - ax, bz - az);
            if (style !== 'D') { strip(F, ax, az, bx, bz, 0.15); continue; }
            // 破線 5m/5m（全体座標で位相をそろえる）
            let t = 0;
            while (t < L) {
              const ph = (acc + t + (ax + az) * 0) % 10;
              const seg = ph < 5 ? Math.min(5 - ph, L - t) : Math.min(10 - ph, L - t);
              if (ph < 5) strip(F, ax + (bx - ax) * t / L, az + (bz - az) * t / L, ax + (bx - ax) * (t + seg) / L, az + (bz - az) * (t + seg) / L, 0.15);
              t += Math.max(0.01, seg);
            }
            acc += L;
          }
        }
      }
      // 横断歩道（縞は道路と平行）
      for (const [cx, cz, tx, tz, l1, l2] of d.x) {
        const lx = tz, lz = -tx;
        for (let l = -l2 + 0.3; l < l1 - 0.3; l += 0.9) {
          const ax = cx + lx * l - tx * 2, az = cz + lz * l - tz * 2, bx = cx + lx * l + tx * 2, bz = cz + lz * l + tz * 2;
          const mx = lx * 0.225, mz = lz * 0.225;
          W.quad([ax - mx, 0.036, az - mz], [ax + mx, 0.036, az + mz], [bx + mx, 0.036, bz + mz], [bx - mx, 0.036, bz - mz]);
        }
      }
      for (const [ax, az, bx, bz] of d.l) strip(W, ax, az, bx, bz, 0.45, 0.037);
      // 上向きの面になるよう、巻き方向を揃える
      for (const F of [W, Y]) {
        const p = F.p;
        for (let t = 0; t < p.length; t += 9) {
          const ux = p[t + 3] - p[t], uz = p[t + 5] - p[t + 2], vx = p[t + 6] - p[t], vz = p[t + 8] - p[t + 2];
          if (uz * vx - ux * vz < 0) { for (let q = 0; q < 3; q++) { const tmp = p[t + 3 + q]; p[t + 3 + q] = p[t + 6 + q]; p[t + 6 + q] = tmp; } }
        }
      }
      add(W.mesh(this.mats.white, { uv: false, order: 3 })); add(Y.mesh(this.mats.yellow, { uv: false, order: 3 }));
      // 建物（低層。高層は常時表示側）
      const bl = (M.bldCh.get(k) || []).filter((b) => b.h < 16 && !b.hide && !(b.l2 && this.l2 && M.l2.cells[b.l2]));
      if (bl.length) { const g = buildingGeometry(bl); const me = new THREE.Mesh(g, this.fac); me.castShadow = me.receiveShadow = true; grp.add(me); }
      ch.posts = M.addPosts(this.treeCh.get(k),this.lightCh.get(k));
      // 樹木・街灯
      const tr = this.treeCh.get(k); if (tr) for (const m of treeInst(tr)) grp.add(m);
      const li = this.lightCh.get(k); if (li) { for (const m of lightInst(li)) grp.add(m); ch.lights = li; }
    }
    this.scene.add(grp);
  }
  unload(k) {
    const ch = this.loaded.get(k); if (!ch) return;
    this.scene.remove(ch.grp);
    ch.grp.traverse((o) => { if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); });
    this.loaded.delete(k);
    if (ch.posts) M.removePosts(ch.posts);
    M.removeChunkWalls(k); M.cmask.delete(k);
    if (this.l2) this.l2.release(this.cellOf(k));
  }
  // 夜間の街灯グロー
  forEachLight(fn) { for (const [, ch] of this.loaded) for (const l of ch.lights) fn(l); }
}
function fixUp() { }
// 車道マスク（0.5m格子）: 車道の外は歩道・敷地の高さ(0.15m)
let maskCv = null, maskCtx = null;
const MR = 0.5;
function rasterMask(k, polys, x0, z0) {
  const N = Math.round(M.CH / MR);
  if (!maskCv) { maskCv = document.createElement('canvas'); maskCv.width = maskCv.height = N; maskCtx = maskCv.getContext('2d', { willReadFrequently: true }); }
  const g = maskCtx; g.clearRect(0, 0, N, N); g.fillStyle = '#fff';
  g.beginPath();
  for (const poly of polys) for (const r of poly) { for (let i = 0; i < r.length; i += 2) { const x = (r[i] / 10 - x0) / MR, y = (r[i + 1] / 10 - z0) / MR; i ? g.lineTo(x, y) : g.moveTo(x, y); } g.closePath(); }
  g.fill('evenodd');
  const img = g.getImageData(0, 0, N, N).data, a = new Uint8Array(N * N);
  for (let i = 0; i < a.length; i++) a[i] = img[i * 4 + 3] > 100 ? 1 : 0;
  M.cmask.set(k, { a, x0, z0, N });
}
function windUp(p) {
  for (let t = 0; t < p.length; t += 9) {
    const ux = p[t + 3] - p[t], uz = p[t + 5] - p[t + 2], vx = p[t + 6] - p[t], vz = p[t + 8] - p[t + 2];
    if (uz * vx - ux * vz < 0) { for (let q = 0; q < 3; q++) { const tmp = p[t + 3 + q]; p[t + 3 + q] = p[t + 6 + q]; p[t + 6 + q] = tmp; } }
  }
}

// ---------- 常時表示の構造物 ----------
export function buildGlobal(scene, mats) {
  const out = {};
  // 遠くの地面
  const G = 22000, gg = new THREE.PlaneGeometry(G, G, 120, 120); gg.rotateX(-Math.PI / 2);
  const ground = new THREE.Mesh(gg, mats.far); ground.position.y = -0.25; ground.receiveShadow = true; scene.add(ground);
  // 水面と護岸
  const water = new Flat(), bank = new Flat();
  for (const [typ, ring, holes] of M.areas) {
    if (typ !== 2) continue;
    water.polys([[ring.map((v) => Math.round(v * 10)), ...holes.map((h) => h.map((v) => Math.round(v * 10)))]], -0.7);
    const n = ring.length / 2;
    for (let k = 0; k < n; k++) { const j = (k + 1) % n; bank.quad([ring[k * 2], 0.15, ring[k * 2 + 1]], [ring[j * 2], 0.15, ring[j * 2 + 1]], [ring[j * 2], -0.75, ring[j * 2 + 1]], [ring[k * 2], -0.75, ring[k * 2 + 1]]); }
  }
  const wm = water.mesh(mats.water, { uv: false }); if (wm) { fixUp(wm.geometry); scene.add(wm); }
  const bm = bank.mesh(mats.concrete, { uv: false, up: false }); if (bm) scene.add(bm);
  // 高架（床版・壁高欄）
  const roadB = new Flat(), deckB = new Flat(), wallB = new Flat();
  const at = (e, s) => {
    const c = e.cum; let k = 0; while (k < c.length - 2 && c[k + 1] < s) k++;
    const L = c[k + 1] - c[k] || 1e-6, t = Math.max(0, Math.min(1, (s - c[k]) / L));
    return { x: e.px[k] + (e.px[k + 1] - e.px[k]) * t, z: e.pz[k] + (e.pz[k + 1] - e.pz[k]) * t, y: e.ph[k] + (e.ph[k + 1] - e.ph[k]) * t, tx: (e.px[k + 1] - e.px[k]) / L, tz: (e.pz[k + 1] - e.pz[k]) / L };
  };
  out.at = at;
  for (const e of M.edges) {
    if (!e.elev) continue;
    const na = M.nodes[e.a], nb = M.nodes[e.b];
    const ta = na.deg >= 3 && na.h > 2 ? Math.min(na.r, e.L * 0.45) : 0, tb = nb.deg >= 3 && nb.h > 2 ? Math.min(nb.r, e.L * 0.45) : 0;
    const ss = []; for (let s = ta; s < e.L - tb; s += 8) ss.push(s); ss.push(e.L - tb);
    const hw = e.w / 2;
    for (let i = 0; i < ss.length - 1; i++) {
      const p = at(e, ss[i]), q = at(e, ss[i + 1]);
      if (p.y < 0.3 && q.y < 0.3) continue;
      const P = (o, l, dy = 0) => [o.x + o.tz * l, o.y + 0.03 + dy, o.z - o.tx * l];
      roadB.quad(P(p, -hw), P(q, -hw), P(q, hw), P(p, hw));
      for (const sg of [1, -1]) {
        const A = P(p, sg * hw), B = P(q, sg * hw);
        deckB.quad([A[0], Math.max(-0.1, A[1] - 1.3), A[2]], [B[0], Math.max(-0.1, B[1] - 1.3), B[2]], B, A);
        const A2 = P(p, sg * (hw - 0.32)), B2 = P(q, sg * (hw - 0.32));
        wallB.quad(A, B, [B[0], B[1] + 1.05, B[2]], [A[0], A[1] + 1.05, A[2]]);
        wallB.quad(A2, B2, [B2[0], B2[1] + 1.05, B2[2]], [A2[0], A2[1] + 1.05, A2[2]]);
        wallB.quad([A[0], A[1] + 1.05, A[2]], [B[0], B[1] + 1.05, B[2]], [B2[0], B2[1] + 1.05, B2[2]], [A2[0], A2[1] + 1.05, A2[2]]);
      }
      if (p.y > 1.4) deckB.quad(P(p, hw, -1.3), P(q, hw, -1.3), P(q, -hw, -1.3), P(p, -hw, -1.3));
    }
  }
  for (const n of M.nodes) {
    if (n.h < 2 || n.deg < 3 || n.r <= 0) continue;
    for (let a = 0; a < 16; a++) { const t0 = a / 16 * Math.PI * 2, t1 = (a + 1) / 16 * Math.PI * 2; roadB.tri([n.x, n.h + 0.035, n.z], [n.x + Math.cos(t1) * n.r, n.h + 0.035, n.z + Math.sin(t1) * n.r], [n.x + Math.cos(t0) * n.r, n.h + 0.035, n.z + Math.sin(t0) * n.r]); }
  }
  const rm = roadB.mesh(mats.road); if (rm) { fixUp(rm.geometry); rm.renderOrder = 1; scene.add(rm); }
  const dm = deckB.mesh(mats.deck, { uv: false, up: false, shadow: true }); if (dm) scene.add(dm);
  const wm2 = wallB.mesh(mats.concrete, { uv: false, up: false, shadow: true }); if (wm2) scene.add(wm2);
  // 高架の区画線
  const HW = new Flat();
  const hstrip = (e, s0, s1, lat, dash) => {
    for (let s = s0; s < s1; s += dash ? 20 : 8) {
      const a = at(e, s), b = at(e, Math.min(s1, s + (dash ? 8 : 8)));
      const P = (o, l) => [o.x + o.tz * l, o.y + 0.06, o.z - o.tx * l];
      HW.quad(P(a, lat - 0.075), P(b, lat - 0.075), P(b, lat + 0.075), P(a, lat + 0.075));
    }
  };
  for (const e of M.edges) {
    if (!e.elev || !e.ow) continue;
    const n = e.lf, lw = e.lw;
    for (let k = 1; k < n; k++) hstrip(e, 4, e.L - 4, (k - n / 2) * lw, true);
    hstrip(e, 4, e.L - 4, n * lw / 2 + 0.1, false); hstrip(e, 4, e.L - 4, -(n * lw / 2 + 0.1), false);
  }
  const hm = HW.mesh(mats.white, { uv: false }); if (hm) { fixUp(hm.geometry); hm.renderOrder = 3; scene.add(hm); }
  // 鉄道
  const ballast = new Flat(), rails = new Flat(), rdeck = new Flat();
  for (const [h, flat] of M.rails) {
    const n = flat.length / 2;
    for (let k = 0; k < n - 1; k++) {
      const ax = flat[k * 2], az = flat[k * 2 + 1], bx = flat[k * 2 + 2], bz = flat[k * 2 + 3];
      const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1, tx = dx / L, tz = dz / L, y = h + 0.2;
      const Q = (x, z, l, yy) => [x + tz * l, yy, z - tx * l];
      ballast.quad(Q(ax, az, -1.7, y), Q(bx, bz, -1.7, y), Q(bx, bz, 1.7, y), Q(ax, az, 1.7, y));
      for (const l of [-0.75, 0.75]) rails.quad(Q(ax, az, l - 0.04, y + 0.16), Q(bx, bz, l - 0.04, y + 0.16), Q(bx, bz, l + 0.04, y + 0.16), Q(ax, az, l + 0.04, y + 0.16));
      if (h > 2) for (const s of [-1, 1]) { const A = Q(ax, az, s * 2.2, y), B = Q(bx, bz, s * 2.2, y); rdeck.quad([A[0], y - 1.4, A[2]], [B[0], y - 1.4, B[2]], B, A); }
    }
  }
  for (const [F, m] of [[ballast, new THREE.MeshStandardMaterial({ color: 0x6d655c, roughness: 1, ...off(-2) })], [rails, new THREE.MeshStandardMaterial({ color: 0x9a9a9a, metalness: 0.8, roughness: 0.35 })]]) { const me = F.mesh(m, { uv: false }); if (me) { fixUp(me.geometry); scene.add(me); } }
  const rd = rdeck.mesh(mats.deck, { uv: false, up: false, shadow: true }); if (rd) scene.add(rd);
  // 路面の文字（止まれ・最高速度）
  const dec = new Map();
  const decal = (text, x, y, z, dx, dz, w, l) => {
    if (!dec.has(text)) dec.set(text, { p: [], uv: [] });
    const D = dec.get(text), rx = -dz, rz = dx;
    const P = (s, t) => [x + rx * s + dx * t, y, z + rz * s + dz * t];
    const a = P(-w / 2, -l / 2), b = P(w / 2, -l / 2), c = P(w / 2, l / 2), d = P(-w / 2, l / 2);
    D.p.push(...a, ...b, ...c, ...a, ...c, ...d); D.uv.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
  };
  for (const lk of M.links) {
    const e = lk.e; if (e.elev || e.cls === 'service' || e.cls === 'pedestrian') continue;
    if (lk.stop) for (let k = 0; k < lk.n; k++) { const p = linkPos(lk, lk.stopS - 4.5, laneOff(lk, k), {}); decal('止まれ', p.x, 0.04, p.z, p.tx, p.tz, 2.0, 5.2); }
    if (lk.L > 110 && lk.rank >= 3 && lk.s1 - lk.s0 > 60) for (let k = 0; k < lk.n; k++) { const p = linkPos(lk, lk.s0 + (lk.s1 - lk.s0) * 0.3, laneOff(lk, k), {}); decal(String(lk.sp), p.x, 0.04, p.z, p.tx, p.tz, 1.6, 4.6); }
  }
  for (const [text, D] of dec) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(D.p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(D.uv, 2));
    const n = new Float32Array(D.p.length); for (let i = 1; i < n.length; i += 3) n[i] = 1; g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: roadTextTexture(text), transparent: true, alphaTest: 0.3, roughness: 0.7, ...off(-5) })); m.renderOrder = 4; m.receiveShadow = true;
    fixUp2(g); scene.add(m);
  }
  return out;
}
function fixUp2(g) { // UV付きの三角形を上向きに（UVも入れ替え）
  const p = g.attributes.position.array, u = g.attributes.uv.array;
  for (let t = 0, w = 0; t < p.length; t += 9, w += 6) {
    const ux = p[t + 3] - p[t], uz = p[t + 5] - p[t + 2], vx = p[t + 6] - p[t], vz = p[t + 8] - p[t + 2];
    if (uz * vx - ux * vz < 0) { for (let q = 0; q < 3; q++) { const tmp = p[t + 3 + q]; p[t + 3 + q] = p[t + 6 + q]; p[t + 6 + q] = tmp; } for (let q = 0; q < 2; q++) { const tmp = u[w + 2 + q]; u[w + 2 + q] = u[w + 4 + q]; u[w + 4 + q] = tmp; } }
  }
}
