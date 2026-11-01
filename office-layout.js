// Spatial layout, furniture and circulation share coordinates so the visible
// architecture and employee destinations cannot drift apart.
export function createOfficeInterior(T, scene) {
  const labels = [], obstacles = [], stations = new Map(), materials = new Map(), geometries = new Map();
  const palette = { wall:'#d9d1c2', edge:'#a69b87', oak:'#b58b5b', dark:'#303c3d', sage:'#6f887b', clay:'#ae7c64', linen:'#e4dccb' };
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
  function floor(x,z,w,d,color,pattern='carpet') {
    const canvas=document.createElement('canvas');canvas.width=128;canvas.height=128;const c=canvas.getContext('2d');c.fillStyle=color;c.fillRect(0,0,128,128);
    // Deterministic material grain, shared by matching floor finishes.
    let seed=73;for(let i=0;i<500;i++){seed=(seed*1664525+1013904223)>>>0;const px=seed%128;seed=(seed*1664525+1013904223)>>>0;const py=seed%128;c.fillStyle=i%2?'#ffffff06':'#00000006';c.fillRect(px,py,pattern==='wood'?20:2,1);}
    if(pattern==='tile'){c.strokeStyle='#ffffff28';c.strokeRect(0,0,128,128);}
    if(pattern==='wood'){c.strokeStyle='#00000018';for(let n=0;n<128;n+=32){c.beginPath();c.moveTo(n,0);c.lineTo(n,128);c.stroke();}}
    const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;texture.wrapS=texture.wrapT=T.RepeatWrapping;texture.repeat.set(w/3,d/3);
    const material=new T.MeshStandardMaterial({map:texture,roughness:.94});cube(scene,w,.08,d,x,.04,z,material).castShadow=false;
  }
  function label(text,x,z,color=palette.sage,priority=2){labels.push({text,color,priority,position:new T.Vector3(x,3.9,z),element:null,copy:null});}
  function wall(axis,x,z,length,{height=3.1,glass=false}={}) {
    if(length<=0)return;
    const w=axis==='x'?length:.23,d=axis==='x'?.23:length;
    cube(scene,w,height,d,x,height/2+.1,z,palette.wall);
    cube(scene,w+.06,.09,d+.06,x,height+.14,z,palette.edge);
    cube(scene,w+.02,.12,d+.02,x,.18,z,'#817a6b');block(x,z,w,d);
    if(glass){const paneMat=new T.MeshStandardMaterial({color:'#b5cbc6',transparent:true,opacity:.25,roughness:.15,depthWrite:false});cube(scene,w,1.55,d,x,height+.92,z,paneMat).castShadow=false;}
  }
  function doorway(axis,x,z,length,doorOffset=0,{height=3.1,glass=false,gap=3}={}) {
    const start=-length/2,end=length/2,a=doorOffset-gap/2,b=doorOffset+gap/2;
    const part=(lo,hi)=>wall(axis,x+(axis==='x'?(lo+hi)/2:0),z+(axis==='z'?(lo+hi)/2:0),hi-lo,{height,glass});part(start,a);part(b,end);
    const dx=x+(axis==='x'?doorOffset:0),dz=z+(axis==='z'?doorOffset:0);
    for(const v of [-gap/2,gap/2])cube(scene,.13,3,.13,dx+(axis==='x'?v:0),1.6,dz+(axis==='z'?v:0),'#746d5f');
    cube(scene,axis==='x'?gap+.13:.13,.13,axis==='z'?gap+.13:.13,dx,3.16,dz,'#746d5f');
    // Open glass leaf folds against the jamb, keeping the passage clear.
    const door=new T.Group();door.position.set(dx+(axis==='x'?-gap/2:0),.1,dz+(axis==='z'?-gap/2:0));door.rotation.y=axis==='x'?-Math.PI/2:Math.PI;
    const glassMat=new T.MeshStandardMaterial({color:'#b4c7bf',transparent:true,opacity:.24,roughness:.15,depthWrite:false});
    cube(door,gap*.7,2.72,.055,gap*.35,1.4,0,glassMat).castShadow=false;
    cube(door,.05,.55,.075,gap*.61,1.35,.1,'#5f6967');scene.add(door);
  }
  function room(x,z,w,d,title,{door='south',offset=0,color='#83867b',finish='carpet',glass=false}={}) {
    floor(x,z,w,d,color,finish);
    const faces=[['north','x',x,z-d/2,w],['south','x',x,z+d/2,w],['west','z',x-w/2,z,d],['east','z',x+w/2,z,d]];
    for(const [side,axis,wx,wz,len] of faces){const height=side==='south'?1.25:3.1;if(side===door)doorway(axis,wx,wz,len,offset,{height,glass:glass&&side==='south'});else wall(axis,wx,wz,len,{height});}
    if(title)label(title,x,z+d/2-1,color,3);
  }
  function plant(x,z,size=1) {
    const g=new T.Group();g.position.set(x,0,z);cyl(g,.35,.65,0,.38,0,'#d4cbbb',.43);
    for(let i=0;i<9;i++){const a=i*2.399;const leaf=new T.Mesh(shape('leaf',()=>new T.SphereGeometry(1,8,6)),mat(i%2?'#647b55':'#87976c'));leaf.scale.set(.13,.56,.23);leaf.position.set(Math.cos(a)*.24,.95+i%3*.16,Math.sin(a)*.24);leaf.rotation.z=Math.cos(a)*.5;leaf.rotation.x=Math.sin(a)*.5;g.add(leaf);}g.scale.setScalar(size);scene.add(g);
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
  function monitor(parent,x,z,width=1.25,kind='code',angle=0) {
    const g=new T.Group();g.position.set(x,1.2,z);g.rotation.y=angle;rounded(g,width,.81,.09,0,.48,0,'#303a3e',.055);
    cube(g,width-.1,.68,.012,0,.48,.055,screenMaterial(kind)).castShadow=false;cyl(g,.045,.32,0,.0,0,'#647071');rounded(g,.43,.045,.29,0,-.14,.04,'#647071',.06);parent.add(g);
  }
  function station(dept,x,z,angle=0,kind='standard') {
    const g=new T.Group();g.position.set(x,0,z);g.rotation.y=angle;const wide=kind==='design'||kind==='executive'?3.7:3.1;
    rounded(g,wide,.14,1.5,0,1.08,0,kind==='tech'?'#a6afa7':palette.oak);
    for(const dx of [-wide/2+.25,wide/2-.25]){cube(g,.12,1,.95,dx,.52,0,'#646e69');cube(g,.7,.07,.95,dx,.1,0,'#646e69');}
    cube(g,.7,.77,.8,wide/2-.6,.52,-.1,'#d6d4c7');for(let i=0;i<3;i++)cube(g,.47,.035,.025,wide/2-.6,.3+i*.23,.315,'#7a827a');
    if(kind==='tech'||kind==='server'){monitor(g,-.67,-.41,1.18,'code',.08);monitor(g,.67,-.41,1.18,'code',-.08);cube(g,.38,.8,.63,-wide/2+.45,.5,-.13,'#35464c');cube(g,.025,.52,.04,-wide/2+.23,.53,.21,'#779c95');}
    else monitor(g,-.15,-.44,kind==='design'?1.75:1.35,kind==='design'?'design':kind==='analytics'?'analytics':'code');
    rounded(g,1,.045,.36,0,1.18,.36,'#455251',.04);rounded(g,.16,.065,.25,.76,1.19,.34,'#465653',.06);
    if(kind==='design'){const tablet=cube(g,.8,.065,.58,1.16,1.2,.17,'#37494d');tablet.rotation.x=-.13;cube(g,.04,.035,.5,1.55,1.25,.2,'#d2c4ae');}
    if(kind==='support'){const ring=new T.Mesh(new T.TorusGeometry(.18,.025,7,16,Math.PI),mat('#383f40'));ring.position.set(.96,1.38,-.25);g.add(ring);for(const dx of [.78,1.14])cube(g,.09,.17,.1,dx,1.28,-.25,'#30383a');}
    cube(g,.38,.035,.46,-1.12,1.18,.25,'#e8e2d3');cube(g,.32,.025,.39,-1.08,1.21,.25,'#b8b9a3');cyl(g,.1,.19,.94,1.26,.48,'#c4ad8a');
    chair(g,0,1.55,0);scene.add(g);
    // Desk collision bounds rotate with the workstation.
    const horizontal=Math.abs(Math.cos(angle))>.7;block(x,z,horizontal?wide:1.5,horizontal?1.5:wide);
    const seat={x:x+Math.sin(angle)*1.55,z:z+Math.cos(angle)*1.55,lookX:x,lookZ:z,kind};
    if(!stations.has(dept))stations.set(dept,[]);stations.get(dept).push(seat);return seat;
  }
  function shelf(x,z,w=3,angle=0) {
    const g=new T.Group();g.position.set(x,0,z);g.rotation.y=angle;cube(g,w,2.35,.4,0,1.25,0,'#79634a');
    for(let row=0;row<3;row++){cube(g,w,.09,.53,0,.5+row*.7,.06,'#bd9e75');for(let i=0;i<Math.floor(w/.3)-1;i++){cube(g,.19,.4+(i%2)*.09,.28,-w/2+.3+i*.3,.75+row*.7,.12,['#7c8d81','#c3ad85','#646f7b','#ae8371'][i%4]);}}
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
  function windowPanel(x,z,w,angle=0){const g=new T.Group();g.position.set(x,0,z);g.rotation.y=angle;cube(g,w,1.8,.10,0,2,0,'#a7b9b8');for(let i=0;i<12;i++)cube(g,w,.035,.16,0,1.18+i*.14,.1,'#e7e1d3');for(const dx of [-w/2,0,w/2])cube(g,.07,1.9,.17,dx,2,.12,'#726f64');scene.add(g);}

  // Building envelope: reception at the near-left entrance; service rooms
  // cluster beside the teams that use them rather than around an arbitrary grid.
  cube(scene,64,.55,48,0,-.3,0,'#a89f8e');floor(0,0,63.7,47.7,'#aaa392','wood');
  wall('x',0,-24,64);wall('z',-32,0,48);wall('z',32,0,48,{height:1.3});doorway('x',0,24,64,-25,{height:1.3,gap:3.6});
  [-25,-17,-9,-1,8,16,25].forEach(x=>windowPanel(x,-23.84,5.4));[-17,-8,3,15].forEach(z=>windowPanel(-31.84,z,5,Math.PI/2));

  room(-24,-15,14,14,'Executive',{door:'east',offset:2,color:'#a49b86',finish:'wood'});
  station('Executive',-25,-17,0,'executive');sofa(-27,-10,0,'#728274');chair(scene,-22,-14,Math.PI);shelf(-29.6,-20.7,3.8);board(-20.6,-21.7,2.4);plant(-29.8,-9.4,1.15);

  room(-8,-17,14,12,'Conference',{door:'south',offset:2,color:'#848a82',glass:true});
  table(-8,-17,7.8,2.3);const meetingSeats=[];
  for(const dx of [-2.8,-.9,.9,2.8]){chair(scene,-8+dx,-14.6,Math.PI);chair(scene,-8+dx,-19.4,0);meetingSeats.push({x:-8+dx,z:-14.6},{x:-8+dx,z:-19.4});}
  for (const x of [-13.2,-2.8]) for (const z of [-20,-17,-14]) meetingSeats.push({x,z});
  meetingSeats.push({x:-8,z:-21.5});
  monitor(scene,-8,-22.6,3.8,'analytics');board(-12.2,-22.7,2);plant(-2.7,-20.8,1.05);

  room(18,-14,25,16,'Software Development',{door:'south',offset:-6,color:'#727f80',glass:true});
  // The server annex is reached only from the development room.
  floor(26,-16,9,12,'#3f5359','tile');doorway('z',21.5,-16,12,2,{height:1.35,glass:true,gap:2.6});wall('x',26,-10,9,{height:1.3});
  label('Server room',26,-12,'#608d89',4);[23.2,25.4,27.6,29.4].forEach(x=>rack(x,-20.8));
  cube(scene,2.2,.55,.6,28,2.65,-21.65,'#d0d8d4');station('__server',27,-15.8,0,'server');
  station('Software Development',9,-18,0,'tech');station('Software Development',14,-18,0,'tech');station('Software Development',17.7,-10.3,Math.PI/2,'tech');board(13,-21.8,4.5);shelf(7,-10,2.4,Math.PI/2);plant(19.7,-7.8,1.1);

  room(-24,4,14,13,'Design',{door:'east',offset:0,color:'#b5a58b',finish:'wood'});
  station('Design',-27,1,0,'design');station('Design',-21,1,0,'design');board(-24,-2.3,5,0,'swatches');
  // Drafting table, drawing tools, easel and material library.
  const draft=cube(scene,3.4,.12,1.6,-26,1.1,7.5,'#d5c6a9');draft.rotation.x=-.16;for(const dx of [-1.3,1.3])cube(scene,.12,1,.9,-26+dx,.5,7.5,'#706b5c');
  cube(scene,1.7,.025,1.05,-26,1.23,7.5,'#eee9da');block(-26,7.5,3.4,1.6);
  for(const dx of [-.55,.55])cube(scene,.065,2.2,.075,-20+dx,1.1,7.4,'#9f7f58');cube(scene,1.5,1.5,.08,-20,1.7,7.4,'#eee2ce');cube(scene,.8,.75,.02,-20,1.8,7.46,'#8a9e92');plant(-30,8.7,1.1);

  room(24,6,13,19,'Content studio',{door:'west',offset:0,color:'#9b8f86'});
  station('Content',21,0,0,'design');station('Content',27,0,0,'design');station('Content studio',27,4.5,0,'design');
  cube(scene,7,2.8,.15,24,1.5,12.7,'#a6b1a0');sofa(24,11.5,0,'#b18b73');
  for(const x of [20,28]){cyl(scene,.045,2.3,x,1.2,9,'#444e4e');cyl(scene,.42,.07,x,.1,9,'#444e4e');const ring=new T.Mesh(new T.TorusGeometry(.48,.06,8,24),mat('#e6ddbf'));ring.position.set(x,2.4,9);scene.add(ring);}
  cyl(scene,.04,1.6,24,.85,7.2,'#47514f');cube(scene,.7,.4,.38,24,1.75,7.2,'#354347');const lens=cyl(scene,.17,.2,24,1.75,7.5,'#71868b');lens.rotation.x=Math.PI/2;plant(29.2,13.7,.95);shelf(29.8,4,3,Math.PI/2);

  // Open team islands occupy the heart of the office. Related roles share
  // furniture, while their equipment and muted upholstery distinguish them.
  floor(-8,5,16,20,'#8d9184');floor(2,0,9,8,'#838f8c');
  station('Product',-12,-.3,0);station('Research',-7,-.3,0);station('Product',-12,3.5,Math.PI);station('Research',-7,3.5,Math.PI);
  label('Product & research',-9.5,5.4,'#778a7c');board(-14.6,-1.7,2.2);shelf(-15,5.2,2.4,Math.PI/2);
  station('Data & Analytics',1,-.6,0,'analytics');station('Data & Analytics',5,-.6,0,'analytics');label('Data & Analytics',3,2.6,'#6a8885');
  station('Customer Support',-12,9,0,'support');station('Customer Support',-7,9,0,'support');label('Customer Support',-9.5,12.8,'#a18c70');
  station('Operations',-1,9,0);station('Operations',3,9,0);label('Operations',1,12.8,'#89977e');

  // Central kitchen faces the shared circulation space, not a detached corner.
  floor(11,7,9,12,'#c8bca4','tile');wall('z',15.7,7,12,{height:1.45});wall('x',11,1,9,{height:1.35});label('Break room',11,11.7,'#8b987b',3);
  cube(scene,6.4,.95,.9,11, .6,1.8,'#728775');rounded(scene,6.6,.11,1.05,11,1.13,1.8,'#dbd5c4');block(11,1.8,6.6,1.05);
  for(let i=0;i<5;i++){cube(scene,.025,.78,.025,8.4+i*1.3,.63,2.28,'#566f60');cube(scene,.3,.025,.04,8.8+i*1.3,.9,2.3,'#c8c6b3');}
  cube(scene,1.25,2.3,1.1,14.5,1.25,4,'#cbd0c7');block(14.5,4,1.25,1.1);cube(scene,.75,.65,.6,8.8,1.5,1.8,'#3a4845');cyl(scene,.12,.2,9.8,1.3,2,'#ded8c3');
  rounded(scene,3.7,.17,1.5,10.6,1.2,6,'#ad8a5d');cube(scene,3.3,1.05,1.2,10.6,.65,6,'#8b9a83');block(10.6,6,3.7,1.5);
  const coffeeSeats=[{x:9,z:9},{x:12,z:9},{x:8.1,z:6},{x:13.1,z:6}];coffeeSeats.forEach(s=>chair(scene,s.x,s.z,Math.PI,'#9caa8d'));
  for (const x of [7.1,10.5,13.5]) for (const z of [10.6,12.2,13.8]) coffeeSeats.push({x,z});
  coffeeSeats.push({x:7.2,z:4},{x:7.2,z:8});plant(14.8,11.7,.85);

  // Marketing shares a large project bench beside a campaign wall.
  floor(7,18,19,9,'#9e9889');station('Advertising',1,16.3,0,'analytics');station('Growth & Marketing',6,16.3,0,'analytics');station('Growth & Marketing',11,16.3,0,'analytics');
  label('Growth & campaigns',6,20.5,'#9c7e68');board(6,14.3,5.8);shelf(14.8,19.5,2.6,Math.PI/2);

  // Reception is anchored to the entrance, with an L-shaped counter and
  // visitor seating. Plants mark corners and furniture ends only.
  floor(-24,18,14,11,'#c3af8e','wood');rounded(scene,5,.18,1.5,-25,1.35,16,'#d7c9ad');cube(scene,4.7,1.2,1.25,-25,.7,16,'#927859');rounded(scene,1.4,.18,3.6,-27,1.35,17.1,'#d7c9ad');block(-25,16,5,1.5);block(-27,17.1,1.4,3.6);monitor(scene,-24,16,1.1);chair(scene,-25,18);label('Reception',-25,20.7,'#a98a66',3);
  plant(-30,21,1.2);plant(-19,15,1.1);floor(-11,19,11,8,'#aeb19e');sofa(-12,21,0);sofa(-15.5,18,Math.PI/2);table(-11.5,18.1,2.6,1.6,'#b6a17c');cyl(scene,.2,.35,-11.5,1.25,18.1,'#ddd4bd');
  // Restrooms and utility storage form one service block beside the studio.
  room(25,20,12,7,'Restrooms',{door:'west',offset:0,color:'#b8bcb1',finish:'tile'});wall('z',25,20.8,5.4,{height:1.3});
  for(const x of [22,28]){rounded(scene,.85,.4,1.15,x,.4,21.4,'#ece9df');cube(scene,.85,.85,.3,x,.65,21.9,'#e5e4da');rounded(scene,1.5,.16,.65,x,1.05,18.2,'#e9e6d8');cube(scene,1.4,1,.05,x,1.9,17.98,'#9bb2ad');block(x,21.4,1,1.2);}
  plant(-15,-7.2,1.2);plant(3.7,-7.1,1.05);plant(16,15.6,1.1);
  return {labels,stations,obstacles,meetingSeats,coffeeSeats,bounds:{minX:-31.5,maxX:31.5,minZ:-23.5,maxZ:23.5}};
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
