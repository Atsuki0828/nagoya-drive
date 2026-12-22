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

function powertrain(car, u, dt) {
  const p = car.perf, ratio = car.ratio(), dir = Math.sign(car.gear);
  const speed = Math.abs(u), idle = p.idle ?? 750;
  const coupled = speed * ratio * 30 / (Math.PI * car.sp.wr);
  const gas = car.brakeInput > 0.02 ? 0 : car.throttle;
  const launch = idle + gas * Math.min(1600, p.redline * 0.32);
  const rpm = ratio ? Math.max(coupled, launch) : idle + gas * (p.redline - idle);
  car.rpm = follow(car.rpm, Math.min(rpm, p.redline * 1.015), 13, dt);
  if (!ratio) return 0;
  const clutch = clamp(1 - car.shiftT / 0.22, 0, 1);
  const torque = coupled < p.redline ? car.engineTorque(car.rpm) * gas * car.dmg.engine : 0;
  // 電池残量・温度による制限は含めず、低速域の補助力をトルクと出力の両方で制限する。
  const assist=p.motorW ? Math.min(p.motorNm,p.motorW/Math.max(1,coupled*Math.PI/30))*gas*clamp(1-speed/24,0,1) : 0;
  const drag = 0.095 * p.torque * (1 - gas) * clamp((coupled - idle) / (p.redline - idle), 0, 1);
  let force = (dir * (torque+assist) - Math.sign(u) * drag) * ratio * 0.88 * clutch / car.sp.wr;
  if (p.trans === 'AT' && !car.brake && gas < 0.03) {
    force += dir * p.mass * 0.68 * clamp(1 - dir * u / 1.85, 0, 1);
  }
  return force;
}

// 前後・左右の荷重移動を各接地点に配分し、縦力を使った残りのグリップで横力を発生させる。
export function driveStep(car, dt, input, wet) {
  const p = car.perf, sp = car.sp, m = p.mass, L = sp.wb;
  const a = L * (1 - p.weightF), b = L - a;
  const sn = Math.sin(car.yaw), cs = Math.cos(car.yaw);
  const u = car.vx * sn + car.vz * cs, v = car.vx * cs - car.vz * sn;
  const speed = Math.abs(u);
  const raw = input.steer ?? (Number(!!input.left) - Number(!!input.right));
  // 指先の小さな動きで直進を保ち、切り切ったときは最大舵角を使う。
  const steer = raw * (0.58 + 0.42 * raw * raw);
  const lock = p.steer * Math.PI / 180;
  // 随速操舵。高速時はキーの短押しで車線を微調整できるようにする。
  const limit = lock / (1 + speed * speed * lock / (L * 13));
  const target = clamp(steer, -1, 1) * limit;
  const rate = (target * car.steer > 0 && Math.abs(target) >= Math.abs(car.steer) ? 2.6 : 4.6) * limit;
  car.steer += clamp(follow(car.steer, target, 12, dt) - car.steer, -rate * dt, rate * dt);
  gearbox(car, input, dt, Math.hypot(u, v));
  const drive = powertrain(car, u, dt);
  const slope = car.slope || 0;
  const gravity = -G * Math.sin(slope);
  const area = sp.W * car.height * (sp.cab || sp.L > 8 ? 0.94 : 0.84);
  const air = 0.6125 * area * p.cd * u * speed;
  const load = m * G * Math.cos(slope) + p.down * 0.6 * u * u;
  const frontLoad = clamp(p.weightF - (car.ax - gravity) * car.cgHeight / (G * L), 0.1, 0.9);
  const track = 2 * Math.abs(car.wheels[0].x);
  const transfer = clamp(car.ay * car.cgHeight / (G * track), -0.46, 0.46);
  const mu = p.grip * (wet ? 0.71 : 1) * (car.onRoad === false ? 0.81 : 1);
  const share = p.drive === 'FF' ? 1 : p.drive === 'FR' ? 0 : 0.45;
  const hand = !!input.space;
  const braking = p.brake * car.brakeInput;
  const resistance = (car.onRoad === false ? 0.036 : 0.013) * load;
  const curvature = Math.tan(car.steer) / L;
  let fx = m * gravity - air, fy = 0, yawMoment = 0;
  car.spin = car.tcsOn = car.absOn = false;
  for (const wheel of car.wheels) {
    const front = wheel.front, x = wheel.x, z = front ? a : -b;
    const delta = (front ? Math.atan2(curvature * L, 1 - x * curvature) : 0) + wheel.toe;
    const cos = Math.cos(delta), sin = Math.sin(delta);
    const forward = u - x * car.r, lateral = v + z * car.r;
    const along = forward * cos + lateral * sin, across = lateral * cos - forward * sin;
    const weight = (front ? frontLoad : 1 - frontLoad) * (0.5 - wheel.side * transfer);
    const normal = car.airborne ? 0 : load * weight;
    const grip = normal * mu * clamp(1.04 - 0.16 * weight, 0.9, 1.04);
    const slip = Math.atan2(across, Math.max(1.8, Math.abs(along)));
    const demand = drive * (front ? share : 1 - share) * 0.5;
    const locked = hand && !front;
    const spinning = Math.abs(demand) > grip && !locked && normal > 0;
    const tcs = spinning && p.tcs === 'ON';
    car.tcsOn ||= tcs;
    car.spin ||= (spinning && !tcs) || (locked && speed > 1);
    const traction = tcs ? grip * 0.91 : grip;
    let longitudinal = locked ? 0 : clamp(demand, -traction, traction);
    // 制動配分は荷重に追従し、ロック直前で各輪の制動を緩める。
    const brake = braking * weight;
    car.absOn ||= brake > grip * 0.97 && speed > 2 && !locked;
    const stop = locked ? grip * 0.83 : Math.min(brake, grip * 0.97) + resistance * weight;
    const needed = along * m * weight / dt + longitudinal + m * gravity * weight * cos;
    longitudinal = clamp(longitudinal - clamp(needed, -stop, stop), -grip, grip);
    const remaining = Math.sqrt(Math.max(0, grip * grip - longitudinal * longitudinal));
    const corner = remaining * (locked ? 0.23 : 1);
    const side = -corner * Math.tanh((front ? 10.5 : 12) * normal * slip / Math.max(1, corner));
    const f = longitudinal * cos - side * sin, l = longitudinal * sin + side * cos;
    fx += f; fy += l; yawMoment += z * l - x * f;
    wheel.angle = delta;
    wheel.load = normal;
    wheel.omega = locked ? 0 : (along + (spinning && !tcs ? Math.sign(demand) * 6 : 0)) / sp.wr;
  }
  const ax = fx / m, ay = fy / m;
  let nextR = car.r + yawMoment / car.Iz * dt;
  // 速度ベクトルを新しい車体座標へ回転。低速時は後輪の横滑りをゼロに近づける。
  const alpha = nextR * dt, co = Math.cos(alpha), si = Math.sin(alpha);
  let nextU = (u + ax * dt) * co + (v + ay * dt) * si;
  let nextV = (v + ay * dt) * co - (u + ax * dt) * si;
  if (!car.airborne) {
    const blend = clamp((Math.hypot(u, v) - 1.4) / 3.2, 0, 1);
    const k = blend * blend * (3 - 2 * blend);
    const rearHold = hand ? (1 - frontLoad) * load * mu * 0.83 : 0;
    const holding = resistance + (hand ? frontLoad * braking : braking) + rearHold;
    if ((hand || braking > 1) && Math.abs(m * gravity + drive) <= holding &&
        speed < 0.3 && (u * nextU < 0 || Math.abs(nextU) < 0.012)) nextU = 0;
    const kin = nextU * (curvature + (car.wheels[0].toe + car.wheels[1].toe) / (2 * L));
    nextR = kin + k * (nextR - kin);
    nextV = kin * b + k * (nextV - kin * b);
  }
  car.ax = follow(car.ax, ax, 16, dt);
  car.ay = follow(car.ay, ay, 16, dt);
  car.r = nextR;
  car.yaw += nextR * dt;
  const s = Math.sin(car.yaw), c = Math.cos(car.yaw);
  car.vx = nextU * s + nextV * c; car.vz = nextU * c - nextV * s;
  car.x += car.vx * dt; car.z += car.vz * dt;
  car.slipAngle = Math.atan2(nextV, Math.max(1, Math.abs(nextU)));
}
