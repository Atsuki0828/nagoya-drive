import test from 'node:test';
import assert from 'node:assert/strict';
import { Triangle, Vector3 } from 'three';
import { buildingGeometry } from '../js/build.js';

test('凹形状の頂点順が逆でも、外壁は屋外を、屋根は上を向く', () => {
  // 中心が建物の外に落ちるL字型。入隅の壁の表裏も検証する。
  const ring = [[0, 0], [8, 0], [8, 2], [2, 2], [2, 8], [0, 8]];
  const inside = ({ x, z }) => x > 0 && z > 0 && x < 8 && z < 8 && (x < 2 || z < 2);
  for (const points of [ring, [...ring].reverse()]) {
    const { position, aInfo } = buildingGeometry([{
      p: points.flat(), cx: 10 / 3, cz: 10 / 3, h: 12.3, style: 8,
    }]).attributes;
    let walls = 0, roofArea = 0;
    for (let i = 0; i < position.count; i += 3) {
      const tri = new Triangle().setFromAttributeAndIndices(position, i, i + 1, i + 2);
      const normal = tri.getNormal(new Vector3());
      assert.equal(aInfo.getZ(i), 123);
      if (normal.y) {
        assert.equal(normal.y, 1);
        roofArea += tri.getArea();
      } else {
        const center = tri.getMidpoint(new Vector3());
        assert.ok(inside(center.clone().addScaledVector(normal, -0.01)));
        assert.ok(!inside(center.clone().addScaledVector(normal, 0.01)));
        walls++;
      }
    }
    assert.equal(walls, 12);
    assert.equal(roofArea, 28);
  }
});
