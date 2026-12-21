import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene, Texture, MeshStandardMaterial, Mesh } from 'three';
import { PlayerCar } from '../js/vehicle.js';
import { M, indexPosts } from '../js/map.js';
import { L2Manager } from '../js/l2.js';

function car(x,z=0) {
  return Object.assign(Object.create(PlayerCar.prototype),{
    x,z,y:0,yaw:0,vx:5,vz:0,r:0,sp:{W:2,L:4},perf:{mass:1300},Iz:2000,impact(){}
  });
}
function grid() {
  Object.assign(M,{WG:25,gk:(x,z)=>100003*x+z,posts:new Map(),walls:new Map()});
}
test('幹の半径を含めて隣の区画からでも衝突し、車を押し戻す',()=>{
  grid(); indexPosts(M.posts,[[25.05,0]]);
  const c=car(23.97); c.collideWorld();
  assert.ok(Math.abs(c.x-23.87)<1e-6); assert.ok(c.vx<0);
  const clear=car(23.86); clear.collideWorld(); assert.equal(clear.vx,5);
});
test('樹冠は当たり判定に含めず、街灯・信号・標識の支柱は対象にする',()=>{
  grid(); indexPosts(M.posts,[[1.2,0]],[[1.05,10]],[[0,0,0,0,1.05,20]],[[0,0,1.02,30]]);
  const c=car(0); c.collideWorld(); assert.equal(c.x,0);
  for(const z of [10,20,30]) { const p=car(0,z); p.collideWorld(); assert.ok(p.x<0); }
});
test('写真の完了待ち、切替、区画解放、取得失敗の代替表示',async()=>{
  M.l2={cell:500,cells:{'0,0':['tile.json']},tex:['sample.webp']}; M.half=4950;
  const fac=new MeshStandardMaterial(), mgr=new L2Manager(new Scene(),{show(){}},fac);
  const tex=new Texture(), mesh=new Mesh();
  mgr.loader.loadAsync=async()=>tex;
  mgr.attachPhoto(0,mesh); assert.equal(mesh.material,fac);
  await mgr.idle(); assert.equal(mesh.material.map,tex); assert.equal(tex.flipY,false);
  mgr.setPhotos(false); assert.equal(mesh.material,fac);
  mgr.setPhotos(true); assert.equal(mesh.material.map,tex);
  const grp=new Scene(); grp.add(mesh); mgr.live.set('0,0',{grp}); mgr.ref.set('0,0',1);
  mgr.release('0,0'); assert.equal(mgr.texMats.size,0);
  mgr.loader.loadAsync=async()=>{throw Error('テスト用の取得失敗')};
  const save=console.warn;
  try {console.warn=()=>{}; mgr.attachPhoto(0,mesh); await mgr.idle();} finally {console.warn=save;}
  assert.equal(mesh.material,fac); assert.ok(mgr.texMats.get(0).failed);
});
