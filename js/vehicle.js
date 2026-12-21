// 自車: 車両運動（エンジン・変速・タイヤ）・衝突（剛体インパルス）・損傷（変形・部品脱落・ガラス破損）
import * as THREE from 'three';
import { SPECS, defaultPerf } from './carspecs.js';
import { buildCar, wheelGeo, deform } from './carmodel.js';
import { surfaceAt, nearestElevated, M } from './map.js';
import { clamp } from './util.js';

const G = 9.81;
// 共通マテリアル
export function carMaterials() {
  return {
    glass: new THREE.MeshPhysicalMaterial({ color: 0x0c1218, metalness: 0.2, roughness: 0.04, transparent: true, opacity: 0.62, clearcoat: 1, envMapIntensity: 1.6 }),
    glassOpaque: new THREE.MeshStandardMaterial({ color: 0x0b1117, metalness: 0.9, roughness: 0.06 }),
    shattered: new THREE.MeshStandardMaterial({ color: 0xc8d2da, metalness: 0.1, roughness: 0.55, transparent: true, opacity: 0.82 }),
    trim: new THREE.MeshStandardMaterial({ color: 0x0d0d0e, roughness: 0.45, metalness: 0.2 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x121212, roughness: 0.85 }),
    grille: new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.35, metalness: 0.6 }),
    plate: new THREE.MeshStandardMaterial({ color: 0xf1f0e6, roughness: 0.5, emissive: 0xffffff, emissiveIntensity: 0 }),
    tire: new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.92 }),
    rim: new THREE.MeshStandardMaterial({ color: 0xb9bdc3, metalness: 0.9, roughness: 0.28 }),
    interior: new THREE.MeshStandardMaterial({ color: 0x1d1e20, roughness: 0.9 }),
    seat: new THREE.MeshStandardMaterial({ color: 0x2a2724, roughness: 0.95 }),
    deco: {
      lantern: new THREE.MeshStandardMaterial({ color: 0xfff1c6, emissive: 0xffd27a, emissiveIntensity: 0.4, roughness: 0.4 }),
      lightbar: new THREE.MeshBasicMaterial({ color: 0x551010 }),
      busstripe: new THREE.MeshStandardMaterial({ color: 0x2f8a3c, roughness: 0.45 }),
      box: new THREE.MeshStandardMaterial({ color: 0xd8dadd, roughness: 0.35, metalness: 0.65 }),
    },
  };
}

// ガラスを前・後・左・右に分割
function splitGlass(geo, sp) {
  const p = geo.attributes.position, idx = geo.index.array;
  const parts = { front: [], rear: [], left: [], right: [] };
  for (let t = 0; t < idx.length; t += 3) {
    let cx = 0, cz = 0;
    for (let k = 0; k < 3; k++) { cx += p.getX(idx[t + k]); cz += p.getZ(idx[t + k]); }
    cx /= 3; cz /= 3;
    const ws = sp.zones.ws, rw = sp.zones.rw;
    const key = cz >= ws[0] - 0.02 && Math.abs(cx) < sp.W * 0.42 ? 'front' : (cz <= rw[1] + 0.02 && Math.abs(cx) < sp.W * 0.4) || cz < -sp.L / 2 + 0.3 ? 'rear' : cx > 0 ? 'left' : 'right';
    parts[key].push(idx[t], idx[t + 1], idx[t + 2]);
  }
  const out = {};
  for (const k in parts) { if (!parts[k].length) continue; const g = new THREE.BufferGeometry(); g.setAttribute('position', p.clone()); g.setIndex(parts[k]); g.computeVertexNormals(); out[k] = g; }
  return out;
}

export class PlayerCar {
  constructor(scene, mats, fx) {
    this.scene = scene; this.mats = mats; this.fx = fx;
    this.group = new THREE.Group(); this.body = new THREE.Group(); this.group.add(this.body);
    scene.add(this.group);
    this.paint = new THREE.MeshPhysicalMaterial({ color: 0xe9e8e3, metalness: 0.45, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.04 });
    this.headMat = new THREE.MeshStandardMaterial({ color: 0xdfe6ee, metalness: 0.7, roughness: 0.08, emissive: 0xffffff, emissiveIntensity: 0 });
    this.tailMat = new THREE.MeshStandardMaterial({ color: 0x8a0d0d, roughness: 0.2, emissive: 0xff1010, emissiveIntensity: 0 });
    this.ambLMat = new THREE.MeshStandardMaterial({ color: 0xc87000, roughness: 0.25, emissive: 0xff9000, emissiveIntensity: 0 });
    this.ambRMat = this.ambLMat.clone();
    this.type = null; this.perf = null;
    this.events = [];
  }
  // 車種を作る（作り直し＝修理）
  build(type, keepPerf = false) {
    if (!keepPerf || this.type !== type) this.perf = defaultPerf(type);
    this.type = type; this.sp = SPECS[type];
    for (const c of [...this.body.children]) { this.body.remove(c); }
    for (const w of this.wheels || []) this.group.remove(w.pivot);
    if (this.interior) this.group.remove(this.interior);
    const car = buildCar(type, true); this.car = car;
    const M2 = this.mats;
    const add = (g, m, sh = true) => { if (!g) return null; const me = new THREE.Mesh(g, m); me.castShadow = sh; me.receiveShadow = true; this.body.add(me); return me; };
    this.meshes = [];
    const reg = (me) => { if (me) this.meshes.push(me); return me; };
    reg(add(car.geos.paint, this.paint));
    this.glass = {};
    if (car.geos.glass) { const gl = splitGlass(car.geos.glass, this.sp); for (const k in gl) this.glass[k] = reg(add(gl[k], M2.glass, false)); }
    for (const [k, m] of [['trim', M2.trim], ['grille', M2.grille], ['plate', M2.plate], ['dark', M2.dark], ['head', this.headMat], ['tail', this.tailMat], ['ambL', this.ambLMat], ['ambR', this.ambRMat]]) reg(add(car.geos[k], m, k === 'dark' || k === 'trim'));
    if (car.geos.deco) reg(add(car.geos.deco, this.sp.deco ? M2.deco[this.sp.deco] : M2.deco.box));
    this.parts = {};
    for (const k in car.detach) if (car.detach[k]) this.parts[k] = { mesh: reg(add(car.detach[k], this.paint)), on: true };
    // ホイール
    const wg = wheelGeo(this.sp.wr, this.sp.tw, true);
    this.wheels = car.wheels.map((w) => {
      const pivot = new THREE.Group(); pivot.position.set(w.x, w.y, w.z);
      const spin = new THREE.Group(); pivot.add(spin);
      const t = new THREE.Mesh(wg.tire, M2.tire), r = new THREE.Mesh(wg.rim, M2.rim);
      t.castShadow = true; r.castShadow = true;
      if (w.side < 0) { t.rotation.y = Math.PI; r.rotation.y = Math.PI; }
      spin.add(t, r); this.group.add(pivot);
      return { ...w, pivot, spin, toe: 0, camber: 0, on: true };
    });
    // 室内
    this.interior = new THREE.Group();
    const sp = this.sp, belt = (sp.zones.ws[0]), I = M2.interior;
    const ib = (w, h, d, x, y, z, m = I, rx = 0) => { const me = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); me.position.set(x, y, z); me.rotation.x = rx; this.interior.add(me); return me; };
    const zDash = sp.zones.ws[0] - 0.12, yBelt = 0.25 + sp.clear + (sp.cab ? 0.8 : 0.55);
    this.seatY = yBelt - 0.05;
    ib(sp.W - 0.2, 0.22, 0.5, 0, yBelt - 0.02, zDash, I, -0.08);
    for (const sx of [-1, 1]) { ib(0.5, 0.12, 0.5, sx * 0.38 - (sx < 0 ? 0 : 0), yBelt - 0.42, zDash - 0.85, M2.seat); ib(0.5, 0.65, 0.12, sx * 0.38, yBelt - 0.08, zDash - 1.12, M2.seat, -0.15); }
    if (sp.L > 4) ib(sp.W - 0.3, 0.6, 0.15, 0, yBelt - 0.12, zDash - 1.95, M2.seat, -0.12);
    this.steerWheel = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.024, 8, 28), I);
    this.steerWheel.position.set(-0.38, yBelt + 0.0, zDash - 0.32); this.steerWheel.rotation.x = -0.5;
    const sp2 = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.035, 0.02), I); this.steerWheel.add(sp2);
    this.interior.add(this.steerWheel);
    this.group.add(this.interior);
    this.eye = new THREE.Vector3(-0.38, yBelt + 0.42, zDash - 0.95);
    // 状態
    this.dmg = { front: 0, rear: 0, left: 0, right: 0, engine: 1, total: 0 };
    this.lightsBroken = { head: false, tail: false };
    this.pending = null; this.lastDeform = 0;
    this.Iz = this.perf.mass * (sp.L * sp.L + sp.W * sp.W) / 12;
  }
  place(x, z, yaw, y = 0) {
    Object.assign(this, { x, z, y, yaw, vx: 0, vz: 0, r: 0, vy: 0, gear: 1, rpm: 900, throttle: 0, brake: false, steer: 0, blink: null, ax: 0, lastSurfY: y, revHold: 0, shiftT: 0, spin: false, airborne: false });
  }
  get speed() { return Math.hypot(this.vx, this.vz); }
  get u() { return this.vx * Math.sin(this.yaw) + this.vz * Math.cos(this.yaw); }

  engineTorque(rpm) {
    const p = this.perf, x = rpm / p.peakRpm;
    let s = x < 1 ? 0.6 + 0.4 * Math.sin(Math.min(1, x) * Math.PI / 2) : Math.max(0.5, 1 - 0.45 * Math.pow((x - 1) / Math.max(0.2, p.redline / p.peakRpm - 1), 1.4));
    const boost = p.turbo * 0.32 * clamp((rpm - 1400) / 1600, 0, 1);
    return p.torque * s * (1 + boost) / (1 + p.turbo * 0.32);
  }
  ratio(g = this.gear) {
    const p = this.perf;
    if (g > 0) return p.gears[Math.min(g, p.gears.length) - 1] * p.gearScale * p.final;
    if (g < 0) return 3.3 * p.gearScale * p.final;
    return 0;
  }
  maxPowerPS() {
    let best = 0;
    for (let rpm = 1000; rpm <= this.perf.redline; rpm += 100) best = Math.max(best, this.engineTorque(rpm) * rpm * 2 * Math.PI / 60);
    return best / 735.5;
  }

  // 1ステップの物理
  step(dt, inp, wet) {
    if (!(dt > 1e-6)) return;
    const p = this.perf, sp = this.sp, m = p.mass;
    const L = sp.wb, a = L * (1 - p.weightF), b = L * p.weightF;
    const sn = Math.sin(this.yaw), cs = Math.cos(this.yaw);
    let u = this.vx * sn + this.vz * cs, v = this.vx * cs - this.vz * sn;
    // ステアリング
    const steerIn = typeof inp.steer === 'number' ? inp.steer : (inp.left ? 1 : 0) - (inp.right ? 1 : 0);
    const lock = p.steer * Math.PI / 180;
    const maxS = lock / (1 + u * u / 700);
    this.steer += clamp(steerIn * maxS - this.steer, -(steerIn ? 1.7 : 2.6) * dt, (steerIn ? 1.7 : 2.6) * dt);
    const pull = (this.wheels[0].toe + this.wheels[1].toe) * 0.5;
    const delta = this.steer + pull;
    // 変速
    const absU = Math.abs(u);
    let thr = 0, brk = 0;
    if (p.trans === 'AT') {
      if (this.gear >= 1) {
        if (inp.up) thr = 1;
        if (inp.down) { if (u > 0.4) brk = 1; else { brk = 1; this.revHold += dt; if (this.revHold > 0.4 && absU < 0.4) { this.gear = -1; this.revHold = 0; } } } else this.revHold = 0;
      } else {
        if (inp.down) thr = 1;
        if (inp.up) { if (u < -0.4) brk = 1; else { brk = 1; this.revHold += dt; if (this.revHold > 0.3 && absU < 0.4) { this.gear = 1; this.revHold = 0; } } } else this.revHold = 0;
      }
      // 自動変速
      if (this.gear >= 1 && this.shiftT <= 0) {
        const up = thr > 0.5 ? p.redline * 0.93 : p.peakRpm * 0.9 + 600;
        const rpmNow = absU / sp.wr * this.ratio() * 60 / (2 * Math.PI);
        if (rpmNow > up && this.gear < p.gears.length) { this.gear++; this.shiftT = 0.35; }
        else if (this.gear > 1) { const dn = absU / sp.wr * this.ratio(this.gear - 1) * 60 / (2 * Math.PI); if (dn < (thr > 0.5 ? p.redline * 0.7 : p.peakRpm * 0.55)) { this.gear--; this.shiftT = 0.3; } }
      }
    } else {
      if (inp.up) thr = 1; if (inp.down) brk = 1;
      if (inp.shiftUp) { if (this.gear < p.gears.length) { this.gear = this.gear === -1 ? 0 : this.gear + 1; this.shiftT = 0.25; } inp.shiftUp = false; }
      if (inp.shiftDown) { if (this.gear > -1) { this.gear = this.gear === 1 ? 0 : this.gear - 1; if (this.gear === 0 && absU > 2) this.gear = 1; this.shiftT = 0.25; } inp.shiftDown = false; }
    }
    if (this.shiftT > 0) { this.shiftT -= dt; thr *= 0.25; }
    this.throttle = thr; this.brake = brk > 0 || inp.space;
    // エンジン
    const ratio = this.ratio();
    let wheelRpm = absU / sp.wr * ratio * 60 / (2 * Math.PI);
    const idle = p.idle || 750;
    let rpm = ratio ? Math.max(wheelRpm, idle + thr * (absU < 3 ? 2200 : 0) * (1 - absU / 3)) : idle + thr * (p.redline - idle);
    rpm = Math.min(rpm, p.redline * 1.02);
    this.rpm += (rpm - this.rpm) * Math.min(1, dt * 12);
    let Te = this.engineTorque(this.rpm) * thr * this.dmg.engine;
    if (this.rpm >= p.redline) Te = 0;
    if (thr < 0.05 && ratio) Te = -0.07 * p.torque * (this.rpm / p.redline);
    let Fdrive = ratio ? Te * ratio * 0.88 / sp.wr * Math.sign(this.gear) : 0;
    // クリープ
    if (p.trans === 'AT' && thr === 0 && brk === 0 && !inp.space && absU < 1.8 && this.gear !== 0) Fdrive += m * 0.65 * Math.sign(this.gear) * (1 - absU / 1.8);
    // 荷重
    const down = p.down * 0.6 * u * u;
    const hcg = 0.5;
    const dF = clamp(m * this.ax * hcg / L, -m * G * 0.35, m * G * 0.35);
    const Fzf = m * G * p.weightF + down * 0.45 - dF, Fzr = m * G * (1 - p.weightF) + down * 0.55 + dF;
    const mu = p.grip * (wet ? 0.72 : 1);
    const shF = p.drive === 'FF' ? 1 : p.drive === 'FR' ? 0 : 0.4;
    let Fxf = Fdrive * shF, Fxr = Fdrive * (1 - shF);
    const Fb = p.brake * brk * (absU > 0.15 ? -Math.sign(u) : 0);
    Fxf += Fb * 0.66; Fxr += Fb * 0.34;
    let hand = inp.space ? 1 : 0;
    if (hand) Fxr += -Math.sign(u) * mu * Fzr * 0.85 * (absU > 0.2 ? 1 : 0);
    const lf = mu * Fzf, lr = mu * Fzr;
    if (p.tcs === 'ON' && Fdrive !== 0) {
      const df = Fdrive * shF, dr = Fdrive * (1 - shF);
      const k = Math.min(1, shF > 0 ? lf * 0.96 / Math.abs(df || 1) : 1, shF < 1 ? lr * 0.96 / Math.abs(dr || 1) : 1);
      if (k < 1) { Fxf -= df * (1 - k); Fxr -= dr * (1 - k); this.tcsOn = true; } else this.tcsOn = false;
    }
    this.spin = Math.abs(Fxr) > lr * 1.02 || Math.abs(Fxf) > lf * 1.02;
    Fxf = clamp(Fxf, -lf, lf); Fxr = clamp(Fxr, -lr, lr);
    // 横力（摩擦円）
    const Fyfm = Math.sqrt(Math.max(0, lf * lf - Fxf * Fxf)) + 1, Fyrm = Math.sqrt(Math.max(0, lr * lr - Fxr * Fxr)) * (hand ? 0.35 : 1) * (this.spin && shF < 1 ? 0.55 : 1) + 1;
    let Fyf = 0, Fyr = 0;
    const uu = Math.max(absU, 0.6);
    const af = Math.atan2(v + a * this.r, uu) - delta * Math.sign(u || 1), ar = Math.atan2(v - b * this.r, uu);
    Fyf = -Fyfm * Math.tanh(af * 11 * Fzf / Fyfm); Fyr = -Fyrm * Math.tanh(ar * 12 * Fzr / Fyrm);
    const drag = 0.5 * 1.2 * p.cd * 2.3 * u * Math.abs(u), roll = absU > 0.05 ? 0.013 * m * G * Math.sign(u) : 0;
    const cd = Math.cos(delta), sd = Math.sin(delta);
    let du = (Fxf * cd - Fyf * sd + Fxr - drag - roll) / m + v * this.r;
    let dv = (Fyf * cd + Fxf * sd + Fyr) / m - u * this.r;
    let dr = (a * (Fyf * cd + Fxf * sd) - b * Fyr) / this.Iz;
    const u0 = u;
    u += du * dt; v += dv * dt; this.r += dr * dt;
    if ((brk || hand) && u0 * u < 0 && Math.abs(Fdrive) < 1) u = 0;
    if (absU < 0.05 && !thr && (brk || hand)) u = 0;
    // 低速では運動学モデルへ
    const k = clamp((absU - 1.0) / 3, 0, 1);
    const rKin = u * Math.tan(delta) / L;
    this.r = this.r * k + rKin * (1 - k);
    v = v * k + (rKin * b) * (1 - k) * 0;
    this.ax = (u - u0) / dt;
    this.yaw += this.r * dt;
    const s2 = Math.sin(this.yaw), c2 = Math.cos(this.yaw);
    this.vx = u * s2 + v * c2; this.vz = u * c2 - v * s2;
    this.x += this.vx * dt; this.z += this.vz * dt;
    this.slipAngle = Math.atan2(v, Math.max(1, absU));
  }

  // ---------- 衝突 ----------
  circles() {
    const sn = Math.sin(this.yaw), cs = Math.cos(this.yaw), sp = this.sp, r = sp.W / 2, n = sp.L > 5 ? 4 : 3, out = [];
    for (let i = 0; i < n; i++) { const t = (i / (n - 1) - 0.5) * (sp.L - sp.W); out.push([this.x + sn * t, this.z + cs * t, r]); }
    return out;
  }
  // 静的物体へのインパルス
  hitStatic(px, pz, nx, nz, pen, kind = 0) {
    this.x += nx * pen; this.z += nz * pen;
    const rx = px - this.x, rz = pz - this.z, w = this.r;
    const vpx = this.vx + w * rz, vpz = this.vz - w * rx;
    const vn = vpx * nx + vpz * nz;
    if (vn >= 0) return 0;
    const m = this.perf.mass, I = this.Iz, c = rz * nx - rx * nz;
    const e = 0.12, j = -(1 + e) * vn / (1 / m + c * c / I);
    this.vx += j * nx / m; this.vz += j * nz / m; this.r += c * j / I;
    // 摩擦
    const tx = -nz, tz = nx, vt = vpx * tx + vpz * tz, ct = rz * tx - rx * tz;
    let jt = -vt / (1 / m + ct * ct / I); jt = clamp(jt, -0.35 * j, 0.35 * j);
    this.vx += jt * tx / m; this.vz += jt * tz / m; this.r += ct * jt / I;
    this.impact(px, pz, nx, nz, j, Math.abs(vt), kind);
    return j;
  }
  // 衝撃 → 損傷
  impact(px, pz, nx, nz, j, slide, kind) {
    const dv = j / this.perf.mass;
    if (dv > 0.6 || slide > 3) this.fx.sparks(px, this.y + 0.5, pz, Math.min(30, 4 + dv * 6 + slide));
    if (dv > 1.0) this.events.push({ crash: dv, x: px, z: pz });
    if (dv < 0.9) return;
    const sn = Math.sin(this.yaw), cs = Math.cos(this.yaw);
    const rx = px - this.x, rz = pz - this.z;
    const lx = rx * cs - rz * sn, lz = rx * sn + rz * cs; // ローカル: x=左, z=前
    const dnx = nx * cs - nz * sn, dnz = nx * sn + nz * cs;
    const depth = clamp((dv - 0.9) * 0.05, 0, 0.5);
    const P = this.pending || { x: 0, z: 0, dx: 0, dz: 0, depth: 0 };
    if (depth > P.depth) Object.assign(P, { x: lx, z: lz, dx: dnx, dz: dnz, depth });
    this.pending = P;
  }
  applyDamage() {
    const P = this.pending; if (!P) return; this.pending = null;
    const sp = this.sp;
    // 接触点を車体表面の高さへ
    const c = { x: clamp(P.x, -sp.W / 2, sp.W / 2), y: 0.55, z: clamp(P.z, -sp.L / 2, sp.L / 2) };
    const d = { x: P.dx, y: 0, z: P.dz };
    const radius = 0.45 + P.depth * 1.8;
    const geos = this.meshes.filter((me) => me.parent === this.body).map((me) => me.geometry);
    deform(geos, c, d, P.depth, radius, Math.random() + 0.5);
    const D = this.dmg;
    const zone = c.z > sp.L / 2 - 0.9 ? 'front' : c.z < -sp.L / 2 + 0.8 ? 'rear' : c.x > 0 ? 'left' : 'right';
    D[zone] += P.depth; D.total += P.depth;
    if (zone === 'front') D.engine = clamp(1 - D.front * 1.6, 0.15, 1);
    // 部品の脱落
    const drop = (k, cond) => { const pt = this.parts[k]; if (pt && pt.on && cond) { pt.on = false; this.detach(pt.mesh, d); } };
    drop('bumperF', D.front > 0.2 || (zone === 'front' && P.depth > 0.14));
    drop('bumperR', D.rear > 0.2 || (zone === 'rear' && P.depth > 0.14));
    const zM = sp.zones.ws[0];
    drop('mirrorL', c.x > 0 && Math.abs(c.z - zM) < 0.9 && P.depth > 0.03);
    drop('mirrorR', c.x < 0 && Math.abs(c.z - zM) < 0.9 && P.depth > 0.03);
    // ガラス
    const brk = (k, cond) => { const g = this.glass[k]; if (g && cond && g.material !== this.mats.shattered) { g.material = this.mats.shattered; const wp = this.body.localToWorld(new THREE.Vector3(c.x, 1.0, c.z)); this.fx.shards(wp.x, wp.y, wp.z, 40); this.events.push({ glass: true }); } };
    brk('front', D.front > 0.24 || (zone === 'front' && P.depth > 0.2));
    brk('rear', D.rear > 0.22);
    brk('left', D.left > 0.12 && Math.abs(c.z) < sp.L / 2 - 0.6);
    brk('right', D.right > 0.12 && Math.abs(c.z) < sp.L / 2 - 0.6);
    if (D.front > 0.14) this.lightsBroken.head = true;
    if (D.rear > 0.14) this.lightsBroken.tail = true;
    // ホイールのアライメント
    for (const w of this.wheels) {
      if (Math.abs(c.z - w.z) < 0.75 && Math.sign(c.x) === w.side && Math.abs(c.x) > sp.W / 2 - 0.45 && P.depth > 0.05) {
        w.toe = clamp(w.toe + P.depth * 0.5 * (w.front ? -w.side : w.side), -0.22, 0.22); w.camber = clamp(w.camber + P.depth * 0.8, 0, 0.3);
      }
    }
  }
  detach(mesh, d) {
    const wq = new THREE.Quaternion();
    mesh.geometry.computeBoundingBox();
    const c = mesh.geometry.boundingBox.getCenter(new THREE.Vector3());
    const wp = mesh.localToWorld(c.clone());
    mesh.geometry = mesh.geometry.clone(); mesh.geometry.translate(-c.x, -c.y, -c.z);
    mesh.getWorldQuaternion(wq);
    this.body.remove(mesh);
    this.meshes = this.meshes.filter((x) => x !== mesh);
    this.fx.debris(mesh, wp, wq, this.vx * 0.8 + (Math.random() - 0.5) * 2, 1.5 + Math.random() * 2, this.vz * 0.8 + (Math.random() - 0.5) * 2);
    this.events.push({ part: true });
  }

  // ---------- 1フレームの更新 ----------
  update(dt, inp, world, traffic) {
    if (!(dt > 1e-5)) return;
    const wet = world.wet;
    const sub = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / sub;
    for (let i = 0; i < sub; i++) {
      this.step(h, inp, wet);
      this.collideWorld();
      traffic.collidePlayer(this);
    }
    if (this.pending && performance.now() - this.lastDeform > 60) { this.lastDeform = performance.now(); this.applyDamage(); }
    // 高さ・姿勢
    const sn = Math.sin(this.yaw), cs = Math.cos(this.yaw), sp = this.sp;
    const s = surfaceAt(this.x, this.z, this.y);
    let ty = s.y;
    if (!s.onRoad && this.y > 2.5) ty = this.y; // 高架の外（壁で押し戻される前）
    this.onRoad = s.onRoad; this.roadEdge = s.e; this.roadS = s.s; this.roadLat = s.lat; this.roadT = [s.tx, s.tz];
    if (ty < this.y - 0.8) { this.vy -= G * dt; this.y = Math.max(ty, this.y + this.vy * dt); if (this.y === ty) { if (this.vy < -5) this.impact(this.x, this.z, 0, 0, this.perf.mass * -this.vy * 0.3, 0, 0); this.vy = 0; } }
    else { this.y += (ty - this.y) * Math.min(1, dt * 14); this.vy = 0; }
    const yf = surfaceAt(this.x + sn * sp.wb / 2, this.z + cs * sp.wb / 2, this.y).y, yr = surfaceAt(this.x - sn * sp.wb / 2, this.z - cs * sp.wb / 2, this.y).y;
    const slope = s.onRoad || this.y < 1 ? Math.atan2(yf - yr, sp.wb) : 0;
    const latA = this.u * this.r;
    this.rollV = (this.rollV || 0) + (clamp(-latA * 0.008, -0.06, 0.06) - (this.rollV || 0)) * Math.min(1, dt * 6);
    this.pitchV = (this.pitchV || 0) + (clamp(-this.ax * 0.005, -0.04, 0.05) - (this.pitchV || 0)) * Math.min(1, dt * 6);
    this.group.position.set(this.x, this.y, this.z);
    this.group.rotation.set(0, 0, 0); this.group.rotateY(this.yaw); this.group.rotateX(-slope);
    this.body.rotation.set(this.pitchV, 0, this.rollV);
    for (const w of this.wheels) {
      w.spin.rotation.x += this.u * dt / w.r * (w.side > 0 ? 1 : 1);
      w.pivot.rotation.set(0, (w.front ? this.steer : 0) + w.toe, w.camber * w.side);
    }
    this.steerWheel.rotation.z = -this.steer * 6;
  }
  collideWorld() {
    const ground = this.y < 2.5;
    for (const [cx, cz, rr] of this.circles()) {
      // 高架のガードレール
      if (!ground) {
        const s = surfaceAt(cx, cz, this.y);
        if (!s.onRoad) {
          const ne = nearestElevated(cx, cz, this.y);
          if (ne) { const pen = ne.d + 0.3; this.hitStatic(cx - ne.nx * rr, cz - ne.nz * rr, -ne.nx, -ne.nz, Math.max(0, pen), 3); }
        }
        continue;
      }
      const ks = new Set();
      for (const ox of [-rr, rr]) for (const oz of [-rr, rr]) ks.add(M.gk(Math.floor((cx + ox) / M.WG), Math.floor((cz + oz) / M.WG)));
      let onRoad = null;
      for (const k of ks) {
        const ws = M.walls.get(k); if (!ws) continue;
        for (const w of ws) {
          const [x0, z0, x1, z1, kind] = w;
          if (kind === 1) { if (onRoad === null) onRoad = surfaceAt(cx, cz, this.y).onRoad; if (onRoad) continue; }
          const dx = x1 - x0, dz = z1 - z0, L2 = dx * dx + dz * dz || 1e-9;
          const t = clamp(((cx - x0) * dx + (cz - z0) * dz) / L2, 0, 1);
          const qx = x0 + dx * t, qz = z0 + dz * t;
          let nx = cx - qx, nz = cz - qz; const d = Math.hypot(nx, nz);
          if (d >= rr || d < 1e-5) continue;
          nx /= d; nz /= d;
          this.hitStatic(qx, qz, nx, nz, rr - d, kind);
        }
      }
    }
  }
  // ライト類
  lights(night, time) {
    const ph = Math.floor(time * 2.7) % 2 === 0, bl = this.blink;
    const onL = ph && (bl === 'L' || bl === 'H'), onR = ph && (bl === 'R' || bl === 'H');
    this.headMat.emissiveIntensity = this.lightsBroken.head ? 0 : night * 2.5;
    this.tailMat.emissiveIntensity = this.lightsBroken.tail ? 0 : this.brake ? 2.2 : night * 0.8;
    this.ambLMat.emissiveIntensity = onL ? 2.4 : 0; this.ambRMat.emissiveIntensity = onR ? 2.4 : 0;
    return { onL, onR };
  }
}

// ---------- エフェクト（火花・ガラス片・煙・脱落部品） ----------
export class FX {
  constructor(scene, glowTex) {
    this.scene = scene;
    const N = 900;
    this.N = N; this.pos = new Float32Array(N * 3); this.col = new Float32Array(N * 3); this.size = new Float32Array(N); this.nightOnly = new Float32Array(N);
    this.vel = new Float32Array(N * 3); this.life = new Float32Array(N); this.kind = new Uint8Array(N); this.i = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('nightOnly', new THREE.BufferAttribute(this.nightOnly, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    this.geo = g;
    this.debrisList = [];
    // 煙（通常ブレンド）
    const sg = new THREE.BufferGeometry(); this.SN = 160;
    this.spos = new Float32Array(this.SN * 3); this.ssize = new Float32Array(this.SN); this.salpha = new Float32Array(this.SN); this.svel = new Float32Array(this.SN * 3); this.slife = new Float32Array(this.SN); this.si = 0;
    sg.setAttribute('position', new THREE.BufferAttribute(this.spos, 3).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('size', new THREE.BufferAttribute(this.ssize, 1).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('alpha', new THREE.BufferAttribute(this.salpha, 1).setUsage(THREE.DynamicDrawUsage));
    sg.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    this.smoke = new THREE.Points(sg, new THREE.ShaderMaterial({
      uniforms: { map: { value: glowTex }, uScale: { value: 600 }, uCol: { value: new THREE.Color(0x777777) } }, transparent: true, depthWrite: false,
      vertexShader: 'attribute float size; attribute float alpha; uniform float uScale; varying float vA; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); vA = alpha; gl_PointSize = size*uScale/max(-mv.z,0.3); gl_Position = projectionMatrix*mv; }',
      fragmentShader: 'uniform sampler2D map; uniform vec3 uCol; varying float vA; void main(){ float t = texture2D(map, gl_PointCoord).r; gl_FragColor = vec4(uCol, t*vA); }',
    }));
    this.smoke.frustumCulled = false; scene.add(this.smoke);
  }
  emit(x, y, z, vx, vy, vz, life, r, g, b, s, kind) {
    const i = this.i; this.i = (this.i + 1) % this.N;
    this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3); this.col.set([r, g, b], i * 3); this.size[i] = s; this.life[i] = life; this.kind[i] = kind;
  }
  sparks(x, y, z, n) { for (let k = 0; k < n; k++) this.emit(x, y, z, (Math.random() - 0.5) * 8, Math.random() * 4, (Math.random() - 0.5) * 8, 0.25 + Math.random() * 0.35, 3, 1.6, 0.4, 0.25, 0); }
  shards(x, y, z, n) { for (let k = 0; k < n; k++) this.emit(x, y, z, (Math.random() - 0.5) * 5, Math.random() * 3, (Math.random() - 0.5) * 5, 1.2 + Math.random(), 0.7, 0.8, 0.9, 0.12, 1); }
  puff(x, y, z, dark) {
    const i = this.si; this.si = (this.si + 1) % this.SN;
    this.spos.set([x, y, z], i * 3); this.svel.set([(Math.random() - 0.5) * 0.6, 1 + Math.random() * 0.8, (Math.random() - 0.5) * 0.6], i * 3); this.slife[i] = 2.2; this.ssize[i] = 0.6; this.salpha[i] = dark ? 0.55 : 0.35;
  }
  debris(mesh, pos, quat, vx, vy, vz) {
    this.scene.add(mesh); mesh.position.copy(pos); mesh.quaternion.copy(quat);
    this.debrisList.push({ mesh, vx, vy, vz, wx: (Math.random() - 0.5) * 6, wy: (Math.random() - 0.5) * 6, wz: (Math.random() - 0.5) * 6, rest: false });
    if (this.debrisList.length > 40) { const d = this.debrisList.shift(); this.scene.remove(d.mesh); }
  }
  clearDebris() { for (const d of this.debrisList) this.scene.remove(d.mesh); this.debrisList = []; }
  update(dt, push) {
    for (let i = 0; i < this.N; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const k = i * 3;
      this.vel[k + 1] -= 9.8 * dt;
      this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
      if (this.pos[k + 1] < 0.02) { this.pos[k + 1] = 0.02; this.vel[k + 1] *= -0.3; this.vel[k] *= 0.6; this.vel[k + 2] *= 0.6; }
      const f = Math.min(1, this.life[i] * 3);
      push(this.pos[k], this.pos[k + 1], this.pos[k + 2], this.col[k] * f, this.col[k + 1] * f, this.col[k + 2] * f, this.size[i]);
    }
    for (let i = 0; i < this.SN; i++) {
      if (this.slife[i] <= 0) { this.salpha[i] = 0; continue; }
      this.slife[i] -= dt; const k = i * 3;
      this.spos[k] += this.svel[k] * dt; this.spos[k + 1] += this.svel[k + 1] * dt; this.spos[k + 2] += this.svel[k + 2] * dt;
      this.ssize[i] += dt * 1.6; this.salpha[i] *= Math.pow(0.55, dt);
    }
    for (const a of ['position', 'size', 'alpha']) this.smoke.geometry.attributes[a].needsUpdate = true;
    for (const d of this.debrisList) {
      if (d.rest) continue;
      d.vy -= 9.8 * dt;
      const m = d.mesh; m.position.x += d.vx * dt; m.position.y += d.vy * dt; m.position.z += d.vz * dt;
      m.rotation.x += d.wx * dt; m.rotation.y += d.wy * dt; m.rotation.z += d.wz * dt;
      const floor = surfaceAt(m.position.x, m.position.z, m.position.y).y - 0.3;
      if (m.position.y < floor) { m.position.y = floor; d.vy *= -0.25; d.vx *= 0.6; d.vz *= 0.6; d.wx *= 0.5; d.wy *= 0.5; d.wz *= 0.5; if (Math.abs(d.vy) < 0.5 && Math.hypot(d.vx, d.vz) < 0.3) d.rest = true; }
    }
  }
}
