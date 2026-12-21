// PLATEAU LOD2 建物（500m セル単位で近くだけ読み込む）
import * as THREE from 'three';
import { M } from './map.js';
import { facadeMaterial, facadeCode } from './build.js';

export class L2Manager {
  constructor(scene, tall, fac) {
    this.scene = scene; this.tall = tall; this.fac = fac;
    this.ref = new Map(); this.pending = new Set(); this.live = new Map(); this.texMats = new Map(); this.loader = new THREE.TextureLoader();
    this.half = M.half; this.C = M.l2 ? M.l2.cell : 500;
  }
  async idle() { while (this.pending.size) await Promise.all([...this.pending]); }
  has(key) { return !!(M.l2 && M.l2.cells[key]); }
  acquire(key) {
    if (!this.has(key)) return;
    const n = (this.ref.get(key) || 0) + 1; this.ref.set(key, n);
    if (n === 1) { const p = this.load(key); this.pending.add(p); p.finally(() => this.pending.delete(p)); }
  }
  release(key) {
    if (!this.has(key)) return;
    const n = (this.ref.get(key) || 0) - 1;
    if (n > 0) { this.ref.set(key, n); return; }
    this.ref.delete(key);
    const c = this.live.get(key);
    if (c && c.grp) { this.scene.remove(c.grp); c.grp.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); this.tall.show(key); }
    this.live.delete(key);
  }
  roofMat(t) {
    if (t == null) return this.fac;
    let m = this.texMats.get(t);
    if (!m) {
      const tex = this.loader.load('l2/' + M.l2.tex[t]); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.flipY = false;
      m = facadeMaterial(tex); this.texMats.set(t, m);
    }
    return m;
  }
  async load(key) {
    const rec = { grp: null }; this.live.set(key, rec);
    let buf;
    try {
      const j = await (await fetch('l2/' + M.l2.cells[key][0])).json();
      const bin = atob(j.b64); buf = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    } catch (e) { return; }
    if (this.live.get(key) !== rec) return; // 途中で不要になった
    const [ix, iz] = key.split(',').map(Number), x0 = -this.half + (ix + 0.5) * this.C, z0 = -this.half + (iz + 0.5) * this.C;
    const dv = new DataView(buf.buffer); let o = 0;
    const nb = dv.getUint32(o, true); o += 4;
    const groups = new Map(); // tex → {P, A, D, U}
    for (let b = 0; b < nb; b++) {
      const use = dv.getUint8(o), tex = dv.getUint16(o + 1, true), nv = dv.getUint32(o + 3, true), ni = dv.getUint32(o + 7, true); o += 11;
      const pos = new Int16Array(buf.slice(o, o + nv * 6).buffer); o += nv * 6;
      let uv = null; if (tex !== 65535) { uv = new Uint16Array(buf.slice(o, o + nv * 4).buffer); o += nv * 4; }
      const idx = nv < 65536 ? new Uint16Array(buf.slice(o, o + ni * 2).buffer) : new Uint32Array(buf.slice(o, o + ni * 4).buffer); o += ni * (nv < 65536 ? 2 : 4);
      // 建物の代表点と高さ
      let cx = 0, cz = 0, h = 0; for (let v = 0; v < nv; v++) { cx += pos[v * 3]; cz += pos[v * 3 + 2]; h = Math.max(h, pos[v * 3 + 1]); }
      cx = x0 + cx / nv / 50; cz = z0 + cz / nv / 50; h /= 50;
      const seed = (Math.abs(Math.sin(cx * 12.9898 + cz * 78.233)) * 43758.5453 % 1) * 255 | 0;
      const sty = facadeCode({ u: use, h, cx, cz });
      const gk = tex === 65535 ? -1 : tex;
      let g = groups.get(gk); if (!g) groups.set(gk, (g = { P: [], A: [], D: [], U: [] }));
      for (let t = 0; t < ni; t += 3) {
        const a = idx[t], bb = idx[t + 1], c = idx[t + 2];
        const ax = pos[a * 3] / 50 + x0, ay = pos[a * 3 + 1] / 50 + 0.12, az = pos[a * 3 + 2] / 50 + z0;
        const bx = pos[bb * 3] / 50 + x0, by = pos[bb * 3 + 1] / 50 + 0.12, bz = pos[bb * 3 + 2] / 50 + z0;
        const qx = pos[c * 3] / 50 + x0, qy = pos[c * 3 + 1] / 50 + 0.12, qz = pos[c * 3 + 2] / 50 + z0;
        const ux = bx - ax, uy = by - ay, uz = bz - az, vx = qx - ax, vy = qy - ay, vz = qz - az;
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
        let dx = 0, dz = 0;
        if (Math.abs(ny) < 0.5) { const hl = Math.hypot(nx, nz) || 1; dx = nz / hl; dz = -nx / hl; }
        g.P.push(ax, ay, az, bx, by, bz, qx, qy, qz);
        for (let k = 0; k < 3; k++) { g.A.push(seed, sty, Math.round(h * 10)); g.D.push(Math.round(dx * 127), Math.round(dz * 127)); }
        if (uv) g.U.push(uv[a * 2] / 65535, uv[a * 2 + 1] / 65535, uv[bb * 2] / 65535, uv[bb * 2 + 1] / 65535, uv[c * 2] / 65535, uv[c * 2 + 1] / 65535);
      }
    }
    const grp = new THREE.Group(); grp.name = 'lod2 ' + key;
    for (const [t, g] of groups) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(g.P, 3));
      geo.setAttribute('aInfo', new THREE.BufferAttribute(new Uint16Array(g.A), 3));
      geo.setAttribute('aDir', new THREE.BufferAttribute(new Int8Array(g.D), 2, true));
      if (t >= 0) geo.setAttribute('aUv', new THREE.Float32BufferAttribute(g.U, 2));
      geo.computeVertexNormals(); geo.computeBoundingSphere();
      const me = new THREE.Mesh(geo, this.roofMat(t >= 0 ? t : null)); me.castShadow = me.receiveShadow = true;
      grp.add(me);
    }
    rec.grp = grp; this.scene.add(grp); this.tall.hide(key);
  }
}