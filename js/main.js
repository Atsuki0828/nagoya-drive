// NAGOYA DRIVE — エントリポイント
import * as THREE from 'three';
import { cfg, clamp, lerp, smooth, glowTexture, R } from './util.js';
import { M, loadMap, linkPos, laneOff, signalState, surfaceAt } from './map.js';
import { cityEnvironment } from './reflections.js';
import { shared, makeWorldMaterials, ChunkManager, buildGlobal } from './world.js';
import { facadeMaterial, buildTall, buildFixtures } from './build.js';
import { L2Manager } from './l2.js';
import { buildLandmarks } from './landmarks.js';
import { BusMode, ROUTES, buildBusStopSigns } from './busmode.js';
import { setupTouch, IS_TOUCH, IS_PHONE } from './touch.js';
import { Traffic } from './traffic.js';
import { PlayerCar, FX, carMaterials } from './vehicle.js';
import { SPECS, GARAGE, PLAYER_TYPES, TUNE, defaultPerf } from './carspecs.js';

const $ = (id) => document.getElementById(id);
const status = t => {
  $('go').textContent = t;
  if (t.endsWith('…')) $('loadingBar').value++;
};
const tick0 = () => new Promise((r) => setTimeout(r, 0));

const renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: true, powerPreference: 'high-performance', logarithmicDepthBuffer: false });
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
cfg.aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

const limited = new URLSearchParams(location.search).get('car') === 'crosstrek';
const S = { mode: 'free', wantMode: 'free', route: 0, tod: 16, tspeed: 1, weather: 'clear', density: 120, quality: 'high', rules: true, cam: 0, muted: false, started: false, menu: true, type: limited?'crosstrek':'sedan', color: limited?0x829eab:0xe9e8e3 };
{ const d = new Date(); S.tod = d.getHours() + d.getMinutes() / 60; }
if (IS_TOUCH) { S.quality = 'low'; S.density = IS_PHONE ? 50 : 80; }
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.25, 6000);
scene.fog = new THREE.Fog(0xa0b0c0, 150, 1400);

// ---------- 空 ----------
const skyU = { sunDir: { value: new THREE.Vector3(0, 1, 0) }, zen: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, sunCol: { value: new THREE.Color() }, night: { value: 0 }, cloud: { value: 0 } };
const skyMat = new THREE.ShaderMaterial({
  uniforms: skyU, side: THREE.BackSide, depthWrite: false, fog: false,
  vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }',
  fragmentShader: `uniform vec3 sunDir, zen, hor, sunCol; uniform float night, cloud; varying vec3 vD;
    float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
    float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
    void main(){ vec3 d = normalize(vD); float h = max(d.y, 0.0);
      vec3 col = mix(hor, zen, pow(h, 0.42));
      if (d.y < 0.0) col = mix(hor, hor * 0.55, clamp(-d.y * 6.0, 0.0, 1.0));
      float sd = max(dot(d, sunDir), 0.0);
      col += sunCol * (pow(sd, 900.0) * 40.0 * (1.0 - cloud) + pow(sd, 10.0) * 0.32 * (1.0 - cloud * 0.6) + pow(sd, 3.0) * 0.08);
      col += vec3(0.42, 0.24, 0.12) * night * exp(-h * 9.0) * 0.32;
      vec2 uv = d.xz / (d.y + 0.12) * 1.4;
      float c = n2(uv) * 0.55 + n2(uv * 2.3 + 7.0) * 0.3 + n2(uv * 5.1) * 0.15;
      float cov = smoothstep(0.62 - cloud * 0.5, 0.95 - cloud * 0.3, c) * smoothstep(0.0, 0.18, d.y);
      vec3 cc = mix(hor * 1.08 + sunCol * 0.25 * (1.0 - cloud), vec3(dot(hor, vec3(0.33))) * 0.9, cloud);
      col = mix(col, cc, cov * (0.55 + cloud * 0.4));
      if (night > 0.5 && cloud < 0.5) col += vec3(step(0.9985, h21(floor(d.xz / (d.y + 0.3) * 260.0)))) * smoothstep(0.05, 0.3, d.y) * (night - 0.5) * 1.2;
      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(5000, 32, 16), skyMat); sky.renderOrder = -1; scene.add(sky);
const envScene = new THREE.Scene(); envScene.add(cityEnvironment(skyMat));
const envGround = new THREE.Mesh(new THREE.CircleGeometry(90, 24), new THREE.MeshBasicMaterial({ color: 0x333333 })); envGround.rotation.x = -Math.PI / 2; envGround.position.y = -2; envScene.add(envGround);
const pmrem = new THREE.PMREMGenerator(renderer); let envRT = null, lastEnvKey = '';
const sun = new THREE.DirectionalLight(0xffffff, 3); sun.castShadow = true; sun.shadow.bias = -0.0005;
const sc = sun.shadow.camera; sc.left = sc.bottom = -110; sc.right = sc.top = 110; sc.near = 10; sc.far = 700; scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xbcd2ff, 0x5a5048, 0.5); scene.add(hemi);
// 街灯下の反射を車の近くに限定し、夜でもボディの輪郭を見せる。
const fill = new THREE.PointLight(0xffe6bc, 0, 13, 1.7); scene.add(fill);
const headL = new THREE.SpotLight(0xfff2dd, 0, 80, 0.5, 0.55, 1.4); scene.add(headL, headL.target);

// ---------- グロー ----------
const glowTex = glowTexture();
function glowMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { map: { value: glowTex }, uNight: shared.uNight, uScale: { value: 600 }, uFar: { value: 1400 } },
    vertexShader: `attribute float size; attribute vec3 color; attribute float nightOnly; uniform float uNight, uScale, uFar; varying vec3 vC;
      void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); float dist = -mv.z;
        float k = nightOnly > 0.5 ? uNight : mix(0.4, 1.0, uNight);
        vC = color * k * (1.0 - smoothstep(uFar * 0.45, uFar, dist));
        gl_PointSize = clamp(size * uScale / max(dist, 0.3), 0.0, 220.0);
        gl_Position = projectionMatrix * mv; }`,
    fragmentShader: 'uniform sampler2D map; varying vec3 vC; void main(){ float t = texture2D(map, gl_PointCoord).r; gl_FragColor = vec4(vC * t, 1.0); }',
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}
function makePoints(n) {
  const g = new THREE.BufferGeometry();
  for (const [k, w] of [['position', 3], ['color', 3], ['size', 1], ['nightOnly', 1]]) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(n * w), w).setUsage(THREE.DynamicDrawUsage));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  const p = new THREE.Points(g, glowMaterial()); p.frustumCulled = false; p.renderOrder = 10; scene.add(p); return p;
}

// ---------- 雨 ----------
const RAIN = 3000, rainG = new THREE.BufferGeometry();
{ const p = new Float32Array(RAIN * 6), sd = new Float32Array(RAIN * 6); for (let i = 0; i < RAIN; i++) { const a = Math.random(), b = Math.random(), c = Math.random(); for (let e = 0; e < 2; e++) { sd.set([a, b, c], i * 6 + e * 3); p.set([0, e, 0], i * 6 + e * 3); } } rainG.setAttribute('position', new THREE.BufferAttribute(p, 3)); rainG.setAttribute('seed', new THREE.BufferAttribute(sd, 3)); }
const rainU = { t: { value: 0 }, cam: { value: new THREE.Vector3() }, op: { value: 0 } };
const rain = new THREE.LineSegments(rainG, new THREE.ShaderMaterial({ uniforms: rainU, transparent: true, depthWrite: false,
  vertexShader: `attribute vec3 seed; uniform float t; uniform vec3 cam; void main(){ vec3 p; p.x = cam.x + mod(seed.x * 70.0 - cam.x, 70.0) - 35.0; p.z = cam.z + mod(seed.z * 70.0 - cam.z, 70.0) - 35.0; p.y = cam.y + mod(seed.y * 30.0 - t * 16.0, 30.0) - 10.0; p.y += position.y * 0.7; p.x += position.y * 0.08; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
  fragmentShader: 'uniform float op; void main(){ gl_FragColor = vec4(0.75, 0.8, 0.88, op); }' }));
rain.frustumCulled = false; rain.visible = false; scene.add(rain);

// ---------- 起動・生成 ----------
let previewBus, wm, chunks, landmarks, bus, world, traffic, player, fx, mats, sGlow, dGlow, dpos, dcol, dsz, dN = 0;
const DMAX = 6000;
const glowPush = (x, y, z, r, g, b, s) => { if (dN >= DMAX) return; dpos.setXYZ(dN, x, y, z); dcol.setXYZ(dN, r, g, b); dsz.setX(dN, s); dN++; };
const orbis = [];
async function init() {
  try { await Promise.race([document.fonts.load('700 50px "Noto Sans JP"', '止まれバスのりば0123456789'), new Promise((r) => setTimeout(r, 2500))]); } catch (e) { }
  await loadMap('map/', status); await tick0();
  status('道路・高架を生成中…'); await tick0();
  wm = makeWorldMaterials();
  buildGlobal(scene, wm); await tick0();
  status('高層ビルを生成中…'); await tick0();
  const fac = facadeMaterial();
  const tall = buildTall(scene, fac); await tick0();
  world = buildFixtures(scene); await tick0();
  landmarks = buildLandmarks(scene); world.glow.push(...landmarks.glow);
  buildBusStopSigns(scene); bus = new BusMode(scene);
  chunks = new ChunkManager(scene, wm, fac);
  if (M.l2) chunks.l2 = new L2Manager(scene, tall, fac, IS_PHONE);
  status('車両を準備中…'); await tick0();
  mats = carMaterials();
  fx = new FX(scene, glowTex);
  traffic = new Traffic(scene, mats);
  player = new PlayerCar(scene, mats, fx);
  player.build(S.type); player.paint.color.set(S.color);
  placeStart();
  // 低画質・夜間でも路面との接地が分かるように、車体直下に柔らかな影を置く。
  const mask = document.createElement('canvas'); mask.width = mask.height = 128;
  const ctx = mask.getContext('2d');
  ctx.shadowColor = '#000'; ctx.shadowBlur = 12;
  ctx.fillRect(18, 16, 92, 96);
  const contact = new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(mask), transparent: true, opacity: 0.68, depthWrite: false }));
  contact.rotation.x = -Math.PI / 2; contact.position.y = 0.055;
  contact.geometry.userData.shared = true;
  player.group.add(contact); player.contact = contact;
  status('周辺の街並みを生成中…'); await tick0();
  while (chunks.update(player.x, player.z, 50) > 0) await tick0();
  if (chunks.l2) { status('立体の建物（PLATEAU LOD2）を読み込み中…'); await chunks.l2.idle(); }
  sGlow = makePoints(world.glow.length);
  world.glow.forEach((e, i) => { const g = sGlow.geometry.attributes; g.position.setXYZ(i, e.x, e.y, e.z); g.size.setX(i, e.s); g.nightOnly.setX(i, e.night); });
  dGlow = makePoints(DMAX); dpos = dGlow.geometry.attributes.position; dcol = dGlow.geometry.attributes.color; dsz = dGlow.geometry.attributes.size;
  buildOrbis();
  traffic.center = { x: player.x, z: player.z };
  traffic.setDensity(S.density, player);
  for (let i = 0; i < 200; i++) traffic.update(0.1, i * 0.1, null);
  simTime = 20;
  buildMinimap();
  applyQuality();
  refreshStaticGlow();
  buildTuneUI();
  $('loadingBar').value = $('loadingBar').max;
  document.body.classList.remove('loading');
  $('settings').inert = false;
  photoStatus(); status(goLabel()); $('go').disabled = false;
  loop();
  setupTouch(keys, (code) => window.dispatchEvent(new KeyboardEvent('keydown', { code })), () => { S.manual = player.perf.trans === 'MT'; S.blink = player.blink; return S; });
  window.__nd = { THREE, scene, bus, startBus, stopBus, chunks, ll, resetToRoad, world, renderer, traffic, player, S, camera, applyEnvironment, M, rules: R2, snapCam: () => { camInit = false; } };
}
function refreshStaticGlow() { const c = sGlow.geometry.attributes.color; world.glow.forEach((e, i) => c.setXYZ(i, e.c[0], e.c[1], e.c[2])); c.needsUpdate = true; }

// 緯度経度 → ローカル座標（原点 35.171N 136.933E）
const LAT0 = 35.171, LON0 = 136.933;
function ll(lat, lon) { return [(lon - LON0) * Math.cos(LAT0 * Math.PI / 180) * 111320, -(lat - LAT0) * 110574]; }
// 出発地点: 名古屋駅の東、桜通
const START = ll(35.1712, 136.8868);
function startLink() {
  let best = null, bd = 1e9;
  for (const lk of M.aiLinks) {
    if (lk.rank < 6 || lk.e.elev) continue;
    const p = linkPos(lk, (lk.s0 + lk.s1) / 2, 0, {});
    const d = Math.hypot(p.x - START[0], p.z - START[1]) - (p.tx > 0.8 ? 120 : 0);
    if (d < bd) { bd = d; best = lk; }
  }
  return best;
}
function placeStart() {
  const lk = startLink();
  const p = linkPos(lk, Math.min(lk.s0 + 17, (lk.s0 + lk.s1) * 0.5), laneOff(lk, lk.n - 1), {});
  player.place(p.x, p.z, Math.atan2(p.tx, p.tz), p.y);
}
function resetToRoad(repair) {
  // 近くの車線へ
  let best = null, bd = 1e9;
  const h = player.yaw;
  for (const lk of M.links) {
    const e = lk.e;
    if (e.cls === 'pedestrian' || e.cls === 'service') continue;
    if (Math.abs(e.px[0] - player.x) > 600 && Math.abs(e.px[e.px.length - 1] - player.x) > 600) continue;
    for (let s = lk.s0 + 3; s < lk.s1 - 3; s += 5) {
      const p = linkPos(lk, s, laneOff(lk, lk.n - 1), {});
      const d = Math.hypot(p.x - player.x, p.z - player.z) + Math.abs(p.y - player.y) * 3 - (Math.sin(h) * p.tx + Math.cos(h) * p.tz) * 4;
      if (d < bd) { bd = d; best = { p }; }
    }
  }
  if (repair) { player.build(player.type, true); fx.clearDebris(); }
  if (best) {
    player.place(best.p.x, best.p.z, Math.atan2(best.p.tx, best.p.tz), best.p.y);
    camInit = false;
  }
}
// オービス（名古屋高速と幹線道路）
function buildOrbis() {
  const cand = M.links.filter((l) => (l.e.cls === 'motorway' && l.L > 300) || (l.rank >= 7 && !l.e.elev && l.L > 160));
  const pickL = [];
  for (const want of ['motorway', 'motorway', 'trunk', 'primary']) { const c = cand.filter((l) => l.e.cls === want && !pickL.includes(l)); if (c.length) pickL.push(c[(c.length * 0.37 | 0) % c.length]); }
  const mat = new THREE.MeshStandardMaterial({ color: 0x8e9296, metalness: 0.7, roughness: 0.4 }), dark = new THREE.MeshStandardMaterial({ color: 0x222428, roughness: 0.5 });
  for (const lk of pickL) {
    const s = (lk.s0 + lk.s1) / 2, p = linkPos(lk, s, 0, {});
    const span = lk.e.lf > 0 && lk.e.lb > 0 ? [lk.e.med / 2, lk.e.med / 2 + lk.n * lk.e.lw] : [-lk.n * lk.e.lw / 2, lk.n * lk.e.lw / 2];
    const a = linkPos(lk, s, span[1] + 0.6, {}), b = linkPos(lk, s, span[0] - 0.2, {});
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 6.4), mat); pole.position.set(a.x, a.y + 3.2, a.z); g.add(pole);
    const L = Math.hypot(a.x - b.x, a.z - b.z) + 0.4;
    const beam = new THREE.Mesh(new THREE.BoxGeometry(L, 0.35, 0.3), mat); beam.position.set((a.x + b.x) / 2, a.y + 6.3, (a.z + b.z) / 2); beam.rotation.y = Math.atan2(-(b.z - a.z), b.x - a.x); g.add(beam);
    for (let k = 0; k < lk.n; k++) { const c = linkPos(lk, s, laneOff(lk, k), {}); const cam = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 0.6), dark); cam.position.set(c.x, c.y + 5.8, c.z); g.add(cam); }
    scene.add(g);
    orbis.push({ lk, s, x: p.x, y: p.y, z: p.z });
  }
}

// ---------- 時刻・天候 ----------
const C = (h) => new THREE.Color(h);
function applyEnvironment(force = false) {
  const h = S.tod, t = (h - 6.0) / 10.75;
  const el = Math.sin(Math.PI * t) * 0.72 - (t < 0 || t > 1 ? 0.25 * Math.min(1, Math.abs(t < 0 ? t : t - 1) * 3) : 0);
  const az = Math.PI * (0.5 + t);
  const sunDir = new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az)).normalize();
  const se = sunDir.y;
  const day = smooth(-0.08, 0.18, se), night = 1 - smooth(-0.14, 0.03, se), gold = smooth(0.32, 0.03, se) * smooth(-0.1, 0.02, se);
  const cloud = S.weather === 'clear' ? 0 : S.weather === 'cloudy' ? 0.75 : 1;
  const zen = C(0x0a1430).lerp(C(0x2f5fa8), day).lerp(C(0x3d4a6a), gold * 0.4);
  const hor = C(0x1a1820).lerp(C(0xaec5dd), day).lerp(C(0xf0a46a), gold * 0.85);
  const gray = C(0x8d949b).multiplyScalar(0.12 + day * 0.88);
  zen.lerp(gray.clone().multiplyScalar(0.85), cloud * 0.85); hor.lerp(gray, cloud * 0.8);
  skyU.zen.value.copy(zen); skyU.hor.value.copy(hor); skyU.sunDir.value.copy(sunDir);
  skyU.sunCol.value.copy(C(0xfff1d8).lerp(C(0xff8a3c), gold)).multiplyScalar(day > 0 ? 1 : 0);
  skyU.night.value = night; skyU.cloud.value = cloud;
  shared.uNight.value = clamp(night + (cloud > 0.9 ? 0.12 : 0) * day + gold * 0.25, 0, 1);
  scene.fog.color.copy(hor.clone().lerp(zen, 0.15));
  scene.fog.near = S.weather === 'rain' ? 50 : S.weather === 'cloudy' ? 120 : 200;
  scene.fog.far = S.weather === 'rain' ? 600 : S.weather === 'cloudy' ? 1100 : (S.quality === 'low' ? 900 : 1500);
  if (chunks) chunks.radius = S.quality === 'low' ? 650 : S.quality === 'mid' ? 850 : 1000;
  camera.far = scene.fog.far + 80; camera.updateProjectionMatrix();
  if (sGlow) sGlow.material.uniforms.uFar.value = dGlow.material.uniforms.uFar.value = scene.fog.far;
  const sunUp = se > -0.02;
  sun.color.copy(C(0xfff4e6).lerp(C(0xffa060), gold));
  sun.intensity = sunUp ? 2.9 * smooth(-0.02, 0.12, se) * (1 - cloud * 0.78) : 0.22;
  if (!sunUp) sun.color.set(0x8fa6d8);
  S.sunDir = sunUp ? sunDir : new THREE.Vector3(0.3, 0.8, 0.4).normalize();
  hemi.color.copy(zen.clone().lerp(C(0xffffff), 0.3 * day)); hemi.groundColor.copy(C(0x4a4038).lerp(C(0x2a2018), night));
  hemi.color.lerp(C(0xa8c0e2), 0.77 * night);
  hemi.groundColor.lerp(C(0x776958), 0.55 * night);
  hemi.intensity = 0.2 + day * 0.4 + night * 0.88;
  renderer.toneMappingExposure = lerp(1.0, 1.25, night);
  headL.intensity = (night > 0.15 || S.weather === 'rain') && !player?.lightsBroken.head ? 70 * Math.max(night, 0.4) : 0;
  sun.castShadow = S.quality !== 'low' && sunUp && cloud < 0.9;
  const wet = S.weather === 'rain' ? 1 : 0;
  shared.uWet.value = wet;
  if (wm) {
    wm.road.bumpScale = lerp(0.42, 0.12, wet);
    for (const m of [wm.road, wm.parking]) { m.roughness = lerp(0.9, 0.3, wet); m.color.setScalar(lerp(m === wm.road ? 1 : 0.66, 0.6, wet)); m.envMapIntensity = lerp(1, 1.28, wet); }
    for (const m of [wm.walk, wm.lot]) m.roughness = lerp(0.85, 0.45, wet);
    for (const m of [wm.white, wm.yellow]) m.roughness = lerp(0.7, 0.35, wet);
  }
  rain.visible = wet > 0; rainU.op.value = 0.32 - night * 0.1;
  if (landmarks) landmarks.setNight(shared.uNight.value);
  if (world) for (const n of world.nightMats) { const k = shared.uNight.value; if (n.prop) n.m[n.prop] = lerp(n.day, n.night, k); else n.m.color.copy(n.day).lerp(n.night, k); }
  if (mats) { mats.plate.emissiveIntensity = shared.uNight.value * 0.35; mats.deco.lantern.emissiveIntensity = 0.3 + shared.uNight.value * 1.3; }
  const key = `${Math.round(se * 60)}_${Math.round(sunDir.x * 35)}_${S.weather}`;
  if (force || key !== lastEnvKey) { lastEnvKey = key; envGround.material.color.copy(hor).multiplyScalar(0.25); const rt = pmrem.fromScene(envScene, 0, 0.5, 400); if (envRT) envRT.dispose(); envRT = rt; scene.environment = rt.texture; }
  $('clock').textContent = `${String(Math.floor(h) % 24).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
  $('wx').textContent = { clear: night > 0.6 ? '晴れ（夜）' : '晴れ', cloudy: 'くもり', rain: '雨' }[S.weather];
}
function applyQuality() {
  const q = S.quality;
  renderer.setPixelRatio(q === 'high' ? Math.min(devicePixelRatio, 1.5) : q === 'mid' ? 1 : (IS_TOUCH ? Math.min(devicePixelRatio, 1.25) : 0.75));
  renderer.shadowMap.type = q === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  const ms = q === 'high' ? 2048 : 1024;
  if (sun.shadow.mapSize.x !== ms) { sun.shadow.mapSize.set(ms, ms); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  resize(); applyEnvironment(true);
}
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  const scl = renderer.getPixelRatio() * innerHeight / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 0.06;
  if (sGlow) sGlow.material.uniforms.uScale.value = dGlow.material.uniforms.uScale.value = scl;
  if (fx) fx.smoke.material.uniforms.uScale.value = scl * 8;
}
addEventListener('resize', resize);

// ---------- 入力 ----------
const keys = {};
const KMAP = { KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'space' };
addEventListener('keydown', (e) => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
  if (!S.menu && !S.bigmap && KMAP[e.code]) { keys[KMAP[e.code]] = true; e.preventDefault(); }
  if (e.repeat) return;
  if ((e.code === 'Escape' || e.code === 'KeyP') && S.bigmap) { toggleBigMap(); return; }
  if (e.code === 'Escape' || e.code === 'KeyP') { if (S.started) toggleMenu(); return; }
  if (S.menu || !player || traveling || (S.bigmap && e.code !== 'KeyM')) return;
  if (e.code === 'KeyQ') player.blink = player.blink === 'L' ? null : 'L';
  if (e.code === 'KeyE') player.blink = player.blink === 'R' ? null : 'R';
  if (e.code === 'KeyH') player.blink = player.blink === 'H' ? null : 'H';
  if (e.code === 'KeyC') { camInit = false; camOrbit = 0; S.cam = (S.cam + 1) % 3; $('cam').textContent = ['追従', '運転席', '俯瞰'][S.cam]; }
  if (e.code === 'KeyR') { resetToRoad(true); toast('車線に戻して修理しました', 'info'); }
  if (e.code === 'KeyT') { resetToRoad(false); toast('車線に戻しました（損傷はそのまま）', 'info'); }
  if (e.code === 'KeyX' || e.code === 'ShiftLeft') keys.shiftUp = true;
  if (e.code === 'KeyZ' || e.code === 'ControlLeft') keys.shiftDown = true;
  if (e.code === 'KeyN') { S.muted = !S.muted; if (audio) audio.master.gain.value = S.muted ? 0 : 0.8; toast(S.muted ? '消音しました' : '音を出します', 'info'); }
  if (e.code === 'KeyM') toggleBigMap();
  if (e.code === 'KeyO' && bus && bus.active) { const m = bus.toggleDoor(player); if (m) toast(m, 'info'); if (bus.door) burst(0.25, 600, 0.6, 'bandpass'); }
  if (e.code === 'KeyF') { const f = $('fps'); f.style.display = f.style.display === 'none' ? '' : 'none'; }
});
addEventListener('keyup', (e) => { if (KMAP[e.code]) keys[KMAP[e.code]] = false; });
function clearKeys() {
  for (const k in keys) delete keys[k];
  drag = null; camOrbit = 0;
}
addEventListener('blur', clearKeys);
let drag = null, camOrbit = 0;
$('c').addEventListener('pointerdown', e => {
  if (drag || e.button || S.menu || S.bigmap) return;
  drag = { id: e.pointerId, x: e.clientX };
  $('c').setPointerCapture(e.pointerId);
});
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  $('c').addEventListener(event, e => { if (e.pointerId === drag?.id) drag = null; });
}
$('c').addEventListener('pointermove', e => {
  if (e.pointerId !== drag?.id || S.menu || S.bigmap) return;
  const range = S.cam === 1 ? 1.35 : Math.PI;
  camOrbit = clamp(camOrbit - (e.clientX - drag.x) * 0.006, -range, range);
  drag.x = e.clientX;
});

// ---------- メニュー・チューニング ----------
function segUI(id, get, cb) {
  const el = $(id);
  const reflect = () => el.querySelectorAll('button').forEach(b => {
    const current = String(get()) === b.dataset.v;
    b.classList.toggle('on', current);
    b.setAttribute('aria-pressed', String(current));
  });
  reflect();
  for (const b of el.querySelectorAll('button')) {
    b.onclick = () => { cb(b.dataset.v); reflect(); };
  }
}
segUI('tspd', () => S.tspeed, (v) => { S.tspeed = +v; });
segUI('wxs', () => S.weather, (v) => { S.weather = v; applyEnvironment(true); });
function photoStatus() {
  $('photoState').textContent = chunks?.l2 && player ? chunks.l2.describe(player.x,player.z) : '詳細データなし';
}
segUI('photoMode', () => chunks?.l2?.photos === false ? '0' : '1', v => {
  chunks?.l2?.setPhotos(v==='1'); photoStatus();
});
segUI('qual', () => S.quality, (v) => { S.quality = v; applyQuality(); });
segUI('rules', () => (S.rules ? '1' : '0'), (v) => { S.rules = v === '1'; });
{ const sel = $('route'); ROUTES.forEach((R, i) => { const o = document.createElement('option'); o.value = i; o.textContent = `${R.id}　${R.title}`; sel.appendChild(o); }); }
segUI('mode', () => S.wantMode, (v) => { S.wantMode = v; document.querySelector('[data-p=p2]').disabled = v === 'bus' || S.mode === 'bus'; $('routeRow').style.display = v === 'bus' ? '' : 'none'; $('go').textContent = goLabel(); });
$('route').onchange = () => { $('go').textContent = goLabel(); };
function goLabel() { if (!S.started) return S.wantMode === 'bus' ? 'バスで出発' : '走り出す'; if (S.wantMode === 'bus' && (S.mode !== 'bus' || +$('route').value !== S.route)) return 'この系統で出発'; if (S.wantMode === 'free' && S.mode === 'bus') return '自由走行に切り替え'; return '走行に戻る'; }
const fmtT = (h) => `${String(Math.floor(h) % 24).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`;
$('tod').value = S.tod; $('todv').textContent = fmtT(S.tod);
$('tod').oninput = () => { S.tod = +$('tod').value; $('todv').textContent = fmtT(S.tod); applyEnvironment(); };
$('dens').value = S.density; $('densv').textContent = S.density + '台/km²';
$('dens').oninput = () => { S.density = +$('dens').value; $('densv').textContent = S.density + '台/km²'; if (traffic) traffic.setDensity(S.density, player); };
for (const tab of document.querySelectorAll('.tab')) {
  tab.setAttribute('aria-controls', tab.dataset.p);
  tab.setAttribute('aria-pressed', String(tab.classList.contains('on')));
  tab.onclick = () => {
    for (const other of document.querySelectorAll('.tab')) {
      other.classList.toggle('on', tab === other);
      other.setAttribute('aria-pressed', String(tab === other));
      $(other.dataset.p).classList.toggle('on', tab === other);
    }
    $('settings').scrollTop = 0;
  };
}
function buildTuneUI() {
  const show = id => {
    const g = GARAGE.find(x => x.id === id);
    for (const b of $('garage').children) b.setAttribute('aria-selected', String(b.dataset.id === id));
    const box = $('cars'); box.innerHTML = '';
    for (const [kind, list] of [['real', g.real], ['custom', g.custom]]) for (const t of list) {
      const b = document.createElement('button'), tag = document.createElement('i');
      tag.textContent = kind === 'real' ? '実在車' : 'カスタム'; tag.className = kind;
      b.append(tag, SPECS[t].label); b.setAttribute('aria-pressed', String(t === S.type));
      b.onclick = () => pick(t); box.appendChild(b);
    }
    if (!g.real.length) { const n = document.createElement('small'); n.textContent = 'このタブの実在車はまだありません'; box.appendChild(n); }
  };
  const pick = type => {
    S.type = type;
    if (type === 'crosstrek') $('swatches').lastElementChild.click();
    const keep = { x: player.x, z: player.z, yaw: player.yaw, y: player.y };
    player.build(type); player.paint.color.set(S.color);
    player.place(keep.x, keep.z, keep.yaw, keep.y); fx.clearDebris();
    show(GARAGE.find(g => [...g.real, ...g.custom].includes(type)).id); renderTune();
  };
  $('garage').innerHTML = '';
  for (const g of GARAGE) {
    const b = document.createElement('button'); b.textContent = g.label; b.dataset.id = g.id; b.setAttribute('role', 'tab');
    b.onclick = () => show(g.id); $('garage').appendChild(b);
  }
  show(GARAGE.find(g => [...g.real, ...g.custom].includes(S.type)).id);
  const sw = $('swatches'); sw.innerHTML = '';
  for (const c of [0xe9e8e3, 0x111214, 0xb9bdc1, 0x8e1b1b, 0x1d3f8a, 0x2f5f3a, 0xe2b52a, 0x6a6e74, 0xd96a1e, 0x829eab]) {
    const b = document.createElement('button'); b.style.background = '#' + c.toString(16).padStart(6, '0'); b.setAttribute('aria-label', ['白', '黒', 'シルバー', '赤', '青', '緑', '黄', 'グレー', 'オレンジ','青灰色'][sw.childElementCount]);
    b.setAttribute('aria-pressed', String(c === S.color));
    b.onclick = () => {
      S.color = c; player.paint.color.set(c);
      for (const elem of sw.children) elem.setAttribute('aria-pressed', String(elem === b));
    };
    sw.appendChild(b);
  }
  const change = step => pick(PLAYER_TYPES[(PLAYER_TYPES.indexOf(S.type) + step + PLAYER_TYPES.length) % PLAYER_TYPES.length]);
  $('prevCar').onclick = () => change(-1);
  $('nextCar').onclick = () => change(1);
  $('tunereset').onclick = () => { player.perf = defaultPerf(S.type); player.Iz = player.perf.mass * (player.sp.L ** 2 + player.sp.W ** 2) / 12; renderTune(); toast('性能をデフォルトに戻しました', 'info'); };
  renderTune();
}
function renderTune() {
  const box = $('tune'); box.innerHTML = '';
  const p = player.perf, d = defaultPerf(S.type);
  for (const t of TUNE) {
    if (t.head) { const h = document.createElement('div'); h.className = 'thead'; h.textContent = t.head; box.appendChild(h); }
    const row = document.createElement('div'); row.className = 'trow';
    const lab = document.createElement('label'); lab.textContent = t.label; row.appendChild(lab);
    if (t.options) {
      const s = document.createElement('div'); s.className = 'seg';
      for (const o of t.options) { const b = document.createElement('button'); b.textContent = o; b.className = p[t.k] === o ? 'on' : ''; b.onclick = () => { p[t.k] = o;
        if (t.k === 'trans' && o === 'AT' && player.gear === 0) player.gear = player.u < -0.1 ? -1 : 1;
        renderTune(); }; s.appendChild(b); }
      row.appendChild(s);
    } else {
      const wrap = document.createElement('div'); wrap.className = 'tv';
      const r = document.createElement('input'); r.type = 'range'; lab.htmlFor = r.id = 'tune-' + t.k; r.min = t.min; r.max = t.max; r.step = t.step; r.value = p[t.k];
      const v = document.createElement('span'); v.className = 'val';
      const show = () => { const x = +r.value; v.textContent = (t.step < 1 ? x.toFixed(2) : Math.round(x)) + (t.unit ? ' ' + t.unit : ''); v.classList.toggle('mod', Math.abs(x - d[t.k]) > t.step / 2); };
      r.oninput = () => { p[t.k] = +r.value; if (t.k === 'mass') player.Iz = p.mass * (player.sp.L ** 2 + player.sp.W ** 2) / 12; show(); $('ps').textContent = Math.round(player.maxPowerPS()); $('modelSpec').textContent = [p.drive, p.cvt ? (p.trans === 'AT' ? 'CVT' : 'マニュアルモード7段') : p.gears.length + p.trans, $('ps').textContent + ' PS'].join('  ·  '); };
      show(); wrap.append(r, v); row.appendChild(wrap);
    }
    box.appendChild(row);
  }
  $('ps').textContent = Math.round(player.maxPowerPS());
  $('modelName').textContent = player.sp.label.split('（')[0];
  $('modelSpec').textContent = [p.drive, p.cvt ? (p.trans === 'AT' ? 'CVT' : 'マニュアルモード7段') : p.gears.length + p.trans, $('ps').textContent + ' PS'].join('  ·  ');
}
function toggleMenu() {
  S.menu = !S.menu; $('menu').classList.toggle('hide', !S.menu);
  $('menu').inert = !S.menu;
  document.body.classList.toggle('paused', S.menu);
  if (!S.menu) {
    if (previewBus) previewBus.group.visible = false;
    player.group.visible = true;
    player.group.rotation.set(0, player.yaw, 0); player.group.rotateX(-player.slope);
    turn = null; showcase.classList.remove('dragging');
    camera.clearViewOffset(); camera.fov = 60; resize(); camInit = false;
  }
  if (S.menu) { photoStatus(); previewAngle = 0.72; $('tod').value = S.tod; $('todv').textContent = fmtT(S.tod); }
  clearKeys();
}
$('go').onclick = () => {
  const wantBus = S.wantMode === 'bus', ri = +$('route').value;
  if (!S.started) {
    S.started = true; traffic.started = true; initAudio();
    for (const v of traffic.vs) if (Math.hypot(v.x - player.x, v.z - player.z) < 16) traffic.respawn(v, player);
    $('hud').classList.add('on');
  }
  toggleMenu();
  if (wantBus && (S.mode !== 'bus' || ri !== S.route || !bus.active)) startBus(ri);
  else if (!wantBus && S.mode === 'bus') stopBus();
  $('go').textContent = goLabel();
};
$('bAgain').onclick = () => startBus(S.route);
$('bOther').onclick = () => { $('busres').classList.remove('on'); toggleMenu(); };
$('bFree').onclick = () => { stopBus(); S.wantMode = 'free'; $('mode').querySelector('[data-v=free]').click(); $('routeRow').style.display = 'none'; $('go').textContent = goLabel(); };
$('openMenu').onclick = toggleMenu;
$('openMap').onclick = toggleBigMap;

// ---------- トースト ----------
function toast(t, k = 'info') {
  const el = document.createElement('div'); el.className = 'toast ' + k; el.textContent = t;
  const box = $('toasts'); box.appendChild(el); while (box.children.length > 4) box.firstChild.remove();
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 450); }, 3600);
}

// ---------- 音 ----------
let audio = null;
function initAudio() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const master = ctx.createGain(); master.gain.value = 0.8; master.connect(ctx.destination);
    const eng = ctx.createGain(); eng.gain.value = 0; const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 400; lp.Q.value = 2; lp.connect(eng); eng.connect(master);
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; const o2 = ctx.createOscillator(); o2.type = 'triangle';
    const g2 = ctx.createGain(); g2.gain.value = 0.6; o1.connect(lp); o2.connect(g2); g2.connect(lp); o1.start(); o2.start();
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), nd = nb.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const mk = (type, f, q) => { const s = ctx.createBufferSource(); s.buffer = nb; s.loop = true; const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = ctx.createGain(); g.gain.value = 0; s.connect(fl); fl.connect(g); g.connect(master); s.start(); g.filter = fl; return g; };
    const o3 = ctx.createOscillator(); o3.type = 'sine'; const g3 = ctx.createGain(); g3.gain.value = 0.5; o3.connect(g3); g3.connect(lp); o3.start();
    const o4 = ctx.createOscillator(); o4.type = 'sine'; const whistle = ctx.createGain(); whistle.gain.value = 0; o4.connect(whistle); whistle.connect(master); o4.start();
    audio = { o3, o4, whistle, intake: mk('bandpass', 300, 1.2), ctx, master, eng, lp, o1, o2, nb, road: mk('bandpass', 420, 0.7), wind: mk('highpass', 1800, 0.5), rainN: mk('highpass', 3500, 0.3), skid: mk('bandpass', 1200, 4), rpm: 800, lastPhase: 0 };
    ctx.resume();
  } catch (e) { audio = null; }
}
function burst(vol, f, dur, type = 'lowpass') {
  if (!audio || S.muted) return;
  const { ctx } = audio, s = ctx.createBufferSource(); s.buffer = audio.nb; const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; const g = ctx.createGain();
  g.gain.setValueAtTime(Math.min(1.2, vol), ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
  s.connect(fl); fl.connect(g); g.connect(audio.master); s.start(); s.stop(ctx.currentTime + dur + 0.05);
}
function tick(hi) {
  if (!audio || S.muted) return;
  const { ctx } = audio, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = 'square'; o.frequency.value = hi ? 1650 : 1150; g.gain.setValueAtTime(0.05, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.035);
  o.connect(g); g.connect(audio.master); o.start(); o.stop(ctx.currentTime + 0.05);
}
function updateAudio(dt) {
  if (!audio) return;
  const kmh = player.speed * 3.6, thr = player.throttle, t = audio.ctx.currentTime;
  // 爆発の回数は気筒数で決まる。低い成分で気筒ごとの不ぞろいを、雑音で吸気音を作る。
  const p = player.perf, load = thr * (player.brake ? 0 : 1), cut = player.shiftT > 0.05 ? 0.45 : 1;
  audio.rpm = Math.max(player.rpm, 0); const f = audio.rpm / 120 * (p.cyl || 4);
  audio.o1.frequency.setTargetAtTime(f, t, 0.025); audio.o2.frequency.setTargetAtTime(f * 0.5, t, 0.025); audio.o3.frequency.setTargetAtTime(audio.rpm / 120, t, 0.025);
  audio.lp.frequency.setTargetAtTime(180 + audio.rpm * 0.16 + load * 700, t, 0.05);
  audio.eng.gain.setTargetAtTime(audio.rpm < 60 ? 0 : (0.045 + load * 0.075 + audio.rpm / 70000) * cut * (player.dmg.engine < 0.5 ? 0.6 : 1), t, 0.05);
  audio.intake.filter.frequency.setTargetAtTime(180 + f * 1.6, t, 0.05); audio.intake.gain.setTargetAtTime(load * audio.rpm / p.redline * 0.1 * cut, t, 0.06);
  audio.o4.frequency.setTargetAtTime(2600 + audio.rpm * 1.1, t, 0.2); audio.whistle.gain.setTargetAtTime(p.turbo * load * clamp((audio.rpm - 1800) / 3000, 0, 1) * 0.006, t, 0.15);
  audio.road.gain.setTargetAtTime(Math.min(0.12, kmh * 0.0016) * (S.weather === 'rain' ? 1.8 : 1), t, 0.1);
  audio.wind.gain.setTargetAtTime(Math.max(0, kmh - 40) * 0.0006, t, 0.2);
  audio.rainN.gain.setTargetAtTime(S.weather === 'rain' ? 0.05 : 0, t, 0.5);
  // タイヤの鳴きは、実際に滑っている輪の強さと速さに合わせる。濡れた路面では鳴きにくい。
  const slip = Math.max(0, ...player.wheels.map(w => w.sliding ? w.slip : 0));
  audio.skid.filter.frequency.setTargetAtTime(820 + Math.min(700, slip * 45), t, 0.06);
  audio.skid.gain.setTargetAtTime(Math.min(1, player.skid * 1.6) * (S.weather === 'rain' ? 0.05 : 0.15) * (player.onRoad ? 1 : 0.3), t, 0.04);
  if (player.bump > 0.55) burst(Math.min(0.5, player.bump * 0.28), 90 + player.bump * 60, 0.16);
  player.bump = 0;
  const ph = Math.floor(simTime * 2.7) % 2;
  if (player.blink && ph !== audio.lastPhase) tick(ph === 0);
  audio.lastPhase = ph;
}

// ---------- ミニマップ ----------
let mapCanvas, MS = 4096, MK, mapOrder = [];
function buildMinimap() {
  mapCanvas = document.createElement('canvas'); mapCanvas.width = mapCanvas.height = MS;
  const g = mapCanvas.getContext('2d'); MK = MS / (M.half * 2 + 40);
  const T = (x, z) => [(x + M.half + 20) * MK, (z + M.half + 20) * MK];
  g.fillStyle = '#161b22'; g.fillRect(0, 0, MS, MS);
  for (const [typ, ring] of M.areas) { if (typ === 3) continue; g.fillStyle = typ === 1 ? '#22382a' : '#1d3550'; g.beginPath(); for (let i = 0; i < ring.length; i += 2) { const [x, y] = T(ring[i], ring[i + 1]); i ? g.lineTo(x, y) : g.moveTo(x, y); } g.fill(); }
  g.fillStyle = '#262c35';
  for (const b of M.blds) { if (b.p.length < 6) continue; g.beginPath(); for (let i = 0; i < b.p.length; i += 2) { const [x, y] = T(b.p[i], b.p[i + 1]); i ? g.lineTo(x, y) : g.moveTo(x, y); } g.fill(); }
  g.lineCap = 'round'; g.lineJoin = 'round';
  const order = mapOrder = [...M.edges].sort((a, b) => a.rank - b.rank);
  for (const e of order) {
    if (e.cls === 'pedestrian') continue;
    g.strokeStyle = e.elev ? '#2fe0b8' : e.rank >= 7 ? '#c9b37a' : e.rank >= 5 ? '#8e98a4' : '#5a636e';
    g.lineWidth = Math.max(1, e.w * MK * (e.elev ? 0.7 : 1));
    g.beginPath(); for (let k = 0; k < e.px.length; k++) { const [x, y] = T(e.px[k], e.pz[k]); k ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke();
  }
}
const mctx = $('map').getContext('2d');
function drawMap() {
  const W = 440, sc2 = 0.75, cx = W / 2, cy = W / 2 + 40;
  mctx.save(); mctx.fillStyle = '#161b22'; mctx.fillRect(0, 0, W, W);
  mctx.translate(cx, cy); mctx.rotate(Math.PI + player.yaw); mctx.scale(sc2 / MK, sc2 / MK);
  mctx.translate(-(player.x + M.half + 20) * MK, -(player.z + M.half + 20) * MK);
  mctx.drawImage(mapCanvas, 0, 0);
  mctx.restore();
  if (bus && bus.active) {
    mctx.save(); mctx.translate(cx, cy); mctx.rotate(Math.PI + player.yaw); mctx.scale(sc2, sc2); mctx.translate(-player.x, -player.z);
    mctx.strokeStyle = 'rgba(80,160,255,0.85)'; mctx.lineWidth = 9; mctx.lineJoin = 'round'; mctx.beginPath();
    let first = true; for (const p of bus.r.poly) { if (p.d < bus.prog - 40 || Math.abs(p.x - player.x) > 500 || Math.abs(p.z - player.z) > 500) { first = true; continue; } first ? mctx.moveTo(p.x, p.z) : mctx.lineTo(p.x, p.z); first = false; } mctx.stroke();
    bus.r.stops.forEach((st, i) => { if (i < bus.next) return; mctx.fillStyle = i === bus.next ? '#2fe0b8' : '#fff'; mctx.beginPath(); mctx.arc(st.x, st.z, i === bus.next ? 11 : 7, 0, 7); mctx.fill(); });
    mctx.restore();
  }
  mctx.save(); mctx.translate(cx, cy); mctx.rotate(Math.PI + player.yaw); mctx.scale(sc2, sc2); mctx.translate(-player.x, -player.z);
  for (const v of traffic.vs) {
    if (Math.abs(v.x - player.x) > 380 || Math.abs(v.z - player.z) > 380) continue;
    mctx.fillStyle = v.state === 'wreck' ? '#ff6b5e' : v.type === 'taxi' ? '#e7c14a' : v.type === 'bus' ? '#45c063' : v.type === 'police' ? (v.lightOn ? '#ff3b30' : '#fff') : '#a9b4be';
    mctx.fillRect(v.x - 2.5, v.z - 2.5, 5, 5);
  }
  mctx.restore();
  mctx.fillStyle = '#2fe0b8'; mctx.beginPath(); mctx.moveTo(cx, cy - 16); mctx.lineTo(cx + 10, cy + 10); mctx.lineTo(cx, cy + 4); mctx.lineTo(cx - 10, cy + 10); mctx.closePath(); mctx.fill();
  const ang = Math.PI + player.yaw;
  mctx.fillStyle = '#ff6b5e'; mctx.font = 'bold 26px Rajdhani'; mctx.textAlign = 'center'; mctx.textBaseline = 'middle';
  mctx.fillText('N', clamp(cx + Math.sin(-ang) * -170, 24, W - 24), clamp(cy + Math.cos(-ang) * -170, 24, W - 24));
}

// ---------- 全体マップ（Mキー） ----------
const LANDMARKS = [['名古屋駅', 35.1709, 136.8815], ['名古屋城', 35.1856, 136.8996], ['MIRAI TOWER', 35.17234, 136.90836], ['栄', 35.1700, 136.9086], ['伏見', 35.1691, 136.8977], ['大須', 35.1597, 136.9020], ['鶴舞公園', 35.1555, 136.9195], ['千種', 35.1703, 136.9318], ['今池', 35.1660, 136.9370], ['覚王山', 35.1665, 136.9532], ['本山', 35.1630, 136.9625], ['星ヶ丘', 35.1621, 136.9853], ['東山動植物園', 35.1567, 136.9773], ['名古屋大学', 35.1544, 136.9661], ['八事', 35.1370, 136.9640], ['金山', 35.1435, 136.9010], ['熱田神宮', 35.1283, 136.9087], ['ナゴヤドーム', 35.1859, 136.9474], ['大曽根', 35.1914, 136.9365]].map(([n, la, lo]) => [n, ...ll(la, lo)]);
$('bmclose').onclick = () => toggleBigMap();
function toggleBigMap() {
  if (!mapCanvas || !S.started || traveling) return;
  S.bigmap = !S.bigmap; $('bigmap').classList.toggle('on', S.bigmap);
  if (S.bigmap) { buildJumpButtons(); drawBig(); }
  clearKeys();
}

// ---------- ファストトラベル ----------
let traveling = false;
// (x,z) に最も近い地上の車線（生活道路以上）
function nearestLane(x, z) {
  let best = null, bd = 1e9;
  for (let r = 1; r <= 12 && !best; r += 3) {
    const gx0 = Math.floor(x / M.G), gz0 = Math.floor(z / M.G);
    for (let gx = gx0 - r; gx <= gx0 + r; gx++) for (let gz = gz0 - r; gz <= gz0 + r; gz++) {
      for (const [e, k] of M.grid.get(M.gk(gx, gz)) || []) {
        if (k < 0 || e.elev || e.cls === 'pedestrian' || e.cls === 'service' || e.cls === 'ring' || e.rank < 3) continue;
        const ax = e.px[k], az = e.pz[k], dx = e.px[k + 1] - ax, dz = e.pz[k + 1] - az, L2 = dx * dx + dz * dz || 1e-9;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
        const d = Math.hypot(ax + dx * t - x, az + dz * t - z) - e.rank * 0.8;
        if (d < bd) { bd = d; best = { e, es: e.cum[k] + Math.sqrt(L2) * t }; }
      }
    }
  }
  if (!best) return null;
  const lks = M.links.filter((l) => l.e === best.e);
  const lk = lks.find((l) => l.d > 0) || lks[0]; if (!lk) return null;
  let s = lk.d > 0 ? best.es : best.e.L - best.es;
  if (lk.s1 - lk.s0 > 8) s = clamp(s, lk.s0 + 4, lk.s1 - 4);
  return { lk, p: linkPos(lk, s, laneOff(lk, lk.n - 1), {}) };
}
async function fastTravel(x, z, label = '') {
  if (traveling) return;
  if (bus && bus.active) { toast('バス運転中はワープできません（メニューで自由走行に戻せます）', 'warn'); return; }
  const hit = nearestLane(x, z);
  if (!hit) { toast('近くに道路が見つかりませんでした', 'warn'); return; }
  await teleport({ x: hit.p.x, z: hit.p.z, yaw: Math.atan2(hit.p.tx, hit.p.tz), y: hit.p.y }, label || (M.names[hit.lk.e.name] || ''));
  toast(`${label || '指定した場所'}へ移動しました`, 'info');
}
async function teleport(p, label, before = null) {
  traveling = true;
  $('travelto').textContent = label; $('travel').classList.add('on');
  if (S.bigmap) { S.bigmap = false; $('bigmap').classList.remove('on'); }
  clearKeys();
  await tick0();
  if (before) before();
  player.place(p.x, p.z, p.yaw, p.y || 0);
  player.blink = null; fx.clearDebris();
  try {
    while (chunks.update(p.x, p.z, 50) > 0) await tick0();
    if (chunks.l2) await chunks.l2.idle();
    traffic.center = { x: p.x, z: p.z };
    for (let i = 0; i < 80; i++) { traffic.update(0.1, simTime, null); if (i % 20 === 19) await tick0(); }
    for (const v of traffic.vs) if (Math.hypot(v.x - p.x, v.z - p.z) < 18) traffic.respawn(v, player);
  } catch (e) { console.error(e); }
  R2.prev = null; R2.inBox = false; R2.minSp = Infinity; R2.orbisPrev = {};
  camInit = false; clock.getDelta();
  $('travel').classList.remove('on'); traveling = false;
}
// ---------- バス運転モード ----------
function say(text) {
  if (S.muted) return;
  try { const u = new SpeechSynthesisUtterance(text); u.lang = 'ja-JP'; u.rate = 1.0; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch (e) { }
}
function chime() { if (!audio || S.muted) return; const { ctx } = audio; [880, 660].forEach((f, i) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.28); g.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + i * 0.28 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.28 + 0.5); o.connect(g); g.connect(audio.master); o.start(ctx.currentTime + i * 0.28); o.stop(ctx.currentTime + i * 0.28 + 0.6); }); }
async function startBus(i) {
  $('busres').classList.remove('on');
  $('travelto').textContent = '系統を準備中…'; $('travel').classList.add('on'); await tick0();
  const pos = bus.start(i);
  if (!pos) { $('travel').classList.remove('on'); toast('この系統の経路を作れませんでした', 'bad'); return; }
  if (S.mode !== 'bus') S.freePerf = player.perf;
  S.mode = 'bus'; S.route = i;
  document.querySelector('[data-p="p1"]').click();
  document.querySelector('[data-p="p2"]').disabled = true;
  await teleport(pos, ROUTES[i].id + '系統　' + bus.r.stops[0].name + ' 方面', () => { player.build('bus'); player.paint.color.set(0xf3f2ec); fx.clearDebris(); });
  $('busui').classList.add('on'); $('bDoorBtn') && $('bDoorBtn').classList.add('on');
  const st = bus.r.stops[0];
  toast(`${ROUTES[i].id}系統 ${ROUTES[i].title}（停留所 ${bus.r.stops.length} か所）`, 'info');
  setTimeout(() => { chime(); say(`この バスは、${ROUTES[i].id.replace(/(\d+)/, ' $1 ')}系統、${bus.r.stops[bus.r.stops.length - 1].name}ゆきです。次は、${st.name}です。`); }, 600);
}
function stopBus(toFree = true) {
  if (!bus.active && !bus.r) return;
  bus.stop(); bus.r = null; S.mode = 'free';
  $('busui').classList.remove('on'); $('busres').classList.remove('on'); $('bDoorBtn') && $('bDoorBtn').classList.remove('on');
  document.querySelector('[data-p="p2"]').disabled = false;
  if (toFree) { const keep = { x: player.x, z: player.z, yaw: player.yaw, y: player.y }; player.build(S.type); player.paint.color.set(S.color); player.place(keep.x, keep.z, keep.yaw, keep.y);
    if (S.freePerf) {
      player.perf = S.freePerf;
      player.Iz = player.perf.mass * (player.sp.L ** 2 + player.sp.W ** 2) / 12;
    }
    renderTune();
  }
}
function showResult() {
  const r = bus.r, t = (k, v) => `<div class="rrow"><span>${k}</span><b>${v}</b></div>`;
  $('busresbody').innerHTML = `<div class="rtitle"><i style="background:${r.R.color}"></i>${r.R.id}系統　${r.stops[r.stops.length - 1].name} 到着</div>` +
    t('得点', bus.score.toLocaleString()) + t('お客さんを運んだ人数', bus.carried + ' 人') + t('停車した停留所', `${bus.served} / ${r.stops.length}`) + t('乗り残し', bus.left + ' 人') + t('減点の合計', '−' + bus.penal);
  $('busres').classList.add('on');
  try { const k = 'nd_best_' + r.R.id, b = +(localStorage.getItem(k) || 0); if (bus.score > b) { localStorage.setItem(k, bus.score); $('busresbody').innerHTML += '<div class="rbest">自己ベスト更新！</div>'; } else if (b) $('busresbody').innerHTML += `<div class="rbest dim">自己ベスト ${b.toLocaleString()}</div>`; } catch (e) { }
}
function busHud() {
  const I = bus.info(player), st = I.stop;
  $('bRoute').innerHTML = `<i style="background:${I.route.color}"></i>${I.route.id}`;
  $('bNext').textContent = st ? st.name : '終点';
  $('bDist').textContent = st ? (I.dist > 950 ? (I.dist / 1000).toFixed(1) + ' km' : Math.round(I.dist / 10) * 10 + ' m') : '';
  $('bAfter').textContent = I.after ? 'その次 ' + I.after.name : (st ? '終点' : '');
  $('bWait').textContent = st ? `待っている人 ${st.wait.length}・降りる人 ${bus.onboard.filter((p) => p.dest <= I.idx).length}` : '';
  $('bPax').textContent = I.onboard + ' / 60';
  $('bScore').textContent = I.score.toLocaleString();
  $('bDoor').textContent = I.door ? 'ドア 開' : 'ドア 閉'; $('bDoor').className = I.door ? 'open' : '';
  $('bTurn').textContent = I.off ? '経路を外れています（青い線に戻ってください）' : I.turn ? `${Math.round(I.turn.d / 10) * 10}m先 ${I.turn.t === 'L' ? '左折 ↰' : '右折 ↱'}` : '道なりに直進';
  $('bProg').style.width = (I.idx / Math.max(1, I.n - 1) * 100) + '%';
}
function buildJumpButtons() {
  const box = $('bmjump'); if (box.childElementCount) return;
  for (const [n, x, z] of LANDMARKS) { const b = document.createElement('button'); b.textContent = n; b.onclick = () => fastTravel(x, z, n); box.appendChild(b); }
}
// 全体マップの表示範囲（中心と幅[m]）。ホイール・ピンチで拡大縮小、ドラッグで移動、タップでワープ
const BV = { cx: 0, cz: 0, span: 0, hi: null, hiKey: '', lastMove: 0 };
const FULL = () => M.half * 2 + 40;
function clampView() { const F = FULL(); BV.span = clamp(BV.span || F, 500, F); const h = BV.span / 2, lim = F / 2 - h; BV.cx = clamp(BV.cx, -lim, lim); BV.cz = clamp(BV.cz, -lim, lim); BV.lastMove = performance.now(); }
function viewPt(cx, cy) { const r = $('bm').getBoundingClientRect(); return { x: BV.cx + ((cx - r.left) / r.width - 0.5) * BV.span, z: BV.cz + ((cy - r.top) / r.height - 0.5) * BV.span }; }
function zoomAt(f, cx, cy) { const p = viewPt(cx, cy), s0 = BV.span; BV.span = clamp(BV.span * f, 500, FULL()); const k = BV.span / s0; BV.cx = p.x + (BV.cx - p.x) * k; BV.cz = p.z + (BV.cz - p.z) * k; clampView(); drawBig(); }
{
  const cv = $('bm'), ptrs = new Map(); let tap = null, pinch = null;
  cv.style.touchAction = 'none';
  cv.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(Math.exp(e.deltaY * 0.0016), e.clientX, e.clientY); }, { passive: false });
  cv.addEventListener('pointerdown', (e) => {
    cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 1) tap = { x: e.clientX, y: e.clientY, t: performance.now(), moved: 0 }; else tap = null;
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), span: BV.span, mid: viewPt((a.x + b.x) / 2, (a.y + b.y) / 2) }; }
  });
  cv.addEventListener('pointermove', (e) => {
    const p = ptrs.get(e.pointerId); if (!p) return;
    const r = cv.getBoundingClientRect(), dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (ptrs.size === 1) { BV.cx -= dx / r.width * BV.span; BV.cz -= dy / r.height * BV.span; if (tap) tap.moved += Math.abs(dx) + Math.abs(dy); clampView(); drawBig(); }
    else if (ptrs.size === 2 && pinch) {
      const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      BV.span = clamp(pinch.span * pinch.d / Math.max(10, d), 500, FULL());
      // ピンチの中点の地点が指の間に来るように
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      BV.cx = pinch.mid.x - ((mx - r.left) / r.width - 0.5) * BV.span; BV.cz = pinch.mid.z - ((my - r.top) / r.height - 0.5) * BV.span;
      clampView(); drawBig();
    }
  });
  const up = (e) => {
    if (!ptrs.has(e.pointerId)) return; ptrs.delete(e.pointerId);
    if (ptrs.size < 2) pinch = null;
    if (ptrs.size === 1) { const [q] = [...ptrs.values()]; tap = null; }
    if (e.type === 'pointerup' && tap && tap.moved < 8 && performance.now() - tap.t < 600 && !traveling) {
      const { x, z } = viewPt(e.clientX, e.clientY);
      let near = null, nd = 1e9; for (const [n, lx, lz] of LANDMARKS) { const d = Math.hypot(lx - x, lz - z); if (d < nd) { nd = d; near = n; } }
      fastTravel(x, z, nd < 350 ? near + '付近' : '');
    }
    tap = null;
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  $('bmin').onclick = () => { const r = cv.getBoundingClientRect(); zoomAt(0.6, r.left + r.width / 2, r.top + r.height / 2); };
  $('bmout').onclick = () => { const r = cv.getBoundingClientRect(); zoomAt(1 / 0.6, r.left + r.width / 2, r.top + r.height / 2); };
  $('bmhere').onclick = () => { BV.cx = player.x; BV.cz = player.z; BV.span = Math.min(BV.span || FULL(), 2500); clampView(); drawBig(); };
  $('bmall').onclick = () => { BV.cx = 0; BV.cz = 0; BV.span = FULL(); clampView(); drawBig(); };
}
// 拡大時は道路・建物をベクターで描き直す（操作が止まってから）
function renderHi(W) {
  const c = BV.hi && BV.hi.width === W ? BV.hi : (BV.hi = Object.assign(document.createElement('canvas'), { width: W, height: W }));
  const g = c.getContext('2d'), s = W / BV.span, x0 = BV.cx - BV.span / 2, z0 = BV.cz - BV.span / 2;
  const T = (x, z) => [(x - x0) * s, (z - z0) * s];
  g.fillStyle = '#161b22'; g.fillRect(0, 0, W, W);
  const inV = (x, z, m = 0) => x > x0 - m && x < x0 + BV.span + m && z > z0 - m && z < z0 + BV.span + m;
  for (const [typ, ring] of M.areas) { if (typ === 3) continue; let any = false; for (let i = 0; i < ring.length; i += 2) if (inV(ring[i], ring[i + 1], 400)) { any = true; break; } if (!any) continue; g.fillStyle = typ === 1 ? '#22382a' : '#1d3550'; g.beginPath(); for (let i = 0; i < ring.length; i += 2) { const [x, y] = T(ring[i], ring[i + 1]); i ? g.lineTo(x, y) : g.moveTo(x, y); } g.fill(); }
  g.fillStyle = '#2a313b';
  for (const b of M.blds) { if (!inV(b.cx, b.cz, 60)) continue; g.beginPath(); for (let i = 0; i < b.p.length; i += 2) { const [x, y] = T(b.p[i], b.p[i + 1]); i ? g.lineTo(x, y) : g.moveTo(x, y); } g.fill(); }
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const e of mapOrder) {
    if (e.cls === 'pedestrian') continue;
    let any = false; for (let k = 0; k < e.px.length; k++) if (inV(e.px[k], e.pz[k], 200)) { any = true; break; } if (!any) continue;
    g.strokeStyle = e.elev ? '#2fe0b8' : e.rank >= 7 ? '#c9b37a' : e.rank >= 5 ? '#8e98a4' : '#5a636e';
    g.lineWidth = Math.max(1, e.w * s * (e.elev ? 0.7 : 1));
    g.beginPath(); for (let k = 0; k < e.px.length; k++) { const [x, y] = T(e.px[k], e.pz[k]); k ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke();
  }
  // 道路名（幹線のみ・拡大時）
  if (BV.span < 3200) {
    g.font = `600 ${Math.round(Math.max(12 * Math.min(2, devicePixelRatio || 1), W / 55))}px "Noto Sans JP", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; const seen = new Set();
    for (const e of mapOrder) { if (e.rank < 6 || e.elev || !M.names[e.name] || e.L < 120) continue; const n = M.names[e.name]; const k = Math.floor(e.px[0] / 600) + ',' + Math.floor(e.pz[0] / 600) + n; if (seen.has(k)) continue; const m = e.px.length >> 1; if (!inV(e.px[m], e.pz[m], -40)) continue; seen.add(k); const [x, y] = T(e.px[m], e.pz[m]); g.lineWidth = 3; g.strokeStyle = 'rgba(10,13,18,0.9)'; g.strokeText(n, x, y); g.fillStyle = '#d8c79a'; g.fillText(n, x, y); }
  }
  BV.hiKey = `${BV.cx.toFixed(1)},${BV.cz.toFixed(1)},${BV.span.toFixed(1)},${W}`;
}
function drawBig() {
  const cv = $('bm'), dpr = Math.min(2, devicePixelRatio || 1), CSS = cv.clientWidth;
  if (!CSS) return;
  const W = Math.round(CSS * dpr); if (cv.width !== W) { cv.width = W; cv.height = W; }
  const g = cv.getContext('2d');
  if (!BV.span) { BV.span = FULL(); BV.cx = 0; BV.cz = 0; }
  const s = W / BV.span, x0 = BV.cx - BV.span / 2, z0 = BV.cz - BV.span / 2;
  const T = (x, z) => [(x - x0) * s, (z - z0) * s];
  const key = `${BV.cx.toFixed(1)},${BV.cz.toFixed(1)},${BV.span.toFixed(1)},${W}`;
  if (BV.span < FULL() * 0.7 && BV.hiKey !== key && performance.now() - BV.lastMove > 220) renderHi(W);
  if (BV.span < FULL() * 0.7 && BV.hiKey === key) g.drawImage(BV.hi, 0, 0);
  else g.drawImage(mapCanvas, (x0 + M.half + 20) * MK, (z0 + M.half + 20) * MK, BV.span * MK, BV.span * MK, 0, 0, W, W);
  $('bmzoom').textContent = `×${(FULL() / BV.span).toFixed(1)}`;
  // シミュレーション範囲
  const c = traffic.center, H = traffic.SIM;
  const [ax, ay] = T(c.x - H, c.z - H), [bx, by] = T(c.x + H, c.z + H);
  g.fillStyle = 'rgba(47,224,184,0.06)'; g.fillRect(ax, ay, bx - ax, by - ay);
  g.strokeStyle = 'rgba(47,224,184,0.7)'; g.lineWidth = 1.5 * dpr; g.setLineDash([6 * dpr, 5 * dpr]); g.strokeRect(ax, ay, bx - ax, by - ay); g.setLineDash([]);
  // 他の車
  for (const v of traffic.vs) { const [x, y] = T(v.x, v.z); g.fillStyle = v.state === 'wreck' ? '#ff6b5e' : v.y > 3 ? '#2fe0b8' : '#c3ccd5'; g.fillRect(x - 1.2 * dpr, y - 1.2 * dpr, 2.4 * dpr, 2.4 * dpr); }
  // オービス
  for (const o of orbis) { const [x, y] = T(o.x, o.z); g.fillStyle = '#ff4a3d'; g.beginPath(); g.arc(x, y, 3.5 * dpr, 0, 7); g.fill(); }
  // 現在地と操作ボタンの周囲に余白を取り、縮小時に重なる地名は拡大時に表示。
  const [px, py] = T(player.x, player.z), ctl = $('bmctl');
  const used = [
    [px - 12*dpr, py - 12*dpr, px + 12*dpr, py + 12*dpr],
    [ctl.offsetLeft*dpr, 0, W, (ctl.offsetTop + ctl.offsetHeight)*dpr],
  ];
  g.font = `700 ${12 * dpr}px "Noto Sans JP", sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const [name, lx, lz] of LANDMARKS) {
    const [x, y] = T(lx, lz);
    if (x < 0 || y < 0 || x > W || y > W) continue;
    const w = g.measureText(name).width / 2 + 4*dpr, h = 9*dpr;
    const tx = clamp(x, w, W - w);
    for (const dy of [0, -15, 15, -23, 23]) {
      const ty = y + dy*dpr;
      if (ty < h || ty + h > W || used.some(([l,t,r,b]) =>
        tx+w > l && tx-w < r && ty+h > t && ty-h < b)) continue;
      used.push([tx-w, ty-h, tx+w, ty+h]);
      if (dy) {
        g.lineWidth = dpr; g.strokeStyle = '#a5c4ce';
        g.beginPath(); g.moveTo(x, y); g.lineTo(tx, ty); g.stroke();
      }
      g.lineWidth = 4*dpr; g.strokeStyle = '#0b131ded'; g.strokeText(name, tx, ty);
      g.fillStyle = '#f2f7fa'; g.fillText(name, tx, ty);
      break;
    }
  }
  if (bus && bus.active) {
    g.strokeStyle = 'rgba(80,160,255,0.9)'; g.lineWidth = 3 * dpr; g.beginPath(); bus.r.poly.forEach((p, i) => { const [x, y] = T(p.x, p.z); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke();
    bus.r.stops.forEach((st, i) => { const [x, y] = T(st.x, st.z); g.fillStyle = i < bus.next ? '#5d6a75' : i === bus.next ? '#2fe0b8' : '#fff'; g.beginPath(); g.arc(x, y, 3.2 * dpr, 0, 7); g.fill(); });
  }
  // 現在地
  const t = performance.now() / 1000;
  g.strokeStyle = `rgba(47,224,184,${0.6 - (t % 1) * 0.6})`; g.lineWidth = 2 * dpr; g.beginPath(); g.arc(px, py, (8 + (t % 1) * 22) * dpr, 0, 7); g.stroke();
  g.save(); g.translate(px, py); g.rotate(-player.yaw + Math.PI);
  g.fillStyle = '#2fe0b8'; g.strokeStyle = '#06201a'; g.lineWidth = 2 * dpr;
  g.beginPath(); g.moveTo(0, -11 * dpr); g.lineTo(8 * dpr, 9 * dpr); g.lineTo(0, 4 * dpr); g.lineTo(-8 * dpr, 9 * dpr); g.closePath(); g.fill(); g.stroke();
  g.restore();
  $('bmloc').textContent = `${R2.name || '—'}　${Math.round(player.speed * 3.6)} km/h`;
}

// ---------- 交通ルール（採点なし・案内） ----------
const wrap = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
const R2 = { limit: 50, name: '', prev: null, minSp: Infinity, inBox: false, overT: 0, lastSpd: -1e9, wrongT: 0, lastWrong: -1e9, blinkDist: 0, orbisPrev: {} };
function rulesUpdate(dt, ev) {
  const kmh = player.speed * 3.6, e = player.roadEdge;
  const box = player.onRoad && !e;
  if (e) { R2.limit = e.sp; R2.name = M.names[e.name] || (e.rank <= 3 ? '生活道路' : e.cls === 'ring' ? '外周道路' : '一般道（名称なし）'); R2.edge = e; }
  const fx = Math.sin(player.yaw), fz = Math.cos(player.yaw);
  R2.blinkDist = player.blink === 'L' || player.blink === 'R' ? R2.blinkDist + player.speed * dt : 0;
  if (box && !R2.inBox) { R2.inBox = true; R2.yaw0 = player.yaw; R2.blinkAt = player.blink; R2.blinkDistAt = R2.blinkDist; }
  if (!box && R2.inBox && e) {
    R2.inBox = false;
    const dy = wrap(player.yaw - R2.yaw0);
    if (Math.abs(dy) > 0.9 && kmh > 3) {
      const turn = dy > 0 ? 'L' : 'R';
      if (R2.blinkAt !== turn) ev.push({ t: `合図なしで${turn === 'L' ? '左' : '右'}折しました（30m手前からウインカー）`, k: 'warn' });
      if (player.blink === turn) player.blink = null;
    }
  }
  if (e && kmh > 2) {
    const tx = player.roadT[0], tz = player.roadT[1], d = fx * tx + fz * tz > 0 ? 1 : -1;
    // 逆走・右側通行
    const latT = player.roadLat * d;
    const bad = (e.ow && d < 0) || (!e.ow && e.lb > 0 && latT < -0.4 && Math.abs(fx * tx + fz * tz) > 0.7);
    if (bad && kmh > 10) { R2.wrongT += dt; if (R2.wrongT > 1.5 && simTime - R2.lastWrong > 12) { R2.lastWrong = simTime; ev.push({ t: e.ow ? '一方通行を逆走しています！' : '右側にはみ出しています（日本は左側通行）', k: 'bad' }); } } else R2.wrongT = 0;
    // 停止線
    const lk = (e._lk || (e._lk = {}))[d] || (e._lk[d] = M.links.find((l) => l.e === e && l.d === d));
    if (lk) {
      const s = d > 0 ? player.roadS : e.L - player.roadS, front = s + player.sp.L / 2;
      const key = lk.id;
      const ctrl = lk.sig || lk.stop;
      if (ctrl) {
        const dist = lk.stopS - front;
        if (dist > 0 && dist < 20) R2.minSp = Math.min(R2.minSp, player.speed);
        if (dist > 25) R2.minSp = Infinity;
        if (R2.prev && R2.prev.key === key && R2.prev.dist > 0 && dist <= 0) {
          if (lk.sig) { const st = signalState(lk.cl, lk.axis, simTime); if (st === 'R' || (st === 'RA' && player.blink !== 'R')) ev.push({ t: '信号無視です（赤信号で停止線を越えました）', k: 'bad' }); }
          else if (R2.minSp > 0.6) ev.push({ t: '一時不停止 —「止まれ」は停止線の手前で完全停止', k: 'bad' });
          else ev.push({ t: '一時停止OK。左右を確認して進みましょう', k: 'good' });
          R2.minSp = Infinity;
        }
        R2.prev = { key, dist };
      }
      for (const [i, o] of orbis.entries()) {
        if (o.lk !== lk) continue;
        const dd = o.s - s;
        if (R2.orbisPrev[i] > 0 && dd <= 0 && kmh > lk.sp + 30) ev.push({ t: `オービスが光りました… ${Math.round(kmh)}km/h（制限${lk.sp}km/h）`, k: 'bad', orbis: o });
        R2.orbisPrev[i] = dd;
      }
    }
  }
  const over = Math.round(kmh - R2.limit);
  if (over >= 15) { R2.overT += dt; if (R2.overT > 3 && simTime - R2.lastSpd > 18) { R2.lastSpd = simTime; ev.push({ t: `速度超過 +${over}km/h（制限${R2.limit}km/h）`, k: 'warn' }); } } else R2.overT = 0;
  for (const o of traffic.vs) {
    if (o.type !== 'police') continue;
    if (o.lightT > 0) { o.lightT -= dt; if (o.lightT <= 0) o.lightOn = false; }
    if (over >= 20 && Math.hypot(o.x - player.x, o.z - player.z) < 50 && !o.lightOn) { o.lightOn = true; o.lightT = 25; ev.push({ t: 'パトカー「前の車、速度を落としなさい」', k: 'bad' }); }
  }
  return { kmh, over };
}

// ---------- カメラ ----------
const eye = new THREE.Vector3();
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let camInit = false, followYaw = 0, followHeight = 0, followSpeed = 0, headTurn = 0;
const showcase = $('showcase');
let previewAngle = 0.72, turn = null;
showcase.addEventListener('pointerdown', e => {
  if (e.target.closest('button') || turn || e.button !== 0) return;
  turn = { id: e.pointerId, x: e.clientX, start: previewAngle, width: showcase.clientWidth };
  showcase.setPointerCapture(e.pointerId); showcase.classList.add('dragging');
});
showcase.addEventListener('pointermove', e => {
  if (e.pointerId === turn?.id) previewAngle = turn.start - (e.clientX - turn.x) * 2 * Math.PI / turn.width;
});
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  showcase.addEventListener(event, e => {
    if (e.pointerId === turn?.id) { turn = null; showcase.classList.remove('dragging'); }
  });
}
$('turnCar').onclick = () => { previewAngle += Math.PI / 2; };
// メニューと車両プレビューを同じ描画面に配置する。
function preview() {
  const busView = S.wantMode === 'bus' && !S.started;
  if (busView && !previewBus) {
    previewBus = new PlayerCar(scene, mats, fx);
    previewBus.build('bus'); previewBus.place(player.x, player.z, player.yaw, player.y);
    previewBus.paint.color.set(0xf3f2ec);
    const shadow = player.contact.clone();
    shadow.scale.set(previewBus.sp.W * 1.45, previewBus.sp.L * 1.25, 1);
    previewBus.group.add(shadow);
  }
  if (previewBus) previewBus.group.visible = busView;
  player.group.visible = !busView;
  if ($('selection').hidden !== (busView || S.started)) $('selection').hidden = busView || S.started;
  const car = busView ? previewBus : player;
  car.frame.visible = false;
  const card = $('card').getBoundingClientRect();
  const vertical = innerHeight > 530 && (card.width > innerWidth * 0.74 || (innerHeight > innerWidth && innerWidth <= 960));
  const width = vertical ? innerWidth : innerWidth - card.right;
  const height = vertical ? Math.max(110, card.top) : innerHeight;
  const compact = height < 535 || width < 415, small = width < 280 || height < 245;
  if (showcase.hidden) showcase.hidden = false;
  showcase.classList.toggle('stack', vertical);
  showcase.classList.toggle('compact', compact);
  showcase.classList.toggle('small', small);
  showcase.classList.toggle('tiny', height < 184 || width < 178);
  const left = vertical ? 0 : card.right;
  const bounds = [left, width, height].join(',');
  if (showcase.dataset.bounds !== bounds) {
    showcase.dataset.bounds = bounds;
    Object.assign(showcase.style, { top: '0', left: left + 'px', width: width + 'px', height: height + 'px' });
  }
  const fov = 43;
  const foot = $('selection').hidden || height < 184 ? 0 : compact ? 54 : 75;
  const usable = Math.max(90, height - foot);
  const d = Math.max(car.sp.L * 0.95, Math.max(car.sp.L * 1.3 / width, (car.height * 1.27 + car.sp.L * 0.29) / usable) *
    innerHeight / (2 * Math.tan(fov * Math.PI / 360)));
  // カメラを街路樹の後ろへ回さず、展示中の車だけを回転。走行方向は保持する。
  const yaw = car.yaw + 0.72;
  car.group.rotation.set(0, yaw - previewAngle, 0);
  camera.fov = fov;
  camera.setViewOffset(innerWidth, innerHeight, -left / 2, (innerHeight - height) / 2 + foot * 0.32, innerWidth, innerHeight);
  camera.position.set(car.x - Math.sin(yaw) * d, car.y + car.height * 0.51 + d * 0.22, car.z - Math.cos(yaw) * d);
  camera.lookAt(car.x, car.y + car.height * 0.47, car.z);
  sky.position.copy(camera.position);
}
function updateCamera(dt) {
  if (S.menu) { preview(); return; }
  const driver = S.cam === 1, overhead = S.cam === 2;
  player.frame.visible = driver; // 窓の柱は運転席からだけ見せる
  document.body.classList.toggle('cockpit', driver);
  if (!drag) camOrbit *= Math.exp(-4.6 * dt);
  const damp = rate => camInit ? 1 - Math.exp(-rate * dt) : 1;
  const motion = reducedMotion.matches ? 0 : 1;
  const fov = driver ? 68 : 60;
  if (camera.fov !== fov) { camera.fov = fov; resize(); }
  if (driver) {
    player.interior.localToWorld(eye.copy(player.eye));
    camera.position.copy(eye);
    const lead = motion * clamp(player.r * 0.23, -0.14, 0.14);
    headTurn = lerp(headTurn, lead, damp(6));
    const look = player.yaw + headTurn + camOrbit;
    const pitch = player.slope - motion * player.pitchV * 0.4;
    camera.lookAt(eye.x + Math.sin(look) * 10, eye.y - 0.6 + pitch * 10, eye.z + Math.cos(look) * 10);
    camInit = true;
    return;
  }
  // 位置の遅れで高速時に車が小さくならないよう、方位、上下動、車間だけを平滑化。
  const heading = player.yaw + motion * clamp(player.slipAngle, -0.28, 0.28) * 0.45;
  followYaw += wrap(heading - followYaw) * damp(overhead ? 6 : 10);
  followSpeed = lerp(followSpeed, Math.min(36, player.speed), damp(3));
  followHeight = lerp(followHeight, player.y, damp(14));
  camInit = true;
  const yaw = followYaw + camOrbit;
  const narrow = Math.max(0, 1 / camera.aspect - 1);
  const dist = overhead ? 40 : player.sp.L * 1.28 + 0.7 + motion * followSpeed * 0.033 + narrow * 1.28;
  const hgt = overhead ? 55 : player.height + 1.37 + narrow * 0.78 + (player.sp.L > 8 ? 1.2 : 0);
  const slope = overhead ? 0 : Math.sin(player.slope) * Math.cos(camOrbit);
  // 路面の突き上げを少しだけカメラにも伝える
  const shake = overhead ? 0 : motion * clamp(player.heaveV * 0.03, -0.05, 0.05);
  camera.position.set(player.x - Math.sin(yaw) * dist, followHeight + hgt + shake - slope * dist, player.z - Math.cos(yaw) * dist);
  const lead = motion * clamp(player.r * 0.21, -0.13, 0.13);
  const look = yaw + lead * Math.cos(camOrbit);
  camera.lookAt(player.x + Math.sin(look) * 5, player.y + (overhead ? 0 : 0.94 - narrow * 0.59 + slope * 5), player.z + Math.cos(look) * 5);
}

// ---------- ループ ----------
const clock = new THREE.Clock();
let tripMeters = 0;
let simTime = 0, frame = 0, fpsT = 0, fpsN = 0, lastEnv = 0, flashT = 0, smokeT = 0, tireSmoke = 0;
function loop() {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, clock.getDelta());
  if (dt < 1e-4) { return; }
  frame++;
  // メニュー・全体マップを開いている間は時間を止める
  const paused = S.started && (S.menu || S.bigmap);
  if (audio) audio.master.gain.setTargetAtTime(paused || S.muted ? 0 : 0.8, audio.ctx.currentTime, 0.05);
  player.contact.scale.set(player.sp.W * 1.45, player.sp.L * 1.25, 1);
  player.contact.visible = !player.airborne;
  if (paused) { if (S.menu) preview(); if (S.bigmap) drawBig(); renderer.render(scene, camera); return; }
  simTime += dt;
  if (S.tspeed > 0) S.tod = (S.tod + dt * S.tspeed / 3600) % 24;
  if (simTime - lastEnv > (S.tspeed >= 60 ? 0.25 : 2)) { lastEnv = simTime; applyEnvironment(); }
  const ev = [];
  let inp = S.menu ? {} : keys;
  if (bus && bus.active && bus.door) inp = { space: true };
  if (traveling) { renderer.render(scene, camera); return; }
  if (S.started) {
    const before = player.speed;
    player.update(dt, inp, { wet: S.weather === 'rain' }, traffic);
    tripMeters += (before + player.speed) * dt / 2;
  }
  // 出発前は place() で設定した位置を保ち、クリープと衝突を開始しない。
  traffic.update(dt, simTime, S.started ? player : null);
  chunks.update(player.x, player.z, 1);
  if (world.updateSignals(simTime)) refreshStaticGlow();
  let info = { kmh: 0, over: 0 };
  if (S.started) info = rulesUpdate(dt, ev);
  for (const e of player.events.splice(0)) {
    if (e.crash) { burst(Math.min(1, e.crash / 8), 300 + e.crash * 80, 0.25 + Math.min(0.6, e.crash / 15)); if (e.crash > 3) ev.push({ t: `衝突！（衝撃 ${Math.round(e.crash * 3.6)} km/h相当）`, k: 'bad', always: true }); }
    if (e.glass) { burst(0.6, 4000, 0.5, 'highpass'); ev.push({ t: 'ガラスが割れました', k: 'warn', always: true }); }
    if (e.part) ev.push({ t: '部品が外れました', k: 'warn', always: true });
  }
  if (bus && bus.active) {
    for (const e of ev) if (/信号無視|一時不停止/.test(e.t)) { bus.add(-100); e.t += '（−100）'; e.always = true; }
    for (const e of ev) if (/^衝突/.test(e.t)) { bus.add(-150); e.t += '　お客様にけがはありませんか（−150）'; }
    bus.update(dt, simTime, player, ev);
    for (const e of ev) { if (e.announce) { chime(); say(e.t); } if (e.finish) { say(`ご乗車ありがとうございました。終点、${bus.r.stops[bus.r.stops.length - 1].name}です。`); setTimeout(showResult, 1200); } }
  }
  for (const e of ev) {
    if (e.orbis) { flashT = 1; continue; }
    if (S.rules || e.always) toast(e.t, e.k);
  }
  for (const e of ev) if (e.orbis) toast(e.t, 'bad');
  if (flashT > 0) { flashT = Math.max(0, flashT - dt * 4); $('flash').style.opacity = (flashT * 0.85).toFixed(3); }
  // 煙（エンジン損傷）
  if (player.dmg.engine < 0.65) { smokeT -= dt; if (smokeT <= 0) { smokeT = 0.08; const p = new THREE.Vector3(0, 1.0, player.sp.L / 2 - 0.8); player.group.localToWorld(p); fx.puff(p.x, p.y, p.z, player.dmg.engine < 0.35); } }
  if (player.skid > 0.55 && S.weather !== 'rain' && player.speed + player.wheels[2].slip > 6) {
    tireSmoke -= dt;
    if (tireSmoke <= 0) { tireSmoke = 0.05; for (const w of player.wheels) if (w.sliding > 0.55) { const p = new THREE.Vector3(w.x, 0.12, w.z - 0.2); player.group.localToWorld(p); fx.puff(p.x, p.y, p.z, false); } }
  }
  fx.smoke.material.uniforms.uCol.value.set(player.dmg.engine < 0.35 ? 0x2a2a2a : 0x9a9a9a);
  updateCamera(dt);
  if (window.__camOverride) window.__camOverride(camera);
  const sd = S.sunDir || new THREE.Vector3(0, 1, 0);
  const tx = Math.round(player.x / 4) * 4, tz = Math.round(player.z / 4) * 4;
  sun.target.position.set(tx, player.y, tz); sun.position.set(tx + sd.x * 350, player.y + sd.y * 350, tz + sd.z * 350);
  const displayed = previewBus?.group.visible ? previewBus : player;
  const lightYaw = S.menu ? displayed.yaw + 0.72 - previewAngle : player.yaw;
  const fx2 = Math.sin(lightYaw), fz2 = Math.cos(lightYaw);
  const nose = displayed.sp.L / 2 + 0.08;
  headL.position.set(player.x + fx2 * nose, player.y + 0.75 + player.slope * nose, player.z + fz2 * nose); headL.target.position.set(player.x + fx2 * 24, player.y + player.slope * 24, player.z + fz2 * 24);
  sky.position.copy(camera.position);
  rainU.t.value = simTime; rainU.cam.value.copy(camera.position);
  const night = shared.uNight.value;
  fill.position.set(player.x - 2 * fx2 - 2.4 * fz2, player.y + 5.5, player.z - 2 * fz2 + 2.4 * fx2);
  fill.intensity = night * (S.menu ? 49 : 18);
  const lamps = player.lights(night, simTime);
  if (previewBus?.group.visible) previewBus.lights(night, simTime);
  dN = 0;
  traffic.render(night, simTime, glowPush);
  if (night > 0.05) {
    const cx = camera.position.x, cz = camera.position.z, k = night;
    chunks.forEachLight((l) => {
      const fx3 = Math.sin(l[2]), fz3 = Math.cos(l[2]), r = Math.max(1.4, l[3]), x = l[0] + fx3 * r, z = l[1] + fz3 * r;
      if (Math.abs(x - cx) > 650 || Math.abs(z - cz) > 650) return;
      glowPush(x, 8.3, z, 1.0 * k, 0.82 * k, 0.6 * k, 9);
    });
  }
  fx.update(dt, glowPush);
  if (S.cam !== 1) {
    const cs = Math.cos(lightYaw), sn = Math.sin(lightYaw), sp = displayed.sp, y0 = displayed.y;
    const W = (lx, ly, lz, r, g, b, s) => glowPush(player.x + lx * cs + lz * sn, y0 + ly, player.z - lx * sn + lz * cs, r, g, b, s);
    const hx = sp.W / 2 - 0.35, fz = sp.L / 2 + 0.05;
    if (night > 0.05 && !player.lightsBroken.head) { W(hx, 0.72, fz, night, night * 0.95, night * 0.85, 2.6); W(-hx, 0.72, fz, night, night * 0.95, night * 0.85, 2.6); }
    if ((player.brake || night > 0.3) && !player.lightsBroken.tail) { const tg = player.brake ? 1 : 0.55 * night; W(hx, 0.85, -fz, tg, 0.05 * tg, 0.02, player.brake ? 1.8 : 1.2); W(-hx, 0.85, -fz, tg, 0.05 * tg, 0.02, player.brake ? 1.8 : 1.2); }
    if (lamps.onL) W(sp.W / 2 - 0.08, 0.65, -fz, 1, 0.5, 0, 1.3); if (lamps.onR) W(-sp.W / 2 + 0.08, 0.65, -fz, 1, 0.5, 0, 1.3);
  }
  for (const a of [dpos, dcol, dsz]) a.needsUpdate = true;
  dGlow.geometry.setDrawRange(0, dN);
  if (S.started && (frame % 2 === 0 || dt > 0.03)) { hud(info, lamps); if (bus && bus.active) busHud(); }
  if (S.bigmap && frame % 3 === 0) drawBig();
  if (S.started) updateAudio(dt);
  fpsT += dt; fpsN++;
  if (fpsT > 1) { $('fps').textContent = `${Math.round(fpsN / fpsT)} FPS · 車両 ${traffic.vs.length} · 描画 ${renderer.info.render.calls}`; fpsT = 0; fpsN = 0; }
  renderer.render(scene, camera);
}
function hud(info, lamps) {
  const kmh = Math.round(info.kmh);
  const sp = $('spd'); sp.textContent = kmh; sp.className = info.over >= 20 ? 'way' : info.over >= 10 ? 'over' : '';
  $('limit').textContent = R2.limit;
  $('trip').textContent = (tripMeters / 1000).toFixed(2) + ' km';
  $('pedalGas').style.width = Math.round(player.throttle * 100) + '%';
  $('pedalStop').style.width = Math.round(player.brakeInput * 100) + '%';
  $('dmg').hidden = player.dmg.total < 0.01;
  const p = player.perf;
  $('bar').firstElementChild.style.width = Math.min(100, player.rpm / p.redline * 100) + '%';
  $('bar').firstElementChild.classList.toggle('red', player.rpm > p.redline * 0.9);
  $('rpm').textContent = Math.round(player.rpm / 100) * 100 + ' rpm';
  $('bL').classList.toggle('on', lamps.onL); $('bR').classList.toggle('on', lamps.onR);
  $('gear').textContent = player.gear < 0 ? 'R' : player.gear === 0 ? 'N' : p.cvt && p.trans==='AT' ? 'D' : (p.trans === 'AT' ? 'D' : '') + player.gear;
  $('road').firstElementChild.textContent = R2.name || '—';
  $('assist').hidden = !(player.tcsOn || player.absOn || player.escOn || keys.space);
  $('assist').textContent = keys.space ? 'P' : player.absOn ? 'ABS' : player.escOn ? 'ESC' : 'TCS';
  const D = player.dmg, col = (v) => (v < 0.05 ? '#3a4651' : v < 0.15 ? '#e0a020' : '#ff4a3d');
  $('dF').style.background = col(D.front); $('dR').style.background = col(D.rear); $('dL').style.background = col(D.left); $('dRt').style.background = col(D.right);
  $('dE').textContent = 'エンジン ' + Math.round(D.engine * 100) + '%'; $('dE').style.color = D.engine > 0.8 ? '' : D.engine > 0.4 ? '#e0a020' : '#ff4a3d';
  drawMap();
}

init().catch((e) => { console.error(e); status('読み込みに失敗しました: ' + e.message); });
