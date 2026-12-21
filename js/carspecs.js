// 車種の形状パラメータと性能（デフォルト値）
// 形状: z=前方, y=上, x=左。top/belt は [z, y] の制御点（後端→前端）
export const SPECS = {
  sedan: {
    label: 'セダン（FR 2.5L）', L: 4.75, W: 1.8, wb: 2.85, fo: 0.95, wr: 0.33, tw: 0.225, clear: 0.16,
    top: [[-2.375, 0.74], [-2.32, 0.9], [-2.15, 0.99], [-1.6, 1.02], [-1.05, 1.36], [-0.55, 1.445], [0.25, 1.45], [0.62, 1.4], [1.3, 1.0], [1.95, 0.9], [2.28, 0.8], [2.375, 0.64]],
    belt: [[-2.375, 0.76], [-1.7, 0.95], [-0.5, 0.97], [1.3, 0.93], [2.0, 0.83], [2.375, 0.7]],
    bottom: [[-2.375, 0.3], [-2.1, 0.2], [2.0, 0.19], [2.375, 0.28]],
    tumble: 0.07, roofW: 0.8, crown: 0.05, endRound: 0.5,
    zones: { rw: [-1.6, -1.05], ws: [0.62, 1.3], bp: [-0.12], cp: 0.28, ap: 1 },
    lamps: { head: [0.42, 0.5, 0.68, 0.8], tail: [0.32, 0.5, 0.82, 0.95], ambF: [0.25, 0.84, 0.6, 0.67], ambR: [0.25, 0.86, 0.74, 0.81], grille: [0.2, 0.42, 0.44, 0.7], plateF: [0.38, 0.5], plateR: [0.62, 0.78], bumperF: 0.62, bumperR: 0.74 },
    perf: { mass: 1550, torque: 260, peakRpm: 4400, redline: 6600, idle: 750, gears: [3.54, 2.06, 1.4, 1.0, 0.71, 0.58], final: 3.9, drive: 'FR', brake: 13000, grip: 1.0, steer: 33, down: 0, turbo: 0, weightF: 0.53, cd: 0.29 },
  },
  kei: {
    label: '軽ハイトワゴン（FF 660ターボ）', L: 3.395, W: 1.475, wb: 2.52, fo: 0.48, wr: 0.28, tw: 0.155, clear: 0.15,
    top: [[-1.6975, 0.95], [-1.68, 1.55], [-1.6, 1.74], [-1.2, 1.78], [0.5, 1.79], [0.85, 1.72], [1.35, 1.12], [1.62, 0.98], [1.6975, 0.8]],
    belt: [[-1.6975, 0.95], [-1.0, 0.98], [0.9, 0.96], [1.4, 0.92], [1.6975, 0.78]],
    bottom: [[-1.6975, 0.3], [-1.5, 0.18], [1.5, 0.18], [1.6975, 0.3]],
    tumble: 0.03, roofW: 0.92, crown: 0.03, endRound: 0.18,
    zones: { rw: [-1.7, -1.45], ws: [0.85, 1.38], bp: [-0.15], cp: 0.0, ap: 1, back: true },
    lamps: { head: [0.38, 0.45, 0.82, 0.96], tail: [0.18, 0.72, 0.9, 1.35], ambF: [0.2, 0.84, 0.74, 0.81], ambR: [0.18, 0.86, 0.75, 0.88], grille: [0.15, 0.4, 0.55, 0.8], plateF: [0.42, 0.55], plateR: [0.6, 0.76], bumperF: 0.62, bumperR: 0.6 },
    perf: { mass: 930, torque: 104, peakRpm: 2600, redline: 6800, idle: 800, gears: [3.0, 1.95, 1.4, 1.05, 0.82, 0.66], final: 5.2, drive: 'FF', brake: 8200, grip: 0.92, steer: 36, down: 0, turbo: 1, weightF: 0.62, cd: 0.36 },
  },
  van: {
    label: 'ミニバン（FF 2.0）', L: 4.7, W: 1.73, wb: 2.85, fo: 0.9, wr: 0.33, tw: 0.205, clear: 0.16,
    top: [[-2.35, 0.95], [-2.33, 1.6], [-2.22, 1.83], [-1.6, 1.86], [0.6, 1.87], [1.0, 1.8], [1.65, 1.15], [2.12, 0.98], [2.35, 0.78]],
    belt: [[-2.35, 0.98], [-1.5, 1.0], [0.9, 1.0], [1.6, 0.95], [2.35, 0.75]],
    bottom: [[-2.35, 0.32], [-2.1, 0.19], [2.0, 0.19], [2.35, 0.3]],
    tumble: 0.05, roofW: 0.88, crown: 0.04, endRound: 0.3,
    zones: { rw: [-2.36, -2.1], ws: [1.0, 1.66], bp: [0.1, -1.0], cp: 0.0, ap: 1, back: true },
    lamps: { head: [0.4, 0.45, 0.82, 0.95], tail: [0.2, 0.74, 0.95, 1.5], ambF: [0.22, 0.84, 0.74, 0.8], ambR: [0.2, 0.86, 0.8, 0.94], grille: [0.18, 0.45, 0.5, 0.8], plateF: [0.4, 0.52], plateR: [0.66, 0.82], bumperF: 0.6, bumperR: 0.66 },
    perf: { mass: 1650, torque: 200, peakRpm: 4400, redline: 6200, idle: 700, gears: [3.3, 1.9, 1.3, 1.0, 0.77, 0.63], final: 4.4, drive: 'FF', brake: 13000, grip: 0.95, steer: 34, down: 0, turbo: 0, weightF: 0.58, cd: 0.33 },
  },
  suv: {
    label: 'SUV（AWD 2.5）', L: 4.6, W: 1.86, wb: 2.69, fo: 0.95, wr: 0.36, tw: 0.235, clear: 0.21,
    top: [[-2.3, 0.98], [-2.28, 1.42], [-2.1, 1.62], [-1.5, 1.68], [0.35, 1.69], [0.72, 1.6], [1.4, 1.12], [1.95, 1.02], [2.25, 0.92], [2.3, 0.74]],
    belt: [[-2.3, 1.02], [-1.6, 1.07], [0.6, 1.05], [1.4, 1.02], [2.3, 0.82]],
    bottom: [[-2.3, 0.42], [-2.0, 0.23], [1.9, 0.23], [2.3, 0.4]],
    tumble: 0.06, roofW: 0.84, crown: 0.04, endRound: 0.35,
    zones: { rw: [-2.31, -2.05], ws: [0.72, 1.42], bp: [-0.15], cp: 0.35, ap: 1, back: true },
    lamps: { head: [0.42, 0.5, 0.86, 0.98], tail: [0.22, 0.6, 1.06, 1.28], ambF: [0.22, 0.86, 0.78, 0.85], ambR: [0.2, 0.86, 0.9, 1.0], grille: [0.2, 0.48, 0.58, 0.9], plateF: [0.46, 0.58], plateR: [0.74, 0.9], bumperF: 0.74, bumperR: 0.8 },
    perf: { mass: 1700, torque: 245, peakRpm: 4000, redline: 6200, idle: 700, gears: [3.6, 2.1, 1.4, 1.0, 0.74, 0.6], final: 4.1, drive: 'AWD', brake: 14000, grip: 1.0, steer: 32, down: 0, turbo: 0, weightF: 0.56, cd: 0.34 },
  },
  sports: {
    label: 'スポーツクーペ（FR 3.0ターボ）', L: 4.4, W: 1.86, wb: 2.6, fo: 0.95, wr: 0.34, tw: 0.255, clear: 0.12,
    top: [[-2.2, 0.66], [-2.15, 0.88], [-1.9, 0.98], [-1.5, 1.0], [-0.7, 1.24], [-0.15, 1.3], [0.35, 1.28], [1.12, 0.92], [1.8, 0.8], [2.12, 0.7], [2.2, 0.52]],
    belt: [[-2.2, 0.7], [-1.4, 0.93], [-0.4, 0.92], [1.1, 0.86], [1.8, 0.74], [2.2, 0.58]],
    bottom: [[-2.2, 0.26], [-1.9, 0.14], [1.9, 0.13], [2.2, 0.2]],
    tumble: 0.1, roofW: 0.72, crown: 0.05, endRound: 0.45,
    zones: { rw: [-1.5, -0.7], ws: [0.35, 1.12], bp: [], cp: 0.38, ap: 1 },
    lamps: { head: [0.42, 0.52, 0.6, 0.72], tail: [0.28, 0.45, 0.74, 0.86], ambF: [0.25, 0.86, 0.52, 0.59], ambR: [0.25, 0.86, 0.66, 0.73], grille: [0.18, 0.5, 0.3, 0.55], plateF: [0.3, 0.42], plateR: [0.52, 0.66], bumperF: 0.55, bumperR: 0.66 },
    perf: { mass: 1500, torque: 500, peakRpm: 3200, redline: 7000, idle: 850, gears: [3.4, 2.2, 1.6, 1.25, 1.0, 0.83], final: 3.15, drive: 'FR', brake: 17000, grip: 1.12, steer: 31, down: 0.6, turbo: 1, weightF: 0.5, cd: 0.31 },
  },
  taxi: {
    label: 'タクシー（FF 1.5 ハイブリッド）', L: 4.4, W: 1.7, wb: 2.75, fo: 0.82, wr: 0.31, tw: 0.185, clear: 0.15,
    top: [[-2.2, 0.85], [-2.17, 1.25], [-2.0, 1.58], [-1.5, 1.72], [0.4, 1.75], [0.75, 1.68], [1.45, 1.06], [1.98, 0.94], [2.2, 0.72]],
    belt: [[-2.2, 0.88], [-1.6, 0.98], [0.6, 0.97], [1.45, 0.92], [2.2, 0.72]],
    bottom: [[-2.2, 0.3], [-1.95, 0.18], [1.9, 0.17], [2.2, 0.28]],
    tumble: 0.05, roofW: 0.86, crown: 0.05, endRound: 0.3,
    zones: { rw: [-2.2, -1.9], ws: [0.75, 1.46], bp: [-0.25], cp: 0.25, ap: 1, back: true },
    lamps: { head: [0.38, 0.5, 0.74, 0.86], tail: [0.2, 0.68, 0.9, 1.3], ambF: [0.22, 0.86, 0.66, 0.72], ambR: [0.2, 0.86, 0.78, 0.88], grille: [0.18, 0.4, 0.45, 0.72], plateF: [0.36, 0.48], plateR: [0.62, 0.78], bumperF: 0.6, bumperR: 0.65 },
    deco: 'lantern',
    perf: { mass: 1400, torque: 170, peakRpm: 1600, redline: 5600, idle: 0, gears: [3.0, 1.9, 1.35, 1.0, 0.78, 0.62], final: 4.0, drive: 'FF', brake: 11000, grip: 0.92, steer: 36, down: 0, turbo: 0, weightF: 0.6, cd: 0.32 },
  },
  truck: {
    label: '2tトラック（FR ディーゼル）', L: 4.7, W: 1.7, wb: 2.5, fo: 1.05, wr: 0.34, tw: 0.195, clear: 0.24, cab: 1.75,
    top: [[0.6, 2.1], [0.75, 2.14], [1.6, 2.15], [1.95, 2.05], [2.25, 1.4], [2.35, 0.9]],
    belt: [[0.6, 1.2], [1.6, 1.2], [2.25, 1.15], [2.35, 0.75]],
    bottom: [[0.6, 0.55], [2.0, 0.55], [2.35, 0.36]],
    tumble: 0.04, roofW: 0.9, crown: 0.03, endRound: 0.12,
    zones: { rw: [0.5, 0.55], ws: [1.92, 2.3], bp: [], cp: 0, ap: 1 },
    lamps: { head: [0.2, 0.55, 0.6, 0.78], tail: [0, 1, 9, 9], ambF: [0.2, 0.88, 0.8, 0.9], ambR: [0, 1, 9, 9], grille: [0.15, 0.4, 0.82, 1.05], plateF: [0.4, 0.52], plateR: [9, 9], bumperF: 0.62, bumperR: 0.7 },
    perf: { mass: 2900, torque: 420, peakRpm: 1600, redline: 3800, idle: 650, gears: [5.6, 3.2, 1.9, 1.3, 1.0, 0.75], final: 4.6, drive: 'FR', brake: 19000, grip: 0.85, steer: 38, down: 0, turbo: 1, weightF: 0.45, cd: 0.62 },
  },
  bus: {
    label: '路線バス', L: 10.5, W: 2.49, wb: 5.3, fo: 2.4, wr: 0.48, tw: 0.28, clear: 0.3, ai: true,
    top: [[-5.25, 2.9], [-5.15, 3.05], [5.0, 3.08], [5.2, 2.95], [5.25, 2.7]],
    belt: [[-5.25, 1.35], [4.9, 1.05], [5.25, 0.98]],
    bottom: [[-5.25, 0.4], [5.25, 0.35]],
    tumble: 0.02, roofW: 0.95, crown: 0.06, endRound: 0.15,
    zones: { rw: [-5.26, -5.1], ws: [4.95, 5.26], bp: [-2.0, 0.6], cp: 0, ap: 0, side: [-4.9, 4.9], back: true },
    lamps: { head: [0.16, 0.55, 0.55, 0.75], tail: [0.12, 0.75, 0.8, 1.25], ambF: [0.12, 0.88, 0.8, 0.9], ambR: [0.12, 0.88, 1.3, 1.45], grille: [0.12, 0.4, 0.4, 0.5], plateF: [0.35, 0.45], plateR: [0.55, 0.68], bumperF: 0.5, bumperR: 0.55 },
    deco: 'busstripe',
    perf: { mass: 11000, torque: 900, peakRpm: 1400, redline: 2600, idle: 600, gears: [6.0, 3.4, 2.0, 1.3, 1.0], final: 5.0, drive: 'FR', brake: 70000, grip: 0.8, steer: 40, down: 0, turbo: 1, weightF: 0.35, cd: 0.7 },
  },
};
SPECS.police = { ...SPECS.sedan, label: 'パトカー', deco: 'lightbar', perf: { ...SPECS.sedan.perf, torque: 300 } };
export const PLAYER_TYPES = ['sedan', 'kei', 'van', 'suv', 'sports', 'taxi', 'truck'];

// チューニング項目
export const TUNE = [
  { k: 'torque', label: '最大トルク', unit: 'N·m', min: 60, max: 1200, step: 5 },
  { k: 'peakRpm', label: '最大トルク回転数', unit: 'rpm', min: 1200, max: 7000, step: 100 },
  { k: 'redline', label: 'レブリミット', unit: 'rpm', min: 2500, max: 10000, step: 100 },
  { k: 'turbo', label: 'ターボ（ブースト）', unit: '', min: 0, max: 2, step: 0.05 },
  { k: 'final', label: '最終減速比', unit: '', min: 2.2, max: 6.5, step: 0.05 },
  { k: 'gearScale', label: 'ギア比（全体）', unit: '×', min: 0.6, max: 1.6, step: 0.02 },
  { k: 'mass', label: '車両重量', unit: 'kg', min: 600, max: 4000, step: 10 },
  { k: 'weightF', label: '前輪荷重配分', unit: '', min: 0.35, max: 0.7, step: 0.01 },
  { k: 'brake', label: 'ブレーキ力', unit: 'N', min: 4000, max: 40000, step: 500 },
  { k: 'grip', label: 'タイヤグリップ', unit: 'μ', min: 0.5, max: 1.8, step: 0.01 },
  { k: 'steer', label: 'ハンドル切れ角', unit: '°', min: 15, max: 50, step: 1 },
  { k: 'down', label: 'ダウンフォース', unit: '', min: 0, max: 3, step: 0.05 },
  { k: 'drive', label: '駆動方式', options: ['FF', 'FR', 'AWD'] },
  { k: 'trans', label: '変速', options: ['AT', 'MT'] },
  { k: 'tcs', label: 'トラクションコントロール', options: ['ON', 'OFF'] },
];
export function defaultPerf(type) {
  const p = SPECS[type].perf;
  return { ...p, gears: [...p.gears], gearScale: 1, trans: 'AT', tcs: 'ON' };
}
