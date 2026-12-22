// 車種の寸法と性能（デフォルト値）。寸法は m。車体の形は bodies.js にある。
// L 全長, W 全幅, wb 軸距, fo 前の張り出し, wr タイヤ半径, tw タイヤ幅, clear 最低地上高, rim ホイールの形
export const SPECS = {
  sedan: {
    label: 'セダン（FR 2.5L）', rim: 'ten', L: 4.75, W: 1.8, wb: 2.85, fo: 0.95, wr: 0.33, tw: 0.225, clear: 0.16,
    perf: { cyl: 4, mass: 1550, torque: 260, peakRpm: 4400, redline: 6600, idle: 750, gears: [3.54, 2.06, 1.4, 1.0, 0.71, 0.58], final: 3.9, drive: 'FR', brake: 17500, grip: 1.0, steer: 33, down: 0, turbo: 0, weightF: 0.53, cd: 0.29, hz: 1.3, rollDeg: 4.6 },
  },
  kei: {
    label: '軽ハイトワゴン（FF 660ターボ）', rim: 'aero', L: 3.395, W: 1.475, wb: 2.52, fo: 0.48, wr: 0.28, tw: 0.155, clear: 0.15,
    perf: { cyl: 3, mass: 930, torque: 104, peakRpm: 2600, redline: 6800, idle: 800, gears: [3.0, 1.95, 1.4, 1.05, 0.82, 0.66], final: 5.2, drive: 'FF', brake: 10200, grip: 0.92, steer: 36, down: 0, turbo: 1, weightF: 0.62, cd: 0.36, hz: 1.5, rollDeg: 6.6 },
  },
  van: {
    label: 'ミニバン（FF 2.0）', rim: 'mesh', L: 4.7, W: 1.73, wb: 2.85, fo: 0.9, wr: 0.33, tw: 0.205, clear: 0.16,
    perf: { cyl: 4, mass: 1650, torque: 200, peakRpm: 4400, redline: 6200, idle: 700, gears: [3.3, 1.9, 1.3, 1.0, 0.77, 0.63], final: 4.4, drive: 'FF', brake: 17800, grip: 0.95, steer: 34, down: 0, turbo: 0, weightF: 0.58, cd: 0.33, hz: 1.35, rollDeg: 6 },
  },
  crosstrek: {
    label:'クロストレック Limited 2.0 AWD', rim: 'rough', track: [1.56, 1.57], L:4.480,W:1.800,wb:2.670,fo:.945,wr:.35235,tw:.225,clear:.20,
    perf:{cyl: 4, mass:1610,torque:188,peakRpm:4000,redline:6500,idle:750,
      gears:[3.552,2.201,1.473,1.228,1.024,.852,.681],final:3.7,reverse:3.688,
      cvt:[.512,3.600],motorNm:65,motorW:10000,drive:'AWD',brake: 17800,grip:.97,steer:30.7,down:0,turbo:0,weightF:.59,cd:.34, hz: 1.4, rollDeg: 5.2, awdF: 0.6 },
  },
  suv: {
    label: 'SUV（AWD 2.5）', rim: 'rough', L: 4.6, W: 1.86, wb: 2.69, fo: 0.95, wr: 0.36, tw: 0.235, clear: 0.21,
    perf: { cyl: 4, mass: 1700, torque: 245, peakRpm: 4000, redline: 6200, idle: 700, gears: [3.6, 2.1, 1.4, 1.0, 0.74, 0.6], final: 4.1, drive: 'AWD', brake: 18500, grip: 1.0, steer: 32, down: 0, turbo: 0, weightF: 0.56, cd: 0.34, hz: 1.4, rollDeg: 5.4, awdF: 0.6 },
  },
  sports: {
    label: 'スポーツクーペ（FR 3.0ターボ）', rim: 'mesh', L: 4.4, W: 1.86, wb: 2.6, fo: 0.95, wr: 0.34, tw: 0.255, clear: 0.12,
    perf: { cyl: 6, mass: 1500, torque: 500, peakRpm: 3200, redline: 7000, idle: 850, gears: [3.4, 2.2, 1.6, 1.25, 1.0, 0.83], final: 3.15, drive: 'FR', brake: 20000, grip: 1.2, steer: 31, down: 0.6, turbo: 1, weightF: 0.5, cd: 0.31, hz: 1.85, rollDeg: 2.8, lsd: 1 },
  },
  taxi: {
    label: 'タクシー（FF 1.5 ハイブリッド）', rim: 'steel', L: 4.4, W: 1.7, wb: 2.75, fo: 0.82, wr: 0.31, tw: 0.185, clear: 0.15,
    deco: 'lantern',
    perf: { cyl: 4, mass: 1400, torque: 170, peakRpm: 1600, redline: 5600, idle: 0, gears: [3.0, 1.9, 1.35, 1.0, 0.78, 0.62], final: 4.0, drive: 'FF', brake: 15000, grip: 0.92, steer: 36, down: 0, turbo: 0, weightF: 0.6, cd: 0.32, hz: 1.35, rollDeg: 6 },
  },
  truck: {
    label: '2tトラック（FR ディーゼル）', rim: 'steel', L: 4.7, W: 1.7, wb: 2.5, fo: 1.05, wr: 0.34, tw: 0.195, clear: 0.24, cab: 1.75,
    perf: { cyl: 4, mass: 2900, torque: 420, peakRpm: 1600, redline: 3800, idle: 650, gears: [5.6, 3.2, 1.9, 1.3, 1.0, 0.75], final: 4.6, drive: 'FR', brake: 26000, grip: 0.85, steer: 38, down: 0, turbo: 1, weightF: 0.45, cd: 0.62, hz: 1.9, rollDeg: 4.5, cg: 0.76 },
  },
  bus: {
    label: '路線バス', rim: 'steel', L: 10.5, W: 2.49, wb: 5.3, fo: 2.4, wr: 0.48, tw: 0.28, clear: 0.3, ai: true,
    deco: 'busstripe',
    perf: { cyl: 6, mass: 11000, torque: 900, peakRpm: 1400, redline: 2600, idle: 600, gears: [4.0, 2.7, 1.8, 1.25, 1.0], final: 5.0, drive: 'FR', brake: 80000, grip: 0.8, steer: 40, down: 0, turbo: 1, weightF: 0.35, cd: 0.7, hz: 1.25, rollDeg: 5 },
  },
};
SPECS.police = { ...SPECS.sedan, label: 'パトカー', deco: 'lightbar', perf: { ...SPECS.sedan.perf, torque: 300 } };
// 車種選択のタブ。real は実在車、custom は架空の「カスタム車」。
// 実在車を足すときは、SPECS に寸法と性能、bodies.js に車体を書き、ここの real に名前を加える。
export const GARAGE = [
  { id: 'sedan', label: 'セダン', real: [], custom: ['sedan'] },
  { id: 'suv', label: 'SUV', real: ['crosstrek'], custom: ['suv'] },
  { id: 'kei', label: '軽', real: [], custom: ['kei'] },
  { id: 'van', label: 'ミニバン', real: [], custom: ['van'] },
  { id: 'sports', label: 'スポーツ', real: [], custom: ['sports'] },
  { id: 'work', label: '業務用', real: [], custom: ['taxi', 'truck'] },
];
export const PLAYER_TYPES = GARAGE.flatMap(g => [...g.real, ...g.custom]);

// チューニング項目
export const TUNE = [
  { k: 'torque', head: 'エンジン', label: '最大トルク', unit: 'N·m', min: 60, max: 1200, step: 5 },
  { k: 'peakRpm', label: '最大トルク回転数', unit: 'rpm', min: 1200, max: 7000, step: 100 },
  { k: 'redline', label: 'レブリミット', unit: 'rpm', min: 2500, max: 10000, step: 100 },
  { k: 'turbo', label: 'ターボ（ブースト）', unit: '', min: 0, max: 2, step: 0.05 },
  { k: 'final', head: '変速・駆動', label: '最終減速比', unit: '', min: 2.2, max: 6.5, step: 0.05 },
  { k: 'gearScale', label: 'ギア比（全体）', unit: '×', min: 0.6, max: 1.6, step: 0.02 },
  { k: 'drive', label: '駆動方式', options: ['FF', 'FR', 'AWD'] },
  { k: 'trans', label: '変速', options: ['AT', 'MT'] },
  { k: 'mass', head: '車体・ブレーキ', label: '車両重量', unit: 'kg', min: 600, max: 4000, step: 10 },
  { k: 'weightF', label: '前輪荷重配分', unit: '', min: 0.35, max: 0.7, step: 0.01 },
  { k: 'brake', label: 'ブレーキ力', unit: 'N', min: 4000, max: 40000, step: 500 },
  { k: 'grip', label: 'タイヤグリップ', unit: 'μ', min: 0.5, max: 1.8, step: 0.01 },
  { k: 'steer', label: 'ハンドル切れ角', unit: '°', min: 15, max: 50, step: 1 },
  { k: 'down', label: 'ダウンフォース', unit: '', min: 0, max: 3, step: 0.05 },
  { k: 'spring', head: '足回り', label: 'ばねの硬さ', unit: '×', min: 0.5, max: 3, step: 0.05 },
  { k: 'damper', label: 'ダンパーの強さ', unit: '×', min: 0.3, max: 3, step: 0.05 },
  { k: 'rideHeight', label: '車高', unit: 'mm', min: -60, max: 80, step: 5 },
  { k: 'tcs', head: '走行の補助', label: 'トラクションコントロール', options: ['ON', 'OFF'] },
  { k: 'esc', label: '横滑り防止', options: ['ON', 'OFF'] },
];
export function defaultPerf(type) {
  const p = SPECS[type].perf;
  return { ...p, gears: [...p.gears], gearScale: 1, trans: 'AT', tcs: 'ON', esc: 'ON', spring: 1, damper: 1, rideHeight: 0 };
}
