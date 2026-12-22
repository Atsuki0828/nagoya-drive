import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { PlayerCar, carMaterials } from '../js/vehicle.js';
import { SPECS } from '../js/carspecs.js';

function vehicle(type = 'sedan', speed = 0) {
  const car = new PlayerCar(new Scene(), carMaterials(), { sparks() {} });
  car.build(type);
  car.place(0, 0, 0);
  car.vz = speed;
  return car;
}
function run(car, seconds, input, wet = false, fps = 120) {
  for (let i = 0; i < Math.round(seconds * fps); i++) car.step(1 / fps, input, wet);
}

test('全車種で発進・変速・制動でき、雨天は停止距離が長くなる', () => {
  for (const type of Object.keys(SPECS)) {
    function distance(wet) {
      const car = vehicle(type);
      for (let i = 0; i < 3600 && car.u < 60 / 3.6; i++) car.step(1 / 120, { up: true }, wet);
      assert.ok(car.u >= 60 / 3.6 && car.gear >= 1, type);
      const start = car.z;
      for (let i = 0; i < 1200 && car.u > 0; i++) car.step(1 / 120, { down: true }, wet);
      assert.equal(car.u, 0, type);
      assert.equal(car.gear, 1);
      assert.ok(Math.abs(car.x) < 1e-5);
      return car.z - start;
    }
    const dry = distance(false);
    assert.ok(dry > 10 && dry < 30, type);
    assert.ok(distance(true) > dry, type);
  }
});

test('ATは停止後の長押しで後退し、後退中の左操舵では負のヨーが出る', () => {
  const c = vehicle();
  run(c, 0.3, { down: true });
  assert.equal(c.gear, 1);
  run(c, 0.7, { down: true, left: true });
  assert.equal(c.gear, -1);
  assert.ok(c.u < 0 && c.r < 0);
  assert.ok(c.wheels[0].angle > c.wheels[1].angle);
  run(c, 2, { up: true });
  assert.ok(c.gear > 0 && c.u > 0);
});

test('左旋回で右側に荷重が移り、左右の軌道は対称', () => {
  const a = vehicle('sedan', 16), b = vehicle('sedan', 16);
  run(a, 2, { steer: 0.5 }); run(b, 2, { steer: -0.5 });
  assert.ok(a.x > 0 && a.wheels[1].load > a.wheels[0].load);
  assert.ok(Math.abs(a.x + b.x) < 1e-6 && Math.abs(a.z - b.z) < 1e-6);
  const c = vehicle('sedan', 16);
  run(c, 2, { steer: 0.5 }, false, 240);
  assert.ok(Math.hypot(a.x - c.x, a.z - c.z) < 0.2);
});

test('MTでニュートラルの空ぶかしと走行中の後退ギア禁止', () => {
  const c = vehicle();
  c.perf.trans = 'MT';
  run(c, 1, { up: true, shiftDown: true });
  assert.ok(c.rpm > 5000 && c.speed === 0 && c.gear === 0);
  c.vz = 12;
  run(c, 0.1, { shiftDown: true });
  assert.equal(c.gear, 0);
});

test('坂道、サイドブレーキ、空中、接触後の再配置', () => {
  const c = vehicle();
  c.slope = 0.12;
  run(c, 1, {});
  assert.ok(c.u < 0);
  run(c, 1, { space: true });
  assert.equal(c.speed, 0);
  c.place(0, 0, 0); c.airborne = true;
  run(c, 1, { up: true });
  assert.equal(c.speed, 0);
  c.vz = 12;
  c.hitStatic(0, 2.4, 0, -1, 0.02);
  assert.ok(c.vz < 0 && c.speed < 2 && c.pending);
  c.place(0, 0, 0);
  assert.ok(!c.pending && !c.events.length && c.speed === 0);
});

test('TCSが強い駆動力を絞り、ABSが雨天のロックを抑える', () => {
  const c = vehicle('sports');
  run(c, 0.6, { up: true }, true);
  assert.ok(c.tcsOn && !c.spin);
  c.perf.tcs = 'OFF';
  run(c, 0.2, { up: true }, true);
  assert.ok(!c.tcsOn && c.spin);
  c.vz = 22;
  run(c, 0.2, { down: true }, true);
  assert.ok(c.absOn && !c.tcsOn);
});

test('全モデルでタイヤ接地、寸法、発光部品と有限な座標・法線を確認', async () => {
  const { buildCar } = await import('../js/carmodel.js');
  for (const type of Object.keys(SPECS)) for (const hi of [false, true]) {
    const { geos, wheels, sp, detach } = buildCar(type, hi);
    assert.ok(geos.head && geos.tail && geos.ambL && geos.ambR && geos.glass && geos.plate);
    assert.equal(wheels.length, 4);
    assert.ok(wheels.every(w => w.y === w.r && Math.abs(w.z) < sp.L / 2));
    assert.ok(hi ? detach.mirrorL && detach.mirrorR : !Object.keys(detach).length);
    for (const g of Object.values({ ...geos, ...detach }).filter(Boolean)) {
      g.computeBoundingBox();
      assert.ok(g.boundingBox.min.z >= -sp.L / 2 - 0.1 && g.boundingBox.max.z <= sp.L / 2 + (type === 'bus' ? 0.3 : 0.1), type);
      for (const attr of Object.values(g.attributes)) assert.ok(attr.array.every(Number.isFinite));
    }
  }
});

test('信号待ちでブレーキを保持しても後退せず、踏み直すと後退灯が点く', () => {
  const c = vehicle('sedan', 12);
  run(c, 5, { down: true });
  assert.equal(c.gear, 1);
  assert.equal(c.speed, 0);
  c.lights(1, 0);
  assert.equal(c.reverseMat.emissiveIntensity, 0);
  run(c, 0.1, {});
  run(c, 1, { down: 0.75 });
  assert.ok(c.gear < 0 && c.u < 0);
  c.lights(0, 0);
  assert.ok(c.reverseMat.emissiveIntensity > 0);
  c.lightsBroken.tail = true;
  c.lights(0, 0);
  assert.equal(c.reverseMat.emissiveIntensity, 0);
});

test('ペダルの踏み加減で加速と制動が変わり、急坂では弱い制動だけで停止できない', () => {
  const a = vehicle(), b = vehicle();
  run(a, 1, { up: 0.35 }); run(b, 1, { up: 0.9 });
  assert.ok(a.u > 0 && a.u < b.u);
  a.vz = b.vz = 10;
  run(a, 0.7, { down: 0.35 }); run(b, 0.7, { down: 0.9 });
  assert.ok(a.u > b.u && b.u > 0);
  a.place(0, 0, 0); a.slope = 0.12;
  run(a, 1, { down: 0.05 });
  assert.ok(a.u < -0.1);
});

test('段差で荷重が跳ね上がり、数秒で揺れが収まる。硬いばねは傾きが小さい', () => {
  const c = vehicle('sedan', 12);
  run(c, 0.5, {});
  const calm = c.wheels[0].load;
  let peak = 0;
  for (let i = 0; i < 24; i++) { c.wheels[0].road = Math.min(0.05, i * 0.005); c.step(1 / 120, {}); peak = Math.max(peak, c.wheels[0].load); }
  assert.ok(peak > calm * 1.25 && c.wheels[0].travel > 0.02 && c.rollV > 0);
  c.wheels[0].road = 0;
  run(c, 4, {});
  assert.ok(Math.abs(c.heave) < 0.004 && Math.abs(c.rollV) < 0.002);
  const lean = spring => { const v = vehicle('sedan', 18); v.perf.spring = spring; run(v, 1.5, { steer: 0.6 }); return v.rollV; };
  assert.ok(lean(0.6) > lean(1) && lean(1) > lean(2.5) && lean(2.5) > 0);
});

test('横滑り防止は後輪駆動の空転によるスピンを抑え、切ると流れる', () => {
  const slide = aid => {
    const c = vehicle('sports', 12); c.perf.tcs = c.perf.esc = aid;
    let most = 0;
    for (let i = 0; i < 480; i++) { c.step(1 / 120, { up: 1, left: true }, true); most = Math.max(most, Math.abs(c.slipAngle)); }
    return most;
  };
  assert.ok(slide('OFF') > 0.5 && slide('ON') < 0.2);
});

test('サイドブレーキは後輪だけを止め、停車中は車体が震えない', () => {
  const c = vehicle('sedan', 14);
  run(c, 0.3, { space: true });
  assert.ok(c.wheels[2].omega === 0 && c.wheels[0].omega > 20 && c.skid > 0);
  run(c, 6, { space: true });
  const z = c.z, h = c.heave;
  for (let i = 0; i < 240; i++) { c.step(1 / 120, { space: true }); assert.ok(Math.abs(c.heave - h) < 1e-3 && c.speed === 0); }
  assert.equal(c.z, z);
});
