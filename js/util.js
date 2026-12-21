// 共通ユーティリティ & プロシージャルテクスチャ
import * as THREE from 'three';

export function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
export const rand = mulberry32(20261031);
export const R = (a, b) => a + (b - a) * rand();
export const RI = (a, b) => Math.floor(R(a, b + 1));
export const pick = (arr) => arr[Math.floor(rand() * arr.length)];
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const cfg = { aniso: 8 };

function cv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
export function tex(c, { repeat = true, srgb = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = cfg.aniso;
  t.needsUpdate = true;
  return t;
}
const gray = (v, a = 1) => `rgba(${v | 0},${v | 0},${v | 0},${a})`;

// ---------- アスファルト ----------
export function asphaltTextures() {
  const S = 512;
  const [c, g] = cv(S, S);
  g.fillStyle = '#47484a'; g.fillRect(0, 0, S, S);
  // 色むら
  for (let i = 0; i < 40; i++) {
    const x = rand() * S, y = rand() * S, r = R(30, 120);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    const v = R(50, 80);
    gr.addColorStop(0, gray(v, 0.25)); gr.addColorStop(1, gray(v, 0));
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // 骨材
  const img = g.getImageData(0, 0, S, S), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rand() - 0.5) * 34 + (rand() < 0.04 ? R(20, 45) : 0) - (rand() < 0.05 ? 25 : 0);
    d[i] += n; d[i + 1] += n; d[i + 2] += n * 1.02;
  }
  g.putImageData(img, 0, 0);
  // ひび割れ・補修跡
  g.strokeStyle = 'rgba(20,20,20,0.55)'; g.lineWidth = 1;
  for (let k = 0; k < 7; k++) {
    let x = rand() * S, y = rand() * S; g.beginPath(); g.moveTo(x, y);
    for (let s = 0; s < 14; s++) { x += R(-12, 12); y += R(-12, 12); g.lineTo(x, y); }
    g.stroke();
  }
  g.fillStyle = 'rgba(25,25,27,0.35)';
  for (let k = 0; k < 3; k++) g.fillRect(rand() * S, rand() * S, R(30, 90), R(20, 60));
  const map = tex(c);
  const bump = tex(c, { srgb: false });
  return { map, bump };
}

// ---------- 歩道（インターロッキング） ----------
export function paverTexture() {
  const S = 256, [c, g] = cv(S, S);
  g.fillStyle = '#8a8378'; g.fillRect(0, 0, S, S);
  const n = 8, w = S / n;
  for (let y = 0; y < n * 2; y++) for (let x = 0; x < n; x++) {
    const off = (y % 2) * w / 2;
    const v = R(-18, 18), base = [150, 142, 130];
    g.fillStyle = `rgb(${base[0] + v},${base[1] + v},${base[2] + v})`;
    g.fillRect(x * w + off + 1, y * (w / 2) + 1, w - 2, w / 2 - 2);
    g.fillRect(x * w + off + 1 - S, y * (w / 2) + 1, w - 2, w / 2 - 2);
  }
  const img = g.getImageData(0, 0, S, S), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const k = (rand() - 0.5) * 20; d[i] += k; d[i + 1] += k; d[i + 2] += k; }
  g.putImageData(img, 0, 0);
  return tex(c);
}

// ---------- 建物ファサード（albedo + 特性マップ） ----------
// prop: R=夜間点灯窓, G=roughness, B=metalness
export function facadeTextures(style) {
  const S = 512, cols = 4, rows = 4, cw = S / cols, ch = S / rows;
  const [c, g] = cv(S, S), [p, q] = cv(S, S);
  const wall = { A: '#c9ccd0', B: '#e7e3da', C: '#e9e4d8' }[style];
  g.fillStyle = wall; g.fillRect(0, 0, S, S);
  q.fillStyle = 'rgb(0,200,0)'; q.fillRect(0, 0, S, S);
  // 壁のざらつき
  const img = g.getImageData(0, 0, S, S), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const k = (rand() - 0.5) * 14; d[i] += k; d[i + 1] += k; d[i + 2] += k; }
  g.putImageData(img, 0, 0);
  for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
    const x = k * cw, y = r * ch;
    const lit = rand() < 0.45, warm = rand() < 0.6;
    const litCol = warm ? 'rgb(255,0,0)' : 'rgb(190,0,0)';
    let wx, wy, ww, wh;
    if (style === 'A') { wx = x + 4; wy = y + ch * 0.18; ww = cw - 8; wh = ch * 0.72; }
    else if (style === 'B') { wx = x + cw * 0.12; wy = y + ch * 0.12; ww = cw * 0.76; wh = ch * 0.56; }
    else {
      if (rand() < 0.35) continue;
      wx = x + cw * 0.25; wy = y + ch * 0.25; ww = cw * 0.5; wh = ch * 0.42;
    }
    // ガラス
    const gr = g.createLinearGradient(wx, wy, wx + ww * 0.6, wy + wh);
    const tint = style === 'A' ? ['#3d5466', '#22303c'] : ['#3a4148', '#1c2126'];
    gr.addColorStop(0, tint[0]); gr.addColorStop(1, tint[1]);
    g.fillStyle = gr; g.fillRect(wx, wy, ww, wh);
    // カーテン・ブラインド
    if (style !== 'A' && rand() < 0.6) { g.fillStyle = `rgba(${R(180, 230)},${R(170, 215)},${R(150, 200)},0.55)`; g.fillRect(wx + (rand() < 0.5 ? 0 : ww * 0.55), wy, ww * 0.45, wh); }
    if (style === 'A') { g.fillStyle = 'rgba(40,46,52,0.9)'; for (let m = 1; m < 3; m++) g.fillRect(wx + ww * m / 3 - 1, wy, 2, wh); }
    // 窓枠
    g.strokeStyle = style === 'A' ? '#7d8790' : '#a7a49c'; g.lineWidth = 3; g.strokeRect(wx, wy, ww, wh);
    q.fillStyle = 'rgb(0,25,150)'; q.fillRect(wx, wy, ww, wh);
    if (lit) {
      q.fillStyle = litCol.replace('0,0', '25,150').replace('rgb(255,25,150)', 'rgb(255,25,150)');
      q.fillStyle = warm ? 'rgb(255,25,150)' : 'rgb(170,25,150)';
      q.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
    }
    // マンションのバルコニー
    if (style === 'B') {
      g.fillStyle = '#f4f2ec'; g.fillRect(x, y + ch * 0.7, cw, ch * 0.26);
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x, y + ch * 0.68, cw, 3);
      g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(x + cw - 3, y, 3, ch);
      q.fillStyle = 'rgb(0,180,0)'; q.fillRect(x, y + ch * 0.7, cw, ch * 0.26);
    }
    if (style === 'C') { g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(wx - 4, wy + wh, ww + 8, 5); }
  }
  // フロア境界の影
  g.fillStyle = 'rgba(0,0,0,0.10)';
  for (let r = 0; r < rows; r++) g.fillRect(0, r * ch, S, 3);
  const map = tex(c), prop = tex(p, { srgb: false });
  return { map, prop };
}

// ---------- 標識 ----------
export function speedSignTexture(n) {
  const S = 256, [c, g] = cv(S, S);
  g.beginPath(); g.arc(128, 128, 124, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
  g.beginPath(); g.arc(128, 128, 112, 0, Math.PI * 2); g.lineWidth = 26; g.strokeStyle = '#d6161c'; g.stroke();
  g.fillStyle = '#1446a0'; g.font = 'bold 120px "Arial Narrow", Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.save(); g.translate(128, 134); g.scale(0.85, 1.15); g.fillText(String(n), 0, 0); g.restore();
  return tex(c, { repeat: false });
}
export function stopSignTexture() {
  const S = 256, [c, g] = cv(S, S);
  g.beginPath(); g.moveTo(8, 30); g.lineTo(248, 30); g.lineTo(128, 238); g.closePath();
  g.fillStyle = '#fff'; g.fill();
  g.beginPath(); g.moveTo(22, 38); g.lineTo(234, 38); g.lineTo(128, 222); g.closePath();
  g.fillStyle = '#d6161c'; g.fill();
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 50px "Noto Sans JP", sans-serif'; g.fillText('止まれ', 128, 92);
  g.font = 'bold 24px Arial'; g.fillText('STOP', 128, 132);
  return tex(c, { repeat: false });
}
export function blueSignTexture(lines, w = 512, h = 256) {
  const [c, g] = cv(w, h);
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#1b4fa0'; g.fillRect(8, 8, w - 16, h - 16);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const fs = Math.min(70, (h - 30) / lines.length * 0.8);
  g.font = `bold ${fs}px "Noto Sans JP", sans-serif`;
  lines.forEach((l, i) => g.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * fs * 1.2, w - 30));
  return tex(c, { repeat: false });
}
export function busStopTexture() {
  const S = 256, [c, g] = cv(S, S);
  g.beginPath(); g.arc(128, 128, 120, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
  g.lineWidth = 10; g.strokeStyle = '#2f8a3c'; g.stroke();
  g.fillStyle = '#2f8a3c'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 44px "Noto Sans JP", sans-serif'; g.fillText('バス', 128, 100); g.font = 'bold 34px "Noto Sans JP", sans-serif'; g.fillText('のりば', 128, 152);
  return tex(c, { repeat: false });
}
// 路面標示（縦長に引き伸ばされた文字）
export function roadTextTexture(text) {
  const [c, g] = cv(256, 512);
  g.fillStyle = 'rgba(240,240,236,1)'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const chars = [...text];
  if (/^\d+$/.test(text)) {
    g.font = 'bold 200px "Arial Narrow", Arial, sans-serif';
    g.save(); g.translate(128, 256); g.scale(0.62, 2.3); g.fillText(text, 0, 0); g.restore();
  } else {
    g.font = 'bold 150px "Noto Sans JP", sans-serif';
    const n = chars.length;
    chars.forEach((ch, i) => { g.save(); g.translate(128, 512 * (i + 0.5) / n); g.scale(1.25, 512 / n / 150 * 0.95); g.fillText(ch, 0, 4); g.restore(); });
  }
  // 擦れ
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 1500; i++) { g.fillStyle = `rgba(0,0,0,${R(0.2, 0.8)})`; g.fillRect(rand() * 256, rand() * 512, R(1, 4), R(1, 4)); }
  return tex(c, { repeat: false });
}
export function arrowTexture() {
  const S = 128, [c, g] = cv(S, S);
  g.fillStyle = '#000'; g.beginPath(); g.arc(64, 64, 62, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#fff'; g.beginPath();
  g.moveTo(22, 54); g.lineTo(70, 54); g.lineTo(70, 34); g.lineTo(106, 64); g.lineTo(70, 94); g.lineTo(70, 74); g.lineTo(22, 74); g.closePath(); g.fill();
  return tex(c, { repeat: false, srgb: false });
}
export function glowTexture() {
  const S = 64, [c, g] = cv(S, S);
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,255,255,0.75)');
  gr.addColorStop(0.45, 'rgba(255,255,255,0.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  return tex(c, { repeat: false, srgb: false });
}
// 縦看板
const SIGN_WORDS = ['居酒屋', 'ラーメン', 'カラオケ', '歯科', '薬局', '不動産', '焼肉', '英会話', '整骨院', '喫茶', '寿司', 'ホテル'];
const SIGN_COLS = [['#c8102e', '#fff'], ['#fff', '#c8102e'], ['#0b3d91', '#fff'], ['#f2c200', '#222'], ['#1e7b3a', '#fff'], ['#fff', '#0b3d91'], ['#222', '#ffd23f'], ['#e85d04', '#fff']];
export function verticalSignTextures(n = 8) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const [c, g] = cv(64, 320), w = SIGN_WORDS[i % SIGN_WORDS.length], [bg, fg] = SIGN_COLS[i % SIGN_COLS.length];
    g.fillStyle = bg; g.fillRect(0, 0, 64, 320);
    g.strokeStyle = fg; g.lineWidth = 3; g.strokeRect(4, 4, 56, 312);
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    const ch = [...w], fs = Math.min(50, 290 / ch.length * 0.85);
    g.font = `bold ${fs}px "Noto Sans JP", sans-serif`;
    ch.forEach((k, j) => g.fillText(k, 32, 18 + (j + 0.5) * (284 / ch.length)));
    out.push(tex(c, { repeat: false }));
  }
  return out;
}
// 自販機
export function vendingTexture() {
  const [c, g] = cv(128, 256);
  g.fillStyle = '#f2f2f2'; g.fillRect(0, 0, 128, 256);
  g.fillStyle = '#1a1a1a'; g.fillRect(8, 10, 112, 130);
  const cols = ['#d62828', '#f77f00', '#2a9d8f', '#e9c46a', '#264653', '#8ab17d', '#ffffff', '#3a86ff'];
  for (let r = 0; r < 4; r++) for (let k = 0; k < 6; k++) {
    g.fillStyle = pick(cols); g.fillRect(12 + k * 18, 16 + r * 31, 12, 24);
    g.fillStyle = 'rgba(255,255,255,0.4)'; g.fillRect(13 + k * 18, 17 + r * 31, 3, 20);
  }
  g.fillStyle = '#c1121f'; g.fillRect(8, 148, 112, 20);
  g.fillStyle = '#333'; g.fillRect(90, 176, 22, 30); g.fillRect(20, 220, 88, 22);
  return tex(c, { repeat: false });
}

// 公共施設（D: 白いコンクリートに横長の窓帯）・倉庫/工場（E: 波板）
export function facadeExtra(style) {
  const S = 512, [c, g] = cv(S, S), [p, q] = cv(S, S);
  q.fillStyle = 'rgb(0,200,0)'; q.fillRect(0, 0, S, S);
  if (style === 'D') {
    g.fillStyle = '#e4e2dc'; g.fillRect(0, 0, S, S);
    for (let r = 0; r < 4; r++) {
      const y = r * 128 + 34, h = 58;
      const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, '#46555f'); gr.addColorStop(1, '#27313a');
      g.fillStyle = gr; g.fillRect(0, y, S, h);
      q.fillStyle = 'rgb(0,25,140)'; q.fillRect(0, y, S, h);
      for (let k = 0; k < 8; k++) { g.fillStyle = '#d9d7d0'; g.fillRect(k * 64, y, 4, h); if (rand() < 0.45) { q.fillStyle = 'rgb(220,25,140)'; q.fillRect(k * 64 + 5, y + 2, 58, h - 4); } }
      g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(0, y + h, S, 4);
    }
  } else {
    g.fillStyle = '#b9bcbf'; g.fillRect(0, 0, S, S);
    for (let x = 0; x < S; x += 8) { g.fillStyle = x % 16 ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.10)'; g.fillRect(x, 0, 4, S); }
    q.fillStyle = 'rgb(0,120,90)'; q.fillRect(0, 0, S, S);
    for (let k = 0; k < 4; k++) { if (rand() < 0.5) continue; g.fillStyle = '#3c454c'; g.fillRect(k * 128 + 30, 420, 60, 40); q.fillStyle = 'rgb(200,25,140)'; q.fillRect(k * 128 + 30, 420, 60, 40); }
  }
  const img = g.getImageData(0, 0, S, S), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const k = (rand() - 0.5) * 10; d[i] += k; d[i + 1] += k; d[i + 2] += k; }
  g.putImageData(img, 0, 0);
  return { map: tex(c), prop: tex(p, { srgb: false }) };
}
// 敷地のコンクリート
export function lotTexture() {
  const S = 256, [c, g] = cv(S, S);
  g.fillStyle = '#8c8a85'; g.fillRect(0, 0, S, S);
  const img = g.getImageData(0, 0, S, S), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const k = (rand() - 0.5) * 22; d[i] += k; d[i + 1] += k; d[i + 2] += k * 0.95; }
  g.putImageData(img, 0, 0);
  g.strokeStyle = 'rgba(40,40,40,0.35)'; g.lineWidth = 1;
  for (let k = 0; k <= 4; k++) { g.beginPath(); g.moveTo(k * 64, 0); g.lineTo(k * 64, S); g.stroke(); g.beginPath(); g.moveTo(0, k * 64); g.lineTo(S, k * 64); g.stroke(); }
  return tex(c);
}

// ---------- ファサード（各用途 4 種類のデザインを 2×2 に並べたアトラス） ----------
// prop: R=夜間点灯窓(0.85以上は暖色), G=roughness, B=metalness。壁は G>0.6,B<0.3 で色替え対象
const PW = 'rgb(0,200,0)', PG = 'rgb(0,25,150)', PS = 'rgb(0,150,40)';
function glassFill(g, x, y, w, h, a, b) { const gr = g.createLinearGradient(x, y, x + w * 0.7, y + h); gr.addColorStop(0, a); gr.addColorStop(1, b); g.fillStyle = gr; g.fillRect(x, y, w, h); }
function litWin(q, x, y, w, h, p = 0.45) { q.fillStyle = PG; q.fillRect(x, y, w, h); if (rand() < p) { q.fillStyle = rand() < 0.6 ? 'rgb(255,25,150)' : 'rgb(170,25,150)'; q.fillRect(x + 1, y + 1, w - 2, h - 2); } }
function noiseRect(g, x, y, w, h, amt) { const img = g.getImageData(x, y, w, h), d = img.data; for (let i = 0; i < d.length; i += 4) { const k = (rand() - 0.5) * amt; d[i] += k; d[i + 1] += k; d[i + 2] += k; } g.putImageData(img, x, y); }
function curtain(g, q, x, y, w, h, a, b) { // カーテン・ブラインド
  if (rand() < 0.55) { g.fillStyle = `rgba(${R(185, 235)},${R(175, 220)},${R(155, 205)},${R(0.35, 0.7)})`; const f = R(0.3, 0.6); g.fillRect(x + (rand() < 0.5 ? 0 : w * (1 - f)), y, w * f, h); }
  else if (rand() < 0.4) { g.fillStyle = 'rgba(220,220,215,0.45)'; for (let k = 0; k < h; k += 4) g.fillRect(x, y + k, w, 2); }
}
const VAR = {
  A: [
    (g, q, X, Y, S) => { // 青いカーテンウォール＋スパンドレル
      g.fillStyle = '#8f9aa3'; g.fillRect(X, Y, S, S); q.fillStyle = PW; q.fillRect(X, Y, S, S);
      const ch = S / 4;
      for (let r = 0; r < 4; r++) { const y = Y + r * ch; glassFill(g, X, y + ch * 0.2, S, ch * 0.8, '#5d7d97', '#2a3d4e'); for (let k = 0; k < 8; k++) litWin(q, X + k * S / 8, y + ch * 0.2, S / 8, ch * 0.8, 0.4); g.fillStyle = '#6f7d88'; g.fillRect(X, y, S, ch * 0.2); for (let k = 0; k <= 8; k++) { g.fillStyle = '#2b3239'; g.fillRect(X + k * S / 8 - 1.5, y, 3, ch); } }
    },
    (g, q, X, Y, S) => { // 石張り＋ポツ窓
      const wall = pick(['#cfc8bb', '#b9b4ab', '#d8d4cc', '#a59a8c']); g.fillStyle = wall; g.fillRect(X, Y, S, S); noiseRect(g, X, Y, S, S, 16); q.fillStyle = PW; q.fillRect(X, Y, S, S);
      const cw = S / 4, ch = S / 4;
      for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) { const x = X + k * cw + cw * 0.18, y = Y + r * ch + ch * 0.2, w = cw * 0.64, h = ch * 0.58; g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x - 3, y - 3, w + 6, h + 6); glassFill(g, x, y, w, h, '#4a5864', '#1f272e'); curtain(g, q, x, y, w, h); g.fillStyle = '#8e9296'; g.fillRect(x + w / 2 - 1.5, y, 3, h); litWin(q, x, y, w, h); }
    },
    (g, q, X, Y, S) => { // 縦ルーバー＋濃色ガラス
      g.fillStyle = '#1f2830'; g.fillRect(X, Y, S, S); q.fillStyle = PG; q.fillRect(X, Y, S, S);
      const ch = S / 4; for (let r = 0; r < 4; r++) for (let k = 0; k < 8; k++) litWin(q, X + k * S / 8 + 3, Y + r * ch + 6, S / 8 - 6, ch - 12, 0.35);
      glassFill(g, X, Y, S, S, 'rgba(90,110,125,0.5)', 'rgba(20,28,34,0.2)');
      for (let r = 0; r <= 4; r++) { g.fillStyle = '#5b636a'; g.fillRect(X, Y + r * ch - 3, S, 6); }
      for (let k = 0; k < 8; k++) { const x = X + k * S / 8; g.fillStyle = '#d6d8d9'; g.fillRect(x, Y, 9, S); g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(x + 9, Y, 4, S); q.fillStyle = 'rgb(0,90,180)'; q.fillRect(x, Y, 13, S); }
    },
    (g, q, X, Y, S) => { // 横連窓＋タイル帯
      const band = pick(['#d9d2c4', '#8c6a55', '#c4c0b8', '#e6e4df']); g.fillStyle = band; g.fillRect(X, Y, S, S); noiseRect(g, X, Y, S, S, 12); q.fillStyle = PW; q.fillRect(X, Y, S, S);
      const ch = S / 4;
      for (let r = 0; r < 4; r++) { const y = Y + r * ch + ch * 0.3, h = ch * 0.48; glassFill(g, X, y, S, h, '#56636e', '#222a31'); for (let k = 0; k < 6; k++) { curtain(g, q, X + k * S / 6, y, S / 6, h); litWin(q, X + k * S / 6, y, S / 6, h); g.fillStyle = '#9aa0a5'; g.fillRect(X + k * S / 6 - 1.5, y, 3, h); } g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(X, y + h, S, 4); }
      for (let y = Y; y < Y + S; y += 6) { g.fillStyle = 'rgba(0,0,0,0.05)'; g.fillRect(X, y, S, 1); }
    },
  ],
  B: [
    (g, q, X, Y, S) => { // 白いバルコニー（腰壁）
      g.fillStyle = '#e7e3da'; g.fillRect(X, Y, S, S); noiseRect(g, X, Y, S, S, 12); q.fillStyle = PW; q.fillRect(X, Y, S, S);
      const cw = S / 4, ch = S / 4;
      for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) { const x = X + k * cw, y = Y + r * ch, wx = x + cw * 0.1, wy = y + ch * 0.1, ww = cw * 0.8, wh = ch * 0.6; glassFill(g, wx, wy, ww, wh, '#3a4148', '#1c2126'); curtain(g, q, wx, wy, ww, wh); litWin(q, wx, wy, ww, wh, 0.5); g.fillStyle = '#f4f2ec'; g.fillRect(x, y + ch * 0.68, cw, ch * 0.3); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x, y + ch * 0.66, cw, 3); g.fillStyle = 'rgba(0,0,0,0.14)'; g.fillRect(x + cw - 4, y, 4, ch); q.fillStyle = PW; q.fillRect(x, y + ch * 0.68, cw, ch * 0.3); }
    },
    (g, q, X, Y, S) => { // ガラス手すり＋室外機
      g.fillStyle = '#d4d1cb'; g.fillRect(X, Y, S, S); q.fillStyle = PW; q.fillRect(X, Y, S, S);
      const cw = S / 4, ch = S / 4;
      for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) { const x = X + k * cw, y = Y + r * ch, wx = x + cw * 0.06, wy = y + ch * 0.06, ww = cw * 0.88, wh = ch * 0.78; glassFill(g, wx, wy, ww, wh, '#47525b', '#1d2328'); curtain(g, q, wx, wy, ww, wh); litWin(q, wx, wy, ww, wh, 0.5); if (rand() < 0.6) { g.fillStyle = '#e8e8e4'; g.fillRect(x + cw * (rand() < 0.5 ? 0.12 : 0.62), y + ch * 0.62, cw * 0.26, ch * 0.2); g.fillStyle = '#9a9a96'; g.fillRect(x + cw * 0.2, y + ch * 0.66, 10, 10); } g.fillStyle = 'rgba(200,215,220,0.45)'; g.fillRect(x, y + ch * 0.58, cw, ch * 0.36); g.fillStyle = '#9ea4a8'; g.fillRect(x, y + ch * 0.58, cw, 4); g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(x, y + ch * 0.94, cw, ch * 0.06); }
    },
    (g, q, X, Y, S) => { // 茶色タイル＋小窓
      g.fillStyle = pick(['#8a6550', '#a07a5c', '#6f5a4c', '#b49a80']); g.fillRect(X, Y, S, S); q.fillStyle = PW; q.fillRect(X, Y, S, S);
      for (let y = Y; y < Y + S; y += 8) for (let x = X + ((y / 8) % 2) * 8; x < X + S; x += 16) { g.fillStyle = `rgba(${rand() < 0.5 ? '255,255,255' : '0,0,0'},${R(0.02, 0.08)})`; g.fillRect(x, y, 15, 7); }
      const cw = S / 4, ch = S / 4;
      for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) { const x = X + k * cw, y = Y + r * ch; for (const f of [0.12, 0.56]) { if (rand() < 0.15) continue; const wx = x + cw * f, wy = y + ch * 0.22, ww = cw * 0.32, wh = ch * 0.45; g.fillStyle = '#e8e5de'; g.fillRect(wx - 3, wy - 3, ww + 6, wh + 6); glassFill(g, wx, wy, ww, wh, '#4a525a', '#20262b'); curtain(g, q, wx, wy, ww, wh); litWin(q, wx, wy, ww, wh, 0.5); } }
    },
    (g, q, X, Y, S) => { // 外廊下側（ドアと腰壁）
      g.fillStyle = '#cfcbc2'; g.fillRect(X, Y, S, S); noiseRect(g, X, Y, S, S, 10); q.fillStyle = PW; q.fillRect(X, Y, S, S);
      const cw = S / 4, ch = S / 4;
      for (let r = 0; r < 4; r++) { const y = Y + r * ch; g.fillStyle = '#555b60'; g.fillRect(X, y, S, ch * 0.62); q.fillStyle = PS; q.fillRect(X, y, S, ch * 0.62);
        for (let k = 0; k < 4; k++) { const x = X + k * cw; g.fillStyle = pick(['#6b4e3a', '#3e4448', '#7a6a58']); g.fillRect(x + cw * 0.1, y + ch * 0.08, cw * 0.22, ch * 0.54); const wx = x + cw * 0.5, wy = y + ch * 0.12, ww = cw * 0.35, wh = ch * 0.25; glassFill(g, wx, wy, ww, wh, '#8d969c', '#5a6268'); litWin(q, wx, wy, ww, wh, 0.6); g.fillStyle = 'rgba(255,240,200,0.9)'; g.fillRect(x + cw * 0.38, y + ch * 0.05, 8, 5); }
        g.fillStyle = '#e6e3dc'; g.fillRect(X, y + ch * 0.62, S, ch * 0.34); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(X, y + ch * 0.6, S, 3); }
    },
  ],
  C: [
    (g, q, X, Y, S) => { // 白いサイディング
      g.fillStyle = '#e9e4d8'; g.fillRect(X, Y, S, S); noiseRect(g, X, Y, S, S, 12); q.fillStyle = PW; q.fillRect(X, Y, S, S);
      for (let y = Y; y < Y + S; y += 10) { g.fillStyle = 'rgba(0,0,0,0.06)'; g.fillRect(X, y, S, 2); }
      const cw = S / 4, ch = S / 4;
      for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) { if (rand() < 0.35) continue; const wx = X + k * cw + cw * 0.25, wy = Y + r * ch + ch * 0.25, ww = cw * 0.5, wh = ch * 0.42; g.fillStyle = '#a7a49c'; g.fillRect(wx - 3, wy - 3, ww + 6, wh + 6); glassFill(g, wx, wy, ww, wh, '#3a4148', '#1c2126'); curtain(g, q, wx, wy, ww, wh); litWin(q, wx, wy, ww, wh, 0.5); g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(wx - 4, wy + wh, ww + 8, 5); }
    },
    (g, q, X, Y, S) => { // ベージュのサイディング＋雨戸
      g.fillStyle = pick(['#d8c8a8', '#cbb79a', '#e2d6bf']); g.fillRect(X, Y, S, S); q.fillStyle = PW; q.fillRect(X, Y, S, S);
      for (let y = Y; y < Y + S; y += 14) { g.fillStyle = 'rgba(0,0,0,0.09)'; g.fillRect(X, y, S, 3); g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(X, y + 3, S, 2); }
      const cw = S / 4, ch = S / 4;
      for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) { if (rand() < 0.4) continue; const wx = X + k * cw + cw * 0.15, wy = Y + r * ch + ch * 0.28, ww = cw * 0.6, wh = ch * 0.4; g.fillStyle = '#7c7a74'; g.fillRect(wx - 2, wy - 12, ww + 4, 12); if (rand() < 0.3) { g.fillStyle = '#8b8a84'; g.fillRect(wx, wy, ww, wh); for (let y = wy; y < wy + wh; y += 5) { g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(wx, y, ww, 1); } } else { glassFill(g, wx, wy, ww, wh, '#3d454c', '#1e2328'); curtain(g, q, wx, wy, ww, wh); litWin(q, wx, wy, ww, wh, 0.5); g.fillStyle = '#c9c6bf'; g.fillRect(wx + ww / 2 - 1.5, wy, 3, wh); } }
    },
    (g, q, X, Y, S) => { // 濃いグレーの外壁＋縦長窓
      g.fillStyle = pick(['#55595d', '#4a4d50', '#6b6258']); g.fillRect(X, Y, S, S); noiseRect(g, X, Y, S, S, 8); q.fillStyle = PW; q.fillRect(X, Y, S, S);
      for (let x = X; x < X + S; x += 12) { g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(x, Y, 2, S); }
      const cw = S / 4, ch = S / 4;
      for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) { if (rand() < 0.45) continue; const wx = X + k * cw + cw * 0.38, wy = Y + r * ch + ch * 0.18, ww = cw * 0.22, wh = ch * 0.62; g.fillStyle = '#2b2e31'; g.fillRect(wx - 3, wy - 3, ww + 6, wh + 6); glassFill(g, wx, wy, ww, wh, '#48525a', '#1a1f23'); litWin(q, wx, wy, ww, wh, 0.5); }
    },
    (g, q, X, Y, S) => { // 塗り壁＋大きな掃き出し窓
      g.fillStyle = pick(['#efece4', '#e6dfd0', '#d9dcd8']); g.fillRect(X, Y, S, S); noiseRect(g, X, Y, S, S, 18); q.fillStyle = PW; q.fillRect(X, Y, S, S);
      const cw = S / 4, ch = S / 4;
      for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k += 2) { if (rand() < 0.3) continue; const wx = X + k * cw + cw * 0.3, wy = Y + r * ch + ch * 0.2, ww = cw * 1.4, wh = ch * 0.6; glassFill(g, wx, wy, ww, wh, '#3f474e', '#1b2024'); curtain(g, q, wx, wy, ww, wh); litWin(q, wx, wy, ww, wh, 0.5); g.fillStyle = '#c8c4bb'; for (let m = 1; m < 4; m++) g.fillRect(wx + ww * m / 4 - 1.5, wy, 3, wh); g.fillStyle = 'rgba(160,165,170,0.8)'; g.fillRect(wx - 4, wy + wh * 0.55, ww + 8, 4); }
    },
  ],
  D: [
    (g, q, X, Y, S) => { // 白コンクリート＋横長窓帯
      g.fillStyle = '#e4e2dc'; g.fillRect(X, Y, S, S); noiseRect(g, X, Y, S, S, 10); q.fillStyle = PW; q.fillRect(X, Y, S, S);
      for (let r = 0; r < 4; r++) { const y = Y + r * S / 4 + S / 16, h = S / 9; glassFill(g, X, y, S, h, '#46555f', '#27313a'); for (let k = 0; k < 8; k++) { g.fillStyle = '#d9d7d0'; g.fillRect(X + k * S / 8, y, 4, h); litWin(q, X + k * S / 8 + 5, y + 2, S / 8 - 6, h - 4, 0.45); } g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(X, y + h, S, 4); }
    },
    (g, q, X, Y, S) => { // 柱型が並ぶ庁舎
      g.fillStyle = '#c9c3b6'; g.fillRect(X, Y, S, S); noiseRect(g, X, Y, S, S, 12); q.fillStyle = PW; q.fillRect(X, Y, S, S);
      const cw = S / 4, ch = S / 4;
      for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) { const wx = X + k * cw + cw * 0.22, wy = Y + r * ch + ch * 0.15, ww = cw * 0.56, wh = ch * 0.62; glassFill(g, wx, wy, ww, wh, '#4c5a63', '#232c33'); litWin(q, wx, wy, ww, wh, 0.4); g.fillStyle = '#b3ad9f'; g.fillRect(wx, wy + wh * 0.5, ww, 3); }
      for (let k = 0; k <= 4; k++) { g.fillStyle = '#ddd8cc'; g.fillRect(X + k * cw - cw * 0.09, Y, cw * 0.18, S); g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(X + k * cw + cw * 0.09, Y, 5, S); }
    },
    (g, q, X, Y, S) => { // 正方形の窓のグリッド（学校）
      g.fillStyle = '#ece9e1'; g.fillRect(X, Y, S, S); noiseRect(g, X, Y, S, S, 10); q.fillStyle = PW; q.fillRect(X, Y, S, S);
      const cw = S / 8, ch = S / 4;
      for (let r = 0; r < 4; r++) { for (let k = 0; k < 8; k++) { const wx = X + k * cw + 4, wy = Y + r * ch + ch * 0.2, ww = cw - 8, wh = ch * 0.55; glassFill(g, wx, wy, ww, wh, '#5b6b75', '#2c363e'); g.fillStyle = '#b8bcbe'; g.fillRect(wx, wy + wh / 2 - 1, ww, 3); litWin(q, wx, wy, ww, wh, 0.35); } g.fillStyle = '#d0ccc2'; g.fillRect(X, Y + r * ch + ch * 0.82, S, ch * 0.1); g.fillStyle = 'rgba(0,0,0,0.15)'; g.fillRect(X, Y + r * ch + ch * 0.92, S, 4); }
    },
    (g, q, X, Y, S) => { // レンガ色タイル
      g.fillStyle = '#9b5a43'; g.fillRect(X, Y, S, S); q.fillStyle = PW; q.fillRect(X, Y, S, S);
      for (let y = Y; y < Y + S; y += 6) for (let x = X + ((y / 6) % 2) * 9; x < X + S; x += 18) { g.fillStyle = `rgba(${rand() < 0.5 ? '255,220,200' : '40,10,0'},${R(0.03, 0.12)})`; g.fillRect(x, y, 17, 5); }
      const cw = S / 4, ch = S / 4;
      for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) { const wx = X + k * cw + cw * 0.2, wy = Y + r * ch + ch * 0.2, ww = cw * 0.6, wh = ch * 0.5; g.fillStyle = '#d8d0c4'; g.fillRect(wx - 4, wy + wh, ww + 8, 6); glassFill(g, wx, wy, ww, wh, '#4a545c', '#20272c'); curtain(g, q, wx, wy, ww, wh); litWin(q, wx, wy, ww, wh, 0.4); }
    },
  ],
  E: [
    (g, q, X, Y, S) => { const base = pick(['#b9bcbf', '#c8ccce']); corrugated(g, q, X, Y, S, base); },
    (g, q, X, Y, S) => { corrugated(g, q, X, Y, S, pick(['#6f8fa8', '#5c7f9a'])); },
    (g, q, X, Y, S) => { // シャッター
      corrugated(g, q, X, Y, S, pick(['#d9d2bd', '#cfc9b5']));
      for (let k = 0; k < 2; k++) { const x = X + k * S / 2 + S * 0.08, y = Y + S * 0.62, w = S * 0.34, h = S * 0.38; g.fillStyle = '#9ea2a5'; g.fillRect(x, y, w, h); for (let yy = y; yy < y + h; yy += 6) { g.fillStyle = 'rgba(0,0,0,0.15)'; g.fillRect(x, yy, w, 2); } g.fillStyle = '#4d5256'; g.fillRect(x - 4, y - 8, w + 8, 8); q.fillStyle = 'rgb(0,120,90)'; q.fillRect(x, y, w, h); }
    },
    (g, q, X, Y, S) => { // 上部に明かり取りの窓
      corrugated(g, q, X, Y, S, pick(['#e6e6e2', '#a9b3a0']));
      const y = Y + S * 0.12; glassFill(g, X, y, S, S * 0.1, '#7d8a92', '#4d5960'); for (let k = 0; k < 8; k++) { g.fillStyle = '#d0d0cc'; g.fillRect(X + k * S / 8, y, 4, S * 0.1); litWin(q, X + k * S / 8 + 5, y, S / 8 - 6, S * 0.1, 0.4); }
    },
  ],
};
function corrugated(g, q, X, Y, S, base) {
  g.fillStyle = base; g.fillRect(X, Y, S, S);
  for (let x = X; x < X + S; x += 8) { g.fillStyle = (x - X) % 16 ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.10)'; g.fillRect(x, Y, 4, S); }
  for (let k = 0; k < 6; k++) { g.fillStyle = `rgba(90,70,50,${R(0.03, 0.08)})`; g.fillRect(X + rand() * S, Y + S * 0.4, R(10, 40), S * 0.6); } // 汚れ
  q.fillStyle = 'rgb(0,120,90)'; q.fillRect(X, Y, S, S);
  noiseRect(g, X, Y, S, S, 8);
}
export function facadeAtlas(style) {
  const S = 512, [c, g] = cv(S * 2, S * 2), [p, q] = cv(S * 2, S * 2);
  VAR[style].forEach((fn, i) => { const X = (i % 2) * S, Y = (i >> 1) * S; g.save(); g.beginPath(); g.rect(X, Y, S, S); g.clip(); q.save(); q.beginPath(); q.rect(X, Y, S, S); q.clip(); fn(g, q, X, Y, S); g.restore(); q.restore(); });
  // フロア境界の影
  g.fillStyle = 'rgba(0,0,0,0.08)'; for (let y = 0; y < S * 2; y += S / 4) g.fillRect(0, y, S * 2, 3);
  const map = tex(c), prop = tex(p, { srgb: false });
  return { map, prop };
}

// 路面店を2列4段のアトラスにまとめる。名称はいずれもゲーム内の架空店舗。
export function storefrontAtlas() {
  const [canvas, g] = cv(2048, 2048);
  const shops = [
    ['喫茶 こもれび', 'COFFEE & TOAST', '#623831'], ['あおば薬局', 'PHARMACY', '#106556'],
    ['桜通文庫', 'BOOKS', '#34425a'], ['日々のパン', 'BAKERY', '#ad6434'],
    // 地区ごとの架空店舗。実在のテナントを示すものではない。
    ['駅前ホテル','HOTEL','#283448'], ['名駅地下街','SHOPPING','#007073'], ['駅前書店','BOOKS','#753432'], ['珈琲 西口','ROASTERY','#46362f'],
    ['伏見ビジネス館','OFFICE','#434c56'], ['中部商事','TRADING','#2f5277'], ['御園珈琲','CAFE','#6a4b34'], ['堀川ビル','ENTRANCE','#334844'],
    ['LUMIÈRE','BOUTIQUE','#262228'], ['栄ギャラリー','GALLERY','#726353'], ['NISHIKI','LOUNGE','#472444'], ['栄時計店','WATCHES','#1c3840'],
    ['大須電機','PARTS','#144098'], ['古着 寿','VINTAGE','#97332c'], ['団子処','甘味','#62422a'], ['万松屋','玩具','#cf7330'],
    ['今池横丁','串焼','#aa3022'], ['麺屋 千種','らーめん','#22212b'], ['音楽堂','LIVE','#5c2255'], ['大衆食堂','めし','#823b23'],
    ['丘のパン工房','BAKERY','#78543b'], ['小径','花と緑','#355949'], ['本棚','BOOKS','#4a5555'], ['木の実','CAFE','#927558'],
    ['みなみ不動産', 'REAL ESTATE', '#255475'], ['食事処 みやび', 'お昼の定食', '#773437'],
    ['花のアトリエ', 'FLOWERS', '#485941'], ['東海マート', 'MARKET', '#127f85'],
  ];
  shops.forEach(([name, sub, accent], i) => {
    // CanvasTexture は上下反転して転送されるので、地区0を最下段に置く。
    g.save(); g.translate(i % 4 * 512, (7 - Math.floor(i / 4)) * 256);
    g.fillStyle = '#bcbab3'; g.fillRect(0, 0, 512, 256);
    g.fillStyle = '#272b2d'; g.fillRect(16, 50, 480, 196);
    const glass = g.createLinearGradient(0, 60, 0, 230);
    glass.addColorStop(0, '#192630'); glass.addColorStop(0.56, '#58646a'); glass.addColorStop(1, '#252b2e');
    g.fillStyle = glass; g.fillRect(22, 64, 468, 178);
    for (const x of [30, 354]) {
      for (let row = 0; row < 3; row++) {
        g.fillStyle = '#32373a'; g.fillRect(x, 150 + row * 26, 126, 6);
        for (let k = 0; k < 9; k++) {
          g.fillStyle = [accent, '#e1cb94', '#90867b', '#b3b7b9'][(row + k + i) % 4];
          g.fillRect(x + k * 14, 136 + row * 26, 11, 14);
        }
      }
      g.fillStyle = '#e4d5ae'; g.fillRect(x, 81, 118, 5);
    }
    g.fillStyle = '#1e252b';
    for (const x of [82, 166, 253, 340, 424]) g.fillRect(x, 64, 6, 180);
    g.fillRect(20, 110, 470, 5);
    g.fillStyle = accent; g.fillRect(18, 160, 476, 9);
    g.fillStyle = '#d6dbda'; for (const x of [240, 267]) g.fillRect(x, 152, 4, 40);
    g.fillStyle = '#ffffff24'; g.beginPath(); g.moveTo(43, 67); g.lineTo(101, 67); g.lineTo(204, 240); g.lineTo(146, 240); g.fill();
    const zone = i >> 2;
    if (zone === 1 || zone === 2 || zone === 3) {
      // ガラスのロビー、石張りの柱、ディスプレイ
      g.fillStyle = zone === 3 ? '#272526' : '#bbb9b3';
      g.fillRect(12,60,488,191);
      g.fillStyle = glass; g.fillRect(40,63,432,182);
      for (let x=40;x<=472;x+=72) {
        g.fillStyle = '#141e26'; g.fillRect(x,62,5,182);
        g.fillStyle = '#ffffff28'; g.fillRect(x+5,64,3,180);
      }
      g.fillStyle = '#fbe2b5'; g.fillRect(42,75,427,3);
      if (zone === 3) {
        g.fillStyle = '#e5d7bc'; g.fillRect(60,102,108,125); g.fillRect(345,102,108,125);
        g.fillStyle = accent; g.font = 'bold 90px serif'; g.fillText(name[0],67,194);
      }
    } else if (zone >= 4 && zone <= 6) {
      g.fillStyle = accent; g.fillRect(4,55,504,44);
      g.fillStyle = zone === 4 ? '#fff1cd' : '#ffffff30';
      for (let x=5; x<505; x+=56) g.fillRect(x,55,28,44);
      if (zone === 5) {
        g.fillStyle = '#562e20';
        for (let x=20; x<500; x+=14) if(x<168 || x>340) g.fillRect(x,104,6,140);
        g.fillStyle = '#b73825';
        for (let x=164;x<342;x+=44) g.fillRect(x,104,41,65);
      }
    }
    g.fillStyle = '#111a'; g.fillRect(10, 51, 492, 21);
    g.fillStyle = accent; g.fillRect(6, 5, 500, 52);
    g.fillStyle = '#f4eee3'; g.font = 'bold 31px "Noto Sans JP", sans-serif'; g.fillText(name, 35, 41);
    g.font = 'bold 17px sans-serif'; g.textAlign = 'right'; g.fillText(sub, 475, 38);
    g.restore();
  });
  return tex(canvas, { repeat: false });
}