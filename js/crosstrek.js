// 国内仕様 5AA-GUE。単位m。外板の断面と灯火形状は三面図からの近似。
import * as T from 'three';

export function crosstrek(sp,hi,merge) {
  const parts={}, wheels=[], pi=Math.PI;
  const add=(k,g)=>(parts[k]??=[]).push(g);
  function face(k,points,normal) {
    const p=points.map(v=>new T.Vector3(...v)), vertices=[];
    for(let i=1;i<p.length-1;i++){
      const a=p[0],b=p[i],c=p[i+1],n=new T.Vector3().crossVectors(b.clone().sub(a),c.clone().sub(a));
      if(n.lengthSq()<1e-16) continue;
      for(const v of n.dot(new T.Vector3(...normal))>0?[a,b,c]:[a,c,b]) vertices.push(...v.toArray());
    }
    if(vertices.length) add(k,new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(vertices,3)));
  }
  function box(k,x,y,z,w,h,d,angle=0){add(k,new T.BoxGeometry(w,h,d).rotateX(angle).translate(x,y,z));}
  function oval(k,x,y,z,w,h,d) {add(k,new T.SphereGeometry(1,20,10).scale(w,h,d).translate(x,y,z));}
  function line(k,pts,r) {
    for(let i=1;i<pts.length;i++) {
      const a=new T.Vector3(...pts[i-1]),b=new T.Vector3(...pts[i]),v=b.clone().sub(a);
      if(v.length()<1e-5) continue;
      const g=new T.CylinderGeometry(r,r,v.length(),hi?7:4);
      g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),v.normalize()));
      add(k,g.translate(...a.lerp(b,.5).toArray()));
    }
  }
  const interp=(arr,z)=>{
    for(let i=1;i<arr.length;i++) if(z<=arr[i][0]) {
      const [a,b]=arr[i-1],[c,d]=arr[i]; return b+(d-b)*(z-a)/(c-a);
    }
    return arr.at(-1)[1];
  };
  const fa=sp.L/2-sp.fo,ra=fa-sp.wb;
  const widths=[[-2.19,.66],[-2.16,.76],[-2.05,.831],[-1.8,.87],[-1.36,.878],[-.81,.853],[.54,.851],[1.27,.879],[1.79,.862],[2.03,.814],[2.14,.747],[2.18,.65]];
  const roofWidths=[[-2.19,.62],[-1.98,.731],[-1.65,.681],[-1.35,.648],[.25,.635],[.52,.658],[1.12,.754],[1.84,.759],[2.18,.63]];
  const outline=[[-.515,.27],[-.47,.52],[-.347,.721],[-.222,.794],[.223,.794],[.348,.717],[.461,.536],[.515,.27]];
  const hole=[[-.419,.24],[-.396,.50],[-.296,.649],[-.182,.717],[.182,.717],[.303,.651],[.396,.497],[.419,.24]];
  const sections=new Set([...widths,...roofWidths,...sp.top,...sp.belt].map(p=>p[0]));
  for(const z of [ra,fa]) for(const [u] of [...outline,...hole]) sections.add(z+u);
  for(const z of [-1.66,-1.54,-1.22,-1.14,-.36,-.245,.38,.49,1.04,1.12])sections.add(z);
  const stations=[...sections].sort((a,b)=>a-b);
  function profile(z) {
    const w=interp(widths,z),y=interp(sp.belt,z),top=interp(sp.top,z),r=interp(roofWidths,z);
    const offset=z-(z>0?fa:ra), arch=Math.abs(offset)<.5151;
    const low=arch?interp(outline,offset):Math.abs(z)>1.85?.31:.27;
    const shoulder=Math.max(low+.022,y-.10);
    return [[w-.03,low],[w-.009,low+.018],[w,shoulder],[w-.006,y-.036],[w-.034,y],
      [w-.061,y+.018],[r,Math.max(top-.042,y+.026)],[r*.93,top-.012],[r*.58,top-.003],[0,top]].map(([x,h])=>[x,h,z]);
  }
  for(const s of [-1,1]){
    const side=([x,y,z])=>[s*x,y,z];
    for(let i=1;i<stations.length;i++){
      const a=stations[i-1],b=stations[i],z=(a+b)/2, A=profile(a).map(side),B=profile(b).map(side);
      const cabin=z>-1.66&&z<1.12, wnd=(z>-.245&&z<1.04)||(z> -1.14&&z<-.36)||(z> -1.54&&z< -1.22);
      const screen=z>.49&&z<1.12,back=z> -1.98&&z< -1.65;
      for(let j=0;j<9;j++){
        let k='paint';
        if(j===0) k='trim';
        if(j===4&&cabin) k='trim';
        if(j===5&&cabin) k=wnd?'glass':z> -1.54&&z<1.04?'trim':'paint';
        if(j>=7&&(screen||back)) k='glass';
        const n=j<5?[s,0,0]:j<7?[s,.35,0]:[0,1,0];
        face(k,[A[j],A[j+1],B[j+1],B[j]],n);
      }
      if(Math.abs(z-(z>0?fa:ra))>.515){
        const foot=t=>[s*(interp(widths,t)-.095),.20+Math.max(0,Math.abs(t)-1.84)*.28,t];
        face('trim',[A[0],B[0],foot(b),foot(a)],[s,-1,0]);
      }
    }
    for(const z of [fa,ra]) {
      const at=([u,y],x)=>[s*x,y,z+u];
      for(let i=1;i<outline.length;i++){
        const p=outline[i-1],q=outline[i],a=hole[i-1],b=hole[i];
        const rim=([u,y])=>at([u,y],interp(widths,z+u)-.029);
        face('trim',[rim(p),rim(q),at(b,.90),at(a,.90)],[s,0,0]);
        face('dark',[at(a,.90),at(b,.90),at(b,.65),at(a,.65)],[0,-1,-(a[0]+b[0])]);
        line('trim',[at(a,.895),at(b,.895)],.005);
      }
      face('dark',hole.map(p=>at(p,.646)),[s,0,0]);
      wheels.push({x:s*(z===fa?.780:.785),y:sp.wr,z,r:sp.wr,front:z===fa,side:s});
    }
    box('trim',s*.839,.285,-.04,.072,.129,1.72);
    box('grille',s*.877,.259,-.04,.008,.027,1.60);
    // 窓枠、ドアの見切り、ハンドル、ミラー
    const seam=(z,y)=>[s*(interp(widths,z)-.002),y,z];
    for(const z of [-.93,-.30,.763]){
      line('grille',[seam(z,interp(sp.belt,z)-.058),seam(z+.013,.786),seam(z+.037,z===-.30?.355:.69)],.0045);
    }
    for (const z of [-.84,-.17]) oval('paint',s*(interp(widths,z)+.004),.865,z,.022,.021,.163/2);
    const glassEdge=stations.filter(z=>z>=-1.54&&z<=1.04).map(z=>side(profile(z)[5]));
    line('trim',glassEdge,.011);
    line('trim',[[s*.78,1.006,.706],[s*.925,1.082,.637]],.031);
    oval('trim',s*.962,1.102,.642,.117,.070,.078);
    oval('paint',s*.962,1.131,.654,.116,.048,.076);
    oval('silver',s*.961,1.10,.588,.096,.047,.023);
    box(s>0?'ambL':'ambR',s*1.014,1.111,.705,.083,.012,.011);
    line('paint',[[s*.49,.951,1.154],[s*.526,.946,1.68],[s*.544,.876,2.084]],.009);
  }
  box('dark',0,.226,0,1.33,.052,3.85);
  // バンパーとハッチの閉面
  for(const dir of [1,-1]){
    const z=dir>0?2.18:-2.19, a=profile(z);
    for(let j=0;j<6;j++){
      const [x,y]=a[j],[xx,yy]=a[j+1];
      face(j<1?'trim':'paint',[[-x,y,z],[x,y,z],[xx,yy,z],[-xx,yy,z]],[0,0,dir]);
    }
    const cap=a.slice(6).concat(a.slice(6,-1).reverse().map(([x,y,z])=>[-x,y,z]));
    face('paint',cap,[0,0,dir]);
  }
  const panel=(k,z,p)=>face(k,p.map(([x,y])=>[x,y,z]),[0,0,Math.sign(z)]);
  const grill=[[-.488,.762],[-.407,.826],[.407,.826],[.488,.762],[.377,.516],[.282,.48],[-.282,.48],[-.377,.516]];
  panel('grille',2.204,grill);
  line('trim',grill.concat([grill[0]]).map(([x,y])=>[x,y,2.211]),.017);
  if(hi) for(let row=0;row<7;row++)for(let i=-9;i<=9;i++){
    const y=.512+row*.047,x=(i+(row%2)*.5)*.055;
    if(Math.abs(x)>.31+Math.min(.12,(y-.51)*.62))continue;
    const pts=Array.from({length:7},(_,j)=>[x+.03*Math.cos(j*pi/3),y+.028*Math.sin(j*pi/3),2.209]);
    line('trim',pts,.003);
  }
  box('trim',0,.365,2.182,1.32,.178,.081);
  box('grille',0,.343,2.227,.891,.11,.018);
  box('silver',0,.29,2.205,.978,.027,.045);
  box('trim',0,.389,-2.188,1.37,.207,.084);
  box('silver',0,.302,-2.223,1.08,.037,.034);
  box('grille',0,.665,-2.201,.424,.208,.018);
  box('plate',0,.497,2.231,.33,.165,.018);
  box('plate',0,.665,-2.219,.33,.165,.012);
  box('trim',0,1.469,-1.731,1.27,.045,.202,-.15);
  box('tail',0,1.462,-1.834,.39,.018,.014);
  line('trim',[[-.22,1.055,-2.005],[.28,1.07,-2.003]],.015);
  for(const s of [-1,1]){
    const amb=s===1?'ambL':'ambR';
    const wrap=(k,p,dir,d=0)=> {
      // 灯体を角で折り、左右の端が外板に埋まらないようにする
      const clip=(poly,x,sign)=>{
        const out=[];
        poly.forEach(([a,b],i)=>{
          const [c,e]=poly[(i+1)%poly.length];
          if((a-x)*sign>=0)out.push([a,b]);
          if((a-x)*(c-x)<0)out.push([x,b+(e-b)*(x-a)/(c-a)]);
        });
        return out;
      };
      const curve=dir===1?[[0,2.18],[.65,2.18],[.75,2.14],[.82,2.04]]:[[0,2.19],[.65,2.19],[.75,2.166],[.82,2.075]];
      for(let j=1;j<curve.length;j++){
        const poly=clip(clip(p,curve[j-1][0],1),curve[j][0],-1);
        if(poly.length>=3)face(k,poly.map(([x,y])=>[x*s,y,dir*(interp(curve,x)+d)]),[s*.5,0,dir]);
      }
    };
    wrap('trim',[[.411,.817],[.782,.86],[.744,.733],[.508,.686]],1,.018);
    wrap('head',[[.459,.798],[.764,.835],[.735,.804],[.482,.769]],1,.03);
    wrap('head',[[.485,.773],[.506,.765],[.536,.719],[.51,.726]],1,.032);
    wrap('head',[[.565,.766],[.681,.781],[.677,.733],[.566,.721]],1,.031);
    wrap(amb,[[.687,.791],[.758,.808],[.733,.769],[.688,.765]],1,.035);
    wrap('trim',[[.49,.624],[.732,.704],[.805,.52],[.739,.342],[.46,.343],[.55,.444]],1,.024);
    oval('head',s*.631,.476,2.219,.048,.044,.015);
    box('trim',s*.293,.733,2.219,.454,.043,.017);
    box('silver',s*.298,.748,2.23,.35,.01,.008);
    wrap('trim',[[.314,.904],[.743,.943],[.791,.773],[.614,.727],[.376,.786]],-1,.012);
    wrap('tail',[[.325,.891],[.757,.932],[.738,.884],[.406,.849]],-1,.025);
    wrap('tail',[[.736,.91],[.775,.902],[.776,.779],[.72,.784]],-1,.033);
    wrap('tail',[[.75,.797],[.75,.764],[.492,.781],[.534,.81]],-1,.032);
    wrap('reverse',[[.39,.839],[.548,.846],[.527,.816],[.413,.815]],-1,.022);
    wrap(amb,[[.557,.844],[.71,.854],[.708,.819],[.551,.815]],-1,.032);
    wrap('trim',[[.475,.538],[.767,.65],[.798,.402],[.652,.31],[.485,.345]],-1,.031);
    wrap('tail',[[.621,.508],[.735,.543],[.727,.51],[.615,.477]],-1,.035);
    // 後側面へ回り込むランプ
    face('tail',[[s*.785,.927,-2.167],[s*.86,.955,-2.045],[s*.864,.854,-2.045],[s*.79,.837,-2.157]],[s,0,-.4]);
    face('tail',[[s*.86,.955,-2.045],[s*.887,.971,-1.787],[s*.891,.89,-1.873],[s*.864,.854,-2.045]],[s,0,0]);
  }
  for(const [z,y] of [[2.2259,.731],[-2.212,.874]]){
    oval('silver',0,y,z,.092,.046,.012);
    oval('badge',0,y,z+Math.sign(z)*.005,.086,.04,.009);
    for(const [x,dy] of [[-.04,.006],[0,-.016],[.015,.012],[.038,-.011],[.057,.009],[.064,-.016]]){
      const r=x<0?.023:.009;
      panel('silver',z+Math.sign(z)*.0141,[[x-r,y+dy],[x,y+dy+r*.55],[x+r,y+dy],[x,y+dy-r*.55]]);
    }
  }
  const geos={};
  for (const [k,arr] of Object.entries(parts)) geos[k]=merge(arr);
  geos.glass.setIndex(Array.from({length:geos.glass.attributes.position.count},(_,i)=>i));
  const pos=geos.plate.attributes.position,uv=[];
  for(let i=0;i<pos.count;i++){
    const f=pos.getZ(i)>0;
    uv.push(.5+pos.getX(i)*(f?1:-1)/.33,.5+(pos.getY(i)-(f?.497:.665))/.165);
  }
  geos.plate.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  return {sp,geos,wheels,detach:{}};
}
