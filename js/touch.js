// スマホ・タブレット用のタッチ操作（ハンドル・ペダル・ボタン）
export const IS_TOUCH = (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches) || (navigator.maxTouchPoints > 1 && /iPad|iPhone|Android|Mobile/i.test(navigator.userAgent + (navigator.platform || '')));
export const IS_PHONE = IS_TOUCH && Math.min(screen.width, screen.height) < 600;

const CSS = `
#tc { position: fixed; inset: 0; pointer-events: none; z-index: 3; display: none; user-select: none; -webkit-user-select: none; touch-action: none; }
#tc.on { display: block; }
#tc .pad { position: absolute; pointer-events: auto; touch-action: none; }
#tSteer { left: 0; bottom: 0; width: 46vw; height: 46vh; }
#tSteer .wheel { position: absolute; left: calc(env(safe-area-inset-left) + 30px); bottom: 26px; width: min(30vh, 170px); height: min(30vh, 170px); border-radius: 50%; border: 10px solid rgba(255,255,255,.28); box-shadow: inset 0 0 0 3px rgba(0,0,0,.25); transition: transform .05s; }
#tSteer .wheel::before { content: ''; position: absolute; left: 50%; top: 50%; width: 70%; height: 10px; margin: -5px 0 0 -35%; background: rgba(255,255,255,.28); border-radius: 5px; }
#tSteer .wheel::after { content: ''; position: absolute; left: 50%; top: 50%; width: 10px; height: 45%; margin: 0 0 0 -5px; background: rgba(255,255,255,.28); border-radius: 5px; }
#tSteer .hint { position: absolute; left: calc(env(safe-area-inset-left) + 30px); bottom: calc(26px + min(30vh, 170px) + 6px); font: 600 11px 'Noto Sans JP'; color: rgba(255,255,255,.55); }
.pedal { position: absolute; bottom: 22px; border-radius: 14px; background: rgba(20,24,30,.55); border: 2px solid rgba(255,255,255,.25); display: grid; place-items: center; font: 700 13px 'Noto Sans JP'; color: rgba(255,255,255,.8); backdrop-filter: blur(4px); }
.pedal.down { background: rgba(47,224,184,.35); border-color: #2fe0b8; }
#tGas { right: calc(env(safe-area-inset-right) + 22px); width: 74px; height: min(36vh, 190px); }
#tBrake { right: calc(env(safe-area-inset-right) + 110px); width: 104px; height: min(22vh, 120px); }
#tBrake.down { background: rgba(255,74,61,.35); border-color: #ff4a3d; }
#tBtns { position: absolute; top: calc(env(safe-area-inset-top) + 8px); right: calc(env(safe-area-inset-right) + 8px); display: flex; gap: 6px; pointer-events: auto; }
#tBtns button, #bDoorBtn { pointer-events: auto; min-width: 42px; height: 38px; padding: 0 9px; border-radius: 10px; border: 1px solid rgba(255,255,255,.2); background: rgba(12,16,22,.6); color: #e9eef2; font: 700 13px 'Noto Sans JP'; backdrop-filter: blur(6px); }
#bDoorBtn { position: absolute; right: calc(env(safe-area-inset-right) + 110px); bottom: calc(22px + min(22vh, 120px) + 12px); width: 104px; height: 46px; display: none; background: rgba(47,120,224,.55); }
#bDoorBtn.on { display: block; }
body.touch #cluster { transform: scale(.6); transform-origin: top right; top: calc(env(safe-area-inset-top) + 52px); bottom: auto; right: 6px; }
body.touch #mapwrap { transform: scale(.62); transform-origin: top left; top: calc(env(safe-area-inset-top) + 8px); bottom: auto; left: 8px; }
body.touch #dmg, body.touch #help, body.touch #fps { display: none !important; }
body.touch #nav { top: calc(env(safe-area-inset-top) + 8px); font-size: 12px; padding: 5px 12px; gap: 10px; left: 36%; max-width: 30vw; overflow: hidden; }
body.touch #busui { min-width: 0; width: min(460px, 56vw); }
body.touch #busui .brow { white-space: normal; }
body.touch #toasts { bottom: 48vh; }
body.touch .toast { font-size: 12px; white-space: normal; max-width: 70vw; }
body.touch #busui { top: calc(env(safe-area-inset-top) + 50px); transform: translateX(-50%) scale(.8); transform-origin: top center; }
body.touch .pc-only { display:none; }
body.touch #cluster { transform:scale(.72); }
body.touch #nav { left:calc(50% - 80px); max-width:calc(100vw - 520px); }
body.touch #nav::before { display:none; }
body.touch #busui { width:min(425px,50vw); }
body.touch #tBtns button { min-height:41px; }
#tBtns button.active { border-color:var(--aoi); color:var(--aoi); }
#tShift { right:calc(env(safe-area-inset-right) + 110px); bottom:calc(30px + min(22vh,120px)); display:flex; gap:6px; }
#tShift[hidden] { display:none; }
#tShift button { width:48px; height:44px; font-size:22px; background:#101d29b8; }
@media(max-width:820px) {
  body.touch #nav { display:none; }
  #tBtns { gap:4px; }
  #tBtns button { min-width:37px; padding:0 7px; }
  body.touch #cluster { transform:scale(.61); }
  body.touch #mapwrap { transform:scale(.56); }
}
@media(orientation:portrait) {
  #tBtns { left:8px; justify-content:space-between; }
  #tBtns button { flex:1; min-width:0; padding:0 3px; }
  body.touch #nav { display:none; }
  body.touch #mapwrap { top:calc(env(safe-area-inset-top) + 58px); }
  body.touch #cluster { top:calc(env(safe-area-inset-top) + 60px); }
  body.touch #busui { top:calc(env(safe-area-inset-top) + 170px); width:110vw; }
  #tSteer .wheel { left:5vw; bottom:calc(env(safe-area-inset-bottom) + 22px); width:34vw; height:34vw; }
  #tSteer .hint { display:none; }
  #tGas,#tBrake { bottom:calc(env(safe-area-inset-bottom) + 22px); width:20vw; font-size:12px; }
  #tGas { right:4vw; height:24dvh; }
  #tBrake { right:26vw; height:17dvh; }
  #bDoorBtn,#tShift { right:26vw; bottom:calc(env(safe-area-inset-bottom) + 17dvh + 32px); }
  #tShift button { width:10vw; }
  body.touch #toasts { bottom:28dvh; width:90vw; }
}
@media(max-height:490px) {
  body.touch #busui { transform:translateX(-50%) scale(.7); width:52vw; }
  body.touch #busui .brow { gap:6px; }
  body.touch #toasts { bottom:30vh; }
  #tBrake,#bDoorBtn { width:84px; }
  #tBrake,#tShift,#bDoorBtn { right:calc(env(safe-area-inset-right) + 94px); }
  #tGas { width:62px; }
}
`;

export function setupTouch(keys, press, getS) {
  if (!IS_TOUCH) return;
  document.body.classList.add('touch'); if (IS_PHONE) document.body.classList.add('phone');
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const tc = document.createElement('div'); tc.id = 'tc';
  tc.innerHTML = `<div id="tSteer" class="pad"><div class="hint">左右にスライドでハンドル</div><div class="wheel"></div></div>
    <div id="tBrake" class="pad pedal">ブレーキ</div><div id="tGas" class="pad pedal">アクセル</div>
    <div id="tShift" class="pad" hidden><button data-k="KeyZ" aria-label="シフトダウン">−</button><button data-k="KeyX" aria-label="シフトアップ">＋</button></div>
    <div id="tBtns"><button data-k="KeyQ">◀</button><button data-k="KeyH">⚠</button><button data-k="KeyE">▶</button><button data-k="KeyC">視点</button><button data-k="KeyM">地図</button><button data-k="KeyR">修理</button><button data-k="Escape">≡</button></div>`;
  document.body.appendChild(tc);
  const door = document.getElementById('bDoorBtn'); if (door) { tc.appendChild(door); door.onclick = () => press('KeyO'); }
  // ハンドル（触れた位置からの横移動量）
  const pad = document.getElementById('tSteer'), wheel = pad.querySelector('.wheel');
  let sid = null, x0 = 0;
  const range = () => Math.min(innerWidth * 0.16, 130);
  pad.addEventListener('pointerdown', (e) => { sid = e.pointerId; x0 = e.clientX; pad.setPointerCapture(sid); keys.steer = 0; e.preventDefault(); });
  pad.addEventListener('pointermove', (e) => { if (e.pointerId !== sid) return; const v = Math.max(-1, Math.min(1, (e.clientX - x0) / range())); keys.steer = -v; wheel.style.transform = `rotate(${v * 120}deg)`; });
  const end = (e) => { if (e.pointerId !== sid) return; sid = null; delete keys.steer; wheel.style.transform = ''; };
  pad.addEventListener('pointerup', end); pad.addEventListener('pointercancel', end); pad.addEventListener('lostpointercapture', end);
  // ペダル
  for (const [id, k] of [['tGas', 'up'], ['tBrake', 'down']]) {
    const el = document.getElementById(id);
    el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); keys[k] = true; el.classList.add('down'); e.preventDefault(); });
    const up = () => { keys[k] = false; el.classList.remove('down'); };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('lostpointercapture', up);
    addEventListener('blur', up);
  }
  tc.querySelectorAll('button[data-k]').forEach((b) => { b.addEventListener('click', (e) => { e.preventDefault(); press(b.dataset.k); }); });
  // 表示の切り替え
  const shift = document.getElementById('tShift');
  const loop = () => { const S = getS(); shift.hidden = !S.manual; const on = S.started && !S.menu && !S.bigmap; tc.classList.toggle('on', on); document.body.classList.toggle('driving', on); requestAnimationFrame(loop); };
  loop();
  // 画面のスクロール・ズームを防ぐ
  document.addEventListener('touchmove', (e) => { if (!e.target.closest('#card, #bmbox, #busres')) e.preventDefault(); }, { passive: false });
  document.addEventListener('gesturestart', (e) => e.preventDefault());
}
