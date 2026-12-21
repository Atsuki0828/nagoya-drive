// 交差点は net.json の中心に対応させる。再生成で番号が変わっても別の信号に付けない。
import * as THREE from 'three';
import { M } from './map.js';
import { mergeGeos } from './carmodel.js';

export const crossings = [
  [-4343,368,'笹島','Sasashima'], [-3938,314,'柳橋','Yanagibashi'],
  [-3931,-135,'泥江町','Hijie-cho'], [-3934,179,'西柳町','Nishiyanagi-cho'],
  [-3228,305,'広小路伏見','Hirokoji Fushimi'], [-2803,269,'広小路本町','Hirokoji Honmachi'],
  [-2374,233,'栄','Sakae'], [-3238,190,'錦通伏見','Nishiki-dori Fushimi'],
  [-2813,156,'錦通本町','Nishiki-dori Honmachi'], [-2384,122,'錦通大津','Nishiki-dori Otsu'],
  [364,210,'今池','Imaike']
];

export function signedHeads(clusters, signals) {
  const byId = new Map();
  crossings.forEach(([x,z],i) => {
    const ids = clusters.flatMap((c,k) => Math.hypot(c.x-x,c.z-z)<6 ? [k] : []);
    if (ids.length === 1) byId.set(ids[0],i);
  });
  return signals.filter(a=>byId.has(a[0])).map(a=>[byId.get(a[0]),a[6],a[7],a[8]]);
}

// 栄の道路側の壁面。c5_10 の地上頂点に沿う。館名・庇・入口は簡略表現。
const shops = [
  ['SUNSHINE SAKAE','#163451','#e3f3ff',-2410.14,67.7,-2407.7,100],
  ['SUNSHINE SAKAE','#163451','#e3f3ff',-2411.08,105.54,-2429.88,106.94],
  ['MITSUKOSHI','#423939','#f9e9cf',-2333.48,250.54,-2281.46,246.30],
  ['MITSUKOSHI','#423939','#f9e9cf',-2344.36,343.14,-2350.42,270.66],
  ['L A C H I C','#181b20','#f3f3ee',-2337.28,429.58,-2342.46,365.98]
];

export function buildStreetDetails(scene) {
  const canvas = document.createElement('canvas');
  canvas.width=2048; canvas.height=1024;
  const g=canvas.getContext('2d');
  g.textAlign='center'; g.textBaseline='middle';
  function tile(i,bg,fg,name,en) {
    g.save(); g.translate((i%4)*512,Math.floor(i/4)*256);
    g.fillStyle=bg; g.fillRect(0,0,512,256);
    g.fillStyle=fg;
    if (en) {
      g.strokeStyle=fg; g.lineWidth=7; g.strokeRect(10,10,492,236);
      g.font='bold 122px "Yu Gothic",sans-serif'; g.fillText(name,256,100,451);
      g.font='bold 50px sans-serif'; g.fillText(en,256,196,453);
    } else {
      g.scale(1,2.4); g.font='bold 52px '+(name==='MITSUKOSHI'?'serif':'sans-serif');
      g.fillText(name,256,54,454);
    }
    g.restore();
  }
  crossings.forEach(([, ,name,en],i)=>tile(i,'#fafaf6','#10387b',name,en));
  shops.forEach(([name,bg,fg],i)=>tile(i+crossings.length,bg,fg,name));
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace=THREE.SRGBColorSpace; map.anisotropy=4;
  const panels=[],frames=[],windows=[],ribs=[],stone=[],brass=[];
  function face(i,x,y,z,w,h,angle) {
    const p=new THREE.PlaneGeometry(w,h), uv=p.attributes.uv;
    for(let j=0;j<uv.count;j++) uv.setXY(j, (i%4+0.012+uv.getX(j)*0.976)/4,
      (3-Math.floor(i/4)+0.018+uv.getY(j)*0.964)/4);
    panels.push(p.rotateY(angle).translate(x,y,z));
  }
  function box(list,x,y,z,w,h,d,ry) {
    list.push(new THREE.BoxGeometry(w,h,d).rotateY(ry).translate(x,y,z));
  }
  for(const [i,x,z,ry] of signedHeads(M.clusters,M.props.signals)) {
    const w=crossings[i][2].length>=4 ? 3.5 : 2.65;
    box(frames,x,6.48,z,w+0.06,1.01,0.1,ry);
    face(i,x+Math.sin(ry)*0.057,6.48,z+Math.cos(ry)*0.057,w,0.95,ry);
    for(const t of [-0.46,0.46]) box(frames,x+t*Math.cos(ry),5.91,z-t*Math.sin(ry),0.065,0.32,0.07,ry);
  }
  shops.forEach(([, , ,ax,az,bx,bz],i)=>{
    const len=Math.hypot(bx-ax,bz-az), dx=(bx-ax)/len, dz=(bz-az)/len;
    // 端点を外から見て右→左の順に並べる。
    const ry=Math.atan2(dz,-dx), x=(ax+bx)/2, z=(az+bz)/2;
    const at=(t,d)=>[x+dx*t+dz*d,z+dz*t-dx*d];
    function strip(list,t,d,y,w,h,depth) {
      const [px,pz]=at(t,d);
      box(list,px,y,pz,w,h,depth,ry);
    }
    strip(windows,0,0.42,2.26,len,4.28,0.45);
    strip(frames,0,0.72,4.47,len,0.24,1.65);
    strip(ribs,0,1.56,4.47,len,0.09,0.035);
    const bays=Math.ceil(len/2.5);
    for(let j=0;j<=bays;j++) strip(frames,(j/bays-0.5)*len,0.7,2.25,0.12,4.3,0.22);
    strip(frames,0,0.72,3.22,len,0.11,0.16);
    for(const t of [-1.15,1.15]) strip(ribs,t,0.84,1.45,0.065,1.0,0.12);
    // 三越は石柱の間に照明付きの陳列窓、ラシックは細い金属ルーバー。
    if (i===2 || i===3) {
      for (let j=0;j<bays;j+=3) {
        const t=((j+0.5)/bays-0.5)*len;
        if(Math.abs(t)<3.5) continue;
        strip(stone,t-1.1,0.84,2.22,0.46,4.14,0.48);
        strip(brass,t+0.15,0.79,1.79,1.95,2.62,0.16);
        strip(stone,t+0.15,0.90,0.63,1.75,0.43,0.14);
        strip(ribs,t+0.15,0.91,2.98,1.81,0.10,0.14);
        strip(frames,t+0.15,0.96,1.28,0.71,0.88,0.19);
        strip(stone,t+0.15,1.03,1.93,0.48,0.42,0.18);
      }
    } else if (i===4) {
      for(let j=0;j<94;j++) {
        const t=(j/93-0.5)*(len-0.6);
        if(Math.abs(t)>8.5) strip(brass,t,0.94,4.6,0.115,8.8,0.55);
      }
    } else {
      for (let j=0;j<=bays;j+=2) strip(ribs,(j/bays-0.5)*len,0.84,2.24,0.055,4.15,0.08);
    }
    const w=Math.min(16,len*0.85);
    strip(frames,0,0.53,5.64,w+0.22,2.15,0.94);
    const [sx,sz]=at(0,1.02);
    face(i+crossings.length,sx,5.64,sz,w,2,ry);
  });
  const signs=new THREE.MeshStandardMaterial({map,emissiveMap:map,emissive:0xffffff,emissiveIntensity:0.15});
  const lights=new THREE.MeshBasicMaterial({color:0xffe6bf});
  for (const [parts,mat] of [[panels,signs],[frames,new THREE.MeshStandardMaterial({color:0x62666a})],
    [windows,new THREE.MeshStandardMaterial({color:0x284053,metalness:0.45,roughness:0.15})],[ribs,lights],
    [stone,new THREE.MeshStandardMaterial({color:0xead9b7})],
    [brass,new THREE.MeshStandardMaterial({color:0xb99361,metalness:0.24,roughness:0.4})]]) {
    const geometry=mergeGeos(parts);
    if (parts===panels) {
      const uv=parts.flatMap(p=>Array.from(p.toNonIndexed().attributes.uv.array));
      geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    }
    const mesh=new THREE.Mesh(geometry,mat);
    mesh.name='交差点名と栄の沿道'; scene.add(mesh);
  }
  return k=>{signs.emissiveIntensity=0.15+0.77*k;};
}
