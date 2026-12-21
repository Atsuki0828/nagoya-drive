// 環境マップの更新時だけ、空の手前にビルと照明のシルエットを描く。
// 周囲の実景を毎フレーム6面に再描画せず、車体、ガラス、雨天の路面に光源の幅を残す。
import * as THREE from 'three';

export function cityEnvironment(sky) {
  const material = sky.clone();
  material.uniforms = sky.uniforms;
  material.fragmentShader = sky.fragmentShader.replace('gl_FragColor = vec4(col, 1.0);', `
    float sector = (atan(d.z, d.x) / 6.2831853 + 0.5) * 24.0;
    float id = floor(sector);
    float r = h21(vec2(id, 3.5));
    float roof = 0.08 + 0.48 * r * r;
    float u = fract(sector);
    if (d.y < roof && d.y > -0.15 && u > 0.024) {
      vec2 bay = vec2(u * (5.0 + floor(r * 4.0)), d.y * 25.0);
      vec2 edge = abs(fract(bay) - 0.5);
      float window = (1.0 - smoothstep(0.32, 0.43, edge.x)) * (1.0 - smoothstep(0.27, 0.38, edge.y));
      float light = h21(vec2(id, 5.7) + floor(bay));
      vec3 tint = mix(vec3(1.0,0.65,0.34),vec3(0.58,0.84,1.0),step(0.56,r));
      col *= mix(0.25,0.58,r) + 0.24 * window;
      col += tint * night * window * smoothstep(0.53,0.9,light) * 1.9;
      float strip = (1.0 - smoothstep(0.006,0.017,abs(d.y - 0.038))) * step(0.25,r);
      col += tint * strip * (0.4 + night * 2.1);
    }
    gl_FragColor = vec4(col, 1.0);
  `);
  return new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), material);
}

// 雨の日だけ路面の微細な凹凸に沿って水膜の厚さを変える。
export function asphaltMaterial(asp, wet) {
  const m = new THREE.MeshStandardMaterial({ map: asp.map, bumpMap: asp.bump, bumpScale: 0.42, roughness: 0.9 });
  m.onBeforeCompile = sh => {
    sh.uniforms.uWet = wet;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uWet;')
      .replace('#include <roughnessmap_fragment>', `
        #include <roughnessmap_fragment>
        if (uWet > 0.0) {
          vec2 p = vMapUv * vec2(3.6, 5.2);
          float puddles = sin(p.x + sin(p.y)) * cos(p.y + 1.8 * sin(p.x * 1.7));
          float film = smoothstep(-0.6, 0.65, puddles + 0.36 * sin(dot(p,vec2(4.13,1.83))));
          roughnessFactor = mix(0.39, 0.185, film);
          diffuseColor.rgb *= 1.12 - film * 0.39;
        }
      `);
  };
  return m;
}
