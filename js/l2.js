// PLATEAU LOD2 建物（500m セル単位で近くだけ読み込む）
import * as THREE from 'three';
import { M } from './map.js';
import { facadeCode } from './build.js';

export class L2Manager {
  constructor(scene, tall, fac, compact = false) {
    this.photos = true; this.compact = compact;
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
    if (c?.grp) for (const mesh of c.grp.children) {
      const slot = mesh.userData.photo;
      if (!slot) continue;
      slot.users.delete(mesh);
      if (!slot.users.size) {
        this.texMats.delete(slot.id);
        slot.material?.map.dispose(); slot.material?.dispose();
      }
    }
    this.live.delete(key);
  }
  setPhotos(enabled) {
    this.photos = enabled;
    for (const slot of this.texMats.values()) this.refresh(slot);
  }
  refresh(slot) {
    for (const mesh of slot.users) mesh.material = this.photos && slot.material ? slot.material : this.fac;
  }
  attachPhoto(id, mesh) {
    let slot = this.texMats.get(id);
    if (!slot) {
      slot = { id, users: new Set(), material: null, failed: false };
      this.texMats.set(id, slot);
      const url = 'l2/' + M.l2.tex[id];
      const p = this.loader.loadAsync(url).then(tex => {
        if (this.texMats.get(id) !== slot) { tex.dispose(); return; }
        // スマホでは写真を省かず、GPUに渡す解像度を制限する。
        const img = tex.image;
        if (this.compact && Math.max(img.width,img.height)>1024) {
          const canvas = document.createElement('canvas'), k = 1024/Math.max(img.width,img.height);
          canvas.width = Math.max(1,Math.round(img.width*k)); canvas.height = Math.max(1,Math.round(img.height*k));
          canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
          tex.image = canvas;
        }
        tex.colorSpace = THREE.SRGBColorSpace; tex.flipY = false; tex.anisotropy = 4; tex.needsUpdate = true;
        // glTF由来のUVをそのまま利用。窓や店舗を上から混ぜない。
        slot.material = new THREE.MeshStandardMaterial({map:tex,roughness:0.82,flatShading:true});
        this.refresh(slot);
      }).catch(err => {
        slot.failed = true;
        console.warn('外壁画像を取得できないため生成外壁を使用',url,err);
      });
      this.pending.add(p); p.finally(()=>this.pending.delete(p));
    }
    mesh.userData.photo = slot;
    slot.users.add(mesh);
    mesh.material = this.photos && slot.material ? slot.material : this.fac;
  }
  describe(x,z) {
    if (!this.photos) return '生成外壁を表示中';
    const key = Math.floor((x+this.half)/this.C)+','+Math.floor((z+this.half)/this.C);
    if (!this.has(key)) return '現在区画は写真データなし';
    const rec = this.live.get(key);
    if (rec?.failed) return '現在区画の取得失敗';
    if (!rec?.grp) return '外壁を読み込み中';
    let ready=0, total=0, failed=0;
    for (const m of rec.grp.children) {
      const slot=m.userData.photo;
      if (!slot) continue;
      total++; if (slot.material) ready++; if (slot.failed) failed++;
    }
    return total ? '現在区画の画像 '+ready+'/'+total+' 枚'+(failed?'（取得失敗あり）':'') : '現在区画は写真データなし';
  }
  async load(key) {
    const rec = { grp: null }; this.live.set(key, rec);
    let buf;
    try {
      const j = await (await fetch('l2/' + M.l2.cells[key][0])).json();
      const bin = atob(j.b64); buf = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    } catch (e) { rec.failed = true; console.warn('建物区画の取得失敗',key,e); return; }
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
      for (let t = 0; t < ni; t += 3) {
        const a = idx[t], bb = idx[t + 1], c = idx[t + 2];
        // UVの面積がゼロの三角形は画像の一点しか参照できない。
        const hasImage = uv && M.l2.tex[tex] && (
          (uv[2*bb]-uv[2*a])*(uv[2*c+1]-uv[2*a+1]) !==
          (uv[2*c]-uv[2*a])*(uv[2*bb+1]-uv[2*a+1]));
        const gk = hasImage ? tex : -1;
        let g = groups.get(gk); if (!g) groups.set(gk, (g = { P: [], A: [], D: [], U: [] }));
        const ax = pos[a * 3] / 50 + x0, ay = pos[a * 3 + 1] / 50 + 0.12, az = pos[a * 3 + 2] / 50 + z0;
        const bx = pos[bb * 3] / 50 + x0, by = pos[bb * 3 + 1] / 50 + 0.12, bz = pos[bb * 3 + 2] / 50 + z0;
        const qx = pos[c * 3] / 50 + x0, qy = pos[c * 3 + 1] / 50 + 0.12, qz = pos[c * 3 + 2] / 50 + z0;
        const ux = bx - ax, uy = by - ay, uz = bz - az, vx = qx - ax, vy = qy - ay, vz = qz - az;
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
        let dx = 0, dz = 0;
        if (Math.abs(ny) < 0.5) { const hl = Math.hypot(nx, nz) || 1; dx = nz / hl; dz = -nx / hl; }
        g.P.push(ax, ay, az, bx, by, bz, qx, qy, qz);
        for (let k = 0; k < 3; k++) { g.A.push(seed, sty, Math.round(h * 10)); g.D.push(Math.round(dx * 127), Math.round(dz * 127)); }
        if (hasImage) g.U.push(uv[a * 2] / 65535, uv[a * 2 + 1] / 65535, uv[bb * 2] / 65535, uv[bb * 2 + 1] / 65535, uv[c * 2] / 65535, uv[c * 2 + 1] / 65535);
      }
    }
    const grp = new THREE.Group(); grp.name = 'lod2 ' + key;
    for (const [t, g] of groups) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(g.P, 3));
      geo.setAttribute('aInfo', new THREE.BufferAttribute(new Uint16Array(g.A), 3));
      geo.setAttribute('aDir', new THREE.BufferAttribute(new Int8Array(g.D), 2, true));
      if (t >= 0) geo.setAttribute('uv', new THREE.Float32BufferAttribute(g.U, 2));
      geo.computeVertexNormals(); geo.computeBoundingSphere();
      const me = new THREE.Mesh(geo, this.fac);
      if (t >= 0) this.attachPhoto(t,me);
      me.castShadow = me.receiveShadow = true;
      grp.add(me);
    }
    rec.grp = grp; this.scene.add(grp); this.tall.hide(key);
  }
}