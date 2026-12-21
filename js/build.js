// 建物（用途別の外観）・街路樹・街灯・信号機・標識・橋脚
import * as THREE from 'three';
import { M, signalState } from './map.js';
import { storefrontAtlas, facadeAtlas, mulberry32, speedSignTexture, stopSignTexture, arrowTexture, R, rand, pick } from './util.js';
import { shared } from './world.js';
import { mergeGeos } from './carmodel.js';

// 用途 → 外観  0:オフィス 1:マンション 2:住宅 3:公共施設 4:倉庫・工場、+8 で1階が店舗
// USE: 0不明 1業務 2商業 3宿泊 4商業系複合 5住宅 6共同住宅 7店舗併用住宅 8店舗併用共同住宅 9作業所併用住宅 10官公庁 11文教厚生 12運輸倉庫 13工場 14農林 15供給処理 16防衛 17その他
// 低4ビットは従来の用途。上位に地区と個別外装を詰め、LOD1/2で同じ規則を使う。
export function district(x, z) {
  if (z > 610 && z < 1440 && x > -3130 && x < -2050) return 4; // 大須
  if (z < -670 || z > 600) return 0;
  if (x < -3930) return 1; // 名駅
  if (x < -2740) return 2; // 納屋橋・伏見
  if (x < -1780) return 3; // 栄・錦
  if (x > 80 && x < 760 && z > 150) return 5; // 今池
  if (x >= 760 && x < 3200 && z > 120) return 6; // 覚王山・本山
  return 0;
}

// 500m区画の頂点中心と高さで識別。近隣の低層棟は対象外。
export function facadeCode(b) {
  const { cx:x, cz:z, h } = b;
  let special = 0;
  if (h > 185 && x > -4690 && x < -4510 && z > -310 && z < 115) special = 1; // JR駅ビル群
  if (h > 220 && Math.abs(x+4346)<48 && Math.abs(z-51)<45) special = 2; // ミッドランド
  if (h > 140 && Math.abs(x+4299)<42 && Math.abs(z-318)<42) special = 3; // スパイラル
  if (h > 42 && Math.abs(x+2297)<41 && Math.abs(z-294)<47) special = 4; // 栄三越
  return (special ? 0 : (b.style ?? styleOf(b))) + 16*district(x,z) + 128*special;
}

export function styleOf(b) {
  const u = b.u, h = b.h, s = Math.abs(Math.sin(b.cx * 12.9898 + b.cz * 78.233) * 43758.5453) % 1;
  switch (u) {
    case 1: return h > 12 || s < 0.7 ? 0 + 8 * (h > 18 && s < 0.5 ? 1 : 0) : 3;
    case 2: case 4: return 0 + 8;
    case 3: return 1 + 8 * (s < 0.5 ? 1 : 0);
    case 5: case 9: return 2;
    case 6: return 1;
    case 7: return 2 + 8;
    case 8: return 1 + 8;
    case 10: case 11: return 3;
    case 12: case 13: case 14: case 15: return 4;
    default: return h > 25 ? 0 : h > 11 ? (s < 0.5 ? 1 : 3) : 2;
  }
}

let FT = null;
export function facadeMaterial(roofMap = null) {
  const T = FT || (FT = { shops: storefrontAtlas(), A: facadeAtlas('A'), B: facadeAtlas('B'), C: facadeAtlas('C'), D: facadeAtlas('D'), E: facadeAtlas('E') });
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0, flatShading: true });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { fStore: { value: T.shops }, fA: { value: T.A.map }, pA: { value: T.A.prop }, fB: { value: T.B.map }, pB: { value: T.B.prop }, fC: { value: T.C.map }, pC: { value: T.C.prop }, fD: { value: T.D.map }, pD: { value: T.D.prop }, fE: { value: T.E.map }, pE: { value: T.E.prop }, uNight: shared.uNight, uRoof: { value: roofMap } });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aInfo; attribute vec2 aDir; varying vec3 vWP; varying float vSeed; varying float vStyle; varying vec2 vDir; varying float vHeight;' + (roofMap ? '\nattribute vec2 aUv; varying vec2 vUv2;' : ''))
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vWP = (modelMatrix * vec4(transformed, 1.0)).xyz; vSeed = aInfo.x / 255.0; vStyle = aInfo.y; vHeight = aInfo.z * 0.1; vDir = aDir;' + (roofMap ? ' vUv2 = aUv;' : ''));
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vHeight; uniform sampler2D fStore, fA, pA, fB, pB, fC, pC, fD, pD, fE, pE; uniform float uNight; varying vec3 vWP; varying float vSeed; varying float vStyle; varying vec2 vDir;` + (roofMap ? '\nuniform sampler2D uRoof; varying vec2 vUv2;' : ''))
      .replace('#include <map_fragment>', `
        vec3 fEmis = vec3(0.0); float fRough = 0.9; float fMetal = 0.0;
        float code = floor(vStyle + 0.5);
        float area = mod(floor(code / 16.0), 8.0);
        float special = floor(code / 128.0);
        float sv = mod(code, 16.0); float shop = step(7.5, sv); float st = sv - shop * 8.0;
        if (dot(vDir, vDir) < 0.25) {
          vec3 rc = st > 1.5 && st < 2.5 ? (vSeed < 0.3 ? vec3(0.22, 0.24, 0.27) : vSeed < 0.55 ? vec3(0.32, 0.22, 0.17) : vSeed < 0.75 ? vec3(0.2, 0.26, 0.36) : vec3(0.42, 0.42, 0.42)) : vec3(0.4, 0.4, 0.41) * (0.85 + 0.3 * vSeed);
          vec2 g = abs(fract(vWP.xz / 3.0) - 0.5);
          float seam = 1.0 - 0.12 * step(0.47, max(g.x, g.y));
          float n = fract(sin(dot(floor(vWP.xz / 3.0), vec2(12.9898, 78.233))) * 43758.5453);
          diffuseColor.rgb = rc * (st > 1.5 && st < 2.5 ? 1.0 : seam * (0.92 + 0.12 * n)); fRough = st > 1.5 && st < 2.5 ? 0.6 : 0.95;
        } else {
          vec2 wd = normalize(vDir);
          float h = dot(vWP.xz, wd);
          float y = max(0.0, vWP.y - 0.15);
          vec2 tile = st < 0.5 ? vec2(12.0, 14.0) : st < 1.5 ? vec2(13.0, 11.6) : st < 2.5 ? vec2(10.0, 11.0) : st < 3.5 ? vec2(14.0, 15.0) : vec2(16.0, 18.0);
          float shopH = shop > 0.5 ? (st > 1.5 && st < 2.5 ? 3.2 : 4.2) : 0.0;
          shopH = min(shopH, vHeight);
          float floorCount = max(1.0, floor((vHeight - shopH) * 4.0 / tile.y + 0.5));
          if (st > 3.5) floorCount = 4.0 * max(1.0, floor(vHeight / tile.y + 0.5));
          float floorH = max(1.9, (vHeight - shopH) / floorCount);
          vec2 uv = vec2(h / tile.x + floor(vSeed * 4.0) * 0.25, (y - shopH) / (floorH * 4.0));
          vec2 gx = dFdx(uv) * 0.496, gy = dFdy(uv) * 0.496;
          if (y < shopH) {
            float width = area == 4.0 || area == 5.0 ? 4.2 : area == 1.0 || area == 3.0 ? 10.4 : 7.3;
            float bay = h / (width * (0.84 + 0.36 * vSeed)) + vSeed;
            float id = area * 4.0 + floor(fract(vSeed * 37.1 + floor(bay) * 0.618) * 4.0);
            if (fract(vSeed * 13.7) < 0.22 || area == 0.0) id = mod(id,4.0) + 28.0 * step(0.5,vSeed);
            vec2 local = vec2(fract(bay), y / shopH);
            vec2 signUV = (vec2(mod(id, 4.0), floor(id / 4.0)) + local * 0.98 + 0.01) / vec2(4.0,8.0);
            vec2 scale = vec2(tile.x / (2.0 * width * (0.84 + 0.36 * vSeed)), floorH / shopH);
            vec3 storefront = textureGrad(fStore, signUV, gx * scale, gy * scale).rgb;
            float signBand = step(0.775, local.y);
            float windowMask = step(0.05, local.x) * step(local.x, 0.95) * step(0.08, local.y) * step(local.y, 0.72);
            // 店先の庇、腰壁、サッシ。視線に応じて奥の縦枠がガラス越しに動く。
            vec3 viewDir = normalize(cameraPosition - vWP);
            float offset = dot(viewDir.xz, wd) * 0.095;
            float frame = abs(fract((local.x + offset) * 5.0) - 0.5);
            float jamb = smoothstep(0.465, 0.492, frame);
            float fade = 1.0 - smoothstep(28.0, 78.0, length(cameraPosition - vWP));
            storefront *= 1.0 - fade * windowMask * (0.32 * jamb + 0.48 * smoothstep(0.57, 0.75, local.y));
            storefront *= mix(0.52, 1.0, smoothstep(0.0, 0.09, local.y));
            fRough = mix(0.74, 0.18, windowMask);
            fMetal = windowMask * 0.32;
            diffuseColor.rgb = storefront;
            fEmis = storefront * uNight * (signBand * 1.15 + windowMask * vec3(1.45, 1.14, 0.75));
          } else {
            float vi = floor(fract(vSeed * 7.13 + 0.37) * 4.0);
            if (st == 0.0 && area > 0.0 && vSeed < 0.48) vi = mod(area-1.0,4.0);
            vec2 uvA = fract(uv) * 0.496 + 0.002 + vec2(mod(vi, 2.0), floor(vi / 2.0)) * 0.5;
            vec4 t, p;
            if (st < 0.5) { t = textureGrad(fA, uvA, gx, gy); p = textureGrad(pA, uvA, gx, gy); }
            else if (st < 1.5) { t = textureGrad(fB, uvA, gx, gy); p = textureGrad(pB, uvA, gx, gy); }
            else if (st < 2.5) { t = textureGrad(fC, uvA, gx, gy); p = textureGrad(pC, uvA, gx, gy); }
            else if (st < 3.5) { t = textureGrad(fD, uvA, gx, gy); p = textureGrad(pD, uvA, gx, gy); }
            else { t = textureGrad(fE, uvA, gx, gy); p = textureGrad(pE, uvA, gx, gy); }
            vec2 cell = floor(uv * 4.0);
            float hs = fract(sin(dot(cell + vec2(floor(vSeed * 997.0 + 0.5), 0.0), vec2(12.9898, 78.233))) * 43758.5453);
            float wall = step(0.6, p.g) * (1.0 - step(0.3, p.b));
            vec3 pal = vSeed < 0.2 ? vec3(0.96, 0.94, 0.9) : vSeed < 0.38 ? vec3(0.84, 0.76, 0.64) : vSeed < 0.52 ? vec3(0.74, 0.75, 0.77) : vSeed < 0.64 ? vec3(0.6, 0.42, 0.34) : vSeed < 0.82 ? vec3(0.9, 0.88, 0.82) : vec3(0.52, 0.54, 0.58);
            float tintAmt = (st < 0.5 ? 0.35 : st > 3.5 ? 0.45 : 1.0) * (vi < 0.5 ? 1.0 : 0.55);
            diffuseColor.rgb = t.rgb * mix(vec3(1.0), pal, wall * tintAmt);
            // 近景の目地と窓上の陰。遠景で細い線がちらつかないよう幅を画素に合わせる。
            float detail = 1.0 - smoothstep(35.0, 135.0, length(vWP - cameraPosition));
            float row = fract(uv.y * 4.0);
            float joint = 1.0 - smoothstep(0.0, 0.021, min(row, 1.0 - row));
            float lintel = smoothstep(0.74, 1.0, row);
            float glassMask = 1.0 - smoothstep(0.14, 0.35, p.g);
            diffuseColor.rgb *= 1.0 - detail * (joint * wall * 0.26 + lintel * glassMask * 0.32);
            diffuseColor.rgb += glassMask * vec3(0.025, 0.046, 0.072) * row * (1.0 - uNight);
            vec2 eye = normalize(cameraPosition.xz - vWP.xz + vec2(0.0001));
            float side = abs(dot(wd, eye));
            float blind = fract(uv.y * 4.0 + 0.01 * side);
            float shade = smoothstep(0.47 + hs * 0.42, 0.52 + hs * 0.42, blind);
            diffuseColor.rgb += vec3(0.052, 0.062, 0.072) * shade * detail * glassMask;
            diffuseColor.rgb += vec3(0.025, 0.04, 0.06) * side * side * glassMask;
            fRough = max(0.14, p.g); fMetal = min(p.b, 0.38);
            float lit = step(0.5, p.r) * step(hs, 0.5);
            vec3 lc = mix(vec3(0.72, 0.84, 1.0), vec3(1.0, 0.76, 0.48), step(0.85, p.r));
            fEmis = lc * lit * uNight * (0.16 + 0.54 * fract(hs * 7.3)) * (1.0 - 0.62 * shade);
            if (shopH > 0.0) diffuseColor.rgb *= mix(0.75, 1.0, smoothstep(0.0, 2.0, y - shopH));
            diffuseColor.rgb *= mix(0.82, 1.0, smoothstep(0.0, 3.0, y));
            float streak = fract(sin(floor(h * 1.7) * 91.3 + vSeed * 17.0) * 4375.5);
            diffuseColor.rgb *= 1.0 - 0.07 * step(0.82, streak) * smoothstep(0.0, 1.0, fract(y / 23.0 + streak));
          }
          if (special > 0.0) {
            // 柱、横連窓、斜めの白い帯を実寸に近い間隔で重ねる。
            float level = fract(y / (special == 4.0 ? 5.0 : 4.0));
            float edge = max(0.012, fwidth(h) * 0.35);
            float post = smoothstep(0.455-edge,0.48+edge,abs(fract(h/1.65)-0.5));
            float stripe = step(level, special == 1.0 ? 0.33 : 0.09);
            vec3 glass = mix(vec3(0.065,0.13,0.18),vec3(0.24,0.39,0.46),min(1.0,y/210.0));
            vec3 trim = special == 2.0 ? vec3(0.18,0.23,0.26) : vec3(0.74,0.78,0.79);
            if (special == 3.0) {
              float angle = atan(vWP.z-318.0,vWP.x+4299.0);
              stripe = max(stripe,step(0.79,fract(angle*0.477465-y/139.0)));
            }
            if (special == 4.0 && y > 6.0) {
              stripe = max(stripe,step(level,0.86));
              trim = vec3(0.69,0.61,0.50);
            }
            float frameMask = max(post,stripe);
            diffuseColor.rgb = mix(glass,trim,frameMask);
            fRough = mix(0.22,0.72,frameMask);
            fEmis *= 1.0-frameMask;
          }
        }` + (roofMap ? `
        { vec3 ph = texture2D(uRoof, vUv2).rgb; float isWall = step(0.25, dot(vDir, vDir));
          if (isWall < 0.5) { diffuseColor.rgb = ph * 1.05; fRough = 0.85; fMetal = 0.0; }
          else {
            // 近景でも写真の窓割りと色を残す。黒い欠損画素と夜間は生成面を補助に使う。
            float distanceFade = smoothstep(35.0,175.0,length(vWP-cameraPosition));
            float nearPhoto = special > 0.0 ? 0.32 : 0.62;
            if (shop > 0.5 && vWP.y < 4.35) nearPhoto = 0.22;
            float far = mix(nearPhoto,1.0,distanceFade);
            // 元画像の細部を弱く強調し、明るい写真でも窓枠の濃淡を保つ。
            vec3 low = texture2D(uRoof,vUv2,1.6).rgb;
            ph = clamp(ph + (ph-low)*0.38*(1.0-distanceFade),0.0,1.0);
            float grain = clamp(dot(diffuseColor.rgb,vec3(0.333))*2.0,0.28,1.4);
            ph *= mix(grain,1.0,0.48+0.52*distanceFade);
            far *= (1.0 - uNight * 0.55) * smoothstep(0.003, 0.045, dot(ph, vec3(0.333)));
            diffuseColor.rgb = mix(diffuseColor.rgb, ph, far);
            fRough = mix(fRough, 0.45, far); fMetal = mix(fMetal, 0.15, far); fEmis *= mix(1.0, 0.6, far);
          } }` : ''))
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = fRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = fMetal;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += fEmis;');
  };
  m.customProgramCacheKey = () => (roofMap ? 'facR' : 'fac');
  return m;
}

// 建物群 → 1つのジオメトリ（頂点属性で外観を指定）
export function buildingGeometry(list) {
  const P = [], A = [], D = [];
  let DX = 0, DZ = 0, seed = 0, sty = 0, height = 0;
  const push = (v) => { P.push(v[0], v[1], v[2]); A.push(seed, sty, height); D.push(Math.round(DX * 127), Math.round(DZ * 127)); };
  const tri = (a, b, c, ctr) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const mx = (a[0] + b[0] + c[0]) / 3 - ctr[0], my = (a[1] + b[1] + c[1]) / 3 - ctr[1], mz = (a[2] + b[2] + c[2]) / 3 - ctr[2];
    if (nx * mx + ny * my + nz * mz < 0) { push(a); push(c); push(b); } else { push(a); push(b); push(c); }
  };
  const up = (a, b, c) => { const ux = b[0] - a[0], uz = b[2] - a[2], vx = c[0] - a[0], vz = c[2] - a[2]; if (uz * vx - ux * vz > 0) { push(a); push(b); push(c); } else { push(a); push(c); push(b); } };
  const pent = [];
  for (const b of list) {
    if (b.h >= 20 && b.p.length >= 8) {
      let A = 0; for (let k = 0, n = b.p.length / 2; k < n; k++) { const j = (k + 1) % n; A += b.p[k * 2] * b.p[j * 2 + 1] - b.p[j * 2] * b.p[k * 2 + 1]; }
      A = Math.abs(A / 2);
      if (A > 150) {
        const f = A > 1500 ? 0.3 : 0.4, q = new Float32Array(b.p.length);
        for (let k = 0; k < b.p.length; k += 2) { q[k] = b.cx + (b.p[k] - b.cx) * f; q[k + 1] = b.cz + (b.p[k + 1] - b.cz) * f; }
        pent.push({ p: q, h: b.h + 3.6, y0: b.h + 0.15, cx: b.cx, cz: b.cz, style: (styleOf(b) & 7) === 2 ? 2 : 3, pent: true });
      }
    }
  }
  for (const b of list.concat(pent)) {
    const p = b.p, n = p.length / 2, cx = b.cx, cz = b.cz;
    seed = (Math.abs(Math.sin(cx * 12.9898 + cz * 78.233)) * 43758.5453 % 1) * 255 | 0;
    sty = facadeCode(b);
    height = Math.round(b.h * 10);
    // 頂点の平均位置が外側にある凹形状でも、周回方向に従えばすべての壁が外向きになる。
    let winding = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      winding += p[2*i] * p[2*j+1] - p[2*j] * p[2*i+1];
    }
    const y0 = b.y0 ?? 0.1, y1 = b.h + 0.15;
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n, ax = p[k * 2], az = p[k * 2 + 1], bx = p[j * 2], bz = p[j * 2 + 1];
      const l = Math.hypot(bx - ax, bz - az) || 1; DX = (bx - ax) / l; DZ = (bz - az) / l;
      if (winding >= 0) { DX *= -1; DZ *= -1; }
      const A2 = [ax, y0, az], B2 = [bx, y0, bz], C2 = [bx, y1, bz], D2 = [ax, y1, az];
      if (winding >= 0) { push(A2); push(D2); push(C2); push(A2); push(C2); push(B2); } else { push(A2); push(C2); push(D2); push(A2); push(B2); push(C2); }
    }
    DX = 0; DZ = 0;
    const st = sty & 7;
    if (st === 2 && n === 4 && b.h < 12) {
      const e0 = Math.hypot(p[2] - p[0], p[3] - p[1]), e1 = Math.hypot(p[4] - p[2], p[5] - p[3]);
      const la = e0 >= e1 ? [p[2] - p[0], p[3] - p[1]] : [p[4] - p[2], p[5] - p[3]];
      const ll = Math.max(e0, e1), sl = Math.min(e0, e1), dl = Math.hypot(la[0], la[1]) || 1, ux = la[0] / dl, uz = la[1] / dl;
      const rh = Math.min(2.4, sl * 0.3), half = Math.max(0, ll / 2 - sl / 2);
      const r1 = [cx + ux * half, y1 + rh, cz + uz * half], r2 = [cx - ux * half, y1 + rh, cz - uz * half], ctr = [cx, y1, cz];
      for (let k = 0; k < 4; k++) {
        const j = (k + 1) % 4, A2 = [p[k * 2], y1, p[k * 2 + 1]], B2 = [p[j * 2], y1, p[j * 2 + 1]];
        const ex = B2[0] - A2[0], ez = B2[2] - A2[2];
        if (Math.abs((ex * ux + ez * uz) / (Math.hypot(ex, ez) || 1)) > 0.7) {
          const nA = Math.hypot(A2[0] - r1[0], A2[2] - r1[2]) < Math.hypot(A2[0] - r2[0], A2[2] - r2[2]) ? r1 : r2, nB = nA === r1 ? r2 : r1;
          tri(A2, B2, nB, ctr); tri(A2, nB, nA, ctr);
        } else { const mid = [(A2[0] + B2[0]) / 2, (A2[2] + B2[2]) / 2]; tri(A2, B2, Math.hypot(mid[0] - r1[0], mid[1] - r1[2]) < Math.hypot(mid[0] - r2[0], mid[1] - r2[2]) ? r1 : r2, ctr); }
      }
    } else {
      try {
        const pts = []; for (let k = 0; k < n; k++) pts.push(new THREE.Vector2(p[k * 2], p[k * 2 + 1]));
        for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(pts, [])) up([pts[i].x, y1, pts[i].y], [pts[j].x, y1, pts[j].y], [pts[k].x, y1, pts[k].y]);
      } catch (e) { }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('aInfo', new THREE.BufferAttribute(new Uint16Array(A), 3));
  g.setAttribute('aDir', new THREE.BufferAttribute(new Int8Array(D), 2, true));
  g.computeBoundingSphere();
  return g;
}
// 高層（16m以上）は常時表示。1kmごとにまとめ、LOD2 を読み込んだセルの分は除いて作り直す
export function buildTall(scene, fac) {
  const cells = new Map(), meshes = new Map(), hidden = new Set();
  const key1 = (b) => Math.floor(b.cx / 1000) + ',' + Math.floor(b.cz / 1000);
  for (const b of M.bldTall) { if (b.hide) continue; const k = key1(b); (cells.get(k) || cells.set(k, []).get(k)).push(b); }
  const build = (k) => {
    const old = meshes.get(k); if (old) { scene.remove(old); old.geometry.dispose(); meshes.delete(k); }
    const list = (cells.get(k) || []).filter((b) => !(b.l2 && hidden.has(b.l2)));
    if (!list.length) return;
    const me = new THREE.Mesh(buildingGeometry(list), fac); me.castShadow = me.receiveShadow = true; scene.add(me); meshes.set(k, me);
  };
  for (const k of cells.keys()) build(k);
  const affected = (cellKey) => { const s = new Set(); for (const i of (M.l2 && M.l2.cov[cellKey]) || []) { const b = M.blds[i]; if (b.h >= 16 && !b.hide) s.add(key1(b)); } return s; };
  return {
    hide(cellKey) { hidden.add(cellKey); for (const k of affected(cellKey)) build(k); },
    show(cellKey) { hidden.delete(cellKey); for (const k of affected(cellKey)) build(k); },
  };
}

// ---------- 樹木・街灯（チャンク別インスタンス） ----------
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
let crownGeo, trunkGeo, crownMat, trunkMat, poleGeo, boxGeo, metalMat, lampHeadMat;
function initShared() {
  if (crownGeo) return;
  // 交差する葉群を共有し、輪郭にも葉の隙間を残す。
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const g = canvas.getContext('2d'), random = mulberry32(7123);
  const branch = (x, y, length, angle, level) => {
    const ex = x + length * Math.sin(angle), ey = y - length * Math.cos(angle);
    g.strokeStyle = '#6e6550'; g.lineWidth = Math.max(1, level * 1.55);
    g.beginPath(); g.moveTo(x, y); g.lineTo(ex, ey); g.stroke();
    if (level > 0) {
      for (const k of [-1, 0, 1]) branch(ex, ey, length * (0.57 + random() * 0.23), angle + (k + random() - 0.5) * 0.58, level - 1);
    } else {
      for (let i = 0; i < 95; i++) {
        const ly = ey + 38 * (random() + random() - 1);
        const v = Math.round(100 + random() * 88 + (1 - ly / 512) * 60);
        g.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')';
        g.beginPath(); g.ellipse(ex + 42 * (random() + random() - 1), ly, 2 + 6 * random(), 1 + 3 * random(), random() * Math.PI, 0, 7); g.fill();
      }
    }
  };
  g.translate(51.2, 0); g.scale(0.8, 1);
  for (const angle of [-0.92, 0.92, -0.48, 0.48, 0]) branch(256, 394, 84, angle, 4);
  const parts = [];
  for (let i = 0; i < 4; i++) {
    const plane = new THREE.PlaneGeometry(3.27, 2.95);
    plane.rotateX(i % 2 ? -0.13 : 0.13); plane.rotateY(i * Math.PI / 4); parts.push(plane);
  }
  crownGeo = mergeGeos(parts);
  crownGeo.setAttribute('uv', new THREE.Float32BufferAttribute(parts.flatMap(part => Array.from(part.toNonIndexed().attributes.uv.array)), 2));
  crownGeo.userData.shared = true;
  const leaf = new THREE.CanvasTexture(canvas);
  leaf.colorSpace = THREE.SRGBColorSpace;
  crownMat = new THREE.MeshStandardMaterial({ map: leaf, alphaTest: 0.44, side: THREE.DoubleSide, roughness: 0.95 });
  trunkGeo = new THREE.CylinderGeometry(0.65, 1.2, 1, 7); trunkGeo.translate(0, 0.5, 0); trunkGeo.userData.shared = true;
  poleGeo = new THREE.CylinderGeometry(1, 1, 1, 8); poleGeo.translate(0, 0.5, 0); poleGeo.userData.shared = true;
  boxGeo = new THREE.BoxGeometry(1, 1, 1); boxGeo.translate(0, 0.5, 0); boxGeo.userData.shared = true;
  trunkMat = new THREE.MeshStandardMaterial({ color: 0x4a3b2c, roughness: 0.95 });
  metalMat = new THREE.MeshStandardMaterial({ color: 0x8e9296, roughness: 0.45, metalness: 0.7 });
  lampHeadMat = new THREE.MeshBasicMaterial({ color: 0x6a6c70 });
}
export function lampHeadMaterial() { initShared(); return lampHeadMat; }
const inst = (geo, mat, list, shadow = true) => {
  const im = new THREE.InstancedMesh(geo, mat, list.length); const c = new THREE.Color();
  list.forEach(([m, col], i) => { im.setMatrixAt(i, m); if (col != null) im.setColorAt(i, c.set(col)); });
  im.castShadow = shadow; im.receiveShadow = true; im.computeBoundingSphere(); return im;
};
const mat4 = (x, y, z, sx, sy, sz, ry = 0) => { _e.set(0, ry, 0); _q.setFromEuler(_e); return _m.compose(_v.set(x, y, z), _q, _s.set(sx, sy, sz)).clone(); };
export function treeInst(list) {
  initShared();
  const tr = [], cr = [];
  for (const [x, z] of list) {
    const s = 0.85 + (Math.abs(Math.sin(x * 3.7 + z * 1.3)) % 1) * 0.4;
    tr.push([mat4(x, 0.15, z, 0.15, 4.05 * s, 0.15)]);
    cr.push([mat4(x, 0.15 + 5.3 * s, z, 2.2 * s, 2.5 * s, 2.2 * s, x * 7.1), [0x70994b, 0x85a34b, 0x698c51, 0x99ac57, 0xb2a94a, 0x56804a][Math.abs(Math.round(x * 13 + z * 7)) % 6]]);
  }
  return [inst(trunkGeo, trunkMat, tr), inst(crownGeo, crownMat, cr)];
}
export function lightInst(list) {
  initShared();
  const poles = [], arms = [], heads = [];
  for (const [x, z, ang, reach] of list) {
    const fx = Math.sin(ang), fz = Math.cos(ang); // 道路側
    const r = Math.max(1.4, reach);
    poles.push([mat4(x, 0.15, z, 0.09, 8.6, 0.09)]);
    arms.push([mat4(x + fx * r / 2, 8.6, z + fz * r / 2, 0.08, 0.08, r, Math.atan2(fx, fz))]);
    heads.push([mat4(x + fx * r, 8.45, z + fz * r, 0.4, 0.14, 0.7, Math.atan2(fx, fz))]);
  }
  return [inst(poleGeo, metalMat, poles), inst(boxGeo, metalMat, arms), inst(boxGeo, lampHeadMat, heads, false)];
}

// ---------- 信号機・標識・橋脚（常時表示） ----------
export function buildFixtures(scene) {
  initShared();
  const glow = [], nightMats = [{ m: lampHeadMat, day: new THREE.Color(0x6a6c70), night: new THREE.Color(0xfff1d6) }];
  const addGlow = (x, y, z, c, s, night = 1) => { glow.push({ x, y, z, c, s, night }); return glow.length - 1; };
  const concrete = new THREE.MeshStandardMaterial({ color: 0x9c9a94, roughness: 0.9 });
  const L = { poles: [], cpoles: [], boxes: [], housing: [], pier: [] };
  // 橋脚
  for (const [x, z, ang, h, w] of M.props.piers) { L.pier.push([mat4(x, 0, z, 1.9, h - 1.4, 1.9, ang)]); L.pier.push([mat4(x, h - 2.4, z, w * 0.85, 1.1, 1.9, ang)]); }
  // 信号機
  const lampGeo = new THREE.CircleGeometry(0.15, 18);
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const arrowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, map: arrowTexture(), toneMapped: false });
  const lamps = [], arrows = [], approaches = [];
  const T = new THREE.Matrix4(), Rm = new THREE.Matrix4(), Mx = new THREE.Matrix4();
  for (const [ci, ax, ei, d, px, pz, hx, hz, ry] of M.props.signals) {
    const cl = M.clusters[ci]; if (!cl) continue;
    const y = 5.4;
    L.cpoles.push([mat4(px, 0.15, pz, 0.13, 6.2, 0.13)]);
    const alen = Math.hypot(hx - px, hz - pz) + 0.4;
    L.boxes.push([mat4((hx + px) / 2, y + 0.42, (hz + pz) / 2, alen, 0.1, 0.1, Math.atan2(-(hz - pz), hx - px))]);
    L.housing.push([mat4(hx, y - 0.23, hz, 1.32, 0.46, 0.28, ry)]);
    const ap = { cl, axis: ax, lamps: {}, glow: {}, state: '' };
    Rm.makeRotationY(ry); T.makeTranslation(hx, y, hz);
    const tx = -Math.sin(ry), tz = -Math.cos(ry);
    const lamp = (lx, ly, list) => { Mx.makeTranslation(lx, ly, 0.145); const W = new THREE.Matrix4().multiplyMatrices(T, Rm).multiply(Mx); list.push([W, 0x111111]); return [list.length - 1, new THREE.Vector3().setFromMatrixPosition(W)]; };
    for (const [k, lx] of [['G', -0.42], ['Y', 0], ['R', 0.42]]) { const [idx, p] = lamp(lx, 0, lamps); ap.lamps[k] = idx; ap.glow[k] = addGlow(p.x - tx * 0.1, p.y, p.z - tz * 0.1, [0, 0, 0], 1.6, 0); }
    if (cl.tm.A > 0) {
      const sub = new THREE.Vector3(0.42, -0.47, 0).applyMatrix4(Rm);
      L.housing.push([mat4(hx + sub.x, y - 0.68, hz + sub.z, 0.44, 0.42, 0.26, ry)]);
      const [idx, p] = lamp(0.42, -0.47, arrows); ap.lamps.A = idx; ap.glow.A = addGlow(p.x - tx * 0.1, p.y, p.z - tz * 0.1, [0, 0, 0], 1.2, 0);
    }
    approaches.push(ap);
  }
  // 標識
  const signMats = new Map(), signs = new Map(), backs = [];
  const sm = (key, fn) => { if (!signMats.has(key)) { signMats.set(key, new THREE.MeshStandardMaterial({ map: fn(), alphaTest: 0.4, roughness: 0.5 })); signs.set(key, []); } return signs.get(key); };
  for (const [kind, sp, x, z, ry] of M.props.signs) {
    const key = kind === 'stop' ? 'stop' : 'spd' + sp, size = kind === 'stop' ? 0.8 : 0.6, y = kind === 'stop' ? 2.1 : 2.3;
    L.poles.push([mat4(x, 0.15, z, 0.04, y + 0.3, 0.04)]);
    sm(key, kind === 'stop' ? stopSignTexture : () => speedSignTexture(sp)).push([mat4(x, 0.15 + y, z, size, size, 1, ry)]);
    backs.push([mat4(x + Math.sin(ry) * -0.02, 0.15 + y, z + Math.cos(ry) * -0.02, size, size, 1, ry + Math.PI)]);
  }
  const plane = new THREE.PlaneGeometry(1, 1), disc = new THREE.CircleGeometry(0.5, 20);
  // 市内全域の標識を一括描画すると、視界の外の数万本の柱まで毎回処理される。
  // 材質別に1km区画でまとめ、通常の視錐台カリングを効かせる。
  function sectors(geo, material, items, shadow = true) {
    const groups = new Map();
    for (const item of items) {
      const m = item[0].elements;
      const key = Math.floor(m[12] / 1000) * 100 + Math.floor(m[14] / 1000);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }
    for (const list of groups.values()) scene.add(inst(geo, material, list, shadow));
  }
  for (const [k, list] of signs) sectors(plane, signMats.get(k), list, false);
  sectors(disc, new THREE.MeshStandardMaterial({ color: 0x777b80, roughness: 0.6, metalness: 0.5 }), backs, false);
  sectors(poleGeo, metalMat, L.poles);
  sectors(poleGeo, concrete, L.cpoles);
  sectors(boxGeo, metalMat, L.boxes);
  sectors(boxGeo, new THREE.MeshStandardMaterial({ color: 0x3b3e42, roughness: 0.5, metalness: 0.5 }), L.housing);
  sectors(boxGeo, concrete, L.pier);
  // 点灯色を更新するランプはインデックスを維持する。
  const lampMesh = lamps.length ? inst(lampGeo, lampMat, lamps, false) : null, arrowMesh = arrows.length ? inst(lampGeo, arrowMat, arrows, false) : null;
  if (lampMesh) scene.add(lampMesh); if (arrowMesh) scene.add(arrowMesh);
  // 高架の照明
  for (const e of M.edges) {
    if (!e.elev || e.cls !== 'motorway') continue;
    for (let s = 20; s < e.L; s += 45) {
      const c = e.cum; let k = 0; while (k < c.length - 2 && c[k + 1] < s) k++;
      const Lk = c[k + 1] - c[k] || 1, t = (s - c[k]) / Lk, x = e.px[k] + (e.px[k + 1] - e.px[k]) * t, z = e.pz[k] + (e.pz[k + 1] - e.pz[k]) * t, y = e.ph[k] + (e.ph[k + 1] - e.ph[k]) * t;
      if (y < 5) continue;
      const tx = (e.px[k + 1] - e.px[k]) / Lk, tz = (e.pz[k + 1] - e.pz[k]) / Lk;
      addGlow(x + tz * (e.w / 2 - 0.6), y + 2.8, z - tx * (e.w / 2 - 0.6), [1.0, 0.78, 0.45], 5, 1);
    }
  }
  const ON = { G: [0.0, 0.95, 0.72], Y: [1.0, 0.62, 0.0], R: [1.0, 0.07, 0.04], A: [0.15, 1.0, 0.45] }, OFF = [0.045, 0.05, 0.05];
  const col = new THREE.Color(); let first = true;
  function updateSignals(t) {
    let changed = false;
    for (const ap of approaches) {
      const st = signalState(ap.cl, ap.axis, t);
      if (st === ap.state && !first) continue;
      ap.state = st; changed = true;
      const on = { G: st === 'G', Y: st === 'Y', R: st === 'R' || st === 'RA', A: st === 'RA' };
      for (const k of ['G', 'Y', 'R', 'A']) {
        if (ap.lamps[k] == null) continue;
        const c = on[k] ? ON[k] : OFF, mesh = k === 'A' ? arrowMesh : lampMesh, mul = on[k] ? 1.6 : 1;
        mesh.setColorAt(ap.lamps[k], col.setRGB(c[0] * mul, c[1] * mul, c[2] * mul));
        glow[ap.glow[k]].c = on[k] ? ON[k] : [0, 0, 0];
      }
    }
    if (changed) { if (lampMesh) lampMesh.instanceColor.needsUpdate = true; if (arrowMesh) arrowMesh.instanceColor.needsUpdate = true; }
    first = false; return changed;
  }
  return { glow, nightMats, updateSignals };
}