// 車体座標は前進 u、左向き v、左旋回 r を正とする。距離 m、時間 s、角度 rad。
const G = 9.81;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(x, hi));
const follow = (x, y, rate, dt) => y + (x - y) * Math.exp(-rate * dt);
const pedal = x => clamp(Number(x) || 0, 0, 1);

function gearbox(car, input, dt, speed) {
  const p = car.perf;
  const gas = pedal(input.up), stop = pedal(input.down);
  const shift = (gear, time) => { car.gear = gear; car.shiftT = time; };
  car.shiftT = Math.max(0, car.shiftT - dt);
  let throttle = gas, brake = stop;
  // 前進から停車したときは、ブレーキを踏み直すまでDで停止を維持する。
  if (!stop || p.trans !== 'AT' || car.gear < 0) car.blockReverse = false;
  else if (speed > 0.32) car.blockReverse = true;
  if (p.trans === 'AT') {
    if (!car.gear) car.gear = 1;
    const reverse = car.gear < 0;
    if (reverse) { throttle = stop; brake = gas; }
    // 走行中の制動と、静止してからの逆方向への発進を分離する。
    car.revHold = !car.blockReverse && brake > 0.5 && !throttle && !input.space && speed < 0.08
      ? car.revHold + dt : 0;
    if (car.revHold > (reverse ? 0.32 : 0.48)) {
      shift(reverse ? 1 : -1, 0.14);
      car.revHold = 0;
    }
    if (p.cvt && car.gear>0) {
      const target=1450+4550*throttle**1.65;
      const rpm=speed*30/(Math.PI*car.sp.wr)*p.final*p.gearScale;
      car.cvtRatio=follow(car.cvtRatio??p.cvt[1],clamp(target/Math.max(1,rpm),...p.cvt),6,dt);
      car.gear=1;
    } else if (!car.shiftT && car.gear > 0) {
      const rpm = speed * 30 / (Math.PI * car.sp.wr);
      const target = p.redline * (0.46 + throttle * 0.47);
      if (car.gear < p.gears.length && rpm * car.ratio() > target) shift(car.gear + 1, 0.29);
      else if (car.gear > 1 && rpm * car.ratio(car.gear - 1) < target * 0.75) shift(car.gear - 1, 0.24);
    }
  } else if (input.shiftUp || input.shiftDown) {
    const gear = car.gear + Number(!!input.shiftUp) - Number(!!input.shiftDown);
    if (gear >= -1 && gear <= p.gears.length && (speed < 0.5 || gear === 0 ||
        (gear * car.u > 0 && speed * car.ratio(gear) * 30 / (Math.PI * car.sp.wr) <= p.redline))) {
      shift(gear, 0.22);
    }
  }
  if (input.shiftUp || input.shiftDown) input.shiftUp = input.shiftDown = false;
  // 踏み替え直後はブレーキを優先。アクセルの戻りは踏み込みより速くする。
  car.throttle = follow(car.throttle, brake ? 0 : throttle, throttle && !brake ? 8 : 19, dt);
  car.brakeInput = follow(car.brakeInput, brake, brake ? 24 : 32, dt);
  car.brake = !!(brake || input.space);
}

function powertrain(car, u, dt, driven) {
  const p = car.perf, ratio = car.ratio(), dir = Math.sign(car.gear);
  const speed = Math.abs(u), idle = p.idle ?? 750;
  // 回転計は駆動輪の回転に連動する。空転すると回転が跳ね上がる。
  const coupled = Math.max(0, driven * (dir || 1)) * ratio * 30 / Math.PI;
  const gas = car.brakeInput > 0.02 ? 0 : car.throttle;
  const launch = idle + gas * Math.min(1600, p.redline * 0.32);
  const rpm = ratio ? Math.max(coupled, launch) : idle + gas * (p.redline - idle);
  car.rpm = follow(car.rpm, Math.min(rpm, p.redline * 1.015), 13, dt);
  if (!ratio) return 0;
  const clutch = clamp(1 - car.shiftT / 0.22, 0, 1);
  const torque = coupled < p.redline ? car.engineTorque(car.rpm) * gas * car.dmg.engine : 0;
  // 電池残量・温度による制限は含めず、低速域の補助力をトルクと出力の両方で制限する。
  const assist = p.motorW ? Math.min(p.motorNm, p.motorW / Math.max(1, coupled * Math.PI / 30)) * gas * clamp(1 - speed / 24, 0, 1) : 0;
  const drag = 0.095 * p.torque * (1 - gas) * clamp((coupled - idle) / (p.redline - idle), 0, 1);
  let wheelTorque = (dir * (torque + assist) - Math.sign(u) * drag) * ratio * 0.9 * clutch;
  if (p.trans === 'AT' && !car.brake && gas < 0.03) {
    wheelTorque += dir * p.mass * 0.68 * clamp(1 - dir * u / 1.85, 0, 1) * car.sp.wr;
  }
  return wheelTorque;
}

// 足回りの諸元。ばねは固有振動数、スタビライザーは1Gあたりの傾き角から決める。
export function chassis(car) {
  const p = car.perf, base = car.sp.perf, c = car.chassis ??= {};
  const L = car.sp.wb, a = L * (1 - p.weightF), b = L - a, track = 2 * Math.abs(car.wheels[0].x);
  const h = car.cgHeight + (p.rideHeight || 0) / 1000;
  const unsprung = p.mass * 0.026, corner = [base.mass * base.weightF / 2, base.mass * (1 - base.weightF) / 2];
  const hz = base.hz ?? 1.35;
  const k = [corner[0] * (6.283 * hz) ** 2 * p.spring, corner[1] * (6.283 * hz * 1.1) ** 2 * p.spring];
  // 臨界減衰に対する割合。縮み側を弱く、伸び側を強くする。
  const d = [0, 1].map(i => 2 * Math.sqrt(k[i] * corner[i]) * 0.36 * p.damper);
  const fromSprings = (k[0] + k[1]) * track * track / 2;
  const wanted = base.mass * G * car.cgHeight * 0.78 / ((base.rollDeg ?? 5) * Math.PI / 180);
  const bar = Math.max(0, wanted - fromSprings) * Math.sqrt(p.spring);
  const front = base.barF ?? 0.6;
  return Object.assign(c, {
    a, b, h, track, unsprung, k, d, sprung: p.mass - 4 * unsprung,
    bar: [bar * front / (track * track), bar * (1 - front) / (track * track)],
    tire: base.mass * 145, tireD: base.mass * 0.9,
    Ip: p.mass * (car.sp.L ** 2 + car.height ** 2) / 13.5, Ir: p.mass * (car.sp.W ** 2 + car.height ** 2) / 11,
    spin: base.mass * 0.00068 * (car.sp.wr / 0.33) ** 2 * (car.sp.L > 8 ? 0.5 : 1),
  });
}

// 車体の上下・前後傾・左右傾と、4輪の上下動。
// 位置は路面に沿った基準面からの変位、速度は地面に対する値で持つ。
function suspension(car, c, dt, fx, fy, lift) {
  const n = 2, h = dt / n, m = car.perf.mass;
  const sl = Math.cos(car.slope || 0);
  for (let s = 0; s < n; s++) {
    let up = 0, pitch = 0, roll = 0;
    const gap = i => {
      const w = car.wheels[i], z = w.front ? c.a : -c.b;
      return w.travel - (car.heave - z * car.pitchV + w.x * car.rollV);
    };
    const twist = [gap(0) - gap(1), gap(2) - gap(3)];
    for (let i = 0; i < 4; i++) {
      const w = car.wheels[i], q = w.front ? 0 : 1, z = w.front ? c.a : -c.b;
      const share = (w.front ? c.b : c.a) / (c.a + c.b) / 2;
      const squeeze = gap(i);
      const rate = w.travelV - (car.heaveV - z * car.pitchRate + w.x * car.rollRate);
      let f = c.sprung * G * sl * share + lift * share + c.k[q] * squeeze + c.d[q] * (rate > 0 ? 0.72 : 1.28) * rate + c.bar[q] * w.side * twist[q];
      // 縮みきり・伸びきりのゴム
      if (squeeze > 0.075) f += c.k[q] * 9 * (squeeze - 0.075);
      if (squeeze < -0.095) f += c.k[q] * 9 * (squeeze + 0.095);
      // リンクを通じて直接伝わる荷重移動
      const link = (-w.side * fy * c.h * 0.22 / (2 * c.track)) + (w.front ? -1 : 1) * fx * c.h * 0.2 / (2 * (c.a + c.b));
      const load = Math.max(0, m * G * sl * share + lift * share + c.tire * (w.road - w.travel) - c.tireD * w.travelV + link);
      w.load = load;
      w.squeeze = squeeze;
      const free = load - f - link - c.unsprung * G * sl;
      w.travelV += free / (c.unsprung + h * (c.d[q] + c.tireD)) * h;
      up += f; pitch -= z * f; roll += w.x * f;
    }
    pitch -= fx * c.h * 0.8; roll += fy * c.h * 0.78;
    car.heaveV += (up - lift - c.sprung * G * sl) / c.sprung * h;
    car.pitchRate += pitch / c.Ip * h;
    car.rollRate += roll / c.Ir * h;
    car.heave += car.heaveV * h; car.pitchV += car.pitchRate * h; car.rollV += car.rollRate * h;
    for (const w of car.wheels) w.travel += w.travelV * h;
  }
  car.pitchV = clamp(car.pitchV, -0.3, 0.3); car.rollV = clamp(car.rollV, -0.35, 0.35);
}

// 滑りの大きさ（1で線形域の限界）に対する摩擦の使い方。頂点を過ぎると緩やかに落ちる。
const SHAPE = 1.38;
const curve = s => Math.sin(SHAPE * Math.atan(s / SHAPE));

export function driveStep(car, dt, input, wet) {
  const p = car.perf, sp = car.sp, m = p.mass, L = sp.wb;
  const sn = Math.sin(car.yaw), cs = Math.cos(car.yaw);
  const u0 = car.vx * sn + car.vz * cs, v0 = car.vx * cs - car.vz * sn;
  // 衝突や再配置で速度が変わったときは、車輪の回転も新しい速度に合わせる。
  const du = u0 - (car.lastU ?? 0);
  if (Math.abs(du) > 0.5) for (const w of car.wheels) w.omega += du / sp.wr;
  const speed0 = Math.abs(u0);
  const raw = input.steer ?? (Number(!!input.left) - Number(!!input.right));
  // 指先の小さな動きで直進を保ち、切り切ったときは最大舵角を使う。
  const steer = raw * (0.58 + 0.42 * raw * raw);
  const lock = p.steer * Math.PI / 180;
  // 随速操舵。横滑り防止が入っている間は、タイヤの限界を少し超える舵角までに抑える。
  const assist = p.esc !== 'OFF';
  const base = lock / (1 + speed0 * speed0 * lock / (L * (assist ? 12.5 * p.grip : 17)));
  // 車体が流れたときは前輪が進行方向へ自然に戻り、逆ハンドルも深く切れる。
  const slide = Math.abs(car.slipAngle || 0) > 0.05 && u0 > 3 ? car.slipAngle : 0;
  const limit = Math.min(lock, base + (steer * slide > 0 ? Math.abs(slide) * 0.8 : 0));
  const target = clamp(clamp(steer, -1, 1) * limit + slide * 0.4, -lock, lock);
  const rate = (target * car.steer > 0 && Math.abs(target) >= Math.abs(car.steer) ? 2.6 : 4.6) * limit;
  car.steer += clamp(follow(car.steer, target, 12, dt) - car.steer, -rate * dt, rate * dt);
  gearbox(car, input, dt, Math.hypot(u0, v0));
  const c = chassis(car);
  car.spin = car.tcsOn = car.absOn = car.escOn = false;
  car.skid = 0;
  const steps = Math.max(1, Math.ceil(dt * 240 - 0.01)), h = dt / steps;
  for (let i = 0; i < steps; i++) tireStep(car, c, h, input, wet);
  car.lastU = car.vx * Math.sin(car.yaw) + car.vz * Math.cos(car.yaw);
}

function tireStep(car, c, dt, input, wet) {
  const p = car.perf, sp = car.sp, m = p.mass, L = sp.wb, r = sp.wr, { a, b } = c;
  const sn = Math.sin(car.yaw), cs = Math.cos(car.yaw);
  const u = car.vx * sn + car.vz * cs, v = car.vx * cs - car.vz * sn, speed = Math.abs(u);
  const slope = car.slope || 0, gravity = -G * Math.sin(slope);
  const area = sp.W * car.height * (sp.cab || sp.L > 8 ? 0.94 : 0.84);
  const air = 0.6125 * area * p.cd * u * speed, lift = p.down * 0.6 * u * u;
  const off = car.onRoad === false;
  const mu = p.grip * 1.06 * (wet ? 0.71 : 1) * (off ? 0.81 : 1);
  const split = p.drive === 'FF' ? 1 : p.drive === 'FR' ? 0 : p.awdF ?? 0.45;
  const drives = w => w.front ? split > 0 : split < 1;
  const hand = !!input.space;
  const W = car.wheels;
  let driven = 0;
  for (const w of W) driven += w.omega * (w.front ? split : 1 - split) / 2;
  let torque = car.airborne ? 0 : powertrain(car, u, dt, driven);
  const curvature = Math.tan(car.steer) / L;

  // 横滑り防止：舵角と速度から決まる旋回の速さと比べ、1輪だけブレーキをかけて戻す。
  let correct = 0;
  if (p.esc !== 'OFF' && u > 6 && !hand) {
    const cap = 0.9 * mu * G / u;
    const wish = clamp(u * curvature / (1 + u * u / 900), -cap, cap);
    const error = car.r - wish, sliding = Math.abs(Math.atan2(v - b * car.r, u)) > 0.09;
    if (Math.abs(error) > 0.1 && error * wish >= 0 && sliding || Math.abs(error) > 0.1 && error * wish < 0 && Math.abs(car.r) > 0.1) {
      correct = clamp((Math.abs(error) - 0.1) * 5, 0, 1) * Math.sign(error);
      car.escOn = true;
      torque *= 1 - 0.8 * Math.abs(correct);
    }
  }
  // トラクションコントロール：空転した分だけエンジンの力を絞る。
  let excess = 0;
  for (const w of W) if (drives(w)) excess = Math.max(excess, Math.abs(w.kappa) - 0.1);
  const gas = car.throttle > 0.05 && !car.brake;
  if (p.tcs === 'ON' && gas && excess > 0) {
    car.tcsCut = Math.min(0.96, (car.tcsCut || 0) + excess * 60 * dt + 2.5 * dt);
  } else car.tcsCut = Math.max(0, (car.tcsCut || 0) - 2.2 * dt);
  if (p.tcs === 'ON' && gas) {
    if (car.tcsCut > 0.04) { car.tcsOn = true; torque *= 1 - car.tcsCut; }
    // 路面が受け止められる力を大きく超えないようにする。
    let hold = 0;
    for (const w of W) if (drives(w)) hold += w.load * mu * r;
    if (Math.abs(torque) > hold) { torque = Math.sign(torque) * hold; car.tcsOn = true; }
  }

  const total = W.reduce((n, w) => n + w.load, 0);
  const braking = p.brake * car.brakeInput;
  const roll = off ? 0.036 : 0.013;
  const engine = 0.13 * (p.torque / 200) * car.ratio() ** 2 * (car.shiftT ? 0 : 0.6);
  const before = W.map(w => w.omega);
  let fx = m * gravity - air, fy = 0, moment = 0, grounded = 0;
  for (let i = 0; i < 4; i++) {
    const w = W[i], z = w.front ? a : -b, x = w.x;
    const delta = (w.front ? Math.atan2(curvature * L, 1 - x * curvature) : 0) + w.toe;
    const cos = Math.cos(delta), sin = Math.sin(delta);
    const forward = u - x * car.r, lateral = v + z * car.r;
    const along = forward * cos + lateral * sin, across = lateral * cos - forward * sin;
    const N = car.airborne ? 0 : w.load;
    // 荷重が増えるほど摩擦係数はわずかに下がる。
    const nominal = m * G * (w.front ? b : a) / L / 2;
    const grip = N * mu * clamp(1.07 - 0.07 * N / nominal, 0.82, 1.06);
    const den = Math.max(3, Math.abs(along));
    const sy = -across / den * (w.front ? 19 : 22.5) * N;
    const kx = 27 * N / den;
    // 駆動力の左右配分。オープンデフは軽い輪に逃げ、LSD は回転差を抑える。
    const mine = drives(w) ? (w.front ? split : 1 - split) / 2 : 0;
    let T = torque * mine;
    const inertia = c.spin + (mine ? engine * mine : 0);
    if (mine) {
      const bias = p.lsd ? 90 + Math.abs(torque) * 0.3 * p.lsd : 25;
      T += clamp((before[i ^ 1] - w.omega) * inertia / (dt * 5), -bias, bias);
    }
    // ブレーキ。制動配分は荷重に追従し、滑り始めた輪は ABS が緩める。
    const locked = hand && !w.front;
    const deep = -w.kappa * Math.sign(along || 1);
    if (braking > 1 && speed > 2 && !locked) {
      if (deep > 0.115) { w.abs = Math.max(0.12, w.abs - 22 * dt); car.absOn = true; }
      else if (deep < 0.085) w.abs = Math.min(1, w.abs + 7 * dt);
      if (w.abs < 0.97) car.absOn = true;
    } else w.abs = 1;
    let stop = braking * (total ? N / total : 0) * w.abs * r + roll * N * r;
    if (locked) stop += grip * r * 1.6 + c.spin * Math.abs(w.omega) / dt;
    if (correct && w.front && Math.sign(x) === -Math.sign(correct)) stop += Math.abs(correct) * grip * r * 0.75;
    // 車輪の回転を陰的に解く。滑りが大きいほど接地の硬さは下がる。
    let omega = w.omega, fl = 0, K = 0, used = 0;
    for (let pass = 0; pass < 2; pass++) {
      const s = Math.hypot(kx * (omega * r - along), sy) / Math.max(1, grip);
      K = kx * (s > 1e-6 ? curve(s) / s : 1); used = s;
      const inv = inertia + dt * K * r * r;
      const open = (inertia * w.omega + dt * (T + K * r * along)) / inv;
      const max = dt * stop / inv;
      omega = Math.abs(open) <= max ? 0 : open - Math.sign(open) * max;
    }
    w.omega = omega;
    if (N <= 0) w.omega *= 1 - 0.2 * dt;
    fl = K * (omega * r - along);
    const fs = used > 1e-6 ? sy * curve(used) / used : sy;
    const size = Math.hypot(fl, fs), scale = size > grip && size > 0 ? grip / size : 1;
    const X = fl * scale, Y = fs * scale;
    w.kappa = (omega * r - along) / den;
    w.slip = Math.hypot(omega * r - along, across);
    if (N > 0) {
      grounded++;
      if (used > 2.6) {
        w.sliding = clamp((used - 2.6) / 3, 0, 1) * clamp(w.slip / 3, 0, 1);
        car.skid = Math.max(car.skid, w.sliding);
      } else w.sliding = 0;
      if (mine && gas && p.tcs !== 'ON' && Math.abs(w.kappa) > 0.2 && w.slip > 1) car.spin = true;
      if (locked && speed > 1) car.spin = true;
    } else w.sliding = 0;
    const f = X * cos - Y * sin, l = X * sin + Y * cos;
    fx += f; fy += l; moment += z * l - x * f;
    w.angle = delta;
  }

  const ax = fx / m, ay = fy / m;
  let nextR = car.r + moment / car.Iz * dt;
  // 速度ベクトルを新しい車体座標へ回転。低速時は後輪の横滑りをゼロに近づける。
  const alpha = nextR * dt, co = Math.cos(alpha), si = Math.sin(alpha);
  let nextU = (u + ax * dt) * co + (v + ay * dt) * si;
  let nextV = (v + ay * dt) * co - (u + ax * dt) * si;
  let tireX = ax - gravity + air / m, tireY = ay;
  if (!car.airborne && grounded > 1) {
    const blend = clamp((Math.hypot(u, v) - 1.2) / 3, 0, 1);
    const k = blend * blend * (3 - 2 * blend);
    const rear = W[2].load + W[3].load;
    const holding = roll * total + (hand ? braking * (1 - rear / Math.max(1, total)) + rear * mu * 0.85 : braking);
    // 停車中はタイヤの式を使わず静止摩擦で止め、震えを防ぐ。
    if ((hand || braking > 1) && Math.abs(m * gravity + torque / r) <= holding &&
        speed < 0.3 && (u * nextU <= 0 || Math.abs(nextU) < 0.05)) {
      nextU = 0; tireX = -gravity;
      for (const w of W) w.omega = 0;
    }
    const kin = nextU * (curvature + (W[0].toe + W[1].toe) / (2 * L));
    nextR = kin + k * (nextR - kin);
    nextV = kin * b + k * (nextV - kin * b);
    if (k < 1) tireY = tireY * k + nextU * kin * (1 - k);
  }
  car.ax = follow(car.ax, ax, 16, dt);
  car.ay = follow(car.ay, ay, 16, dt);
  // 乗り心地の判定用。段差や ABS の細かな揺れを除いた加速度。
  car.rideAx = follow(car.rideAx || 0, ax, 7, dt);
  car.r = nextR;
  car.yaw += nextR * dt;
  const s = Math.sin(car.yaw), q = Math.cos(car.yaw);
  car.vx = nextU * s + nextV * q; car.vz = nextU * q - nextV * s;
  car.x += car.vx * dt; car.z += car.vz * dt;
  car.slipAngle = Math.atan2(nextV, Math.max(1, Math.abs(nextU)));
  if (car.airborne) for (const w of W) w.load = 0;
  else suspension(car, c, dt, m * tireX, m * tireY, lift);
}
