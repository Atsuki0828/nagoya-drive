import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {crossings, signedHeads} from '../js/streets.js';

test('交差点名を実際の全進入方向に割り当てる',()=>{
  const read = name => JSON.parse(readFileSync(new URL('../map/'+name+'.json',import.meta.url),'utf8'));
  const {clusters}=read('net'), {signals}=read('props');
  const heads=signedHeads(clusters,signals);
  for(const [i,[x,z,name]] of crossings.entries()) {
    const matched=heads.filter(a=>a[0]===i);
    assert.ok(matched.length>=2,name);
    for(const [,hx,hz,ry] of matched) {
      assert.ok(Math.hypot(x-hx,z-hz)<85,name);
      assert.ok(Number.isFinite(ry));
    }
  }
});
test('地図更新で信号が消えた場合や候補が重なる場合には表示しない',()=>{
  const [x,z]=crossings[0];
  assert.deepEqual(signedHeads([{x:x+80,z}],[[0]]),[]);
  assert.deepEqual(signedHeads([{x,z},{x,z}],[[0],[1]]),[]);
});
