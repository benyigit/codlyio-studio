// Spatial layout, furniture and circulation share coordinates so the visible
// architecture and employee destinations cannot drift apart.
export function createOfficeInterior(T, scene) {
  const labels = [], obstacles = [], stations = new Map(), materials = new Map(), geometries = new Map();
  const palette = { wall:'#e8e4db', edge:'#f9f6ee', oak:'#d5b687', dark:'#434946', sage:'#9aad91', clay:'#c79c7c', linen:'#f4f0e7' };
  const mat = (color) => {
    if (!materials.has(color)) materials.set(color, new T.MeshStandardMaterial({color, roughness:0.78}));
    return materials.get(color);
  };
  const shape = (key, build) => { if (!geometries.has(key)) geometries.set(key, build()); return geometries.get(key); };
  function cube(parent,w,h,d,x,y,z,color,rotation=0) {
    const mesh = new T.Mesh(shape(['box',w,h,d].join(':'),()=>new T.BoxGeometry(w,h,d)),typeof color==='string'?mat(color):color);
    mesh.position.set(x,y,z); mesh.rotation.y=rotation; mesh.castShadow=true; mesh.receiveShadow=true; parent.add(mesh); return mesh;
  }
  function cyl(parent,r,h,x,y,z,color,rt=r) {
    const mesh=new T.Mesh(shape(['cyl',r,rt,h].join(':'),()=>new T.CylinderGeometry(rt,r,h,16)),mat(color));
    mesh.position.set(x,y,z);mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);return mesh;
  }
  function rounded(parent,w,h,d,x,y,z,color,r=.12) {
    const key=['round',w,h,d,r].join(':');
    const geometry=shape(key,()=>{const s=new T.Shape();s.moveTo(-w/2+r,-d/2);s.lineTo(w/2-r,-d/2);s.quadraticCurveTo(w/2,-d/2,w/2,-d/2+r);s.lineTo(w/2,d/2-r);s.quadraticCurveTo(w/2,d/2,w/2-r,d/2);s.lineTo(-w/2+r,d/2);s.quadraticCurveTo(-w/2,d/2,-w/2,d/2-r);s.lineTo(-w/2,-d/2+r);s.quadraticCurveTo(-w/2,-d/2,-w/2+r,-d/2);const g=new T.ExtrudeGeometry(s,{depth:h,bevelEnabled:false,curveSegments:5});g.rotateX(-Math.PI/2);g.translate(0,-h/2,0);return g;});
    const mesh=new T.Mesh(geometry,mat(color));mesh.position.set(x,y,z);mesh.castShadow=true;mesh.receiveShadow=true;parent.add(mesh);return mesh;
  }
  const block=(x,z,w,d)=>obstacles.push({minX:x-w/2-.22,maxX:x+w/2+.22,minZ:z-d/2-.22,maxZ:z+d/2+.22});
  function floor(x,z,w,d,color,pattern='carpet',top=.09) {
    const canvas=document.createElement('canvas');canvas.width=128;canvas.height=128;const c=canvas.getContext('2d');c.fillStyle=color;c.fillRect(0,0,128,128);
    // Deterministic material grain, shared by matching floor finishes.
    let seed=73;for(let i=0;i<500;i++){seed=(seed*1664525+1013904223)>>>0;const px=seed%128;seed=(seed*1664525+1013904223)>>>0;const py=seed%128;c.fillStyle=i%2?'#ffffff06':'#00000006';c.fillRect(px,py,pattern==='wood'?20:2,1);}
    if(pattern==='tile'){c.strokeStyle='#ffffff28';c.strokeRect(0,0,128,128);}
    if(pattern==='wood'){
      // Staggered oak boards: a restrained tonal variation, not a noisy grid.
      const tones=['#ffffff12','#a7793b09','#ffffff05','#b9803a0c'];
      for(let row=0;row<4;row++){
        c.fillStyle=tones[row];c.fillRect(0,row*32,128,32);
        c.strokeStyle='#a587601c';c.lineWidth=.65;c.beginPath();c.moveTo(0,row*32);c.lineTo(128,row*32);c.stroke();
        const joint=[0,59,27,93][row];c.beginPath();c.moveTo(joint,row*32);c.lineTo(joint,(row+1)*32);c.stroke();
      }
    }
    const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;texture.wrapS=texture.wrapT=T.RepeatWrapping;texture.repeat.set(w/4,d/4);texture.anisotropy=4;
    const material=new T.MeshStandardMaterial({map:texture,roughness:.94});const mesh=cube(scene,w,.035,d,x,top-.0175,z,material);mesh.castShadow=false;mesh.userData.floorSurface={x,z,w,d,top};
  }
  function label(text,x,z,color=palette.sage,priority=2){labels.push({text,color,priority,position:new T.Vector3(x,1.8,z),element:null,copy:null});}
  const builtWalls=new Set();
  const glassMaterial=new T.MeshStandardMaterial({color:'#dfebe6',transparent:true,opacity:.14,roughness:.25,depthWrite:false});
  function wall(axis,x,z,length,{height=1.75,glass=true}={}) {
    if(length<=0)return;
    const key=[axis,x,z,length,glass].join(':');if(builtWalls.has(key))return;builtWalls.add(key);
    const w=axis==='x'?length:.09,d=axis==='x'?.09:length;
    if(glass){
      cube(scene,w,.18,d,x,.16,z,palette.linen);
      cube(scene,w,height-.22,d,x,.29+(height-.22)/2,z,glassMaterial).castShadow=false;
      cube(scene,w+.035,.045,d+.035,x,height+.18,z,palette.linen);
      const pieces=Math.ceil(length/3.4);
      for(let i=0;i<=pieces;i++){const v=-length/2+i*length/pieces;cube(scene,.045,height,.045,x+(axis==='x'?v:0),height/2+.18,z+(axis==='z'?v:0),palette.linen);}
    }else{
      cube(scene,w+.11,height,d+.11,x,height/2+.08,z,palette.wall);
      cube(scene,w+.16,.07,d+.16,x,height+.12,z,palette.edge);
      cube(scene,w+.14,.12,d+.14,x,.18,z,palette.linen);
    }
    block(x,z,w,d);
  }
  function doorway(axis,x,z,length,doorOffset=0,{height=1.75,glass=true,gap=2.6}={}) {
    const start=-length/2,end=length/2,a=doorOffset-gap/2,b=doorOffset+gap/2;
    for(const [lo,hi] of [[start,a],[b,end]])wall(axis,x+(axis==='x'?(lo+hi)/2:0),z+(axis==='z'?(lo+hi)/2:0),hi-lo,{height,glass});
    // Frameless open passages keep the circulation legible at an isometric scale.
    for(const v of [a,b])cube(scene,.10,height+.12,.10,x+(axis==='x'?v:0),height/2+.14,z+(axis==='z'?v:0),palette.linen);
  }
  function room(x,z,w,d,title,{door='south',offset=0,open=[],color=palette.sage}={}) {
    const faces=[['north','x',x,z-d/2,w],['south','x',x,z+d/2,w],['west','z',x-w/2,z,d],['east','z',x+w/2,z,d]];
    for(const [side,axis,wx,wz,len] of faces){if(open.includes(side))continue;if(side===door)doorway(axis,wx,wz,len,offset);else wall(axis,wx,wz,len);}
    if(title)label(title,x,z+d/2-.7,color,3);
  }
  function plant(x,z,size=1) {
    const g=new T.Group();g.position.set(x,0,z);cyl(g,.35,.65,0,.38,0,'#d4cbbb',.43);
    if(Math.round(Math.abs(x)+Math.abs(z))%3===0){
      cyl(g,.045,.95,0,.94,0,'#b6a385');
      for(let i=0;i<5;i++){const a=i*2.399;const leaf=new T.Mesh(shape('treecrown',()=>new T.IcosahedronGeometry(.43,1)),mat(i%2?'#94ac7d':'#b2c39a'));leaf.position.set(Math.cos(a)*.27,1.45+i%2*.18,Math.sin(a)*.27);g.add(leaf);}
    }else for(let i=0;i<9;i++){const a=i*2.399;const leaf=new T.Mesh(shape('leaf',()=>new T.SphereGeometry(1,8,6)),mat(i%2?'#89a078':'#abbc90'));leaf.scale.set(.13,.56,.23);leaf.position.set(Math.cos(a)*.24,.95+i%3*.16,Math.sin(a)*.24);leaf.rotation.z=Math.cos(a)*.5;leaf.rotation.x=Math.sin(a)*.5;g.add(leaf);}
    g.scale.setScalar(size);scene.add(g);
  }

  function chair(parent,x,z,angle=0,color='#485451') {
    const g=new T.Group();g.position.set(x,0,z);g.rotation.y=angle;
    rounded(g,.85,.17,.8,0,.67,0,color);rounded(g,.83,.76,.16,0,1.12,.34,color);
    cyl(g,.07,.53,0,.32,0,'#6a7170');for(let i=0;i<5;i++){const a=i*Math.PI*2/5;cube(g,.08,.07,.78,0,.16,0,'#6b7270',a);cyl(g,.09,.10,Math.sin(a)*.38,.10,Math.cos(a)*.38,'#363d3c');}
    for(const dx of [-.48,.48]){cube(g,.055,.35,.055,dx,.8,.03,'#4b5351');rounded(g,.12,.07,.5,dx,1,.02,'#48514d',.04);}parent.add(g);return g;
  }
  const screenMaterials=new Map();
  function screenMaterial(kind) {
    if(screenMaterials.has(kind))return screenMaterials.get(kind);
    const cv=document.createElement('canvas');cv.width=512;cv.height=320;const c=cv.getContext('2d');c.fillStyle=kind==='design'?'#e6ded0':'#1e3038';c.fillRect(0,0,512,320);c.fillStyle='#4f6368';c.fillRect(0,0,512,24);
    if(kind==='design'){c.fillStyle='#ae7c64';c.fillRect(120,65,185,185);c.fillStyle='#617e72';c.beginPath();c.arc(277,165,65,0,7);c.fill();for(let i=0;i<5;i++){c.fillStyle=['#d2b68e','#627d72','#ad7e68','#43575a','#d6d2c6'][i];c.fillRect(390,52+i*42,58,28);}}
    else if(kind==='analytics'){for(let i=0;i<8;i++){c.fillStyle=i%2?'#8cbaa9':'#b4a481';c.fillRect(55+i*50,260-i%4*44,30,35+i%4*44);}c.strokeStyle='#b0c4cc';c.beginPath();c.moveTo(35,120);for(let i=0;i<9;i++)c.lineTo(35+i*52,130-((i*31)%81));c.stroke();}
    else{c.fillStyle='#14252d';c.fillRect(0,25,90,295);for(let i=0;i<17;i++){c.fillStyle=i%3?'#a8b9b9':'#c5ac7b';c.fillRect(110+(i%3)*15,45+i*15,110+(i*37)%230,4);}}
    const tx=new T.CanvasTexture(cv);tx.colorSpace=T.SRGBColorSpace;const m=new T.MeshBasicMaterial({map:tx});screenMaterials.set(kind,m);return m;
  }
  function monitor(parent,x,z,width=.85,kind='code',angle=0) {
    const g=new T.Group();g.position.set(x,1.13,z);g.rotation.y=angle;
    rounded(g,width,.55,.07,0,.29,0,'#49534f',.035);
    cube(g,width-.065,.465,.012,0,.29,.043,screenMaterial(kind)).castShadow=false;
    cyl(g,.028,.19,0,-.035,0,'#b4bbb2');rounded(g,.29,.025,.21,0,-.12,.035,'#aeb7ad',.035);parent.add(g);
  }
  function station(dept,x,z,angle=0,kind='standard') {
    const g=new T.Group();g.position.set(x,0,z);g.rotation.y=angle;const wide=kind==='design'?2.9:2.55;
    rounded(g,wide,.10,1.3,0,1.02,0,'#f7f3e9',.06);
    for(const dx of [-wide/2+.16,wide/2-.16])cube(g,.09,.93,1.08,dx,.55,0,'#ddd8c9');
    cube(g,.58,.76,.72,wide/2-.46,.5,-.05,'#eee9db');for(let i=0;i<3;i++)cube(g,.27,.025,.018,wide/2-.46,.3+i*.21,.319,'#b5b6a7');
    if(kind==='tech'||kind==='server'){monitor(g,-.49,-.36,.85,'code',.07);monitor(g,.49,-.36,.85,'code',-.07);cube(g,.32,.65,.5,-wide/2+.32,.4,-.05,'#505c59');}
    else monitor(g,-.13,-.38,kind==='design'?1.05:.87,kind==='design'?'design':kind==='analytics'?'analytics':'code');
    rounded(g,.67,.025,.24,-.15,1.09,.28,'#d8dace',.025);rounded(g,.12,.045,.18,.39,1.1,.28,'#a5afa3',.035);
    if(kind==='design'){cube(g,.58,.045,.4,.91,1.1,.13,'#546562');cube(g,.025,.025,.36,1.16,1.14,.14,'#c6b78f');}
    if(kind==='support'){const ring=new T.Mesh(new T.TorusGeometry(.14,.02,6,12,Math.PI),mat('#52665d'));ring.position.set(.8,1.31,-.23);g.add(ring);}
    cube(g,.29,.025,.38,-.93,1.09,.18,'#c7d1b7');cyl(g,.075,.15,.79,1.16,.36,'#d4b68c');
    chair(g,0,1.35,0,'#9cae9b');scene.add(g);
    const horizontal=Math.abs(Math.cos(angle))>.7;block(x,z,horizontal?wide:1.3,horizontal?1.3:wide);
    const seat={x:x+Math.sin(angle)*1.35,z:z+Math.cos(angle)*1.35,lookX:x,lookZ:z,kind};
    if(!stations.has(dept))stations.set(dept,[]);stations.get(dept).push(seat);return seat;
  }
  function shelf(x,z,w=3,angle=0) {
    const g=new T.Group();g.position.set(x,0,z);g.rotation.y=angle;cube(g,w,2.35,.4,0,1.25,0,'#d8bd92');
    for(let row=0;row<3;row++){cube(g,w,.09,.53,0,.5+row*.7,.06,'#e9d4b2');for(let i=0;i<Math.floor(w/.3)-1;i++){cube(g,.19,.4+(i%2)*.09,.28,-w/2+.3+i*.3,.75+row*.7,.12,['#7c8d81','#c3ad85','#646f7b','#ae8371'][i%4]);}}
    scene.add(g);
  }
  function board(x,z,w=3,angle=0,kind='notes') {
    const g=new T.Group();g.position.set(x,1.85,z);g.rotation.y=angle;cube(g,w,1.65,.11,0,0,0,'#8b7960');cube(g,w-.13,1.5,.04,0,0,.085,kind==='swatches'?'#c7bcaa':'#e8e5da');
    for(let i=0;i<9;i++)cube(g,.32,.25,.02,-w*.32+(i%3)*w*.32,.44-Math.floor(i/3)*.4,.12,['#aebfa9','#d5b383','#aa8580'][i%3]);scene.add(g);
  }
  function sofa(x,z,angle=0,color='#7b8c7b') {
    const g=new T.Group();g.position.set(x,0,z);g.rotation.y=angle;rounded(g,3.2,.5,1.2,0,.5,0,color);rounded(g,3.2,.75,.26,0,.93,-.48,color);for(const dx of [-1.5,1.5])rounded(g,.27,.66,1.2,dx,.73,0,color);
    for(const dx of [-.9,0,.9])rounded(g,.86,.16,.91,dx,.82,.08,'#9aa68f');scene.add(g);block(x,z,Math.abs(Math.cos(angle))>.7?3.2:1.2,Math.abs(Math.cos(angle))>.7?1.2:3.2);
  }
  function table(x,z,w,d,color=palette.oak){rounded(scene,w,.16,d,x,1,z,color,.25);for(const dx of [-w*.32,w*.32])cube(scene,.12,.9,d*.65,x+dx,.51,z,'#606a65');block(x,z,w,d);}
  function rack(x,z){cube(scene,1.2,2.8,1.05,x,1.5,z,'#293940');cube(scene,1.04,2.55,.04,x,1.5,z+.55,'#15262c');for(let i=0;i<8;i++){cube(scene,.94,.2,.07,x,.4+i*.29,z+.59,'#3e5158');for(let n=0;n<3;n++)cube(scene,.035,.035,.02,x-.34+n*.11,.43+i*.29,z+.64,n===2?'#bd9b61':'#82bcaa');}block(x,z,1.2,1.05);}
  function windowPanel(x,z,w,angle=0){
    const g=new T.Group();g.position.set(x,0,z);g.rotation.y=angle;
    cube(g,w,1.35,.045,0,2.28,0,'#d8e0dc');
    for(const dx of [-w/2,0,w/2])cube(g,.07,1.48,.10,dx,2.28,.055,'#faf9f1');
    for(const y of [1.56,3])cube(g,w+.1,.07,.12,0,y,.055,'#faf9f1');
    cube(g,w+.18,.08,.28,0,1.53,.12,'#f7f4eb');scene.add(g);
  }
  function artwork(x,z,tone,angle=0){
    const g=new T.Group();g.position.set(x,2.35,z);g.rotation.y=angle;
    cube(g,.9,1.1,.06,0,0,0,'#d1b997');cube(g,.79,.99,.018,0,0,.045,'#f7f0e3');
    const disk=new T.Mesh(shape('artdisk',()=>new T.CircleGeometry(.24,20)),mat(tone));disk.position.set(.06,.13,.061);g.add(disk);
    cube(g,.42,.12,.015,-.08,-.25,.062,'#b8bca3');scene.add(g);
  }
  function easel(x,z){
    for(const dx of [-.45,.45])cube(scene,.055,1.9,.07,x+dx,1,z,'#c6a779');
    cube(scene,1.15,1.25,.055,x,1.6,z,'#f2eadb');cube(scene,.55,.6,.02,x+.12,1.7,z+.04,'#a0b7a0');
  }
  function studioLight(x,z){
    cyl(scene,.035,1.8,x,.96,z,'#87918a');
    for(let i=0;i<3;i++)cube(scene,.04,.055,.9,x,.15,z,'#87918a',i*Math.PI/3);
    const ring=new T.Mesh(new T.TorusGeometry(.3,.035,7,20),mat('#fff5d6'));ring.position.set(x,1.95,z);scene.add(ring);
  }

  // A continuous pale oak floor surrounds the quiet central atrium. Finishes
  // have distinct physical elevations; no room floor is coplanar with the base.
  rounded(scene,65,.45,45,0,-.24,0,'#d6cab1',.45);
  floor(0,0,64,44,'#dfbf8f','wood',.055);
  floor(0,1,36,20,'#eeece8','tile',.10);
  wall('x',0,-22,64,{height:3.45,glass:false});wall('z',-32,0,44,{height:3.45,glass:false});
  // Near edges stay open in the dollhouse view, with a low architectural curb.
  cube(scene,64,.2,.18,0,.15,22,'#eee9dc');cube(scene,.18,.2,44,32,.15,0,'#eee9dc');
  for(const x of [-28,-20,-12,-4,4,12,20,28])windowPanel(x,-21.84,2.8);
  for(const z of [-17,-9,-1,7,15])windowPanel(-31.84,z,2.8,Math.PI/2);
  for(const [x,color] of [[-24,'#a2a2bc'],[-8,'#cdac81'],[8,'#95b3a4'],[24,'#b6a1b5']])artwork(x,-21.82,color);

  // Back wing: four clear rooms, each with its own equipment and generous aisle.
  room(-23.75,-15.5,14.5,11,'Research lab',{open:['north'],color:'#9baa91'});
  station('Research',-27,-19,0,'analytics');station('Research',-21,-19,0);
  table(-25,-13,2.5,1.25,'#f3ecdf');cube(scene,.5,.24,.6,-25,1.22,-13,'#c7d5c3');plant(-18.3,-20.6,.9);

  room(-9.5,-15.5,14,11,'Data & Analytics',{open:['north'],color:'#b5a47d'});
  station('Data & Analytics',-12,-19,0,'analytics');station('Data & Analytics',-7,-19,0,'analytics');
  shelf(-13,-10.8,2.4);plant(-4.5,-20.4,.9);

  room(7.5,-15.5,20,11,'Software Development',{open:['north'],color:'#8fa9a0'});
  for(const x of [1,6,11])station('Software Development',x,-19,0,'tech');
  station('Software Development',3,-12.8,Math.PI,'tech');station('Software Development',11,-12.8,Math.PI,'tech');
  plant(15.5,-20.4,.9);

  room(24.25,-15.5,13.5,11,'Design',{open:['north'],color:'#c0a0a0'});
  station('Design',21.5,-19,0,'design');station('Design',27,-19,0,'design');
  easel(28.5,-12);table(22,-12.5,2.6,1.4,'#f4ead8');cube(scene,1.2,.025,.8,22,1.105,-12.5,'#cbd6c2');plant(30,-20.4,.9);

  // West wing: product planning, QA, and a separate media production studio.
  room(-25,-4.75,12,10.5,'Product',{door:'east',open:['west','north'],color:'#a7b49b'});
  station('Product',-28,-7.2,0);station('Product',-23,-7.2,0);
  floor(-25,-2.5,6,2.4,'#f2eee3','carpet',.11);plant(-30,-.9,.85);
  room(-25,6,12,11,'QA lab',{door:'east',open:['west'],color:'#b4baa4'});
  station('__qa',-28,2.7,0,'tech');station('__qa',-23,2.7,0,'tech');
  table(-25,8.5,2.4,1.2,'#f6f1e7');for(let i=0;i<3;i++)cube(scene,.3,.04,.5,-25.7+i*.7,1.11,8.5,['#b8ccc1','#d0b9a0','#c1b9cd'][i]);
  plant(-30,9.6,.9);
  room(-25,16.25,12,9.5,'Video studio',{door:'east',open:['west','south'],color:'#bba5b6'});
  station('__video',-28,13.7,0,'design');station('Content',-23,13.7,0,'design');
  studioLight(-29,19);studioLight(-23,19);cyl(scene,.035,1.2,-26, .7,18.5,'#67736e');cube(scene,.55,.3,.35,-26,1.4,18.5,'#525f59');

  // East wing: server racks and an occupied DevOps console, then the creative lab.
  room(25,-4.75,12,10.5,'Server room',{door:'west',open:['north'],color:'#94a7a3'});
  floor(25,-4.75,11.6,10.1,'#d1d6d3','tile',.105);
  [22,24,26].forEach(x=>rack(x,-7.5));station('__server',27.5,-3,Math.PI/2,'server');
  room(25,6,12,11,'Creative studio',{door:'west',open:['south'],color:'#c2af8c'});
  station('Content studio',23,3,0,'design');station('Content studio',28,3,0,'design');
  shelf(29.9,8,3.4,Math.PI/2);easel(22,8.8);plant(30,1.8,.85);

  // Near wing: a shared coffee lounge, campaigns, support and operations.
  room(-10.25,16.25,15.5,9.5,'Coffee corner',{door:'north',open:['south'],offset:3,color:'#b1b99d'});
  cube(scene,5,.85,.9,-14,.52,13.1,'#dddacb');rounded(scene,5.1,.09,1,-14,1,13.1,'#f4eee0');block(-14,13.1,5.1,1);
  cube(scene,.62,.55,.55,-15,1.32,13.1,'#62706a');cyl(scene,.09,.15,-14.2,1.15,13.2,'#e5d3b2');
  floor(-12,18.3,7,4.2,'#f0ecdf','carpet',.11);sofa(-13,20,0,'#a9bca6');
  table(-12,17.8,2,1.1,'#e4cc9f');cyl(scene,.14,.18,-12,1.18,17.8,'#f4eddd');plant(-17,20.3,.85);
  const coffeeSeats=[{x:-10,z:19.5},{x:-8,z:19.5},{x:-6,z:19.5},{x:-6,z:17},{x:-8,z:17},{x:-10,z:16},
    {x:-6,z:14.5},{x:-8,z:14.5},{x:-10,z:14.5},{x:-6,z:12},{x:-8,z:12},{x:-10,z:11},{x:-12,z:11},{x:-14,z:11},{x:-16,z:11}];

  room(5,16.25,15,9.5,'Growth & campaigns',{door:'north',open:['south'],color:'#c0a789'});
  station('Advertising',1,14.3,0,'analytics');station('Growth & Marketing',6,14.3,0,'analytics');
  station('Growth & Marketing',9.5,19.3,Math.PI,'analytics');plant(10.8,13.2,.8);shelf(1,20.6,3);
  room(17.5,16.25,10,9.5,'Customer Support',{door:'north',open:['south'],color:'#acbfa9'});
  station('Customer Support',17.5,15.2,0,'support');plant(14.1,20,.8);
  room(26.75,16.25,8.5,9.5,'Operations',{door:'north',open:['south'],color:'#b3b2a0'});
  station('Operations',27,15.2,0);shelf(29.8,19,2.3,Math.PI/2);

  // Central meeting hub remains open. The manager stands on a quiet circular
  // dais; workers use the surrounding walkable space for team gatherings.
  const inlay=new T.Mesh(new T.CircleGeometry(4.1,64),mat('#e6e2e9'));inlay.rotation.x=-Math.PI/2;inlay.position.set(0,.135,1);inlay.receiveShadow=true;scene.add(inlay);
  const hub=new T.Mesh(new T.CylinderGeometry(1.65,1.75,.12,64),mat('#dedbea'));hub.position.set(0,.22,1);hub.receiveShadow=true;scene.add(hub);
  const hubRing=new T.Mesh(new T.TorusGeometry(1.68,.025,8,64),mat('#b9adcf'));hubRing.rotation.x=Math.PI/2;hubRing.position.set(0,.30,1);scene.add(hubRing);
  stations.set('Executive',[{x:0,z:1,lookX:0,lookZ:5,kind:'standing',height:.28}]);
  const meetingSeats=Array.from({length:15},(_,i)=>({x:Math.cos(i*Math.PI*2/15)*4.7,z:1+Math.sin(i*Math.PI*2/15)*4.7}));
  label('Team hub',0,7.2,'#b6abc5',1);
  table(-12,-4,3.4,1.5,'#f3eee3');chair(scene,-12,-2.5,0,'#bdc7b0');chair(scene,-12,-5.5,Math.PI,'#bdc7b0');
  table(11,5,3.4,1.5,'#f3eee3');chair(scene,11,6.5,0,'#bdc7b0');chair(scene,11,3.5,Math.PI,'#bdc7b0');
  for(const [x,z] of [[-17.5,-8.5],[-17.5,9.8],[17.5,-8.5],[17.5,9.8]])plant(x,z,.95);
  return {labels,stations,obstacles,meetingSeats,coffeeSeats,meetingCenter:{x:0,z:1},coffeeCenter:{x:-10,z:17},bounds:{minX:-31.5,maxX:31.5,minZ:-21.5,maxZ:21.5}};
}

export function officeStationKey(person) {
  if(person.department==='Software Development'){
    if(/devops|infrastructure/i.test(person.role||''))return '__server';
    if(/qa|quality|test/i.test(person.role||''))return '__qa';
  }
  if(person.department==='Content'&&/video/i.test(person.role||''))return '__video';
  return person.department;
}

// Four-way grid navigation uses the actual wall and furniture footprints.
// Paths run through door openings; a failed route never cuts through a wall.
export function findOfficePath(layout, from, to) {
  const step=.5, b=layout.bounds, width=Math.round((b.maxX-b.minX)/step)+1, height=Math.round((b.maxZ-b.minZ)/step)+1;
  if(!layout.walkGrid){const cells=new Uint8Array(width*height);for(let j=0;j<height;j++)for(let i=0;i<width;i++){const x=b.minX+i*step,z=b.minZ+j*step;cells[j*width+i]=layout.obstacles.some(o=>x>=o.minX&&x<=o.maxX&&z>=o.minZ&&z<=o.maxZ)?0:1;}layout.walkGrid=cells;}
  const grid=layout.walkGrid;
  const nearest=(p)=>{let best=-1,dist=Infinity;const cx=Math.round((p.x-b.minX)/step),cz=Math.round((p.z-b.minZ)/step);for(let dz=-4;dz<=4;dz++)for(let dx=-4;dx<=4;dx++){const x=cx+dx,z=cz+dz;if(x<0||x>=width||z<0||z>=height)continue;const id=z*width+x,d=(b.minX+x*step-p.x)**2+(b.minZ+z*step-p.z)**2;if(grid[id]&&d<dist){best=id;dist=d;}}return best;};
  const start=nearest(from),end=nearest(to);if(start<0||end<0)return [];
  const previous=new Int32Array(grid.length).fill(-1),queue=new Int32Array(grid.length);let head=0,tail=1;queue[0]=start;previous[start]=start;
  while(head<tail&&previous[end]===-1){const id=queue[head++],x=id%width,z=Math.floor(id/width);for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]){const nx=x+dx,nz=z+dz,n=nz*width+nx;if(nx<0||nx>=width||nz<0||nz>=height||!grid[n]||previous[n]!==-1)continue;previous[n]=id;queue[tail++]=n;}}
  if(previous[end]===-1)return [];
  const path=[];for(let id=end;;id=previous[id]){path.push({x:b.minX+(id%width)*step,z:b.minZ+Math.floor(id/width)*step});if(id===start)break;}path.reverse();
  return path.filter((p,i)=>i===0||i===path.length-1||p.x-path[i-1].x!==path[i+1].x-p.x||p.z-path[i-1].z!==path[i+1].z-p.z);
}
