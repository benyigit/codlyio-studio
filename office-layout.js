// Spatial layout, furniture and circulation share coordinates so the visible
// architecture and employee destinations cannot drift apart. The floor follows
// a classic mid-size branch office: elevator lobby with the company sign and
// reception, glass-fronted manager and conference rooms, engineering with its
// server room and a kitchen along the back; a room per team between two
// corridors; studios, support, restroom and focus booths along the front; and
// the design annex with its lounge on the east side.
export function createOfficeInterior(T, scene) {
  const labels = [], obstacles = [], stations = new Map(), materials = new Map(), geometries = new Map(), screens = new Map(), blinkers = [];
  const world = new T.Group(); scene.add(world);
  let seed = 20261102; const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const C = { wall:'#ece1cb', cap:'#f8f4ea', base:'#d3c4a8', trim:'#f5f0e6', door:'#c4854a', oak:'#d8b07a', walnut:'#6b4732', metal:'#5b5f64', steel:'#b4b8bc', black:'#2b2e32', ped:'#c8cac7', paper:'#f7f6f1' };
  const M = (color, rough = .8, extra = {}) => {
    const key = color + ':' + rough + ':' + JSON.stringify(extra);
    if (!materials.has(key)) materials.set(key, new T.MeshStandardMaterial(Object.assign({ color, roughness: rough }, extra)));
    return materials.get(key);
  };
  const asMat = (m) => typeof m === 'string' ? M(m) : m;
  const geo = (key, build) => { if (!geometries.has(key)) geometries.set(key, build()); return geometries.get(key); };
  const glass = M('#cfe3e6', .12, { transparent: true, opacity: .2, depthWrite: false }); glass.userData.noShadow = true;
  const glassDoor = M('#d7e8ea', .12, { transparent: true, opacity: .32, depthWrite: false }); glassDoor.userData.noShadow = true;
  function add(p, geometry, m, x, y, z) { const mesh = new T.Mesh(geometry, asMat(m)); mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; p.add(mesh); return mesh; }
  function box(p, w, h, d, x, y, z, m, ry = 0) { const mesh = add(p, geo(`b${w}:${h}:${d}`, () => new T.BoxGeometry(w, h, d)), m, x, y, z); mesh.rotation.y = ry; return mesh; }
  function cyl(p, r, h, x, y, z, m, rt = r, seg = 18) { return add(p, geo(`c${r}:${rt}:${h}:${seg}`, () => new T.CylinderGeometry(rt, r, h, seg)), m, x, y, z); }
  function ball(p, r, x, y, z, m, sx = 1, sy = 1, sz = 1, seg = 12) { const mesh = add(p, geo(`s${r}:${seg}`, () => new T.SphereGeometry(r, seg, Math.max(6, seg * .7 | 0))), m, x, y, z); mesh.scale.set(sx, sy, sz); return mesh; }
  function torus(p, r, t, x, y, z, m, arc = Math.PI * 2) { return add(p, geo(`t${r}:${t}:${arc}`, () => new T.TorusGeometry(r, t, 6, 16, arc)), m, x, y, z); }
  function rbox(p, w, h, d, x, y, z, m, r = .06) {
    r = Math.min(r, w / 2 - .001, d / 2 - .001);
    const geometry = geo(`r${w}:${h}:${d}:${r}`, () => {
      const s = new T.Shape(); s.moveTo(-w/2+r, -d/2); s.lineTo(w/2-r, -d/2); s.quadraticCurveTo(w/2, -d/2, w/2, -d/2+r); s.lineTo(w/2, d/2-r); s.quadraticCurveTo(w/2, d/2, w/2-r, d/2); s.lineTo(-w/2+r, d/2); s.quadraticCurveTo(-w/2, d/2, -w/2, d/2-r); s.lineTo(-w/2, -d/2+r); s.quadraticCurveTo(-w/2, -d/2, -w/2+r, -d/2);
      const g = new T.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 4 }); g.rotateX(-Math.PI / 2); g.translate(0, -h / 2, 0); return g;
    });
    return add(p, geometry, m, x, y, z);
  }
  function grp(x, z, a = 0, p = world, y = 0) { const g = new T.Group(); g.position.set(x, y, z); g.rotation.y = a; p.add(g); return g; }
  const block = (x, z, w, d) => obstacles.push({ minX: x - w/2 - .22, maxX: x + w/2 + .22, minZ: z - d/2 - .22, maxZ: z + d/2 + .22 });
  const blockGroup = (g, w, d) => { const turned = Math.abs(Math.sin(g.rotation.y)) > .7; block(g.position.x, g.position.z, turned ? d : w, turned ? w : d); };
  function label(text, x, z, color, priority = 2) { labels.push({ text, color, priority, position: new T.Vector3(x, 2.6, z), element: null, copy: null }); }
  function canvasTexture(w, h, draw, repeat) {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const c = cv.getContext('2d'); draw(c, w, h);
    const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
    if (repeat) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
    t.userData = { canvas: cv, context: c }; return t;
  }

  // Floors -------------------------------------------------------------------
  function floor(x, z, w, d, color, pattern = 'carpet', top = .09) {
    const size = { mat: w, carpet: 3, wood: 3.2, tile: 1.6, stone: 2.4, raised: 1.2, rug: w, plain: 4 }[pattern] || 3;
    const texture = canvasTexture(128, 128, (c) => {
      c.fillStyle = color; c.fillRect(0, 0, 128, 128);
      let s = 91; const r = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) % 128;
      if (pattern === 'carpet') for (let i = 0; i < 1400; i++) { c.fillStyle = i % 3 ? '#ffffff0d' : '#0000000f'; c.fillRect(r(), r(), 1, 1 + (i % 2)); }
      if (pattern === 'tile') { c.strokeStyle = '#00000018'; c.lineWidth = 2; for (const v of [0, 64]) { c.beginPath(); c.moveTo(v, 0); c.lineTo(v, 128); c.moveTo(0, v); c.lineTo(128, v); c.stroke(); } c.fillStyle = '#ffffff10'; c.fillRect(0, 0, 64, 64); c.fillRect(64, 64, 64, 64); }
      if (pattern === 'stone') { for (let i = 0; i < 260; i++) { c.fillStyle = i % 2 ? '#ffffff12' : '#00000008'; c.fillRect(r(), r(), 3, 2); } c.strokeStyle = '#0000001c'; c.lineWidth = 2; c.strokeRect(0, 0, 128, 128); }
      if (pattern === 'raised') { c.strokeStyle = '#00000030'; c.lineWidth = 3; c.strokeRect(1, 1, 126, 126); c.fillStyle = '#00000014'; for (let i = 0; i < 4; i++) c.fillRect(20 + i * 26, 60, 12, 6); }
      if (pattern === 'wood') { for (let row = 0; row < 8; row++) { c.fillStyle = row % 2 ? '#ffffff0c' : '#6b44200d'; c.fillRect(0, row * 16, 128, 16); c.fillStyle = '#5a3a1a22'; c.fillRect(0, row * 16, 128, 1); c.fillRect((row * 53) % 128, row * 16, 1, 16); } }
      if (pattern === 'mat') { for (let i = 0; i < 16; i++) { c.fillStyle = i % 2 ? '#ffffff0a' : '#0000001a'; c.fillRect(8, 8 + i * 7, 112, 3); } c.strokeStyle = '#00000040'; c.lineWidth = 6; c.strokeRect(3, 3, 122, 122); }
      if (pattern === 'rug') { c.strokeStyle = '#ffffff40'; c.lineWidth = 6; c.strokeRect(10, 10, 108, 108); c.strokeStyle = '#00000018'; c.lineWidth = 2; c.strokeRect(20, 20, 88, 88); }
    }, [Math.max(1, w / size), Math.max(1, d / size)]);
    const mesh = new T.Mesh(geo(`floor${w}:${d}`, () => new T.BoxGeometry(w, .035, d)), new T.MeshStandardMaterial({ map: texture, roughness: pattern === 'stone' || pattern === 'tile' ? .55 : .95 }));
    mesh.position.set(x, top - .0175, z); mesh.receiveShadow = true; mesh.userData.floorSurface = { x, z, w, d, top }; scene.add(mesh); return mesh;
  }

  // Screens: flat, unlit UI paintings so every workstation reads at a glance.
  function screenMat(kind) {
    if (screens.has(kind)) return screens.get(kind);
    const t = canvasTexture(256, 160, (c, w, h) => {
      const dark = ['code', 'terminal', 'grafana', 'video', 'lobby'].includes(kind);
      c.fillStyle = dark ? '#18222a' : '#f4f5f2'; c.fillRect(0, 0, w, h);
      c.fillStyle = dark ? '#26343d' : '#dfe3e2'; c.fillRect(0, 0, w, 12);
      ['#e46a5c', '#e7b84c', '#6cc07a'].forEach((col, i) => { c.fillStyle = col; c.fillRect(6 + i * 9, 4, 5, 5); });
      let s = kind.length * 977; const r = (n) => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) % n;
      if (kind === 'code') { c.fillStyle = '#121a20'; c.fillRect(0, 12, 46, h); for (let i = 0; i < 16; i++) { c.fillStyle = ['#8ec7e8', '#e5c07b', '#c49ae6', '#98c379', '#7f8c95'][r(5)]; c.fillRect(56 + r(4) * 10, 18 + i * 8.5, 30 + r(140), 4); } }
      else if (kind === 'terminal') { for (let i = 0; i < 17; i++) { c.fillStyle = i % 5 === 4 ? '#e7b84c' : '#6cd89a'; c.fillRect(8, 18 + i * 8, 20 + r(200), 3.5); } }
      else if (kind === 'grafana') { for (let p = 0; p < 4; p++) { const px = 6 + (p % 2) * 125, py = 18 + Math.floor(p / 2) * 70; c.fillStyle = '#212d36'; c.fillRect(px, py, 118, 64); c.strokeStyle = ['#6cd89a', '#e7b84c', '#6fb6f0', '#e46a5c'][p]; c.lineWidth = 2; c.beginPath(); for (let i = 0; i < 12; i++) c.lineTo(px + 6 + i * 10, py + 50 - r(34)); c.stroke(); } }
      else if (kind === 'video') { c.fillStyle = '#0d1418'; c.fillRect(40, 18, 176, 80); c.fillStyle = '#4fa86a'; c.fillRect(70, 30, 116, 58); c.fillStyle = '#e7d3b5'; c.beginPath(); c.arc(128, 52, 12, 0, 7); c.fill(); for (let i = 0; i < 4; i++) for (let j = 0; j < 6; j++) { c.fillStyle = ['#6fb6f0', '#c49ae6', '#e7b84c', '#6cd89a'][i]; c.fillRect(10 + j * 40 + r(8), 108 + i * 12, 26 + r(12), 8); } c.fillStyle = '#e46a5c'; c.fillRect(120, 104, 2, 52); }
      else if (kind === 'design') { c.fillStyle = '#e9e6df'; c.fillRect(0, 12, w, h); c.fillStyle = '#fff'; c.fillRect(40, 26, 110, 120); c.fillRect(162, 26, 80, 56); c.fillStyle = '#d98b6a'; c.fillRect(52, 40, 86, 52); c.fillStyle = '#5b7f73'; c.beginPath(); c.arc(202, 54, 18, 0, 7); c.fill(); c.fillStyle = '#2f3a40'; c.fillRect(52, 102, 60, 6); c.fillRect(52, 114, 80, 4); c.fillStyle = '#dcd8cf'; c.fillRect(0, 12, 28, h); }
      else if (kind === 'analytics' || kind === 'sheet') { if (kind === 'sheet') { c.strokeStyle = '#d3d8d6'; for (let i = 0; i < 14; i++) { c.beginPath(); c.moveTo(0, 22 + i * 10); c.lineTo(w, 22 + i * 10); c.stroke(); } for (let j = 0; j < 7; j++) { c.beginPath(); c.moveTo(j * 38, 12); c.lineTo(j * 38, h); c.stroke(); } c.fillStyle = '#5f9a7d'; c.fillRect(0, 12, w, 10); } else { for (let i = 0; i < 9; i++) { c.fillStyle = i % 2 ? '#6fb6f0' : '#5f9a7d'; const bh = 20 + r(70); c.fillRect(16 + i * 24, 150 - bh, 16, bh); } c.strokeStyle = '#d98b6a'; c.lineWidth = 2; c.beginPath(); for (let i = 0; i < 10; i++) c.lineTo(10 + i * 26, 70 - r(46)); c.stroke(); } }
      else if (kind === 'social') { for (let i = 0; i < 6; i++) { const px = 12 + (i % 3) * 80, py = 20 + Math.floor(i / 3) * 70; c.fillStyle = ['#f0b8a8', '#a8d0e6', '#c4e0b4', '#e8d49c', '#d5c2ec', '#f2c6d8'][i]; c.fillRect(px, py, 72, 46); c.fillStyle = '#c7cccb'; c.fillRect(px, py + 52, 50, 4); } }
      else if (kind === 'tickets' || kind === 'qa' || kind === 'email') { for (let i = 0; i < 11; i++) { c.fillStyle = i % 2 ? '#ffffff' : '#eceeed'; c.fillRect(0, 14 + i * 13, w, 13); c.fillStyle = '#9aa3a5'; c.fillRect(30, 19 + i * 13, 60 + r(90), 3); c.fillStyle = kind === 'qa' ? (r(4) ? '#6cc07a' : '#e46a5c') : ['#6fb6f0', '#e7b84c', '#6cc07a', '#e46a5c'][r(4)]; c.fillRect(kind === 'email' ? 10 : 200, 17 + i * 13, kind === 'email' ? 12 : 40, 7); } }
      else { c.fillStyle = '#5f9a7d'; c.fillRect(20, 30, 100, 60); c.fillStyle = '#c7cccb'; for (let i = 0; i < 6; i++) c.fillRect(140, 30 + i * 14, 90, 5); }
    });
    const m = new T.MeshBasicMaterial({ map: t }); m.userData.noShadow = true; screens.set(kind, m); return m;
  }

  // Walls ----------------------------------------------------------------------
  // Walls are authored along a local x axis; axis 'z' turns the group 90°.
  const WALL_H = 2.45;
  const blindsMat = M('#eeeae1', .9);
  function wallGroup(axis, x, z) { return grp(x, z, axis === 'z' ? Math.PI / 2 : 0); }
  function wallBlock(axis, x, z, len) { block(x, z, axis === 'x' ? len : .14, axis === 'x' ? .14 : len); }
  function solidSpan(g, x0, x1, h = WALL_H) {
    const len = x1 - x0, cx = (x0 + x1) / 2; if (len <= .01) return;
    box(g, len, h, .14, cx, h / 2, 0, C.wall); box(g, len, .04, .17, cx, h + .02, 0, C.cap);
    box(g, len, .12, .17, cx, .1, 0, C.base);
  }
  function windowSpan(g, x0, x1, h = WALL_H) {
    const len = x1 - x0, cx = (x0 + x1) / 2; if (len <= .01) return;
    box(g, len, .95, .14, cx, .475, 0, C.wall); box(g, len, .12, .17, cx, .1, 0, C.base); box(g, len + .02, .05, .2, cx, .97, 0, C.trim);
    box(g, len, .3, .14, cx, h - .15, 0, C.wall); box(g, len, .04, .17, cx, h + .02, 0, C.cap);
    box(g, len, h - 1.25, .03, cx, (h - .3 + .95) / 2, 0, glass).castShadow = false;
    const panes = Math.max(1, Math.round(len / 1.7)), step = len / panes;
    for (let i = 0; i <= panes; i++) box(g, .06, h - 1.25, .08, x0 + i * step, (h - .3 + .95) / 2, 0, C.trim);
    // Blinds sit at varied drops, like a lived-in office.
    for (let i = 0; i < panes; i++) { const drop = .25 + rnd() * .7; box(g, step - .1, drop, .02, x0 + (i + .5) * step, h - .3 - drop / 2, .06, blindsMat); }
  }
  function wall(axis, x, z, len, { type = 'solid', h = WALL_H } = {}) {
    const g = wallGroup(axis, x, z); (type === 'window' ? windowSpan : solidSpan)(g, -len / 2, len / 2, h); wallBlock(axis, x, z, len); return g;
  }
  // A wall with one opening; door leaves swing into the side given by `swing`.
  function doorway(axis, x, z, len, offset = 0, { type = 'solid', swing = 1, gap = 2.6, leaf = C.door } = {}) {
    const g = wallGroup(axis, x, z), a = offset - gap / 2, b = offset + gap / 2, span = type === 'window' ? windowSpan : solidSpan;
    span(g, -len / 2, a); span(g, b, len / 2);
    box(g, gap, WALL_H - 2.15, .14, offset, (WALL_H + 2.15) / 2, 0, C.wall); box(g, gap, .04, .17, offset, WALL_H + .02, 0, C.cap);
    for (const v of [a, b]) box(g, .08, 2.15, .2, v, 1.075, 0, C.trim);
    box(g, gap + .16, .08, .2, offset, 2.17, 0, C.trim);
    for (const [hinge, dir] of [[a + .04, 1], [b - .04, -1]]) {
      const h = grp(hinge, 0, swing * dir * -1.38, g);
      box(h, gap / 2 - .1, 2.06, .05, dir * (gap / 4 - .05), 1.08, 0, typeof leaf === 'string' ? M(leaf, .55) : leaf);
      if (leaf === glassDoor) { box(h, gap / 2 - .1, .06, .07, dir * (gap / 4 - .05), .1, 0, C.steel); box(h, .04, .9, .08, dir * (gap / 2 - .3), 1.1, .06, C.steel); }
      else cyl(h, .03, .04, dir * (gap / 2 - .22), 1.05, .05, M(C.steel, .3, { metalness: .6 }), .03, 8).rotation.x = Math.PI / 2;
    }
    const lo = a, hi = b;
    if (lo > -len / 2) wallBlock(axis, x + (axis === 'x' ? (-len / 2 + lo) / 2 : 0), z + (axis === 'z' ? -(-len / 2 + lo) / 2 : 0), lo + len / 2);
    if (hi < len / 2) wallBlock(axis, x + (axis === 'x' ? (hi + len / 2) / 2 : 0), z + (axis === 'z' ? -(hi + len / 2) / 2 : 0), len / 2 - hi);
    return g;
  }
  // Exterior window with frame, sill and half-drawn blinds; mounted on an inner face.
  function exteriorWindow(x, z, w, a = 0) {
    const g = grp(x, z, a);
    box(g, w, 1.5, .03, 0, 1.85, 0, M('#bcd6dd', .2, { emissive: '#a9c8d1', emissiveIntensity: .25 }));
    for (const dx of [-w / 2, 0, w / 2]) box(g, .08, 1.62, .1, dx, 1.85, .04, C.trim);
    for (const y of [1.07, 2.63]) box(g, w + .1, .08, .1, 0, y, .04, C.trim);
    box(g, w + .3, .06, .26, 0, 1.04, .1, C.cap);
    const drop = .5 + rnd() * .6; box(g, w - .06, drop, .025, 0, 2.58 - drop / 2, .1, blindsMat); box(g, w + .04, .07, .08, 0, 2.6, .1, '#e3dfd5');
  }
  function frame(x, y, z, a, w, h, art) {
    const g = grp(x, z, a, world, y); box(g, w, h, .05, 0, 0, 0, '#3a3430'); box(g, w - .1, h - .1, .02, 0, 0, .03, C.paper);
    box(g, w - .3, h - .3, .02, 0, 0, .045, art);
  }
  function clock(x, y, z, a) { const g = grp(x, z, a, world, y); const face = cyl(g, .3, .06, 0, 0, 0, C.paper, .3, 24); face.rotation.x = Math.PI / 2; const rim = torus(g, .3, .03, 0, 0, .02, C.black); box(g, .03, .2, .02, 0, .08, .05, C.black); box(g, .16, .03, .02, .06, 0, .05, C.black).rotation.z = .4; return rim; }

  // Furniture ------------------------------------------------------------------
  const chrome = M('#c3c7cb', .3, { metalness: .5 });
  function chair(p, x, z, a = 0, color = C.black, { arms = true, office = true } = {}) {
    const g = grp(x, z, a, p);
    if (office) { cyl(g, .045, .38, 0, .38, 0, '#3b3e42', .045, 8); for (let i = 0; i < 5; i++) { const ang = i * Math.PI * 2 / 5; box(g, .06, .05, .34, Math.sin(ang) * .17, .13, Math.cos(ang) * .17, '#25272a', ang); ball(g, .05, Math.sin(ang) * .33, .06, Math.cos(ang) * .33, '#1b1d1f', 1, 1, 1, 6); } }
    else for (const [dx, dz] of [[-.25, -.24], [.25, -.24], [-.25, .24], [.25, .24]]) cyl(g, .025, .6, dx, .32, dz, chrome, .025, 6);
    rbox(g, .64, .12, .6, 0, .64, 0, color, .1);
    const back = rbox(g, .6, .7, .09, 0, 1.06, .31, color, .08); back.rotation.x = -.1;
    if (arms) for (const dx of [-.35, .35]) { box(g, .04, .26, .04, dx, .79, .04, '#2a2c2f'); rbox(g, .08, .04, .36, dx, .93, .03, '#2a2c2f', .02); }
    return g;
  }
  function monitor(p, x, y, z, w, kind, a = 0) {
    const g = grp(x, z, a, p, y), h = w * .58;
    rbox(g, w, h, .05, 0, .2 + h / 2, 0, '#1f2225', .02); box(g, w - .05, h - .05, .01, 0, .2 + h / 2, .028, screenMat(kind));
    box(g, .07, .26, .05, 0, .14, -.05, '#33363a'); rbox(g, .32, .02, .22, 0, .01, -.03, '#33363a', .05); return g;
  }
  function laptop(p, x, y, z, a = 0, kind = 'email') { const g = grp(x, z, a, p, y); box(g, .5, .02, .34, 0, .01, 0, '#b9bdc1'); const lid = grp(0, -.17, 0, g, .02); lid.rotation.x = -.3; box(lid, .5, .32, .015, 0, .16, 0, '#b9bdc1'); box(lid, .46, .28, .005, 0, .16, .01, screenMat(kind)); return g; }
  function plantPot(p, x, y, z, s = 1) { const g = grp(x, z, 0, p, y); cyl(g, .07 * s, .12 * s, 0, .06 * s, 0, pick(['#e9e2d4', '#c97d5d', '#7d8f86']), .09 * s, 10); for (let i = 0; i < 5; i++) ball(g, .07 * s, Math.cos(i * 1.3) * .05 * s, .16 * s + (i % 2) * .05 * s, Math.sin(i * 1.3) * .05 * s, pick(['#5f8f55', '#79a564']), 1, 1.3, 1, 6); }
  const mugColors = ['#f2efe8', '#d86f5b', '#4f6f8f', '#e8c35a', '#5f8f6f', '#2f3236'];
  function mug(p, x, y, z, color = pick(mugColors)) { cyl(p, .05, .11, x, y + .055, z, color, .055, 10); torus(p, .035, .01, x + .055, y + .06, z, color).rotation.y = Math.PI / 2; ball(p, .045, x, y + .105, z, '#4a2e20', 1, .08, 1, 8); }
  function paperStack(p, x, y, z, n = 3) { for (let i = 0; i < n; i++) box(p, .3, .012, .4, x + (rnd() - .5) * .04, y + .006 + i * .014, z + (rnd() - .5) * .04, i % 4 === 3 ? '#efe2a8' : C.paper, (rnd() - .5) * .25); }
  // Every desk keeps the same order: keyboard and mouse centred, phone back
  // right, mug front left, the department's working tools back left and one
  // personal item, so desks read as used rather than scattered.
  const notebook = (g, x, y, z, color) => { box(g, .24, .02, .32, x, y + .01, z, color, .15); box(g, .2, .004, .28, x + .01, y + .022, z, C.paper, .15); };
  const PROPS = {
    Product: (g, x, y, z) => { notebook(g, x, y, z, '#c44f43'); for (let k = 0; k < 4; k++) box(g, .07, .004, .07, x + .2 + (k % 2) * .09, y + .002, z + .08 - Math.floor(k / 2) * .09, ['#f6e37a', '#f5a9b8', '#a6dcef', '#f6e37a'][k]); },
    Research: (g, x, y, z) => { for (let k = 0; k < 3; k++) box(g, .28 - k * .02, .06, .38 - k * .03, x, y + .03 + k * .06, z, ['#3d6fa8', '#7a5a8c', '#4f8a5d'][k], k * .12); const lens = torus(g, .05, .01, x + .25, y + .01, z + .1, '#2f3236'); lens.rotation.x = Math.PI / 2; },
    'Data & Analytics': (g, x, y, z) => { box(g, .13, .025, .19, x + .22, y + .013, z + .05, '#2f3236', -.2); box(g, .09, .005, .04, x + .22, y + .028, z, '#9fc5a8', -.2); box(g, .3, .006, .4, x - .05, y + .003, z, C.paper, .1); box(g, .16, .006, .1, x - .05, y + .008, z - .05, '#6fb6f0', .1); },
    Advertising: (g, x, y, z) => { const tab = rbox(g, .26, .02, .36, x, y + .01, z, '#1f2225', .03); tab.rotation.y = .3; for (let k = 0; k < 3; k++) box(g, .16, .22, .015, x + .3, y + .11, z - .1 + k * .06, ['#e98a4a', '#3d6fa8', '#e3b448'][k]); },
    'Growth & Marketing': (g, x, y, z) => { rbox(g, .26, .02, .36, x, y + .01, z, '#1f2225', .03); cyl(g, .05, .06, x + .26, y + .03, z, '#c9a46a', .06, 10); cyl(g, .02, .12, x + .26, y + .12, z, '#d9b45a', .02, 8); ball(g, .055, x + .26, y + .22, z, '#e3c066', 1, 1, 1, 8); },
    'Customer Support': (g, x, y, z) => { cyl(g, .07, .02, x + .2, y + .01, z, '#7d8286', .07, 12); ball(g, .06, x + .2, y + .05, z, M('#d8dbde', .25, { metalness: .6 }), 1, .8, 1, 10); notebook(g, x - .05, y, z, '#4f8a5d'); },
    Operations: (g, x, y, z) => { box(g, .24, .012, .34, x, y + .006, z, '#8a6440', -.1); box(g, .2, .004, .26, x, y + .014, z + .02, C.paper, -.1); box(g, .05, .02, .05, x, y + .02, z - .15, '#c3c7cb'); const cal = box(g, .2, .16, .1, x + .3, y + .08, z, '#f7f6f1', -.3); cal.rotation.x = -.3; },
    Design: (g, x, y, z) => { for (let k = 0; k < 6; k++) box(g, .05, .006, .26, x + Math.sin(k * .25) * .1, y + .004 + k * .004, z + .02, ['#d98b6a', '#5b7f73', '#e3b448', '#3d6fa8', '#c44f43', '#2f3236'][k], -.5 + k * .2); notebook(g, x + .3, y, z, '#2f3236'); },
    Content: (g, x, y, z) => { notebook(g, x, y, z, '#e3b448'); const hp = torus(g, .09, .018, x + .3, y + .03, z, C.black, Math.PI); hp.rotation.x = -Math.PI / 2; },
    camera: (g, x, y, z) => { box(g, .2, .13, .1, x, y + .065, z, '#1e2123'); cyl(g, .045, .1, x, y + .07, z + .09, '#111315', .05, 10).rotation.x = Math.PI / 2; notebook(g, x + .3, y, z, '#5e7f8f'); },
    code: (g, x, y, z) => { ball(g, .06, x, y + .05, z, '#f2c94c', 1, .85, 1.1, 10); ball(g, .04, x, y + .12, z - .02, '#f2c94c', 1, 1, 1, 8); box(g, .04, .015, .04, x, y + .12, z - .07, '#e98a4a'); cyl(g, .03, .12, x + .2, y + .06, z + .05, '#d84a3a', .03, 10); },
    Executive: (g, x, y, z) => { box(g, .3, .03, .14, x, y + .015, z, '#3a2c25'); for (const dx of [-.06, .06]) { const pen = box(g, .012, .16, .012, x + dx, y + .1, z, '#d9b45a'); pen.rotation.x = .4; } notebook(g, x + .32, y, z + .05, '#3a2c25'); }
  };
  const propsFor = (dept, kind) => PROPS[dept] || ({ __video: PROPS.camera, 'Content studio': PROPS.camera, __qa: PROPS.code, __server: PROPS.code, 'Software Development': PROPS.code })[dept] || (kind === 'code' ? PROPS.code : PROPS.Product);
  function deskAccessories(g, wide, kind, dept) {
    const L = -wide / 2, R = wide / 2, y = 1.035;
    box(g, .62, .025, .2, -.08, y + .013, .14, kind === 'code' || kind === 'server' ? '#2c2f33' : '#d9dad6'); box(g, .28, .005, .22, .38, y + .003, .16, '#3c4148'); ball(g, .045, .38, y + .02, .16, '#e4e4e0', .8, .45, 1.2, 8);
    box(g, .22, .06, .18, R - .42, y + .03, -.22, '#2e3134', -.2); box(g, .2, .04, .05, R - .44, y + .08, -.27, '#26292c', -.2);
    mug(g, L + .3, y, .38);
    propsFor(dept, kind)(g, L + .42, y, -.22);
    const personal = rnd();
    if (personal < .35) { const f = box(g, .16, .2, .02, R - .32, y + .1, .32, '#5a4436', -.5); f.rotation.x = -.15; }
    else if (personal < .7) plantPot(g, R - .3, y, .34, 1.2);
    else { cyl(g, .045, .11, R - .3, y + .055, .34, '#4a4f55', .045, 8); for (let k = 0; k < 3; k++) box(g, .012, .16, .012, R - .3 + (k - 1) * .02, y + .13, .34, ['#2f63c4', '#d84a3a', '#2b2e32'][k]); }
  }
  // A worker's desk. The chair sits on local +z and the seat faces the desk.
  function station(dept, x, z, a = 0, kind = 'code', opt = {}) {
    const g = grp(x, z, a), wide = opt.wide || (kind === 'design' || kind === 'video' ? 2.9 : 2.55), top = opt.top || C.oak, depth = opt.depth || 1.3;
    rbox(g, wide, .07, depth, 0, 1.0, 0, top, .05); box(g, wide - .05, .03, depth - .05, 0, .955, 0, '#a7835a');
    box(g, .06, .92, depth - .1, -wide / 2 + .1, .5, 0, C.metal); box(g, wide - .3, .45, .04, 0, .72, -depth / 2 + .07, C.metal);
    box(g, .56, .86, depth - .25, wide / 2 - .36, .48, -.04, opt.ped || C.ped);
    for (let i = 0; i < 3; i++) { box(g, .52, .012, .012, wide / 2 - .36, .3 + i * .26, depth / 2 - .15, '#9a9c99'); box(g, .16, .025, .03, wide / 2 - .36, .4 + i * .26, depth / 2 - .15, '#6e7174'); }
    const monitorKind = opt.screen || { code: 'code', qa: 'tickets', server: 'grafana', design: 'design', video: 'video', analytics: 'analytics', sheet: 'sheet', social: 'social', support: 'tickets', email: 'email' }[kind] || 'email';
    if (kind === 'server') { monitor(g, -.75, 1.035, -.32, .72, 'grafana', .38); monitor(g, 0, 1.035, -.42, .72, 'terminal'); monitor(g, .75, 1.035, -.32, .72, 'code', -.38); }
    else if (kind === 'code' || kind === 'qa' || opt.dual) { monitor(g, -.43, 1.035, -.38, .78, monitorKind, .14); monitor(g, .43, 1.035, -.38, .78, kind === 'qa' ? 'qa' : kind === 'code' ? 'terminal' : 'sheet', -.14); }
    else monitor(g, -.1, 1.035, -.4, kind === 'design' || kind === 'video' ? 1.05 : .84, monitorKind);
    deskAccessories(g, wide, kind, dept);
    if (kind === 'design') { box(g, .5, .02, .34, .85, 1.045, .1, '#2c2f33'); box(g, .015, .015, .2, .95, 1.065, .12, '#c9cbc8', .4); }
    if (kind === 'support') { const hs = torus(g, .1, .02, .78, 1.15, -.25, C.black, Math.PI); for (const dx of [-.1, .1]) ball(g, .045, .78 + dx, 1.12, -.25, C.black, 1, 1, .6, 8); hs.rotation.y = .2; }
    if (kind === 'qa') for (let k = 0; k < 3; k++) { const ph = rbox(g, .12, .22, .015, -.95 + k * .17, 1.15, -.42, '#1f2225', .02); ph.rotation.x = -.25; }
    if (opt.extras) opt.extras(g, wide);
    if (!opt.noChair) chair(g, 0, 1.35, 0, opt.chair || C.black);
    blockGroup(g, wide, depth);
    const seat = { x: x + Math.sin(a) * 1.35, z: z + Math.cos(a) * 1.35, lookX: x, lookZ: z, kind };
    if (!stations.has(dept)) stations.set(dept, []); stations.get(dept).push(seat); return seat;
  }
  // Two desks pushed together, monitors back to back, with a frosted divider.
  function deskPair(x, z, north, south, { wide = 2.55 } = {}) {
    station(north[0], x, z - .66, Math.PI, north[1], north[2]);
    station(south[0], x, z + .66, 0, south[1], south[2]);
    const g = grp(x, z); box(g, wide - .1, .42, .04, 0, 1.25, 0, M('#e7ecea', .4, { transparent: true, opacity: .75 })); box(g, wide - .05, .03, .06, 0, 1.47, 0, C.metal);
  }
  function fileCabinet(x, z, a = 0, drawers = 4, color = '#a6abaf') {
    const g = grp(x, z, a), h = drawers * .34; box(g, .62, h, .72, 0, h / 2 + .08, 0, color);
    for (let i = 0; i < drawers; i++) { box(g, .56, .3, .02, 0, .26 + i * .34, .37, M(color, .6)); box(g, .2, .03, .03, 0, .34 + i * .34, .39, '#7d8286'); box(g, .1, .05, .01, 0, .24 + i * .34, .385, C.paper); }
    if (rnd() < .6) paperStack(g, 0, h + .08, 0, 4); else if (rnd() < .5) plantPot(g, 0, h + .08, 0, 1.4);
    blockGroup(g, .62, .72); return g;
  }
  const spineColors = ['#3d6fa8', '#c44f43', '#e3b448', '#4f8a5d', '#e9e7e1', '#7a5a8c', '#2f3236', '#d9874a'];
  function bookshelf(x, z, w = 2.4, a = 0, h = 2.1, color = C.oak) {
    const g = grp(x, z, a); for (const dx of [-w / 2 + .025, w / 2 - .025]) box(g, .05, h, .42, dx, h / 2 + .08, 0, color); box(g, w, .05, .42, 0, h + .08, 0, color); box(g, w, .08, .42, 0, .12, 0, color); box(g, w - .04, h, .02, 0, h / 2 + .08, -.2, M(color, .9));
    const rows = Math.round(h / .5);
    for (let r = 0; r < rows; r++) {
      const y = .14 + r * (h - .08) / rows; box(g, w - .06, .03, .4, 0, y, .02, '#c49a66');
      let cx = -w / 2 + .1; while (cx < w / 2 - .18) { if (rnd() < .12) { cx += .3; continue; } const bw = .06 + rnd() * .06, bh = .26 + rnd() * .14; box(g, bw, bh, .3, cx + bw / 2, y + bh / 2 + .015, .04, pick(spineColors)); cx += bw + .01; }
    }
    blockGroup(g, w, .42); return g;
  }
  function plant(x, z, size = 1, kind = 'ficus') {
    const g = grp(x, z); cyl(g, .3, .55, 0, .36, 0, pick(['#d8d1c3', '#5e6a66', '#c98a62']), .36, 16); cyl(g, .33, .05, 0, .64, 0, '#4a3b2f', .33, 16);
    if (kind === 'ficus') { cyl(g, .04, 1.1, 0, 1.2, 0, '#7b6248', .05, 6); for (let i = 0; i < 9; i++) { const ang = i * 2.399, r = .18 + (i % 3) * .1; ball(g, .32, Math.cos(ang) * r, 1.45 + (i % 4) * .2, Math.sin(ang) * r, i % 2 ? '#4f7f46' : '#6b9a56', 1, .8, 1, 8); } }
    else if (kind === 'snake') for (let i = 0; i < 9; i++) { const ang = i * 2.399; const leaf = box(g, .1, .9 + (i % 3) * .2, .03, Math.cos(ang) * .14, 1.05 + (i % 3) * .1, Math.sin(ang) * .14, i % 2 ? '#3f6e46' : '#6e9a4f', ang); leaf.rotation.z = Math.cos(ang) * .15; }
    else for (let i = 0; i < 10; i++) { const ang = i * 2.399; ball(g, .22, Math.cos(ang) * .2, .8 + (i % 3) * .14, Math.sin(ang) * .2, i % 2 ? '#5b8a4f' : '#78a35f', 1, .8, 1, 8); }
    g.scale.setScalar(size); block(x, z, .6 * size, .6 * size);
  }
  function trash(x, z, color = '#4b5055') { const g = grp(x, z); cyl(g, .17, .4, 0, .28, 0, color, .2, 12); torus(g, .2, .015, 0, .48, 0, color).rotation.x = Math.PI / 2; }
  function sofa(x, z, a = 0, color = '#8e9497', w = 3.2) {
    const g = grp(x, z, a); rbox(g, w, .42, 1.15, 0, .38, 0, color, .1); rbox(g, w, .8, .3, 0, .82, -.43, color, .1);
    for (const dx of [-w / 2 + .14, w / 2 - .14]) rbox(g, .28, .62, 1.15, dx, .62, 0, color, .08);
    const seats = Math.round(w / 1.05); for (let i = 0; i < seats; i++) { const cw = (w - .36) / seats; rbox(g, cw - .04, .16, .85, -w / 2 + .18 + cw * (i + .5), .67, .1, M(color, .95), .08); rbox(g, cw - .1, .5, .16, -w / 2 + .18 + cw * (i + .5), 1.0, -.25, M(color, .95), .07); }
    rbox(g, .4, .36, .12, -w / 2 + .5, .95, -.12, pick(['#d9b77a', '#c96f5a', '#5e7f8f']), .05).rotation.y = .3;
    for (const dx of [-w / 2 + .2, w / 2 - .2]) for (const dz of [-.45, .45]) cyl(g, .04, .14, dx, .08, dz, C.walnut, .04, 6);
    blockGroup(g, w, 1.15); return g;
  }
  function armchair(x, z, a = 0, color = '#a7aaa7') { return sofa(x, z, a, color, 1.3); }
  function coffeeTable(x, z, w = 1.6, d = .8, a = 0) { const g = grp(x, z, a); rbox(g, w, .06, d, 0, .5, 0, C.walnut, .08); for (const dx of [-w / 2 + .12, w / 2 - .12]) for (const dz of [-d / 2 + .1, d / 2 - .1]) box(g, .05, .45, .05, dx, .25, dz, C.black); paperStack(g, -.2, .53, 0, 3); mug(g, .35, .53, .1); blockGroup(g, w, d); }
  function roundTable(x, z, r = .6, top = '#f1ead9') { const g = grp(x, z); cyl(g, r, .05, 0, .98, 0, top, r, 24); cyl(g, .05, .9, 0, .5, 0, C.metal, .05, 8); cyl(g, .3, .04, 0, .1, 0, C.metal, .3, 16); block(x, z, r * 2, r * 2); return g; }
  function whiteboard(x, z, a = 0, w = 2.6, kind = 'notes') {
    const g = grp(x, z, a, world, 1.75); box(g, w, 1.25, .04, 0, 0, 0, '#c9cdd0'); box(g, w - .08, 1.17, .02, 0, 0, .025, kind === 'cork' ? '#c49a6c' : '#fbfbf8');
    if (kind === 'cork') for (let i = 0; i < 12; i++) box(g, .2, .24, .01, -w / 2 + .3 + (i % 6) * (w - .5) / 5, .3 - Math.floor(i / 6) * .5 + (rnd() - .5) * .1, .04, pick(['#f6e37a', '#ffffff', '#a6dcef', '#f5a9b8']), 0);
    else { for (let i = 0; i < 6; i++) box(g, .3 + rnd() * .7, .025, .01, -w / 2 + .3 + rnd() * (w - 1.2) + .3, .4 - i * .14, .04, pick(['#2f63c4', '#d84a3a', '#2b2e32', '#3c9a5f']), 0); for (let i = 0; i < 3; i++) { const b = box(g, .34, .22, .005, -w / 2 + .4 + i * .5, -.32, .04, '#ffffff'); b.material = M('#ffffff', .9); torus(g, .02, .006, -w / 2 + .4 + i * .5, -.32, .045, '#2f63c4'); } }
    box(g, w * .6, .04, .1, 0, -.66, .06, '#a9adb1'); return g;
  }
  function tv(x, y, z, a, w, kind) { const g = grp(x, z, a, world, y); rbox(g, w, w * .58, .06, 0, 0, 0, '#16181a', .02); box(g, w - .06, w * .58 - .06, .01, 0, 0, .035, screenMat(kind)); return g; }
  function waterCooler(x, z, a = 0) { const g = grp(x, z, a); box(g, .45, 1.05, .45, 0, .6, 0, '#e9e9e4'); box(g, .3, .25, .03, 0, .9, .23, '#d0d2cf'); for (const dx of [-.06, .06]) box(g, .04, .06, .05, dx, .95, .25, dx < 0 ? '#3f7fc4' : '#d84a3a'); cyl(g, .19, .5, 0, 1.38, 0, M('#7fb6dc', .1, { transparent: true, opacity: .55 }), .19, 14); block(x, z, .45, .45); }
  function copier(x, z, a = 0) { const g = grp(x, z, a); rbox(g, 1.15, .95, .8, 0, .57, 0, '#e3e3df', .05); rbox(g, 1.1, .18, .75, 0, 1.12, 0, '#d2d3cf', .04); box(g, .4, .03, .3, .25, 1.22, -.1, '#3d4248'); box(g, .3, .12, .2, -.35, 1.22, .22, '#3d4248', .3); box(g, .5, .06, .35, .82, .82, 0, '#c9cbc8'); paperStack(g, .82, .86, 0, 2); for (let i = 0; i < 3; i++) box(g, 1.0, .02, .01, 0, .3 + i * .2, .405, '#a9aca8'); blockGroup(g, 1.6, .8); }
  function rack(x, z, a = 0) {
    const g = grp(x, z, a); box(g, 1.1, 2.6, 1.0, 0, 1.38, 0, '#1f282d'); box(g, 1.0, 2.45, .03, 0, 1.38, .5, M('#0d1215', .3));
    for (let i = 0; i < 12; i++) { box(g, .9, .14, .05, 0, .3 + i * .19, .52, '#33424a'); for (let n = 0; n < 4; n++) { const led = box(g, .03, .03, .02, -.36 + n * .08, .3 + i * .19, .555, ledMats[(i + n * 3) % ledMats.length]); led.castShadow = false; } box(g, .3, .05, .02, .26, .3 + i * .19, .552, '#4b5c66'); }
    box(g, 1.12, .06, 1.02, 0, 2.7, 0, '#2a3439'); blockGroup(g, 1.1, 1.0);
  }
  const ledMats = ['#4fe08a', '#4fe08a', '#5fb6ff', '#ffbe4a'].map((color, i) => { const m = new T.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.4 }); m.userData.noShadow = true; blinkers.push({ m, speed: 1.3 + i * 1.7, phase: i * 1.1 }); return m; });
  function vending(x, z, a, kind) {
    const g = grp(x, z, a); box(g, 1.2, 2.35, .9, 0, 1.25, 0, kind === 'drinks' ? '#2a5aa6' : kind === 'coffee' ? '#2b2e32' : '#3a3d40');
    const panel = M(kind === 'drinks' ? '#c9e6ff' : '#f1efe6', .3, { emissive: kind === 'drinks' ? '#6aa6e8' : '#efe2c4', emissiveIntensity: .35 }); panel.userData.noShadow = true;
    box(g, .78, 1.75, .02, -.14, 1.4, .46, panel);
    for (let r = 0; r < 6; r++) for (let c = 0; c < 5; c++) box(g, .1, .14, .03, -.44 + c * .15, .74 + r * .26, .48, pick(['#d84a3a', '#e3b448', '#3d6fa8', '#4f8a5d', '#e98a4a', '#7a5a8c']));
    box(g, .24, .5, .03, .42, 1.5, .46, '#1e2123'); box(g, .16, .1, .02, .42, 1.85, .48, M('#7fe0a0', .3, { emissive: '#4fe08a', emissiveIntensity: .8 })); box(g, .7, .2, .03, -.14, .3, .46, '#15181a'); blockGroup(g, 1.2, .9);
  }
  function counter(x, z, len, a = 0) {
    const g = grp(x, z, a); box(g, len, .92, .72, 0, .54, 0, '#f2efe7'); box(g, len + .04, .06, .76, 0, 1.03, 0, '#7f8689');
    const doors = Math.round(len / .6); for (let i = 0; i < doors; i++) { box(g, len / doors - .04, .76, .02, -len / 2 + (i + .5) * len / doors, .5, .37, '#f7f5ef'); box(g, .02, .14, .03, -len / 2 + (i + .5) * len / doors + .2, .76, .39, C.steel); }
    // upper cabinets and backsplash
    for (let i = 0; i < doors; i++) { box(g, len / doors - .04, .75, .4, -len / 2 + (i + .5) * len / doors, 2.15, -.16, '#f7f5ef'); box(g, .02, .14, .03, -len / 2 + (i + .5) * len / doors + .2, 1.9, .05, C.steel); }
    box(g, len, .5, .02, 0, 1.31, -.35, M('#dfe6e4', .3));
    blockGroup(g, len, .72); return g;
  }
  function plantRow(points, kind) { points.forEach(([x, z, s = 1]) => plant(x, z, s, kind)); }

  // More furniture -------------------------------------------------------------------
  function floorLamp(x, z) { const g = grp(x, z); cyl(g, .18, .04, 0, .1, 0, C.black, .18, 12); cyl(g, .02, 1.7, 0, .95, 0, C.black, .02, 6); const shade = M('#f4ead2', .6, { emissive: '#ffe2a8', emissiveIntensity: .35 }); cyl(g, .26, .32, 0, 1.85, 0, shade, .18, 16); block(x, z, .4, .4); }
  function sideTable(x, z) { const g = grp(x, z); cyl(g, .3, .04, 0, .62, 0, C.walnut, .3, 16); cyl(g, .04, .55, 0, .33, 0, C.black, .04, 8); cyl(g, .2, .03, 0, .07, 0, C.black, .2, 12); block(x, z, .6, .6); return g; }
  function flipchart(x, z, a) { const g = grp(x, z, a); for (const dx of [-.4, .4]) { const leg = box(g, .04, 1.9, .04, dx, .95, 0, C.metal); leg.rotation.z = dx * -.08; } const back = box(g, .04, 1.8, .04, 0, .9, -.4, C.metal); back.rotation.x = -.22; box(g, .95, 1.15, .02, 0, 1.45, .04, C.paper); for (let i = 0; i < 5; i++) box(g, .3 + rnd() * .4, .02, .005, -.1, 1.8 - i * .14, .055, i ? '#2f63c4' : '#d84a3a'); block(x, z, 1, .8); }
  function beanbag(x, z, color) { ball(world, .5, x, .45, z, color, 1, .62, 1, 14); }
  function stool(p, x, z, h = .75, color = C.black) { const g = grp(x, z, 0, p); cyl(g, .2, .06, 0, h, 0, color, .2, 14); cyl(g, .03, h, 0, h / 2, 0, chrome, .03, 6); cyl(g, .18, .03, 0, .03, 0, chrome, .18, 12); return g; }
  function standingDesk(x, z, a, kind) { const g = grp(x, z, a); rbox(g, 1.9, .06, .9, 0, 1.38, 0, '#f1efe9', .04); for (const dx of [-.75, .75]) { box(g, .08, 1.3, .08, dx, .7, 0, C.metal); box(g, .1, .04, .8, dx, .08, 0, C.metal); } monitor(g, 0, 1.41, -.2, .9, kind); box(g, .5, .02, .16, -.1, 1.42, .18, '#2c2f33'); mug(g, .6, 1.41, .2); box(g, 1.2, .02, .6, 0, .1, .2, '#3d3b38'); blockGroup(g, 1.9, .9); return g; }
  function highTable(x, z, w = 1.8, d = .8) { const g = grp(x, z); rbox(g, w, .06, d, 0, 1.3, 0, C.oak, .06); for (const dx of [-w / 2 + .2, w / 2 - .2]) box(g, .08, 1.26, .08, dx, .64, 0, C.black); box(g, w - .3, .05, .05, 0, .3, 0, C.black); block(x, z, w, d); return g; }
  function deviceTable(x, z, w = 2.8) {
    const g = grp(x, z); rbox(g, w, .07, 1.2, 0, 1.0, 0, '#f1efe9', .05); for (const dx of [-w / 2 + .15, w / 2 - .15]) for (const dz of [-.45, .45]) box(g, .07, .95, .07, dx, .5, dz, C.metal);
    for (let i = 0; i < 4; i++) { const ph = rbox(g, .14, .02, .28, -1 + i * .25, 1.045, -.2, '#1f2225', .03); ph.rotation.y = (i - 1.5) * .1; box(g, .11, .005, .24, -1 + i * .25, 1.057, -.2, screenMat(i % 2 ? 'social' : 'email'), (i - 1.5) * .1); }
    rbox(g, .36, .02, .5, .2, 1.045, -.15, '#1f2225', .04); box(g, .32, .005, .44, .2, 1.057, -.15, screenMat('design')); laptop(g, .9, 1.035, -.1, -.3, 'design');
    for (let i = 0; i < 4; i++) box(g, .26, .005, .36, -.9 + i * .3, 1.04, .35, i % 2 ? '#f6e37a' : C.paper, (rnd() - .5) * .3);
    blockGroup(g, w, 1.2); return g;
  }
  function lockers(x, z, cols = 6, a = 0) {
    const g = grp(x, z, a), w = cols * .6; box(g, w, 2.0, .5, 0, 1.08, 0, '#7f98a3');
    for (let i = 0; i < cols; i++) { const cx = -w / 2 + .3 + i * .6; for (const y of [.6, 1.6]) { box(g, .56, .92, .02, cx, y, .26, '#8fa8b3'); for (let k = 0; k < 3; k++) box(g, .3, .015, .01, cx, y + .3 + k * .04, .275, '#6b8590'); box(g, .03, .1, .03, cx + .2, y, .28, C.steel); } }
    blockGroup(g, w, .5); return g;
  }
  function phoneBooth(x, z, a = 0, felt = '#5e7f8f') {
    const g = grp(x, z, a), frameM = M('#2f3236', .5);
    box(g, 2.2, .12, 2.2, 0, .14, 0, '#3a3d40'); box(g, 2.2, 2.4, .1, 0, 1.38, -1.05, felt); box(g, 2.2, .1, 2.2, 0, 2.6, 0, frameM);
    for (const dx of [-1.05, 1.05]) box(g, .08, 2.4, 2.2, dx, 1.38, 0, glass);
    box(g, 2.2, 2.4, .04, 0, 1.38, 1.07, glassDoor);
    for (const [dx, dz] of [[-1.07, -1.07], [1.07, -1.07], [-1.07, 1.07], [1.07, 1.07]]) box(g, .08, 2.5, .08, dx, 1.37, dz, frameM);
    box(g, .04, .9, .05, .7, 1.2, 1.1, C.steel);
    rbox(g, 1.4, .05, .5, 0, 1.05, -.72, C.oak, .04); laptop(g, -.1, 1.075, -.75, 0, 'email'); stool(g, 0, -.05, .7, felt);
    const lamp = M('#fff8ea', .4, { emissive: '#fff1d6', emissiveIntensity: .6 }); lamp.userData.noShadow = true; box(g, 1.2, .03, .25, 0, 2.53, -.6, lamp);
    blockGroup(g, 2.2, 2.2); return g;
  }
  function pingPong(x, z) {
    const g = grp(x, z); box(g, 2.74, .05, 1.52, 0, .95, 0, '#2f6f9a'); box(g, 2.74, .006, .02, 0, .978, 0, '#ffffff'); box(g, .02, .006, 1.52, 0, .978, 0, '#ffffff');
    for (const dx of [-1.1, 1.1]) for (const dz of [-.6, .6]) box(g, .06, .9, .06, dx, .47, dz, C.black);
    box(g, .02, .15, 1.6, 0, 1.05, 0, M('#f2f0e8', .9, { transparent: true, opacity: .8 }));
    for (const [dx, col] of [[-.8, '#c44f43'], [.9, '#2b2e32']]) { cyl(g, .08, .015, dx, .985, .3, col, .08, 12); box(g, .03, .015, .12, dx, .985, .42, C.walnut); }
    ball(g, .025, .3, .99, -.2, '#ffffff', 1, 1, 1, 8); block(x, z, 2.8, 1.6);
  }
  function arcade(x, z, a) {
    const g = grp(x, z, a); box(g, .8, 1.9, .8, 0, 1.0, 0, '#3a2a5a'); const scr = box(g, .62, .5, .02, 0, 1.45, .36, screenMat('video')); scr.rotation.x = -.15;
    box(g, .76, .1, .4, 0, 1.0, .5, '#2a1d42'); for (const dx of [-.15, .1, .22]) ball(g, .035, dx, 1.07, .52, ['#d84a3a', '#e3b448', '#3d6fa8'][Math.abs(Math.round(dx * 10)) % 3], 1, 1, 1, 8);
    box(g, .8, .2, .1, 0, 1.85, .38, M('#ff8ad8', .3, { emissive: '#ff5ac8', emissiveIntensity: .8 })); blockGroup(g, .8, .8);
  }
  function consoleTable(x, z, w, a = 0) { const g = grp(x, z, a); rbox(g, w, .06, .45, 0, .92, 0, C.walnut, .04); for (const dx of [-w / 2 + .1, w / 2 - .1]) box(g, .06, .88, .4, dx, .46, 0, C.black); return g; }
  function vase(p, x, y, z) { cyl(p, .1, .32, x, y + .16, z, '#e9e2d4', .07, 12); for (let i = 0; i < 6; i++) ball(p, .07, x + Math.cos(i) * .08, y + .42 + (i % 2) * .08, z + Math.sin(i) * .08, pick(['#e46a5c', '#f2c94c', '#f5a9b8', '#ffffff']), 1, 1, 1, 6); }
  function cases(x, z) { const g = grp(x, z); box(g, 1.1, .45, .7, 0, .3, 0, '#1e2123'); box(g, .9, .4, .6, .05, .73, 0, '#3a3d40', .1); box(g, .6, .3, .45, -.05, 1.08, 0, '#2c2f33', -.15); for (const y of [.3, .73]) box(g, .3, .04, .04, 0, y, .37, C.steel); block(x, z, 1.1, .7); }
  function productShelf(x, z, w, a) {
    const g = grp(x, z, a); for (const dx of [-w / 2 + .025, w / 2 - .025]) box(g, .05, 1.6, .42, dx, .88, 0, '#2f3236'); box(g, w - .04, 1.6, .02, 0, .88, -.2, '#2f3236');
    for (let r = 0; r < 4; r++) { box(g, w, .03, .42, 0, .12 + r * .5, 0, '#2f3236'); for (let k = 0; k < Math.floor(w / .4); k++) { const kind = (r + k) % 3; const cx = -w / 2 + .25 + k * .4; if (kind === 0) box(g, .28, .3, .25, cx, .28 + r * .5, .02, pick(['#e98a4a', '#3d6fa8', '#e3b448', '#c44f43'])); else if (kind === 1) cyl(g, .08, .3, cx, .28 + r * .5, .02, pick(['#4f8a5d', '#7a5a8c', '#f2efe8']), .08, 10); else box(g, .3, .2, .02, cx, .25 + r * .5, .1, pick(['#f0b8a8', '#a8d0e6', '#c4e0b4'])); } }
    blockGroup(g, w, .42); return g;
  }
  function neon(x, y, z, a, color, bars = 5) { const g = grp(x, z, a, world, y); const m = M(color, .3, { emissive: color, emissiveIntensity: 1.4 }); m.userData.noShadow = true; for (let i = 0; i < bars; i++) box(g, .05, .3 + (i % 2) * .15, .03, -(bars - 1) * .15 + i * .3, 0, .03, m); box(g, bars * .3, .05, .03, 0, -.25, .03, m); }

  // Shell ----------------------------------------------------------------------------
  // Grid: back rooms z -25..-12, north corridor -12..-8, team rooms -8..6, south
  // corridor 6..10, front rooms 10..23. The lobby and waiting area run down the
  // west side; the annex takes the east side below the kitchen. Every finish has
  // its own elevation so no two overlapping surfaces flicker.
  rbox(scene, 69, .45, 49.2, 0, -.24, -1, '#d9cfbb', .45);
  floor(0, -1, 68, 48, '#8c9095', 'carpet', .085);
  floor(-29.5, -16.5, 8.9, 16.9, '#d9d2c4', 'stone', .115);
  floor(27, -18.5, 13.9, 12.9, '#aeb2b0', 'tile', .115);
  floor(-3, 16.5, 5.9, 12.9, '#e8e6df', 'tile', .115);
  floor(16.75, -21.25, 6.4, 7.4, '#c2c7c9', 'raised', .14);
  floor(-26.5, 16.5, 14.9, 12.9, '#55595e', 'plain', .115);
  floor(-32.3, 17, 3.3, 8, '#46a86a', 'plain', .14);
  floor(-12.5, 16.5, 12.9, 12.9, '#c49d6e', 'wood', .115);
  floor(27, 5.5, 13.9, 34.9, '#c9a77c', 'wood', .115);
  floor(7.25, -18.5, 12.4, 12.9, '#7a828c', 'carpet', .115);
  floor(-13, -1, 11.9, 13.9, '#7f8a86', 'carpet', .115);
  floor(-1, -1, 11.9, 13.9, '#7d8794', 'carpet', .115);
  floor(11, -1, 11.9, 13.9, '#8a8079', 'carpet', .115);
  floor(-19, -18.8, 6.5, 5, '#6e5a4c', 'rug', .115);
  floor(-6, -18.8, 10, 5.8, '#5f6b78', 'rug', .115);
  floor(-29.5, 1, 7, 6, '#a69c8d', 'rug', .115);
  floor(3.5, 17.6, 4.2, 2.6, '#8a9f8c', 'rug', .115);
  floor(27, 18.2, 9, 6.5, '#b9a68b', 'rug', .14);
  floor(27.2, -2, 5.2, 3.4, '#8f7a9c', 'rug', .14);
  floor(-9.2, 19.2, 3.6, 3.2, '#d9874a', 'rug', .14);
  floor(-15.5, 3.2, 5, 3.6, '#a7865f', 'rug', .14);
  floor(-1, 2.8, 4.4, 3.4, '#5f6b78', 'rug', .14);
  floor(13.2, 2.8, 4.6, 3.4, '#c96f5a', 'rug', .14);
  floor(24.5, -23.5, 6, .9, '#3d3b38', 'mat', .14);
  const doormat = (x, z, w, d, top = .115) => floor(x, z, w, d, '#3d3b38', 'mat', top);
  doormat(-29, -8.7, 2.4, 1.2, .14); doormat(-29, -7.3, 2.4, 1.2);
  doormat(-15, -12.8, 2.4, 1.2); doormat(-2, -12.8, 2.4, 1.2); doormat(8.2, -12.8, 2.4, 1.2, .14); doormat(24, -12.8, 2.4, 1.2, .14); doormat(16.75, -16.9, 2.4, 1);
  doormat(-13, -7.4, 2.4, 1.2, .14); doormat(0, -7.4, 2.4, 1.2, .14); doormat(11, -7.4, 2.4, 1.2, .14);
  doormat(-10, 5.4, 2.4, 1.2, .14); doormat(-4, 5.4, 2.4, 1.2, .14); doormat(9, 5.4, 2.4, 1.2, .14);
  doormat(-22, 10.8, 2.4, 1.2, .14); doormat(-9.5, 10.8, 2.4, 1.2, .14); doormat(-3, 10.8, 2.4, 1.2, .14); doormat(3.5, 10.8, 2.4, 1.2);
  doormat(20.8, -10, 1.2, 2.4, .14); doormat(20.8, 8, 1.2, 2.4, .14);
  // Back and west exterior walls are full height; the near walls are cut away.
  const EXT = 3.1;
  for (const [axis, x, z, len] of [['x', 0, -25, 68], ['z', -34, -1, 48]]) { const g = wallGroup(axis, x, z); box(g, len + .2, EXT, .22, 0, EXT / 2, 0, C.wall); box(g, len + .24, .06, .26, 0, EXT + .03, 0, C.cap); box(g, len, .14, .26, 0, .1, 0, C.base); wallBlock(axis, x, z, len); }
  for (const [axis, x, z, len] of [['x', 0, 23, 68.2], ['z', 34, -1, 48.2]]) { const g = wallGroup(axis, x, z); box(g, len, .5, .22, 0, .25, 0, C.wall); box(g, len + .04, .05, .26, 0, .52, 0, C.cap); }
  for (const x of [-22, -16, -10.5, -1.5, 3.5]) exteriorWindow(x, -24.87, 2.4);
  exteriorWindow(-33.87, 1, 2.4, Math.PI / 2);

  // Lobby and elevators ----------------------------------------------------------------
  wall('z', -25, -16.5, 17);
  doorway('x', -29.5, -8, 9, .5, { type: 'window', swing: 1, leaf: glassDoor });
  for (const z of [-21, -15.5]) {
    const g = grp(-33.86, z, Math.PI / 2);
    box(g, 2.3, 2.6, .12, 0, 1.38, 0, '#8d9296'); box(g, 1.9, 2.25, .04, 0, 1.24, .07, '#2e3236');
    for (const dx of [-.47, .47]) box(g, .92, 2.2, .04, dx, 1.22, .09, M('#c7cbce', .28, { metalness: .55 }));
    box(g, .015, 2.2, .05, 0, 1.22, .1, '#7c8185');
    box(g, .6, .16, .03, 0, 2.55, .08, M('#221a10', .4, { emissive: '#ff9b3a', emissiveIntensity: .5 }));
    box(g, .14, .34, .03, 1.38, 1.15, .02, C.steel); for (const y of [1.08, 1.22]) cyl(g, .035, .02, 1.38, y, .04, M('#f2f0e8', .3, { emissive: '#fff4d0', emissiveIntensity: .4 }), .035, 10).rotation.x = Math.PI / 2;
    block(-33.6, z, .5, 2.3);
  }
  // Company sign: the workspace name and, when uploaded, the customer's logo.
  const signTexture = canvasTexture(1024, 320, () => {});
  const sign = grp(-29.5, -24.84, 0, scene);
  box(sign, 6.1, 1.9, .1, 0, 1.95, 0, M('#2e383e', .5));
  box(sign, 6.3, .05, .2, 0, .95, .06, M('#f6ecd4', .4, { emissive: '#ffe7b0', emissiveIntensity: .6 }));
  const signFace = new T.Mesh(new T.PlaneGeometry(5.8, 1.81), new T.MeshBasicMaterial({ map: signTexture, toneMapped: false })); signFace.position.set(0, 1.95, .055); sign.add(signFace);
  for (const dx of [-2.6, 2.6]) { const spot = cyl(sign, .07, .2, dx, 3.0, .25, C.black, .1, 10); spot.rotation.x = 1.1; }
  function drawSign(name, image) {
    const c = signTexture.userData.context, W = 1024, H = 320; if (!c) return;
    c.fillStyle = '#2e383e'; c.fillRect(0, 0, W, H);
    c.fillStyle = '#ffffff10'; c.fillRect(0, 0, W, 6);
    let textX = 330;
    if (image) {
      const s = Math.min(240 / (image.naturalWidth || image.width || 1), 240 / (image.naturalHeight || image.height || 1));
      const iw = (image.naturalWidth || image.width) * s, ih = (image.naturalHeight || image.height) * s;
      c.fillStyle = '#f7f3ea'; c.beginPath(); c.roundRect?.(40, 30, 260, 260, 34); c.fill();
      c.drawImage(image, 170 - iw / 2, 160 - ih / 2, iw, ih);
    } else {
      // Default AI mark: a softly lit neural node cluster.
      c.fillStyle = '#f2b866'; c.beginPath(); c.roundRect?.(60, 50, 220, 220, 52); c.fill();
      const nodes = [[110, 110], [230, 110], [170, 160], [110, 215], [230, 215]];
      c.strokeStyle = '#2e383e'; c.lineWidth = 12; c.beginPath(); for (const [x, y] of nodes) { c.moveTo(170, 160); c.lineTo(x, y); } c.stroke();
      c.fillStyle = '#2e383e'; for (const [x, y] of nodes) { c.beginPath(); c.arc(x, y, x === 170 ? 30 : 20, 0, 7); c.fill(); }
      c.fillStyle = '#f2b866'; c.beginPath(); c.arc(170, 160, 12, 0, 7); c.fill();
    }
    const title = String(name || 'Codlyio Studio');
    c.fillStyle = '#f7f1e3'; c.textAlign = 'left'; c.textBaseline = 'middle';
    c.font = `700 ${title.length > 16 ? 72 : 92}px system-ui, sans-serif`; c.fillText(title, textX, 140, W - textX - 40);
    c.fillStyle = '#c9b48c'; c.font = '500 40px system-ui, sans-serif'; c.fillText('AI WORKSPACE', textX, 222, W - textX - 40);
    signTexture.needsUpdate = true;
  }
  drawSign();
  { const g = consoleTable(-29.5, -24.5, 3); vase(g, -.9, .95, 0); paperStack(g, .6, .95, 0, 4); }
  plant(-26, -24, 1, 'snake'); plant(-26, -9, .95, 'ficus');
  { const g = grp(-27.4, -15, -Math.PI / 2); rbox(g, 2.4, .1, .6, 0, .55, 0, C.oak, .05); for (const dx of [-1, 1]) box(g, .08, .5, .5, dx, .28, 0, C.black); blockGroup(g, 2.4, .6); }
  { const g = grp(-27, -20.6); cyl(g, .22, .03, 0, .1, 0, C.black, .22, 12); cyl(g, .03, 1.1, 0, .65, 0, C.black, .03, 8); const tab = rbox(g, .4, .03, .3, 0, 1.25, 0, '#1f2225', .03); tab.rotation.x = .5; block(-27, -20.6, .45, .45); }
  cyl(world, .16, .55, -26.1, .37, -12.4, '#3a3d40', .18, 12);
  label('Lobby', -29.5, -16.5, '#9aa0a6', 2);

  // Waiting area and reception ------------------------------------------------------------
  sofa(-33.2, 1, Math.PI / 2, '#8f969a'); coffeeTable(-30.6, 1, 1.4, .8, Math.PI / 2);
  armchair(-30.4, 5.4, Math.PI, '#a9a39a'); armchair(-30.4, -3.4, 0, '#a9a39a');
  tv(-33.87, 1.9, 6.4, Math.PI / 2, 1.6, 'lobby');
  plant(-33.3, -7.3, .9, 'round'); plant(-33.3, 9.3, 1, 'ficus'); plant(-25.6, 9.3, .9, 'snake');
  { const g = grp(-26, 5.6, -Math.PI / 2); box(g, .5, .9, .3, 0, .53, 0, C.oak); for (let i = 0; i < 4; i++) box(g, .42, .3, .02, 0, .5 + i * .1, .13 - i * .02, pick(['#e8d49c', '#a8d0e6', '#f0b8a8', '#c4e0b4'])); blockGroup(g, .5, .3); }
  waterCooler(-26, -7.3);
  station('Operations', -22.2, -2, Math.PI / 2, 'email', { extras: (g) => {
    // curved transaction counter facing the waiting area
    for (let i = 0; i < 9; i++) { const ang = Math.PI + (i - 4) * .2; const s = grp(Math.sin(ang) * 1.65, Math.cos(ang) * 1.65 + .3, ang, g); box(s, .36, 1.22, .1, 0, .61, 0, '#b8936a'); box(s, .4, .05, .34, 0, 1.25, -.1, '#f1ebdd'); }
    cyl(g, .16, .1, .2, 1.3, -1.3, '#f1ebdd', .2, 12); for (let k = 0; k < 6; k++) ball(g, .035, .2 + (k % 3 - 1) * .05, 1.37, -1.3 + (k > 2 ? .04 : -.04), pick(['#d84a3a', '#e3b448', '#3d6fa8']), 1, 1, 1, 6);
    plantPot(g, -.9, 1.28, -1.25, 1.5); const pad = rbox(g, .3, .02, .22, -.4, 1.29, -1.3, '#1f2225', .03); pad.rotation.x = -.3;
  } });
  block(-23.6, -2, 1.2, 3.4);
  { const g = grp(-19.6, 3, -Math.PI / 2); box(g, 1.3, 1.1, .45, 0, .63, 0, C.oak); for (let r = 0; r < 3; r++) for (let k = 0; k < 4; k++) { box(g, .27, .3, .02, -.45 + k * .3, .32 + r * .34, .2, '#b48b5a'); if ((r + k) % 3) box(g, .2, .04, .3, -.45 + k * .3, .2 + r * .34, .05, pick(['#f7f6f1', '#e6d8b8', '#c9dbe8'])); } blockGroup(g, 1.3, .45); }
  plant(-19.7, -7.3, .85, 'round'); plant(-19.7, 9.3, .85, 'ficus');
  label('Reception', -22.2, 1.2, '#c9a46a', 3);

  // Manager office --------------------------------------------------------------------------
  doorway('x', -19, -12, 12, 4, { type: 'window', swing: -1 });
  wall('z', -13, -18.5, 13);
  station('Executive', -19, -19.6, Math.PI, 'analytics', { wide: 3.2, depth: 1.5, top: C.walnut, ped: '#5b3f2d', dual: true, chair: '#3a2c25', extras: (g) => {
    rbox(g, .9, .07, 1.6, -1.95, 1.0, -.1, C.walnut, .05); box(g, .8, .9, 1.4, -1.95, .5, -.1, '#5b3f2d'); laptop(g, -1.95, 1.04, -.2, .5, 'email');
    box(g, .4, .14, .1, .9, 1.1, -.62, '#c9a46a'); box(g, .36, .1, .02, .9, 1.12, -.68, '#3a2c25');
  } });
  block(-17.05, -19.5, .9, 1.6);
  for (const dx of [-1, 1]) chair(world, -19 + dx, -17.3, 0, '#7a5a48', { arms: true, office: false });
  { const g = grp(-19, -24.45); box(g, 4.2, .9, .6, 0, .53, 0, '#5b3f2d'); box(g, 4.24, .05, .64, 0, 1.0, 0, C.walnut);
    for (let i = 0; i < 4; i++) { const t = grp(-1.5 + i * .45, 0, 0, g); cyl(t, .09, .06, 0, 1.06, 0, '#c9a46a', .09, 10); cyl(t, .025, .28, 0, 1.22, 0, '#d9b45a', .025, 8); ball(t, .08, 0, 1.42, 0, '#e3c066', 1, 1, 1, 8); }
    ball(g, .25, .9, 1.28, 0, '#5e8fb5', 1, 1, 1, 14); cyl(g, .05, .03, .9, 1.04, 0, '#c9a46a', .12, 10); paperStack(g, 1.6, 1.03, 0, 5); blockGroup(g, 4.2, .6); }
  bookshelf(-13.35, -19.5, 3, -Math.PI / 2, 2.15, C.walnut);
  sofa(-24.4, -15.5, Math.PI / 2, '#7d6a5d', 2.4); coffeeTable(-22.6, -15.5, 1.2, .7, Math.PI / 2); floorLamp(-24.4, -17.6);
  tv(-24.88, 1.95, -15.5, Math.PI / 2, 1.4, 'analytics');
  frame(-24.86, 1.75, -21, Math.PI / 2, .9, .7, '#e9e2cf'); frame(-24.86, 1.75, -22.4, Math.PI / 2, .9, .7, '#c9a46a');
  { const g = grp(-24.4, -12.8); cyl(g, .03, 1.9, 0, 1.0, 0, C.walnut, .03, 8); cyl(g, .25, .04, 0, .1, 0, C.walnut, .25, 10); for (let i = 0; i < 4; i++) { const hk = box(g, .04, .04, .22, Math.sin(i * 1.57) * .1, 1.85, Math.cos(i * 1.57) * .1, C.walnut, i * 1.57); hk.rotation.x = .5; } box(g, .45, .7, .15, .12, 1.45, 0, '#2f3a4a'); block(-24.4, -12.8, .5, .5); }
  plant(-24.3, -24.2, .9, 'ficus'); plant(-13.9, -24.2, .8, 'snake');
  frame(-19, 2.0, -24.86, 0, 1.4, .9, '#c9a46a');
  label('Manager office', -19, -13.6, '#a394c5', 3);

  // Conference room ---------------------------------------------------------------------------
  doorway('x', -6, -12, 14, 4, { type: 'window', swing: -1 });
  wall('z', 1, -18.5, 13);
  const ovalCenter = { x: -6, z: -18.8 };
  { const g = grp(ovalCenter.x, ovalCenter.z);
    const top = add(g, geo('ovaltop', () => new T.CylinderGeometry(1, 1, .08, 48)), C.walnut, 0, 1.0, 0); top.scale.set(3.75, 1, 1.5);
    const edge = add(g, geo('ovaledge', () => new T.CylinderGeometry(1, 1, .04, 48)), '#4a3020', 0, .95, 0); edge.scale.set(3.7, 1, 1.45);
    for (const dx of [-2, 2]) box(g, .5, .9, .7, dx, .5, 0, '#4a3020');
    const phone = add(g, geo('confphone', () => new T.CylinderGeometry(.22, .26, .06, 3)), C.black, 0, 1.07, 0); phone.rotation.y = .5;
    for (let i = 0; i < 6; i++) { const dx = -2.5 + i; cyl(g, .035, .22, dx, 1.15, .8, M('#9fd0e8', .2, { transparent: true, opacity: .6 }), .035, 8); box(g, .26, .01, .34, dx, 1.045, -.75, '#f6f4ee', (rnd() - .5) * .3); }
    laptop(g, -2.2, 1.04, -.55, .2, 'analytics'); laptop(g, 2.4, 1.04, .45, Math.PI - .2, 'sheet');
    block(ovalCenter.x, ovalCenter.z, 7.5, 3); }
  const meetingSeats = [];
  for (let i = 0; i < 6; i++) { const x = ovalCenter.x - 3.1 + i * 1.24; chair(world, x, ovalCenter.z - 2.05, Math.PI, C.black); chair(world, x, ovalCenter.z + 2.05, 0, C.black); meetingSeats.push({ x, z: ovalCenter.z - 2.05 }, { x, z: ovalCenter.z + 2.05 }); }
  for (const dx of [-4.55, 4.55]) { chair(world, ovalCenter.x + dx, ovalCenter.z, dx < 0 ? -Math.PI / 2 : Math.PI / 2, C.black); meetingSeats.push({ x: ovalCenter.x + dx, z: ovalCenter.z }); }
  meetingSeats.push({ x: -3, z: -23.4 });
  { const g = grp(-6, -24.82); box(g, 4.2, 2.3, .03, 0, 2.0, 0, '#f7f7f2'); box(g, 4.3, .1, .1, 0, 3.18, .02, '#d9dad6'); box(g, 3.9, 2.0, .01, 0, 2.0, .02, screenMat('analytics')); box(g, .6, .08, .1, 0, .88, .06, '#1f2225'); }
  { const g = grp(-11.8, -24.35); box(g, 1.8, .85, .55, 0, .5, 0, '#4a3020'); mug(g, -.4, .93, 0); mug(g, -.2, .93, .1); cyl(g, .12, .35, .4, 1.1, 0, '#c0c4c6', .1, 12); blockGroup(g, 1.8, .55); }
  flipchart(-12.1, -21, Math.PI / 2);
  plant(.3, -24.2, .85, 'snake'); plant(-12.3, -13, .85, 'round');
  clock(.86, 2.0, -18.5, -Math.PI / 2);
  label('Conference room', -6, -14, '#839ab8', 3);

  // Engineering and server room ----------------------------------------------------------------
  doorway('x', 10.5, -12, 19, -2.3, { type: 'window', swing: -1 });
  wall('z', 20, -18.5, 13);
  station('Software Development', 3.6, -21.6, 0, 'code', { dual: true });
  station('Software Development', 8, -21.6, 0, 'code');
  station('__qa', 5.2, -15.4, Math.PI, 'qa');
  station('Software Development', 11.2, -15.4, Math.PI, 'code', { top: '#f1efe9' });
  standingDesk(11.6, -22.2, 0, 'code');
  { const g = grp(11.6, -22.2); ball(g, .07, .6, 1.47, .2, '#f2c94c', 1, .9, 1, 10); ball(g, .045, .63, 1.56, .2, '#f2c94c', 1, 1, 1, 8); }
  tv(8, 2.05, -24.87, 0, 2.6, 'grafana');
  frame(5.5, 1.8, -24.87, 0, .9, 1.2, '#3d6fa8');
  whiteboard(1.13, -18.5, Math.PI / 2, 3.2);
  beanbag(2.2, -13.3, '#3d6fa8'); beanbag(3.5, -13, '#e3b448');
  { const g = grp(12.8, -12.8); box(g, .6, .9, .6, 0, .53, 0, '#2c2f33'); box(g, .5, .7, .02, 0, .53, .31, M('#cfe6f2', .2, { emissive: '#9fd0e8', emissiveIntensity: .25 })); for (let k = 0; k < 6; k++) cyl(g, .03, .12, -.15 + (k % 3) * .15, .35 + Math.floor(k / 3) * .3, .2, ['#d84a3a', '#4fa86a', '#3d6fa8'][k % 3], .03, 8); mug(g, .1, .98, 0); block(12.8, -12.8, .6, .6); }
  plant(1.7, -24.2, .85, 'snake');
  // Server room: raised floor, glass partition, racks with live LEDs, DevOps console.
  wall('z', 13.5, -21.25, 7.5, { type: 'window' });
  doorway('x', 16.75, -17.5, 6.5, 0, { type: 'window', swing: -1, leaf: glassDoor });
  for (const x of [14.6, 15.85, 17.1, 18.35]) rack(x, -24.1);
  { const g = grp(19.45, -24.2); box(g, .9, 2.1, .7, 0, 1.15, 0, '#e7e8e4'); for (let i = 0; i < 6; i++) box(g, .7, .03, .02, 0, 1.6 + i * .07, .36, '#9a9c99'); box(g, .2, .1, .02, .25, .5, .36, M('#7fe0a0', .3, { emissive: '#4fe08a', emissiveIntensity: .7 })); blockGroup(g, .9, .7); }
  { const g = grp(14.3, -18.4); box(g, .8, 2.0, .6, 0, 1.08, 0, '#dfe1de'); for (let i = 0; i < 8; i++) box(g, .7, .03, .02, 0, 1.2 + i * .09, .31, '#9a9c99'); box(g, .2, .12, .02, 0, .7, .31, screenMat('grafana')); block(14.3, -18.4, .8, .6); }
  { const g = grp(19.6, -18.2); box(g, .3, .55, .2, 0, .5, 0, '#c44f43'); cyl(g, .12, .5, -.35, .35, 0, '#d84a3a', .12, 10); }
  box(world, 4.6, .08, .4, 16.5, 2.9, -23.6, '#4b5359');
  station('__server', 16.6, -20.6, 0, 'server', { top: '#e9ebe8', wide: 2.7 });
  label('Engineering', 5.5, -13.6, '#8194b8', 3);
  label('Server room', 16.75, -19, '#819ba5', 3);

  // Kitchen -------------------------------------------------------------------------------------
  doorway('x', 27, -12, 14, -3, { type: 'window', swing: -1 });
  counter(24.5, -24.45, 8);
  { const g = grp(24.5, -24.45);
    box(g, .8, .04, .5, -1.6, 1.07, -.02, M('#c3c7cb', .25, { metalness: .6 })); const tap = box(g, .04, .3, .04, -1.6, 1.22, -.25, chrome); tap.rotation.x = .2;
    box(g, .55, .33, .4, 1.6, 1.23, -.05, '#2b2e32'); box(g, .38, .24, .02, 1.53, 1.23, .16, '#121416');
    box(g, .38, .5, .38, .4, 1.31, -.05, '#1e2123'); box(g, .2, .06, .2, .4, 1.11, .08, '#3c3f42'); mug(g, .4, 1.06, .1, '#f2efe8');
    for (let i = 0; i < 4; i++) mug(g, -.4 + i * .17, 1.06, .12); box(g, .3, .3, .2, 3.2, 1.21, -.1, '#d0d2cf');
    cyl(g, .1, .25, 2.5, 1.18, -.1, C.steel, .08, 12); { const bowl = cyl(g, .22, .1, -2.7, 1.11, 0, '#e9e2d4', .26, 16); void bowl; for (let k = 0; k < 6; k++) ball(g, .06, -2.7 + Math.cos(k) * .1, 1.18, Math.sin(k) * .1, ['#d84a3a', '#e3b448', '#79a564'][k % 3], 1, 1, 1, 8); } }
  { const g = grp(29.4, -24.4); box(g, 1.05, 2.4, .85, 0, 1.28, 0, '#e7e8e4'); box(g, .02, 2.3, .02, 0, 1.3, .43, '#bfc2c0'); for (const y of [.9, 1.9]) box(g, .04, .5, .05, -.08, y, .45, C.steel); for (let i = 0; i < 6; i++) box(g, .14, .14, .01, -.3 + (i % 3) * .2, 1.6 + Math.floor(i / 3) * .2, .44, pick(['#f6e37a', '#a6dcef', '#f5a9b8', '#ffffff']), (rnd() - .5) * .3); blockGroup(g, 1.05, .85); }
  vending(30.8, -24.3, 0, 'drinks'); vending(32.2, -24.3, 0, 'snacks');
  const coffeeSeats = [];
  for (const [tx, tz] of [[23.4, -18.6], [27.4, -18.6], [31.4, -18.6]]) {
    roundTable(tx, tz, .62); for (const [dx, dz, ang] of [[-1.15, 0, -Math.PI / 2], [1.15, 0, Math.PI / 2], [0, -1.15, Math.PI], [0, 1.15, 0]]) { chair(world, tx + dx, tz + dz, ang, '#c9b48c', { arms: false, office: false }); coffeeSeats.push({ x: tx + dx, z: tz + dz }); }
    mug(world, tx + .2, 1.0, tz - .1); cyl(world, .06, .12, tx - .2, 1.06, tz + .1, '#f2efe8', .06, 8);
  }
  for (const tx of [27.4, 31.4]) { roundTable(tx, -14.6, .55); for (const dx of [-1.05, 1.05]) chair(world, tx + dx, -14.6, dx < 0 ? -Math.PI / 2 : Math.PI / 2, '#c9b48c', { arms: false, office: false }); }
  coffeeSeats.push({ x: 22.5, z: -22.7 }, { x: 24.5, z: -22.7 }, { x: 26.5, z: -22.7 });
  trash(33.3, -21, '#3f7fc4'); trash(33.3, -20.2); trash(33.3, -19.4, '#4f8a5d');
  plant(33.2, -13, .85, 'round');
  clock(31.5, 2.75, -24.85, 0);
  whiteboard(20.12, -18.5, Math.PI / 2, 2.2, 'cork');
  label('Kitchen', 27, -13.6, '#ad9277', 2);

  // Team rooms between the corridors ----------------------------------------------------------
  // Product & Research: paired desks, roadmap wall, research library and a device bench.
  doorway('x', -13, -8, 12, 0, { swing: 1 });
  wall('z', -19, -1, 14);
  doorway('x', -13, 6, 12, 3, { type: 'window', swing: -1 });
  wall('z', -7, -1, 14);
  deskPair(-15.5, -4.4, ['Product', 'analytics'], ['Product', 'email', { dual: true }]);
  deskPair(-10.5, -4.4, ['Research', 'analytics', { dual: true }], ['Research', 'sheet']);
  whiteboard(-16.6, -7.88, 0, 3.6, 'cork');
  frame(-10.2, 1.8, -7.9, 0, 1.0, .8, '#9cb7c9'); frame(-8.6, 1.8, -7.9, 0, 1.0, .8, '#d9b77a');
  whiteboard(-18.87, -2, Math.PI / 2, 3);
  bookshelf(-18.68, 3.4, 2.6, Math.PI / 2, 2.1);
  armchair(-16.8, 3.2, Math.PI / 2, '#c9a46a'); armchair(-14.2, 3.2, -Math.PI / 2, '#c9a46a');
  { const g = sideTable(-15.5, 4.6); ball(g, .18, 0, .9, 0, '#5e8fb5', 1, 1, 1, 14); cyl(g, .05, .2, 0, .72, 0, '#c9a46a', .08, 8); }
  floorLamp(-17.9, 5.4);
  deviceTable(-10.5, 2.4);
  for (const dx of [-.9, .9]) stool(world, -10.5 + dx, 3.5, .62);
  plant(-7.6, -7.4, .8, 'snake'); plant(-7.6, 5.4, .8, 'round');
  label('Product & Research', -13, -1.2, '#839ab8', 3);

  // Data & Analytics: dashboard wall, analysis desks, a standing desk and a review table.
  doorway('x', -1, -8, 12, 1, { swing: 1 });
  doorway('x', -1, 6, 12, -3, { type: 'window', swing: -1 });
  wall('z', 5, -1, 14);
  deskPair(-3.6, -4.4, ['Data & Analytics', 'sheet', { dual: true }], ['Data & Analytics', 'analytics', { dual: true }]);
  standingDesk(2.8, -5.2, 0, 'analytics');
  tv(-5.2, 1.95, -7.9, 0, 1.5, 'analytics'); tv(-3.4, 1.95, -7.9, 0, 1.5, 'sheet'); tv(3.2, 1.95, -7.9, 0, 1.5, 'grafana');
  whiteboard(-6.87, -1, Math.PI / 2, 3);
  roundTable(-1, 2.8, .75, '#f1efe9');
  for (const [dx, dz, ang] of [[-1.2, 0, -Math.PI / 2], [1.2, 0, Math.PI / 2], [0, -1.2, Math.PI], [0, 1.2, 0]]) chair(world, -1 + dx, 2.8 + dz, ang, C.black);
  laptop(world, -1.2, 1.0, 2.7, .4, 'analytics'); box(world, .3, .01, .4, -.7, 1.0, 3, C.paper, .3);
  for (const z of [.4, 1.1]) fileCabinet(4.3, z, -Math.PI / 2, 4);
  { const g = grp(4.25, -1.5, -Math.PI / 2); box(g, 1.3, .9, .6, 0, .53, 0, '#c9cbc8'); rbox(g, .7, .32, .5, 0, 1.15, 0, '#e3e3df', .04); box(g, .5, .03, .3, 0, 1.33, -.05, '#3d4248'); paperStack(g, 0, 1.03, .2, 3); blockGroup(g, 1.3, .6); }
  flipchart(2.6, 4.4, -.6);
  plant(-6.4, 5.4, .8, 'ficus'); plant(4.4, 5.4, .8, 'snake');
  label('Data & Analytics', -1, -1.2, '#b5a36f', 3);

  // Marketing (growth and paid ads): campaign wall, creative wall, war-room table.
  doorway('x', 11, -8, 12, 0, { swing: 1 });
  doorway('x', 11, 6, 12, -2, { type: 'window', swing: -1 });
  wall('z', 17, -1, 14, { type: 'window' });
  deskPair(8.4, -4.4, ['Growth & Marketing', 'social', { dual: true }], ['Advertising', 'analytics', { dual: true }]);
  deskPair(13.6, -4.4, ['Advertising', 'email'], ['Growth & Marketing', 'sheet']);
  whiteboard(7.4, -7.88, 0, 3.4, 'cork');
  neon(14.6, 2.0, -7.9, 0, '#7fd6ff');
  for (let i = 0; i < 6; i++) frame(5.12, 1.3 + Math.floor(i / 3) * .8, -3 + (i % 3) * 1.1, Math.PI / 2, .8, .7, ['#e98a4a', '#3d6fa8', '#e3b448', '#c44f43', '#4f8a5d', '#7a5a8c'][i]);
  productShelf(5.35, 3.4, 2.6, Math.PI / 2);
  highTable(13.2, 2.6, 2, .9);
  for (const dx of [-.7, .7]) for (const dz of [-.8, .8]) stool(world, 13.2 + dx, 2.6 + dz, .95, '#c96f5a');
  laptop(world, 12.8, 1.33, 2.5, .3, 'social'); box(world, .3, .01, .4, 13.7, 1.33, 2.7, C.paper, -.2);
  beanbag(8.2, 3.2, '#e98a4a'); beanbag(9.5, 3.6, '#3d6fa8');
  { const g = grp(16.4, 2.6, -Math.PI / 2); box(g, .08, 1.2, .5, 0, .6, 0, C.black); box(g, .6, .05, .6, 0, .05, 0, C.black); rbox(g, 1.6, .93, .06, 0, 1.6, 0, '#16181a', .02); box(g, 1.54, .87, .01, 0, 1.6, .035, screenMat('analytics')); block(16.4, 2.6, .6, .6); }
  plant(16.4, -7.4, .8, 'ficus'); plant(16.4, 5.4, .8, 'round');
  label('Marketing', 11, -1.2, '#aa8290', 3);

  // Corridors: cabinets and greenery along the solid walls, nothing in the walking lane.
  for (const x of [-18.2, -17.5]) fileCabinet(x, -8.45, Math.PI, 4);
  waterCooler(5.6, -8.45);
  plantRow([[-6.4, -8.5, .8], [16.4, -8.5, .8]], 'snake');
  plantRow([[-18.5, 9.4, .8], [-6.4, 9.4, .8], [0.6, 9.4, .75]], 'round');

  // Front rooms ------------------------------------------------------------------------------------
  // Video studio with a green cyclorama, lights, camera and an edit bay.
  doorway('x', -26.5, 10, 15, 4.5, { swing: 1 });
  wall('z', -19, 16.5, 13);
  { const g = grp(-33.84, 17, Math.PI / 2); box(g, 8, 2.85, .04, 0, 1.5, 0, '#46a86a'); }
  station('__video', -24.3, 13.6, 0, 'video', { dual: true });
  station('Content studio', -24.3, 20.2, Math.PI, 'design');
  { const g = grp(-28.5, 17, -Math.PI / 2); for (let i = 0; i < 3; i++) { const leg = box(g, .03, 1.3, .03, Math.sin(i * 2.09) * .2, .65, Math.cos(i * 2.09) * .2, C.black); leg.rotation.x = Math.cos(i * 2.09) * .2; leg.rotation.z = -Math.sin(i * 2.09) * .2; } box(g, .45, .32, .62, 0, 1.45, 0, '#1e2123'); cyl(g, .12, .3, 0, 1.47, -.42, '#111315', .14, 14).rotation.x = Math.PI / 2; box(g, .2, .14, .02, .2, 1.6, .32, screenMat('video')); box(g, .5, .35, .03, 0, 1.75, -.6, M('#151718', .3)); block(-28.5, 17, .6, .6); }
  for (const [x, z, a] of [[-30.5, 13.8, -2.3], [-30.5, 20.2, -.8]]) { const g = grp(x, z, a); cyl(g, .03, 1.9, 0, 1.05, 0, C.black, .03, 8); for (let i = 0; i < 3; i++) box(g, .04, .04, .7, 0, .12, 0, C.black, i * 2.09); const head = grp(0, 0, 0, g, 2.05); box(head, .9, .7, .35, 0, 0, 0, '#25282b'); const diffuser = M('#fffaf0', .5, { emissive: '#fff6e0', emissiveIntensity: .9 }); diffuser.userData.noShadow = true; box(head, .84, .64, .02, 0, 0, .18, diffuser); head.rotation.x = -.2; block(x, z, .7, .7); }
  { const g = grp(-27, 21.8); cyl(g, .03, 2.2, 0, 1.15, 0, C.black, .03, 8); const boom = box(g, .03, .03, 1.8, 0, 2.2, -.8, C.black); boom.rotation.x = -.15; cyl(g, .05, .3, 0, 2.05, -1.6, '#3a3d40', .05, 8); block(-27, 21.8, .4, .4); }
  { const g = grp(-27.4, 14.4, -.6); for (const dx of [-.25, .25]) { const l = box(g, .04, .9, .04, dx, .45, 0, C.walnut); l.rotation.z = dx * .3; } box(g, .55, .04, .45, 0, .75, 0, '#2c2f33'); box(g, .55, .4, .03, 0, 1.05, .22, '#2c2f33'); block(-27.4, 14.4, .6, .5); }
  cases(-20, 21.8);
  for (let i = 0; i < 8; i++) { const g = grp(-32.6 + (i % 4) * 1.1, 10.09, 0, world, 1.0 + Math.floor(i / 4) * .9); for (let k = 0; k < 9; k++) box(g, .3, .3, .1 + (k % 2) * .05, -.32 + (k % 3) * .32, -.32 + Math.floor(k / 3) * .32, .05, '#3a3f45'); }
  { const g = grp(-22, 10.1, 0, world, 2.3); box(g, .9, .28, .06, 0, 0, 0, '#2b0f0f'); box(g, .8, .2, .02, 0, 0, .04, M('#ff5a4a', .4, { emissive: '#ff3a2a', emissiveIntensity: 1.2 })); }
  label('Video studio', -26.5, 12, '#a187a8', 3);

  // Social & content: creator desks, ring light, podcast table, product photo set.
  doorway('x', -12.5, 10, 13, 3, { type: 'window', swing: 1 });
  wall('z', -6, 16.5, 13);
  station('Content', -16, 13.6, 0, 'email', { dual: true, screen: 'social' });
  station('Content', -12, 13.6, 0, 'social');
  whiteboard(-15, 10.12, 0, 3.4, 'cork');
  neon(-7.4, 2.0, 10.1, 0, '#ff8ad8');
  { const g = grp(-9.2, 19.2); cyl(g, .8, .06, 0, .98, 0, '#2f3236', .8, 28); cyl(g, .06, .9, 0, .5, 0, C.black, .06, 8); cyl(g, .35, .04, 0, .1, 0, C.black, .35, 16);
    for (const dx of [-.4, .4]) { box(g, .03, .5, .03, dx, 1.24, 0, C.black); const mic = cyl(g, .05, .2, dx, 1.55, .1, '#1b1d1f', .06, 10); mic.rotation.x = .5; ball(g, .065, dx, 1.65, .16, '#3d4246', 1, 1, 1, 8); }
    block(-9.2, 19.2, 1.6, 1.6); }
  for (const dx of [-1.25, 1.25]) chair(world, -9.2 + dx, 19.2, dx < 0 ? -Math.PI / 2 : Math.PI / 2, '#d9874a', { arms: false });
  { const g = grp(-16.5, 19.6); cyl(g, .025, 1.6, 0, .85, 0, C.black, .025, 8); for (let i = 0; i < 3; i++) box(g, .03, .03, .6, 0, .1, 0, C.black, i * 2.09); const ring = torus(g, .4, .045, 0, 1.85, 0, M('#fffaf0', .4, { emissive: '#fff4dc', emissiveIntensity: 1 })); ring.material.userData.noShadow = true; box(g, .1, .2, .02, 0, 1.85, .02, '#1b1d1f'); block(-16.5, 19.6, .6, .6); }
  { const g = grp(-13.6, 18.3); rbox(g, 1.4, .06, .8, 0, .95, 0, '#f1efe9', .04); for (const dx of [-.6, .6]) box(g, .05, .9, .7, dx, .47, 0, C.metal); const sweep = box(g, 1.2, .6, .02, 0, 1.28, -.35, '#ffffff'); sweep.rotation.x = .2; box(g, .2, .25, .2, -.2, 1.1, 0, '#e98a4a'); cyl(g, .07, .2, .25, 1.08, .05, '#3d6fa8', .07, 10); blockGroup(g, 1.4, .8); }
  beanbag(-13.5, 21.6, '#d9874a'); beanbag(-12, 21.8, '#5e7f8f');
  sofa(-6.6, 15.5, -Math.PI / 2, '#c96f5a', 2.4);
  bookshelf(-18.72, 17, 2.4, Math.PI / 2, 1.6, '#2f3236');
  plant(-6.6, 22.2, .85, 'snake');
  label('Social & content', -12.5, 12, '#a187a8', 3);

  // Restroom with two stalls and a vanity.
  doorway('x', -3, 10, 6, 0, { swing: 1 });
  wall('z', 0, 16.5, 13);
  for (const z of [21.6, 18.4]) { const g = grp(-5.45, z, Math.PI / 2); box(g, .4, .4, .55, 0, .3, .05, '#f7f7f4'); ball(g, .25, 0, .45, .25, '#f7f7f4', 1, .55, 1.3, 14); box(g, .5, .5, .2, 0, .78, -.2, '#f7f7f4'); block(-5.45, z, .9, .7); }
  for (const z of [20, 16.8]) box(world, 1.8, 2.0, .06, -5.1, 1.1, z, '#c9d3d6');
  box(world, .06, 2.0, 1.2, -4.2, 1.1, 22.4, '#c9d3d6'); box(world, .06, 2.0, 1.2, -4.2, 1.1, 17.4, '#c9d3d6');
  { const g = grp(-.45, 14.5, -Math.PI / 2); box(g, 2.2, .85, .55, 0, .5, 0, '#6b5b4e'); box(g, 2.24, .05, .6, 0, .95, 0, '#efece6'); for (const dx of [-.55, .55]) { ball(g, .2, dx, .95, .02, '#ffffff', 1, .35, .8, 14); box(g, .04, .22, .04, dx, 1.06, -.18, chrome); } box(g, 2.0, .9, .03, 0, 1.75, -.26, M('#dfeaee', .08, { metalness: .4 })); blockGroup(g, 2.2, .55); }
  { const g = grp(-.12, 17.2, -Math.PI / 2, world, 1.3); box(g, .35, .45, .14, 0, 0, 0, '#e7e8e4'); }
  trash(-.5, 12.2);
  label('Restroom', -3, 12.6, '#9aa0a6', 1);
  const restroomSpots = [{ x: -3, z: 15.6 }, { x: -3, z: 19.2 }];

  // Support booth: two desks with headsets, queue screen and a knowledge shelf.
  doorway('x', 3.5, 10, 7, 0, { type: 'window', swing: 1 });
  wall('z', 7, 16.5, 13);
  station('Customer Support', 3.5, 14.4, 0, 'support', { dual: true });
  station('Customer Support', 3.5, 20.8, Math.PI, 'support');
  bookshelf(.35, 18, 2.2, Math.PI / 2, 1.6, '#e9e7e1');
  tv(3.5, 1.95, 10.1, 0, 1.4, 'tickets');
  plant(6.4, 11, .75, 'round'); plant(6.4, 22.2, .75, 'snake');
  label('Support', 3.5, 12.3, '#ad9277', 3);

  // Print & supplies alcove, open to the south corridor.
  { const g = grp(8.4, 22.6, Math.PI); box(g, 2.2, 1.9, .55, 0, 1.03, 0, '#9da2a6'); for (let r = 0; r < 4; r++) { box(g, 2.1, .03, .5, 0, .2 + r * .5, .02, '#7f8589'); for (let k = 0; k < 5; k++) box(g, .36, .22, .4, -.8 + k * .4, .33 + r * .5, .05, r % 2 ? '#f4f2ea' : pick(['#e6d8b8', '#c9dbe8', '#f4f2ea'])); } blockGroup(g, 2.2, .55); }
  copier(11, 22.2, Math.PI);
  { const g = grp(10, 17.4); rbox(g, 2.2, .06, 1, 0, 1.0, 0, C.oak, .05); box(g, 2.0, .9, .9, 0, .5, 0, '#c9cbc8'); for (let k = 0; k < 4; k++) paperStack(g, -.75 + k * .5, 1.03, 0, 2 + k); box(g, .2, .06, .1, .8, 1.06, .3, '#2c2f33'); blockGroup(g, 2.2, 1); }
  for (let i = 0; i < 3; i++) box(world, .6, .32, .45, 7.7 + (i % 2) * .1, .26 + i * .33, 19.6, '#d9c7a2', i * .2);
  block(7.7, 19.6, .7, .6);
  trash(12.5, 19.4, '#3f7fc4'); trash(12.5, 18.7, '#4f8a5d');
  label('Print & supplies', 10, 15, '#9aa0a6', 1);

  // Focus booths and lockers.
  lockers(16.5, 11.2, 6);
  phoneBooth(15, 20.7, 0, '#5e7f8f'); phoneBooth(18.4, 20.7, 0, '#a7865f');
  { const g = grp(16.6, 15.6); rbox(g, 2.4, .1, .55, 0, .55, 0, C.oak, .05); for (const dx of [-1, 1]) box(g, .08, .5, .45, dx, .28, 0, C.black); blockGroup(g, 2.4, .55); }
  plant(13.6, 13.4, .8, 'snake'); plant(19.4, 13.4, .8, 'snake');
  label('Focus booths', 16.6, 17.6, '#819ba5', 2);

  // Annex: design studio, then a lounge behind an open shelf ------------------------------------
  doorway('z', 20, -3, 18, 7, { swing: 1 });
  doorway('z', 20, 14.5, 17, 6.5, { swing: 1 });
  station('Design', 24.4, -7.4, 0, 'design');
  station('Design', 30.4, -7.4, 0, 'design');
  whiteboard(20.12, -4.5, Math.PI / 2, 3.2, 'cork');
  bookshelf(20.36, 1.6, 2.6, Math.PI / 2, 1.4, '#e9e7e1');
  frame(20.12, 1.8, 4, Math.PI / 2, 1, .8, '#d98b6a');
  { const g = grp(27.2, -2); rbox(g, 3.4, .07, 1.6, 0, 1.0, 0, '#f1efe9', .05); for (const dx of [-1.5, 1.5]) for (const dz of [-.65, .65]) box(g, .07, .95, .07, dx, .5, dz, C.metal);
    for (let i = 0; i < 6; i++) box(g, .3, .01, .3, -1.2 + i * .45, 1.04, -.3, ['#d98b6a', '#5b7f73', '#e3b448', '#3d6fa8', '#c44f43', '#2f3236'][i]); laptop(g, .8, 1.035, .3, -.3, 'design'); paperStack(g, -.8, 1.035, .35, 4); blockGroup(g, 3.4, 1.6); }
  for (const dx of [-1, 1]) chair(world, 27.2 + dx, -.5, 0, '#d9874a', { arms: false, office: false });
  { const g = grp(32.8, -2.6, -.5); for (const dx of [-.4, .4]) { const leg = box(g, .05, 1.9, .06, dx, .95, 0, '#b38a5b'); leg.rotation.z = dx * -.15; } const back = box(g, .05, 1.8, .06, 0, .9, -.4, '#b38a5b'); back.rotation.x = -.2; box(g, 1.1, 1.35, .04, 0, 1.6, .06, C.paper); box(g, .8, .6, .01, .05, 1.7, .09, '#a8c4b0'); box(g, .9, .05, .14, 0, .92, .08, '#b38a5b'); block(32.8, -2.6, 1, .8); }
  { const g = grp(32.9, 2, -Math.PI / 2); box(g, 1.4, .9, .9, 0, .53, 0, '#e9e7e1'); for (let i = 0; i < 6; i++) { box(g, 1.3, .01, .01, 0, .2 + i * .13, .46, '#b9b6ad'); box(g, .2, .03, .02, 0, .26 + i * .13, .46, '#8a8780'); } box(g, .9, .01, .6, -.1, .99, 0, '#c4e0b4', .2); blockGroup(g, 1.4, .9); }
  plantRow([[21, -11.4, .9], [33.2, -11.4, .85], [21, 4.2, .8]], 'ficus');
  label('Design studio', 27, -4.6, '#b18491', 3);
  bookshelf(27, 5, 7, 0, 1.1, '#e9e7e1');
  for (const dx of [-2.8, 0, 2.8]) plantPot(world, 27 + dx, 1.25, 5, 2.6);
  sofa(27, 22, Math.PI, '#5e7f8f', 3.6); armchair(22.8, 18.2, Math.PI / 2, '#d9b77a'); armchair(31.2, 18.2, -Math.PI / 2, '#d9b77a'); coffeeTable(27, 18.4, 1.8, .9);
  bookshelf(20.32, 15.5, 3, Math.PI / 2, 2.1); bookshelf(20.32, 19.2, 2.6, Math.PI / 2, 2.1);
  pingPong(26.4, 10.8);
  { const g = grp(32.6, 13.8, Math.PI / 2); box(g, 2.1, .32, 1.1, 0, 1.0, 0, '#3e2f25'); box(g, 1.9, .02, .9, 0, 1.17, 0, '#3f9a5a'); for (const dx of [-.9, .9]) for (const dz of [-.45, .45]) box(g, .1, .85, .1, dx, .45, dz, '#3e2f25'); for (let i = 0; i < 6; i++) { cyl(g, .015, 1.6, -.75 + i * .3, 1.12, 0, chrome, .015, 6).rotation.x = Math.PI / 2; for (let k = 0; k < 2; k++) box(g, .05, .12, .05, -.75 + i * .3, 1.08, (k - .5) * .3, i % 2 ? '#d84a3a' : '#3d6fa8'); } blockGroup(g, 2.1, 1.1); }
  arcade(32.9, 8.6, -Math.PI / 2);
  floorLamp(21.2, 21.8); { const g = sideTable(31.6, 21.6); mug(g, 0, .64, 0); }
  plantRow([[33.2, 22.2, 1], [21, 12.5, .85], [33.2, 17, .8]], 'ficus');
  label('Lounge', 27, 14.5, '#849b84', 2);

  bake(world);
  return {
    labels, stations, obstacles, meetingSeats, coffeeSeats, restroomSpots,
    meetingCenter: ovalCenter, coffeeCenter: { x: 27.4, z: -18.6 },
    bounds: { minX: -33.5, maxX: 33.5, minZ: -24.5, maxZ: 22.5 },
    setBrand: drawSign,
    tick(time) { for (const b of blinkers) b.m.emissiveIntensity = .5 + Math.max(0, Math.sin(time * .001 * b.speed + b.phase)) * 1.4; }
  };

  // Static furniture shares few materials, so it is merged per material into a
  // handful of draw calls once it has been placed.
  function bake(root) {
    root.updateMatrixWorld(true);
    const buckets = new Map();
    root.traverse((o) => { if (o.isMesh) { if (!buckets.has(o.material)) buckets.set(o.material, []); buckets.get(o.material).push(o); } });
    for (const [m, list] of buckets) {
      let count = 0;
      const parts = list.map((o) => { const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); g.applyMatrix4(o.matrixWorld); count += g.attributes.position.count; return g; });
      const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), uv = new Float32Array(count * 2); let offset = 0;
      for (const g of parts) { pos.set(g.attributes.position.array, offset * 3); nor.set(g.attributes.normal.array, offset * 3); if (g.attributes.uv) uv.set(g.attributes.uv.array, offset * 2); offset += g.attributes.position.count; g.dispose(); }
      const merged = new T.BufferGeometry(); merged.setAttribute('position', new T.BufferAttribute(pos, 3)); merged.setAttribute('normal', new T.BufferAttribute(nor, 3)); merged.setAttribute('uv', new T.BufferAttribute(uv, 2)); merged.computeBoundingSphere();
      const mesh = new T.Mesh(merged, m); mesh.castShadow = !m.userData.noShadow; mesh.receiveShadow = true; scene.add(mesh);
    }
    scene.remove(root);
  }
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
