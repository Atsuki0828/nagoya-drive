import test from 'node:test';
import assert from 'node:assert/strict';
import { storefrontAtlas } from '../js/util.js';
import { Scene } from 'three';
import { buildingGeometry, district, facadeCode } from '../js/build.js';
import { buildSkyBoat } from '../js/landmarks.js';

test('主要地区の境界と用途ビットを維持する', () => {
  for (const [i,x,z] of [[0,1000,-900],[1,-4430,20],[2,-3200,120],[3,-2390,100],[4,-2610,900],[5,365,500],[6,1600,500]]) {
    assert.equal(district(x,z),i);
    assert.equal(facadeCode({cx:x,cz:z,h:15,u:2}),16*i+8);
  }
});
test('駅ビル・ミッドランド・スパイラル・三越の外装を低層の隣棟に適用しない', () => {
  for (const [cx,cz,h,id] of [[-4571,-38,245,1],[-4346,51,247,2],[-4299,318,170,3],[-2297,294,57,4]]) {
    const b = {cx,cz,h,u:2,p:[cx-6,cz-6,cx+6,cz-6,cx+6,cz+6,cx-6,cz+6]};
    assert.equal(facadeCode(b)>>7,id);
    assert.equal(facadeCode({...b,h:12})>>7,0);
    assert.equal(buildingGeometry([b]).getAttribute('aInfo').getY(0),facadeCode(b));
  }
});
test('観覧車は3メッシュにまとめ、夜間に点灯する', () => {
  const scene = new Scene(), night = buildSkyBoat(scene);
  const group = scene.children[0];
  assert.equal(group.children.length,3);
  for (const mesh of group.children) assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite));
  night(1);
  assert.ok(group.children[2].material.emissiveIntensity>1);
  night(0);
  assert.equal(group.children[2].material.emissiveIntensity,0);
});

test('店舗画像の上下反転後も名駅、栄、大須の列が入れ替わらない', () => {
  const rows = new Map();
  let y;
  const ctx = new Proxy({
    translate(x, top) { y = top; },
    createLinearGradient() { return {addColorStop(){}}; },
    fillText(label) { rows.set(label, y); }
  }, {get:(target,key) => target[key] ?? (()=>{})});
  const old = globalThis.document;
  try {
    globalThis.document = {createElement:()=>({getContext:()=>ctx})};
    const t = storefrontAtlas();
    for (const [label,zone] of [['駅前ホテル',1],['栄時計店',3],['大須電機',4],['小径',6]]) {
      const row = rows.get(label)/256;
      assert.equal(t.flipY ? 7-row : row,zone);
    }
    t.dispose();
  } finally {
    if (old === undefined) delete globalThis.document;
    else globalThis.document = old;
  }
});
