// 自車: 車両運動（エンジン・変速・タイヤ）・衝突（剛体インパルス）・損傷（変形・部品脱落・ガラス破損）
import * as THREE from 'three';
import { SPECS, defaultPerf } from './carspecs.js';
import { buildCar, wheelGeo, mergeGeos, deform } from './carmodel.js';
import { surfaceAt, nearestElevated, M } from './map.js';
import { driveStep } from './dynamics.js';
import { clamp } from './util.js';

const G = 9.81;
// ナンバーはゲーム用の架空のもの。ノードでの物理テストでは描画を省く。
function plateMap() {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 128;
  const g = canvas.getContext('2d');
  g.fillStyle = '#f7f7f0'; g.fillRect(0, 0, 256, 128);
  g.strokeStyle = '#b4b9b6'; g.lineWidth = 6; g.strokeRect(2, 2, 252, 124);
  g.fillStyle = '#154236'; g.textAlign = 'center';
  g.font = 'bold 28px sans-serif'; g.fillText('名古屋  330', 128, 38);
  g.font = 'bold 30px sans-serif'; g.fillText('な', 29, 90);
  g.font = 'bold 67px sans-serif'; g.fillText('08-28', 145, 108);
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

// 円盤を描くのは初期化とレブリミットの変更時だけ。指針は別のメッシュ。
function dialMap(redline = 0, reuse = null) {
  if (typeof document === 'undefined') return null;
  const canvas = reuse?.image || document.createElement('canvas');
  canvas.width = canvas.height = 384;
  const g = canvas.getContext('2d');
  g.translate(192, 192);
  const face = g.createRadialGradient(0, 0, 42, 0, 0, 190);
  face.addColorStop(0, '#1d303e'); face.addColorStop(0.88, '#080e17'); face.addColorStop(1, '#455562');
  g.fillStyle = face; g.fillRect(-192, -192, 384, 384);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const n = redline ? Math.ceil(redline / 1000) : 12;
  const limit = redline ? redline * 0.9 / (n * 1000) : 2;
  g.lineWidth = 4;
  g.strokeStyle = '#68d6cd'; g.beginPath(); g.arc(0, 0, 175, -3.77, 0.63); g.stroke();
  for (let i = 0; i <= n * 4; i++) {
    const ratio = i / (n * 4), a = -2.2 + ratio * 4.4;
    g.fillStyle = ratio >= limit ? '#ff634c' : '#e3f6f9';
    g.save(); g.rotate(a);
    g.fillRect(-2, -168, i % 4 ? 3 : 5, i % 4 ? 11 : 23);
    g.restore();
    if (!(i % 4)) {
      g.font = 'bold 25px sans-serif';
      g.fillText(String(i / 4 * (redline ? 1 : 20)), Math.sin(a) * 122, -Math.cos(a) * 122);
    }
  }
  g.font = 'bold 20px sans-serif'; g.fillStyle = '#a6c4d1';
  g.fillText(redline ? '×1000 rpm' : 'km/h', 0, 67);
  const tex = reuse || new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true;
  return tex;
}

// 共通マテリアル
export function carMaterials() {
  const plate = plateMap();
  return {
    badge:new THREE.MeshStandardMaterial({color:0x07377e,metalness:.35,roughness:.19}),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x0c1218, metalness: 0.2, roughness: 0.04, transparent: true, opacity: 0.75, clearcoat: 1, envMapIntensity: 1.6 }),
    lens: new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.16, roughness: 0.03, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.6, depthWrite: false }),
    dest: new THREE.MeshBasicMaterial({ color: 0xffa640 }),
    mirror: new THREE.MeshStandardMaterial({ color: 0x94b0be, roughness: 0.14, metalness: 0.86, envMapIntensity: 1.25 }),
    glassOpaque: new THREE.MeshStandardMaterial({ color: 0x0b1117, metalness: 0.9, roughness: 0.06 }),
    shattered: new THREE.MeshStandardMaterial({ color: 0xc8d2da, metalness: 0.1, roughness: 0.55, transparent: true, opacity: 0.82 }),
    trim: new THREE.MeshStandardMaterial({ color: 0x0d0d0e, roughness: 0.45, metalness: 0.2 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x121212, roughness: 0.85 }),
    grille: new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.35, metalness: 0.6 }),
    plate: new THREE.MeshStandardMaterial({ map: plate, emissiveMap: plate, color: 0xf1f0e6, roughness: 0.5, emissive: 0xffffff, emissiveIntensity: 0 }),
    tire: new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.92 }),
    rotor: new THREE.MeshStandardMaterial({ color: 0x6b6e72, metalness: 0.85, roughness: 0.38 }),
    rim: new THREE.MeshStandardMaterial({ color: 0xb9bdc3, metalness: 0.9, roughness: 0.28, side: THREE.DoubleSide }),
    dial: new THREE.MeshBasicMaterial({ map: dialMap(), color: 0xffffff }),
    needle: new THREE.MeshBasicMaterial({ color: 0xff6547 }),
    interior: new THREE.MeshStandardMaterial({ color: 0x1d1e20, roughness: 0.9 }),
    pillar: new THREE.MeshStandardMaterial({ color: 0x303133, roughness: 0.95 }),
    seat: new THREE.MeshStandardMaterial({ color: 0x2a2724, roughness: 0.95 }),
    deco: {
      lantern: new THREE.MeshStandardMaterial({ color: 0xfff1c6, emissive: 0xffd27a, emissiveIntensity: 0.4, roughness: 0.4 }),
      lightbar: new THREE.MeshBasicMaterial({ color: 0x551010 }),
      busstripe: new THREE.MeshStandardMaterial({ color: 0x2f8a3c, roughness: 0.45 }),
      box: new THREE.MeshStandardMaterial({ color: 0xd8dadd, roughness: 0.35, metalness: 0.65 }),
    },
  };
}

export class PlayerCar {
  constructor(scene, mats, fx) {
    this.scene = scene; this.mats = mats; this.fx = fx;
    this.group = new THREE.Group(); this.body = new THREE.Group(); this.group.add(this.body);
    scene.add(this.group);
    this.paint = new THREE.MeshPhysicalMaterial({ color: 0xe9e8e3, metalness: 0.32, roughness: 0.26, clearcoat: 1, clearcoatRoughness: 0.085, envMapIntensity: 1.2 });
    this.tach = new THREE.MeshBasicMaterial({ map: dialMap(6600) });
    this.tachLimit = 6600;
    this.reverseMat = new THREE.MeshStandardMaterial({ color: 0xb3bfca, roughness: 0.22, emissive: 0xe3f6ff, emissiveIntensity: 0 });
    this.headMat = new THREE.MeshStandardMaterial({ color: 0xdfe6ee, metalness: 0.7, roughness: 0.08, emissive: 0xffffff, emissiveIntensity: 0 });
    this.tailMat = new THREE.MeshStandardMaterial({ color: 0x8a0d0d, roughness: 0.2, emissive: 0xff1010, emissiveIntensity: 0 });
    this.ambLMat = new THREE.MeshStandardMaterial({ color: 0x9a4c06, roughness: 0.2, emissive: 0xff9000, emissiveIntensity: 0 });
    this.ambRMat = this.ambLMat.clone();
    this.type = null; this.perf = null;
    this.events = [];
  }
  // 車種を作る（作り直し＝修理）
  build(type, keepPerf = false) {
    if (!keepPerf || this.type !== type) this.perf = defaultPerf(type);
    this.type = type; this.sp = SPECS[type];
    // 車種変更と修理で古いバッファを残さない。ホイールの形状は4輪で共有。
    const old = new Set();
    this.group.traverse(o => { if (o.geometry && !o.geometry.userData.shared) old.add(o.geometry); });
    for (const g of old) g.dispose();
    for (const c of [...this.body.children]) { this.body.remove(c); }
    for (const w of this.wheels || []) this.group.remove(w.pivot);
    if (this.interior) this.group.remove(this.interior);
    const car = buildCar(type, true); this.car = car;
    const M2 = this.mats;
    const add = (g, m, sh = true) => { if (!g) return null; const me = new THREE.Mesh(g, m); me.castShadow = sh; me.receiveShadow = true; this.body.add(me); return me; };
    this.meshes = [];
    const reg = (me) => { if (me) this.meshes.push(me); return me; };
    reg(add(car.geos.paint, this.paint));
    if (car.geos.lens) reg(add(car.geos.lens, M2.lens, false));
    if (car.geos.dest) reg(add(car.geos.dest, M2.dest, false));
    if (car.geos.glassD) reg(add(car.geos.glassD, M2.glassOpaque, false));
    if(car.geos.silver) reg(add(car.geos.silver,M2.rim));
    if(car.geos.badge) reg(add(car.geos.badge,M2.badge));
    this.glass = {};
    if (car.geos.glass) { const gl = car.glassParts; for (const k in gl) this.glass[k] = reg(add(gl[k], M2.glass, false)); }
    for (const [k, m] of [['trim', M2.trim], ['grille', M2.grille], ['plate', M2.plate], ['dark', M2.dark], ['head', this.headMat], ['reverse', this.reverseMat], ['tail', this.tailMat], ['ambL', this.ambLMat], ['ambR', this.ambRMat]]) reg(add(car.geos[k], m, k === 'dark' || k === 'trim'));
    if (car.geos.deco) reg(add(car.geos.deco, this.sp.deco ? M2.deco[this.sp.deco] : M2.deco.box));
    this.parts = {};
    for (const [k, geo] of Object.entries(car.detach)) {
      if (!geo) continue;
      const named = { paint: this.paint, silver: M2.rim, ...M2 };
      const mat = geo.userData.mats ? geo.userData.mats.map(m => named[m]) : k.startsWith('mirror') ? [this.paint, M2.trim, M2.mirror] : this.paint;
      this.parts[k] = { mesh: reg(add(geo, mat)), on: true };
    }
    // ホイール
    const wg = wheelGeo(this.sp.wr, this.sp.tw, true, this.sp.rim);
    this.wheels = car.wheels.map((w) => {
      const pivot = new THREE.Group(); pivot.position.set(w.x, w.y, w.z);
      const spin = new THREE.Group(); pivot.add(spin);
      const t = new THREE.Mesh(wg.tire, M2.tire), r = new THREE.Mesh(wg.rim, M2.rim);
      t.castShadow = true; r.castShadow = true;
      if (w.side < 0) { t.rotation.y = Math.PI; r.rotation.y = Math.PI; }
      // ブレーキの円盤は車輪と一緒に回り、つかむ部品は回らない。
      const inside = -w.side * this.sp.tw * 0.1, big = w.r * (w.front ? 0.47 : 0.44);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(big, big, 0.022, 32).rotateZ(Math.PI / 2).translate(inside, 0, 0), M2.rotor);
      const back = new THREE.Mesh(new THREE.CylinderGeometry(w.r * 0.6, w.r * 0.6, 0.02, 28).rotateZ(Math.PI / 2).translate(-w.side * this.sp.tw * 0.36, 0, 0), M2.dark);
      const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.07, w.r * 0.36, w.r * 0.2).translate(inside, 0, (w.front ? -1 : 1) * big * 0.84), type === 'sports' ? M2.needle : M2.grille);
      pivot.add(caliper);
      spin.add(t, r, disc, back); this.group.add(pivot);
      return { ...w, pivot, spin, toe: 0, camber: 0, on: true };
    });
    // 室内
    this.interior = new THREE.Group();
    const sp = this.sp, I = M2.interior;
    const ib = (w, h, d, x, y, z, m = I, rx = 0) => { const me = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); me.position.set(x, y, z); me.rotation.x = rx; this.interior.add(me); return me; };
    const cab = car.cabin, zDash = cab.ws[0] + (cab.ws[1] - cab.ws[0]) * 0.28, yBelt = sp.cab ? 1.2 : type === 'bus' ? 1.32 : Math.min(1.06, cab.belt(zDash));
    this.seatY = yBelt - 0.05;
    ib(sp.W - 0.2, 0.22, 0.5, 0, yBelt - 0.02, zDash, I, -0.08);
    // 座面・背もたれ・頭の支えを丸みのある形で作る
    const cushions = [];
    const soft = (w, h, d, x, y, z, rx = 0) => {
      const g = new THREE.SphereGeometry(1, 16, 12), p = g.attributes.position, f = v => Math.sign(v) * Math.abs(v) ** 0.42;
      for (let i = 0; i < p.count; i++) p.setXYZ(i, f(p.getX(i)) * w / 2, f(p.getY(i)) * h / 2, f(p.getZ(i)) * d / 2);
      g.computeVertexNormals();
      cushions.push(g.rotateX(rx).translate(x, y, z));
    };
    const seat = (x, z, w = 0.5) => { soft(w, 0.16, 0.52, x, yBelt - 0.44, z); soft(w, 0.66, 0.15, x, yBelt - 0.1, z - 0.27, -0.2); soft(Math.min(0.27, w), 0.19, 0.11, x, yBelt + 0.3, z - 0.36, -0.12); };
    for (const sx of [-1, 1]) seat(sx * 0.38, zDash - 0.85);
    const last = type === 'bus' ? cab.rw[0] + 0.75 : (cab.rw[0] + cab.rw[1]) / 2 + 0.66; // 頭の支えが後ろの窓に当たらない位置
    if (type === 'bus') for (let z = zDash - 2.6; z > last; z -= 0.86) { for (const sx of [-1, 1]) if (z < 0 || sx < 0) seat(sx * 0.82, z, 0.8); }
    else if (!sp.cab && type !== 'sports') for (let z = zDash - 1.72; z > last - 0.35; z -= 0.92) for (const x of [-0.42, 0, 0.42]) seat(x, Math.max(z, last), 0.44);
    this.interior.add(new THREE.Mesh(mergeGeos(cushions), M2.seat));
    // 運転席から見える窓の柱と天井の縁
    const inner = 1 / Math.min(0.96, (cab.half(zDash - 0.7) - 0.05) / (sp.W / 2)), frame = [];
    const bar = (a, b, r) => { const A = new THREE.Vector3(...a), v = new THREE.Vector3(...b).sub(A), g = new THREE.CylinderGeometry(r, r, v.length(), 8); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.clone().normalize())); frame.push(g.translate(...A.addScaledVector(v, 0.5).toArray())); };
    const lo = cab.cowl, up = cab.roof, thick = type === 'bus' ? 0.05 : 0.032;
    for (const m of [1, -1]) {
      bar([(lo[0] - 0.05) * inner * m, lo[1], lo[2] - 0.03], [(up[0] - 0.03) * inner * m, up[1] - 0.02, up[2] - 0.02], thick);
      bar([(up[0] - 0.03) * inner * m, up[1] - 0.02, up[2]], [(up[0] - 0.03) * inner * m, up[1] - 0.02, zDash - 1.3], thick);
      if (!sp.cab && type !== 'bus') bar([(up[0] - 0.02) * inner * m, up[1] - 0.02, zDash - 1.05], [(cab.half(zDash - 1.1) - 0.08) * inner * m, yBelt - 0.05, zDash - 1.1], 0.045);
    }
    bar([-up[0] * inner, up[1] + 0.005, up[2] - 0.02], [up[0] * inner, up[1] + 0.005, up[2] - 0.02], thick * 0.9);
    frame.push(new THREE.BoxGeometry(up[0] * 2 * inner, 0.02, up[2] - zDash + 1.5).translate(0, up[1] + 0.03, (up[2] + zDash - 1.5) / 2));
    this.frame = new THREE.Mesh(mergeGeos(frame), M2.pillar);
    this.frame.visible = false; this.interior.add(this.frame);
    // ダッシュボード下と左右の内張りで、足元から路面が見えないようにする。
    ib(sp.W - 0.08, 0.62, 0.43, 0, yBelt - 0.31, zDash);
    ib(sp.W - 0.08, 0.045, 1.28, 0, yBelt - 0.58, zDash - 0.48);
    for (const side of [-1, 1]) {
      ib(0.1, 0.64, 1.55, side * (sp.W / 2 - 0.07), yBelt - 0.29, zDash - 0.7);
      ib(0.045, 0.038, 1.51, side * (sp.W / 2 - 0.136), yBelt - 0.06, zDash - 0.7, M2.grille);
    }
    // ダッシュボードの縁。風防の付け根を滑らかにし、室内の幅を示す。
    const lip = new THREE.Mesh(new THREE.CylinderGeometry(0.067, 0.067, sp.W - 0.16, 16), M2.seat);
    lip.position.set(0, yBelt + 0.016, zDash - 0.224);
    lip.rotation.z = Math.PI / 2; this.interior.add(lip);
    ib(sp.W - 0.16, 0.008, 0.015, 0, yBelt - 0.053, zDash - 0.28, M2.rim);
    // メーターパネル。針の回転は実際の速度とエンジン回転数に連動する。
    ib(0.43, 0.185, 0.09, -0.38, yBelt - 0.013, zDash - 0.266, M2.trim);
    this.needles = [];
    for (const x of [-0.482, -0.278]) {
      const face = new THREE.Mesh(new THREE.CircleGeometry(0.084, 48), this.needles.length ? M2.dial : this.tach);
      face.rotation.y = Math.PI; face.position.set(x, yBelt - 0.005, zDash - 0.314);
      this.interior.add(face);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.086, 0.003, 6, 48), M2.rim);
      ring.position.copy(face.position); this.interior.add(ring);
      const cap = new THREE.Mesh(new THREE.CircleGeometry(0.01, 16), M2.trim);
      cap.rotation.y = Math.PI; cap.position.copy(face.position); cap.position.z -= 0.012;
      this.interior.add(cap);
      const needle = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.062, 0.005), M2.needle);
      needle.geometry.translate(0, 0.026, 0); needle.position.copy(face.position); needle.position.z -= 0.007;
      this.interior.add(needle); this.needles.push(needle);
    }
    ib(0.23, 0.08, 0.05, 0.1, yBelt - 0.01, zDash - 0.29, M2.grille);
    for (let i = 0; i < 4; i++) ib(0.21, 0.007, 0.012, 0.1, yBelt - 0.04 + i * 0.019, zDash - 0.32, M2.trim);
    this.steerWheel = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.024, 8, 28), I);
    this.steerWheel.position.set(-0.38, yBelt - 0.035, zDash - 0.425); this.steerWheel.rotation.x = 0.38;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.064, 0.05, 24), M2.trim);
    hub.rotation.x = Math.PI / 2; this.steerWheel.add(hub);
    const sp2 = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.035, 0.02), I); this.steerWheel.add(sp2);
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.15, 0.027), M2.grille);
    spoke.position.y = -0.105; this.steerWheel.add(spoke);
    const crown = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.045, 0.048), M2.needle);
    crown.position.y = 0.18; this.steerWheel.add(crown);
    this.interior.add(this.steerWheel);
    // 専用外板の幅に内張りを収める
    this.interior.scale.x = Math.min(0.96, (cab.half(zDash - 0.7) - 0.05) / (sp.W / 2));
    this.group.add(this.interior);
    this.eye = new THREE.Vector3(-0.38, yBelt + (type === 'sports' ? 0.235 : type === 'bus' ? 0.68 : sp.cab ? 0.53 : type === 'sedan' || type === 'police' || type === 'crosstrek' ? 0.28 : 0.43), zDash - 0.85);
    // 状態
    this.dmg = { front: 0, rear: 0, left: 0, right: 0, engine: 1, total: 0 };
    this.lightsBroken = { head: false, tail: false };
    this.pending = null; this.lastDeform = 0;
    this.height = sp.cab ? 2.77 : cab.height;
    this.cgHeight = sp.perf.cg ?? Math.min(1.12, this.height * 0.36);
    this.Iz = this.perf.mass * (sp.L * sp.L + sp.W * sp.W) / 12;
  }
  place(x, z, yaw, y = 0) {
    Object.assign(this, { x, z, y, yaw, vx: 0, vz: 0, r: 0, vy: 0, gear: 1, cvtRatio:this.perf.cvt?.[1], rpm: this.perf.idle, throttle: 0, brakeInput: 0, brake: false, steer: 0, blink: null, ax: 0, ay: 0, slope: 0, rollV: 0, pitchV: 0, rollRate: 0, pitchRate: 0, onRoad: true, revHold: 0, blockReverse: false, shiftT: 0, spin: false, airborne: false, tcsOn: false, absOn: false, escOn: false, slipAngle: 0, heave: 0, heaveV: 0, tcsCut: 0, rideAx: 0, skid: 0, lastU: 0 });
    this.group.position.set(x, y, z);
    this.group.rotation.set(0, yaw, 0);
    this.body.rotation.set(0, 0, 0);
    this.pending = null;
    this.events.length = 0;
    for (const w of this.wheels) { this.resetWheel(w); w.pivot.rotation.set(0, 0, 0); w.pivot.position.y = w.y; }
    this.body.position.set(0, (this.perf.rideHeight || 0) / 1000, 0);
    this.interior.position.copy(this.body.position); this.interior.rotation.copy(this.body.rotation);
  }
  resetWheel(w) {
    const m = this.perf.mass * G / 2, f = this.perf.weightF;
    Object.assign(w, { angle: 0, omega: 0, kappa: 0, slip: 0, sliding: 0, abs: 1, travel: 0, travelV: 0, squeeze: 0, road: 0, load: m * (w.front ? f : 1 - f) });
  }
  get speed() { return Math.hypot(this.vx, this.vz); }
  get u() { return this.vx * Math.sin(this.yaw) + this.vz * Math.cos(this.yaw); }

  engineTorque(rpm) {
    const p = this.perf, x = rpm / p.peakRpm;
    let s = x < 1 ? 0.6 + 0.4 * Math.sin(Math.min(1, x) * Math.PI / 2) : Math.max(0.5, 1 - 0.45 * Math.pow((x - 1) / Math.max(0.2, p.redline / p.peakRpm - 1), 1.4));
    // FB20の最大トルク点と最高出力点を結ぶ近似曲線。
    if (p.cvt && x>1) {
      const atPeakPower=107000*60/(2*Math.PI*6000*188);
      s=x<=1.5 ? 1-(1-atPeakPower)*(x-1)*2 : atPeakPower*(1.5/x)**2;
    }
    const boost = p.turbo * 0.32 * clamp((rpm - 1400) / 1600, 0, 1);
    return p.torque * s * (1 + boost) / (1 + p.turbo * 0.32);
  }
  ratio(g = this.gear) {
    const p = this.perf;
    if(g>0 && p.cvt && p.trans==='AT') return (this.cvtRatio??p.cvt[1])*p.gearScale*p.final;
    if (g > 0) return p.gears[Math.min(g, p.gears.length) - 1] * p.gearScale * p.final;
    if (g < 0) return (p.reverse??3.3) * p.gearScale * p.final;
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
    driveStep(this, dt, inp, wet);
  }

  // ---------- 衝突 ----------
  circles() {
    const sn = Math.sin(this.yaw), cs = Math.cos(this.yaw), sp = this.sp, r = sp.W / 2, n = Math.max(3, Math.ceil((sp.L - sp.W) / (1.6 * r)) + 1), out = [];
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
    // へこんだ外板から内張りが突き出ないように、室内の幅も縮める。
    if (zone === 'left' || zone === 'right') this.interior.scale.x = Math.max(0.62, this.interior.scale.x - P.depth * 0.9);
    if (zone === 'front') D.engine = clamp(1 - D.front * 1.6, 0.15, 1);
    // 部品の脱落
    const drop = (k, cond) => { const pt = this.parts[k]; if (pt && pt.on && cond) { pt.on = false; this.detach(pt.mesh, d); } };
    drop('bumperF', D.front > 0.2 || (zone === 'front' && P.depth > 0.14));
    drop('bumperR', D.rear > 0.2 || (zone === 'rear' && P.depth > 0.14));
    const zM = this.car.cabin.ws[0];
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
    mesh.geometry.translate(-c.x, -c.y, -c.z);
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
      this.followRoad(h);
      this.step(h, inp, wet);
      for (const w of this.wheels) { w.spin.rotation.x += w.omega * h; this.bump = Math.max(this.bump || 0, Math.abs(w.travelV)); }
      this.collideWorld();
      traffic.collidePlayer(this);
    }
    if (this.pending && performance.now() - this.lastDeform > 60) { this.lastDeform = performance.now(); this.applyDamage(); }
    this.group.position.set(this.x, this.y, this.z);
    this.group.rotation.set(0, 0, 0); this.group.rotateY(this.yaw); this.group.rotateX(-this.slope);
    this.body.position.y = this.heave + (this.perf.rideHeight || 0) / 1000;
    this.body.rotation.set(this.pitchV, 0, this.rollV);
    this.interior.position.copy(this.body.position); this.interior.rotation.copy(this.body.rotation);
    for (const w of this.wheels) {
      w.pivot.position.y = w.y + w.travel;
      w.pivot.rotation.set(0, w.angle, w.camber * w.side);
    }
    this.steerWheel.rotation.z = -this.steer * 12;
    if (this.tachLimit !== this.perf.redline) {
      this.tachLimit = this.perf.redline;
      this.tach.map = dialMap(this.tachLimit, this.tach.map);
    }
    this.needles[0].rotation.z = -2.2 + 4.4 * Math.min(1, this.rpm / (1000 * Math.ceil(this.perf.redline / 1000)));
    this.needles[1].rotation.z = -2.2 + 4.4 * Math.min(1, this.speed * 3.6 / 240);
  }
  // 車輪ごとの路面高さを調べ、車の基準面（高さと前後の勾配）をなだらかに追従させる。
  followRoad(dt) {
    const sn = Math.sin(this.yaw), cs = Math.cos(this.yaw), sp = this.sp;
    const s = surfaceAt(this.x, this.z, this.y);
    // surfaceAt の戻り値は共有されるため、次の照会の前に値を読み取る。
    let ty = s.y;
    if (!s.onRoad && this.y > 2.5) ty = this.y; // 高架の外（壁で押し戻される前）
    this.onRoad = s.onRoad; this.roadEdge = s.e; this.roadS = s.s; this.roadLat = s.lat; this.roadT = [s.tx, s.tz];
    this.airborne = ty < this.y - 0.8;
    if (this.airborne) {
      this.vy -= G * dt;
      this.y = Math.max(ty, this.y + this.vy * dt);
      if (this.y === ty) {
        if (this.vy < -5) this.impact(this.x, this.z, 0, 0, this.perf.mass * -this.vy * 0.3, 0, 0);
        this.vy = 0;
      }
      return;
    }
    this.vy = 0;
    // 縁石のような段差は、タイヤの丸みで乗り越える距離をかけて高さが変わる。
    const reach = 1 - Math.exp(-dt * (1.5 + this.speed / (sp.wr * 0.42)));
    const ground = [];
    for (const w of this.wheels) {
      const px = this.x + sn * w.z + cs * w.x, pz = this.z + cs * w.z - sn * w.x;
      let y = surfaceAt(px, pz, this.y).y;
      // 分岐で隣の高さの違う路面を拾わないよう、車の勾配から大きく外れる値は使わない。
      const plane = ty + this.slope * w.z;
      if (Math.abs(y - plane) > 0.34) y = plane;
      const now = this.y + this.slope * w.z + w.road;
      ground.push(now + (y - now) * reach);
    }
    const front = (ground[0] + ground[1]) / 2, rear = (ground[2] + ground[3]) / 2;
    const k = 1 - Math.exp(-dt * 13), z = this.wheels[0].z, grade = (front - rear) / sp.wb;
    const dy = (front - grade * z - this.y) * k, ds = (grade - this.slope) * k;
    // 基準面が動いた分を引き、車体と車輪の実際の高さは変えない。
    this.y += dy; this.slope += ds;
    this.heave -= dy; this.pitchV += ds;
    this.wheels.forEach((w, i) => {
      w.travel -= dy + ds * w.z;
      w.road = ground[i] - this.y - this.slope * w.z;
    });
  }
  collideWorld() {
    const ground = this.y < 2.5;
    const startX=this.x, startZ=this.z;
    for (const [cx, cz, rr] of this.circles()) {
      // 高架のガードレール
      if (!ground) {
        const s = surfaceAt(cx, cz, this.y);
        if (!s.onRoad) {
          const ne = nearestElevated(cx, cz, this.y);
          if (ne) { const pen = ne.d + rr; this.hitStatic(cx + ne.nx * rr, cz + ne.nz * rr, -ne.nx, -ne.nz, Math.max(0, pen), 3); }
        }
        continue;
      }
      const ks = new Set(), visited = new Set();
      for (const ox of [-rr, rr]) for (const oz of [-rr, rr]) ks.add(M.gk(Math.floor((cx + ox) / M.WG), Math.floor((cz + oz) / M.WG)));
      let onRoad = null;
      for (const k of ks) {
        const posts = M.posts?.get(k);
        if (posts) for (const post of posts) {
          if (visited.has(post)) continue;
          visited.add(post);
          // 先の接触で押し戻された分を車体の各円にも反映する。
          let nx=cx+(this.x-startX)-post.x, nz=cz+(this.z-startZ)-post.z;
          const dist=Math.hypot(nx,nz), pen=rr+post.r-dist;
          if (pen<=0) continue;
          if (dist>1e-6) { nx/=dist; nz/=dist; }
          else {
            const speed=Math.hypot(this.vx,this.vz);
            nx=speed>1e-6 ? -this.vx/speed : 1;
            nz=speed>1e-6 ? -this.vz/speed : 0;
          }
          this.hitStatic(post.x+nx*post.r,post.z+nz*post.r,nx,nz,pen,4);
        }
        const ws = M.walls.get(k); if (!ws) continue;
        for (const w of ws) {
          if (visited.has(w)) continue;
          visited.add(w);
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
    this.reverseMat.emissiveIntensity = this.gear < 0 && !this.lightsBroken.tail ? 2.8 : 0;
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
    if (this.debrisList.length > 40) { const d = this.debrisList.shift(); this.scene.remove(d.mesh); d.mesh.geometry.dispose(); }
  }
  clearDebris() { for (const d of this.debrisList) { this.scene.remove(d.mesh); d.mesh.geometry.dispose(); } this.debrisList = []; }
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
