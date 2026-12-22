import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import {PlayerCar,carMaterials} from '../js/vehicle.js';

test('国内仕様Limited AWDの外形・車軸・FB20・変速比',()=>{
  const car=new PlayerCar(new T.Scene(),carMaterials(),{});
  car.build('crosstrek');
  car.place(0,0,0);
  const close=(a,b)=>assert.ok(Math.abs(a-b)<.0001, a+' / '+b);
  const bounds=new T.Box3().setFromObject(car.group);
  close(bounds.max.z-bounds.min.z,4.480);
  close(bounds.max.y,1.575);
  close(bounds.min.y,0);
  const [front,rear]=[true,false].map(flag=>car.wheels.filter(w=>w.front===flag));
  close(front[0].z-rear[0].z,2.67);
  close(Math.abs(front[0].x-front[1].x),1.56);
  close(Math.abs(rear[0].x-rear[1].x),1.57);
  close(car.engineTorque(4000),188);
  assert.equal(Math.round(car.maxPowerPS()),145);
  close(car.ratio(),3.6*3.7);
  car.cvtRatio=.512;
  close(car.ratio(),.512*3.7);
  car.perf.trans='MT';
  close(car.ratio(7),.681*3.7);
});
