import * as THREE from "./node_modules/three/build/three.module.js";
import { createOfficeInterior, findOfficePath, officeStationKey } from "./office-layout.js";

const DEPARTMENTS = [
  "Executive", "Product", "Research", "Data & Analytics", "Software Development", "Design",
  "Content", "Customer Support", "Operations", "Advertising", "Growth & Marketing", "Content studio"
];
const DEPARTMENT_COLORS = ["#a394c5", "#839ab8", "#80a999", "#b5a36f", "#8194b8", "#b18491", "#a187a8", "#ad9277", "#849b84", "#ae8d70", "#aa8290", "#819ba5"];
// Rooms that belong to a department show that department's colour beside their label.
const ROOM_DEPARTMENTS = {
  "Manager office": "Executive", "Reception": "Operations", "Engineering": "Software Development", "Server room": "Software Development",
  "Product & Research": "Product", "Data & Analytics": "Data & Analytics", "Marketing": "Growth & Marketing", "Video studio": "Content",
  "Social & content": "Content", "Support": "Customer Support", "Design studio": "Design"
};
let departmentOverrides = {};
export function getDepartmentColor(department) {
  if (departmentOverrides[department]) return departmentOverrides[department];
  const index = DEPARTMENTS.indexOf(department);
  return DEPARTMENT_COLORS[index < 0 ? 0 : index];
}
export function setDepartmentColors(colors) {
  const next = {};
  Object.entries(colors || {}).forEach(([department, color]) => { if (/^#[0-9a-f]{6}$/i.test(color)) next[department] = color; });
  if (JSON.stringify(next) === JSON.stringify(departmentOverrides)) return;
  departmentOverrides = next;
  state.roomLabels.forEach(refreshRoomLabel);
}
function refreshRoomLabel(label) {
  if (!label.element) return;
  const department = ROOM_DEPARTMENTS[label.text];
  label.element.classList.toggle("has-department", Boolean(department));
  if (department) {
    const color = getDepartmentColor(department);
    label.element.style.setProperty("--department-color", color);
    label.element.querySelector(".office-label-dot").style.backgroundColor = color;
  }
}
const WORKER_GROUND = 0.08;
const ZOOM_MIN = 0.62;
const ZOOM_MAX = 6;
const state = { renderer: null, scene: null, camera: null, observer: null, raycaster: null, pointer: null, workers: new Map(), container: null, labelLayer: null, roomLabels: [], labelPosition: new THREE.Vector3(), visible: false, options: {}, azimuth: 0.72, dragAzimuth: 0, polar: 0.96, distance: 82, selected: "", lastTime: 0, lastLabelUpdate: 0, target: new THREE.Vector3(0, 0.2, 0), onSelect: null, onHover: null, onZoom: null, hovered: "", ground: null, lastMapScale: null };

function material(color, roughness = 0.78, extra = {}) {
  return new THREE.MeshStandardMaterial(Object.assign({ color, roughness }, extra));
}

function box(scene, dimensions, position, color, extra = {}) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(dimensions[0], dimensions[1], dimensions[2]), material(color, extra.roughness == null ? 0.78 : extra.roughness, extra.material || {}));
  mesh.position.set(position[0], position[1], position[2]);
  mesh.castShadow = extra.castShadow !== false;
  mesh.receiveShadow = true;
  if (extra.rotationY) mesh.rotation.y = extra.rotationY;
  scene.add(mesh);
  return mesh;
}

function makeLabel(text, background = "#292b32", foreground = "#f2f0e9", width = 512) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = 128;
  const context = canvas.getContext("2d");
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = background;
  context.beginPath();
  context.roundRect(8, 8, canvas.width - 16, canvas.height - 16, 23);
  context.fill();
  context.fillStyle = foreground;
  context.font = "600 40px system-ui, sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(String(text), canvas.width / 2, canvas.height / 2 + 2, canvas.width - 48);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false }));
  sprite.scale.set(2.15, 0.54, 1);
  return sprite;
}

function makeWorldLabel(kind, text, color) {
  const element = document.createElement("div");
  element.className = `office-world-label ${kind}`;
  element.setAttribute("aria-hidden", "true");
  element.style.setProperty("--department-color", color);
  const dot = document.createElement("span");
  dot.className = "office-label-dot";
  dot.style.backgroundColor = color;
  const copy = document.createElement("span");
  copy.className = "office-label-text";
  copy.textContent = text;
  element.append(dot, copy);
  return { element, copy };
}

function ensureWorldLabelLayer(container) {
  if (!state.labelLayer) {
    state.labelLayer = document.createElement("div");
    state.labelLayer.className = "office-label-layer";
  }
  if (state.labelLayer.parentElement !== container) container.appendChild(state.labelLayer);
  state.roomLabels.forEach((label) => {
    if (!label.element) {
      const created = makeWorldLabel("room", label.text, label.color);
      label.element = created.element;
      label.copy = created.copy;
      refreshRoomLabel(label);
    }
    if (label.element.parentElement !== state.labelLayer) state.labelLayer.appendChild(label.element);
  });
}

function updateWorldLabels() {
  if (!state.labelLayer || !state.container || !state.camera) return;
  const now = performance.now();
  if (now - state.lastLabelUpdate < 80) return;
  state.lastLabelUpdate = now;
  const width = state.container.clientWidth;
  const height = state.container.clientHeight;
  const candidates = [];
  state.roomLabels.forEach((label) => candidates.push({ element: label.element, position: label.position, priority: label.priority || (state.options.showNames ? 1 : 2) }));
  state.workers.forEach((worker) => {
    if (!worker.nameLabel) return;
    worker.nameLabel.style.display = "none";
    const selected = worker.person.id === state.selectedEmployee;
    if (!state.options.showNames && !selected) return;
    candidates.push({
      element: worker.nameLabel,
      position: { x: worker.group.position.x, y: worker.group.position.y + 2.48, z: worker.group.position.z },
      priority: selected ? 3 : 2
    });
  });
  const projected = candidates.map((candidate) => {
    state.labelPosition.copy(candidate.position).project(state.camera);
    return Object.assign(candidate, {
      x: (state.labelPosition.x * 0.5 + 0.5) * width,
      y: (-state.labelPosition.y * 0.5 + 0.5) * height,
      depth: state.labelPosition.z
    });
  }).sort((first, second) => second.priority - first.priority);
  const placed = [];
  projected.forEach((candidate) => {
    const { element, x, y, depth } = candidate;
    const onScreen = depth >= -1 && depth <= 1 && x > -100 && x < width + 100 && y > -50 && y < height + 50;
    if (!onScreen) {
      element.style.display = "none";
      return;
    }
    element.style.display = "flex";
    element.style.left = `${x}px`;
    element.style.top = `${y}px`;
    const labelWidth = element.offsetWidth;
    const labelHeight = element.offsetHeight;
    const bounds = { left: x - labelWidth / 2 - 5, right: x + labelWidth / 2 + 5, top: y - labelHeight - 5, bottom: y + 5 };
    const overlaps = placed.some((other) => bounds.left < other.right && bounds.right > other.left && bounds.top < other.bottom && bounds.bottom > other.top);
    if (overlaps) {
      element.style.display = "none";
      return;
    }
    placed.push(bounds);
  });
}

function buildOffice() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#eeebe4");
  scene.add(new THREE.HemisphereLight("#ffffff", "#b7a791", 2.1));
  const fill = new THREE.DirectionalLight("#fff4e2", .55);
  fill.position.set(30, 26, 34); scene.add(fill);
  const sun = new THREE.DirectionalLight("#ffffff", 1.6);
  sun.position.set(-25, 42, 18); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -44, right: 44, top: 40, bottom: -40, far: 110 });
  sun.shadow.bias = -0.0003; sun.shadow.normalBias = .04; scene.add(sun);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(180, 180), new THREE.MeshBasicMaterial({color:"#eeebe4",toneMapped:false}));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -.64; ground.receiveShadow = true; scene.add(ground);
  const layout = createOfficeInterior(THREE, scene);
  state.roomLabels = layout.labels;
  state.target.set((layout.bounds.minX + layout.bounds.maxX) / 2, 0.2, (layout.bounds.minZ + layout.bounds.maxZ) / 2);
  const camera = new THREE.OrthographicCamera(-12, 12, 12, -12, .1, 180);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1;
  renderer.domElement.className = "office-3d-canvas";
  renderer.domElement.setAttribute("aria-label", "Interactive 3D AI office. Drag to move, right-drag to rotate, scroll to zoom, arrow keys to pan.");
  renderer.domElement.setAttribute("role", "application");
  Object.assign(state, { scene, camera, renderer, layout, raycaster: new THREE.Raycaster(), pointer: new THREE.Vector2() });
  buildCamera(); return state;
}

function appearanceFor(person) {
  const key = String(person.id || person.name || "teammate");
  let hash = 2166136261;
  for (let index = 0; index < key.length; index += 1) {
    hash ^= key.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  let seed = hash >>> 0;
  const next = (max) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % max;
  };
  const skinTones = ["#f0c8a7", "#d9a784", "#b97e61", "#8e5c48", "#704a3c", "#e5b99b", "#c78f72", "#f4d5bd"];
  const hairTones = ["#302923", "#49352b", "#674a38", "#1f2224", "#8c6946", "#544c43", "#a8a29a"];
  const styles = ["side-part", "crop", "curly", "long", "bun", "buzz", "bald", "waves"];
  return {
    skin: skinTones[next(skinTones.length)],
    hair: hairTones[next(hairTones.length)],
    hairStyle: styles[next(styles.length)],
    eyes: ["#536d74", "#5c4638", "#3d5548", "#59606c", "#684b38"][next(5)],
    faceWidth: 0.92 + next(6) * 0.035,
    faceHeight: 1.01 + next(4) * 0.035,
    glasses: next(4) === 0,
    facialHair: next(4) === 0,
    tie: next(3) === 0,
    tieColor: ["#76505a", "#485967", "#8a7653", "#526b5d"][next(4)],
    earring: next(6) === 0
  };
}

function buildWorker(person, position, departmentColor) {
  const group = new THREE.Group();
  const departmentHsl = new THREE.Color(departmentColor).getHSL({});
  const shirtColor = new THREE.Color().setHSL(departmentHsl.h, 0.26, 0.58);
  const appearance = appearanceFor(person);
  const skin = material(appearance.skin);
  const shirt = material(shirtColor);
  const dark = material("#373a3a");
  const hair = material(appearance.hair);

  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.5, 20), new THREE.MeshBasicMaterial({ color: "#34312d", transparent: true, opacity: 0.24, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  group.add(shadow);

  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.13, 0.64, 0);
  const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 0.56, 9), dark);
  legL.position.y = -0.17;
  leftLeg.add(legL);
  const footL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.11, 0.29), dark);
  footL.position.set(0, -0.43, 0.08);
  leftLeg.add(footL);
  group.add(leftLeg);
  const rightLeg = leftLeg.clone();
  rightLeg.position.x = 0.13;
  group.add(rightLeg);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 0.54, 5, 12), shirt);
  torso.position.y = 1.12;
  torso.castShadow = true;
  group.add(torso);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.1, 0.16, 10), skin);
  neck.position.y = 1.52;
  group.add(neck);
  const faceGroup = new THREE.Group();
  faceGroup.position.y = 1.77;
  faceGroup.rotation.y = 0;
  group.add(faceGroup);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.27, 24, 18), skin);
  head.scale.set(appearance.faceWidth, appearance.faceHeight, 0.96);
  head.castShadow = true;
  faceGroup.add(head);
  const addFaceMesh = (geometry, faceMaterial, x, y, z) => {
    const mesh = new THREE.Mesh(geometry, faceMaterial);
    mesh.position.set(x, y - 1.77, z);
    faceGroup.add(mesh);
    return mesh;
  };
  const addHairCap = (height = 0.55, radius = 0.275) => {
    const cap = addFaceMesh(new THREE.SphereGeometry(radius, 20, 12, 0, Math.PI * 2, 0, Math.PI * height), hair, 0, 1.84, -0.008);
    cap.scale.set(1, 0.92, 0.96);
    return cap;
  };
  if (appearance.hairStyle === "side-part") {
    addHairCap(0.48);
    addFaceMesh(new THREE.SphereGeometry(0.115, 12, 9), hair, 0.06, 1.924, 0.11).scale.set(1.2, 0.55, 0.72);
    const part = addFaceMesh(new THREE.BoxGeometry(0.012, 0.12, 0.16), material("#241f1c"), -0.035, 1.87, 0.18);
    part.rotation.x = -0.22;
  } else if (appearance.hairStyle === "crop") {
    addHairCap(0.34, 0.245);
    addFaceMesh(new THREE.SphereGeometry(0.15, 12, 8), hair, 0, 1.9, 0.13).scale.set(1.25, 0.42, 0.62);
  } else if (appearance.hairStyle === "curly" || appearance.hairStyle === "waves") {
    addHairCap(0.59, appearance.hairStyle === "curly" ? 0.29 : 0.275);
    const curlCount = appearance.hairStyle === "curly" ? 9 : 5;
    for (let curl = 0; curl < curlCount; curl += 1) {
      const angle = (curl / curlCount) * Math.PI * 2;
      const bump = addFaceMesh(new THREE.SphereGeometry(0.072, 10, 8), hair, Math.cos(angle) * 0.19, 1.87 + Math.sin(angle) * 0.025, Math.sin(angle) * 0.16 - 0.01);
      bump.scale.set(1.1, 0.9, 1);
    }
  } else if (appearance.hairStyle === "long" || appearance.hairStyle === "bun") {
    addHairCap(0.53, 0.275);
    [-0.19, 0.19].forEach((side) => {
      const lock = addFaceMesh(new THREE.SphereGeometry(0.105, 12, 9), hair, side, 1.67, -0.015);
      lock.scale.set(0.72, appearance.hairStyle === "long" ? 2.2 : 1.2, 0.9);
    });
    if (appearance.hairStyle === "bun") addFaceMesh(new THREE.SphereGeometry(0.13, 12, 9), hair, 0, 1.99, -0.21);
    else addFaceMesh(new THREE.SphereGeometry(0.14, 12, 8), hair, 0.03, 1.9, 0.13).scale.set(1.05, 0.48, 0.7);
  } else if (appearance.hairStyle === "buzz") {
    const buzz = addFaceMesh(new THREE.SphereGeometry(0.265, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.44), hair, 0, 1.83, -0.01);
    buzz.scale.set(1, 0.9, 0.96);
  }

  const eyeWhite = material("#f1eee7");
  const iris = material(appearance.eyes);
  [-0.087, 0.087].forEach((x) => {
    addFaceMesh(new THREE.SphereGeometry(0.043, 12, 9), eyeWhite, x, 1.79, 0.23);
    addFaceMesh(new THREE.SphereGeometry(0.022, 10, 8), iris, x, 1.789, 0.265);
    addFaceMesh(new THREE.SphereGeometry(0.011, 8, 6), dark, x, 1.789, 0.282);
    const brow = addFaceMesh(new THREE.BoxGeometry(0.084, 0.018, 0.024), hair, x, 1.853, 0.24);
    brow.rotation.z = x < 0 ? 0.08 : -0.08;
  });
  [-0.235, 0.235].forEach((x) => addFaceMesh(new THREE.SphereGeometry(0.052, 10, 8), skin, x, 1.75, 0.005));
  const nose = addFaceMesh(new THREE.ConeGeometry(0.045, 0.11, 7), skin, 0, 1.725, 0.255);
  nose.rotation.x = Math.PI / 2;
  const smileCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.06, 1.656 - 1.77, 0.235),
    new THREE.Vector3(0, 1.646 - 1.77, 0.253),
    new THREE.Vector3(0.06, 1.656 - 1.77, 0.235)
  ]);
  addFaceMesh(new THREE.TubeGeometry(smileCurve, 8, 0.008, 5, false), material("#714d41"), 0, 1.77, 0);

  if (appearance.glasses) {
    const frames = material("#35383a", 0.45, { metalness: 0.18 });
    [-0.087, 0.087].forEach((x) => addFaceMesh(new THREE.TorusGeometry(0.054, 0.009, 5, 18), frames, x, 1.79, 0.245));
    addFaceMesh(new THREE.BoxGeometry(0.045, 0.012, 0.012), frames, 0, 1.79, 0.245);
    [-0.14, 0.14].forEach((x) => {
      const arm = addFaceMesh(new THREE.BoxGeometry(0.08, 0.01, 0.012), frames, x, 1.79, 0.22);
      arm.rotation.y = x < 0 ? -0.25 : 0.25;
    });
  }
  if (appearance.facialHair) {
    const beard = addFaceMesh(new THREE.SphereGeometry(0.16, 14, 10), hair, 0, 1.605, 0.09);
    beard.scale.set(0.92, 0.52, 0.8);
    [-0.045, 0.045].forEach((x) => addFaceMesh(new THREE.SphereGeometry(0.047, 9, 7), hair, x, 1.68, 0.205));
  }
  if (appearance.earring) {
    const earring = material("#c1a975", 0.32, { metalness: 0.45 });
    addFaceMesh(new THREE.TorusGeometry(0.027, 0.008, 5, 14), earring, 0.237, 1.704, 0.017);
  }
  if (appearance.tie) {
    const tie = material(appearance.tieColor, 0.62);
    const knot = addFaceMesh(new THREE.BoxGeometry(0.08, 0.085, 0.035), tie, 0, 1.435, 0.232);
    knot.rotation.z = Math.PI / 4;
    addFaceMesh(new THREE.BoxGeometry(0.075, 0.3, 0.04), tie, 0, 1.245, 0.244);
    const tip = addFaceMesh(new THREE.ConeGeometry(0.055, 0.13, 4), tie, 0, 1.08, 0.245);
    tip.rotation.x = Math.PI;
  } else {
    const collar = material("#dedbd2");
    [-0.1, 0.1].forEach((x) => {
      const point = addFaceMesh(new THREE.BoxGeometry(0.13, 0.13, 0.035), collar, x, 1.43, 0.22);
      point.rotation.z = x < 0 ? -0.38 : 0.38;
    });
  }

  const leftArm = new THREE.Group();
  leftArm.position.set(-0.27, 1.34, 0);
  const armL = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.42, 4, 8), shirt);
  armL.position.y = -0.27;
  armL.rotation.z = -0.13;
  armL.castShadow = true;
  leftArm.add(armL);
  const handL = new THREE.Mesh(new THREE.SphereGeometry(0.075, 9, 8), skin);
  handL.position.set(-0.035, -0.53, 0.02);
  leftArm.add(handL);
  group.add(leftArm);

  const rightArm = leftArm.clone();
  rightArm.position.x = 0.27;
  rightArm.rotation.z = -0.08;
  group.add(rightArm);

  const cup = new THREE.Group();
  const cupBody = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.075, 0.16, 10), material("#eee9dd"));
  cup.add(cupBody);
  const coffee = new THREE.Mesh(new THREE.CircleGeometry(0.066, 10), material("#5b3927"));
  coffee.rotation.x = -Math.PI / 2;
  coffee.position.y = 0.085;
  cup.add(coffee);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.014, 6, 10, Math.PI * 1.65), material("#eee9dd"));
  handle.position.set(0.09, 0, 0);
  handle.rotation.z = Math.PI / 2;
  cup.add(handle);
  cup.position.set(0.34, 0.84, 0.16);
  cup.visible = false;
  group.add(cup);

  const selectionRing = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.49, 28), new THREE.MeshBasicMaterial({ color: departmentColor, side: THREE.DoubleSide, transparent: true, opacity: 0.9 }));
  selectionRing.rotation.x = -Math.PI / 2;
  selectionRing.position.y = 0.045;
  selectionRing.visible = false;
  group.add(selectionRing);

  group.scale.setScalar(0.98);
  group.position.set(position.x, WORKER_GROUND, position.z);
  group.rotation.y = Math.PI;
  group.userData.employeeId = person.id;
  group.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = true;
      child.userData.employeeId = person.id;
    }
  });
  state.scene.add(group);
  return { name: person.name, group, shirt, leftLeg, rightLeg, leftArm, rightArm, cup, selectionRing, nameLabel: null, nameLabelCopy: null, home: new THREE.Vector3(position.x, WORKER_GROUND, position.z), lookTarget: new THREE.Vector3(position.x, WORKER_GROUND, position.z - 1), status: person.status, phase: Math.random() * Math.PI * 2, person, path: [], pathIndex: 0, pathKey: "", wanderState: "waiting", nextWanderAt: Date.now() + 5000 + Math.random() * 15000, wanderUntil: 0, wanderTarget: new THREE.Vector3(position.x, WORKER_GROUND, position.z), wanderBounds: null };
}

function buildCamera() {
  if (!state.camera) return;
  const width = Math.max(state.container?.clientWidth || 640, 320);
  const height = Math.max(state.container?.clientHeight || 500, 300);
  const aspect = width / height;
  // Keep the whole floor visible while using more of the tall Office viewport.
  const size = Math.max(66, 94 / aspect);
  state.camera.left = -size * aspect / 2;
  state.camera.right = size * aspect / 2;
  state.camera.top = size / 2;
  state.camera.bottom = -size / 2;
  state.camera.near = 0.1;
  state.camera.far = 150;
  state.camera.zoom = Number(state.options.mapScale) || 1;
  state.lastMapScale = state.camera.zoom;
  state.camera.updateProjectionMatrix();
  updateCameraPosition();
  state.renderer?.setSize(width, height, false);
}

function updateCameraPosition() {
  if (!state.camera) return;
  const theta = state.azimuth + state.dragAzimuth;
  const sin = Math.sin(state.polar);
  const target = state.target;
  state.camera.position.set(
    target.x + state.distance * sin * Math.sin(theta),
    target.y + state.distance * Math.cos(state.polar),
    target.z + state.distance * sin * Math.cos(theta)
  );
  state.camera.lookAt(target);
  state.camera.updateProjectionMatrix();
}

function workerDestination(worker, person) {
  const activity = state.options.activity;
  if (activity && activity.participantIds.includes(person.id)) {
    const index = activity.participantIds.indexOf(person.id);
    const seats = activity.type === "meeting" ? state.layout.meetingSeats : state.layout.coffeeSeats;
    const seat = seats[index % seats.length];
    return new THREE.Vector3(seat.x, WORKER_GROUND, seat.z);
  }
  return worker.home;
}

function workerRoute(worker, person, activity, destination) {
  const points = findOfficePath(state.layout, worker.group.position, destination);
  return points.length ? points.map(p => new THREE.Vector3(p.x, WORKER_GROUND, p.z)) : [worker.group.position.clone()];
}

function updateWorkers(employees) {
  const counts = new Map();
  employees.forEach((person) => {
    const workerKey = DEPARTMENTS.includes(person.department) ? person.department : "Executive";
    const departmentColor = getDepartmentColor(workerKey);
    const stationKey = officeStationKey(person);
    const count = counts.get(stationKey) || 0;
    counts.set(stationKey, count + 1);
    const seats = state.layout.stations.get(stationKey) || state.layout.stations.get("Executive");
    const seat = seats[count % seats.length];
    const home = new THREE.Vector3(seat.x, WORKER_GROUND, seat.z);
    if (!state.workers.has(person.id)) state.workers.set(person.id, buildWorker(person, home, departmentColor));
    const worker = state.workers.get(person.id);
    worker.person = person;
    worker.department = workerKey;
    worker.status = person.status;
    const departmentHsl = new THREE.Color(departmentColor).getHSL({});
    worker.shirt.color.setHSL(departmentHsl.h, 0.38, 0.62);
    worker.home.copy(home);
    worker.standingAtHome = seat.kind === "standing";
    worker.seatHeight = seat.height || WORKER_GROUND;
    if (!worker.nameLabel) {
      const created = makeWorldLabel("employee", person.name, departmentColor);
      worker.nameLabel = created.element;
      worker.nameLabelCopy = created.copy;
      state.labelLayer?.appendChild(worker.nameLabel);
    }
    worker.nameLabel.style.setProperty("--department-color", departmentColor);
    worker.nameLabel.querySelector(".office-label-dot").style.backgroundColor = departmentColor;
    worker.wanderBounds = { minX: home.x - 2, maxX: home.x + 2, minZ: home.z - 2, maxZ: home.z + 2 };
    worker.selectionRing.visible = person.id === state.selectedEmployee;
    worker.cup.visible = person.status === "Coffee";
    if (worker.name !== person.name) {
      worker.nameLabelCopy.textContent = person.name;
      worker.name = person.name;
    }
    worker.group.traverse((child) => {
      if (!child.isMesh || !child.material) return;
      if (child.userData.baseOpacity == null) child.userData.baseOpacity = child.material.opacity;
      if (child.userData.baseTransparent == null) child.userData.baseTransparent = child.material.transparent;
      child.material.opacity = person.status === "Offline" ? Math.min(child.userData.baseOpacity, 0.48) : child.userData.baseOpacity;
      child.material.transparent = person.status === "Offline" || child.userData.baseTransparent;
    });
    const activity = state.options.activity && state.options.activity.participantIds.includes(person.id) ? state.options.activity : null;
    worker.target = workerDestination(worker, person);
    const pathKey = activity ? activity.id + ":" + activity.type : "home";
    if (worker.pathKey !== pathKey) {
      worker.pathKey = pathKey;
      worker.path = workerRoute(worker, person, activity, worker.target);
      worker.pathIndex = 0;
      worker.wanderState = "waiting";
      worker.nextWanderAt = Date.now() + 5000 + Math.random() * 14000;
    }
    if (person.status === "Meeting" || person.status === "Speaking") {
      worker.lookTarget.set(state.layout.meetingCenter.x, WORKER_GROUND, state.layout.meetingCenter.z);
    } else if (person.status === "Coffee") worker.lookTarget.set(state.layout.coffeeCenter.x, WORKER_GROUND, state.layout.coffeeCenter.z);
    else worker.lookTarget.set(seat.lookX, WORKER_GROUND, seat.lookZ);
  });
  state.workers.forEach((worker, id) => {
    if (!employees.some((person) => person.id === id)) {
      state.scene.remove(worker.group);
      worker.nameLabel?.remove();
      state.workers.delete(id);
    }
  });
}

function animate(time) {
  if (!state.renderer || !state.scene || !state.visible) return;
  const delta = Math.min((time - (state.lastTime || time)) / 1000, 0.05);
  state.lastTime = time;
  state.workers.forEach((worker) => {
    const now = Date.now();
    const complete = !worker.path?.length || worker.pathIndex >= worker.path.length;
    if (worker.pathKey === "home" && worker.status === "Idle" && complete && !state.options.reduceMotion && now >= worker.nextWanderAt) {
      const returning = worker.wanderState === "going";
      // Now and then an idle teammate takes a restroom break instead of a stretch.
      const spots = state.layout.restroomSpots || [];
      const restroom = !returning && spots.length && Math.random() < 0.2 ? spots[Math.floor(Math.random() * spots.length)] : null;
      const target = returning ? worker.home : restroom || { x: worker.home.x + (Math.random() - .5) * 3.5, z: worker.home.z + (Math.random() - .5) * 3.5 };
      const route = findOfficePath(state.layout, worker.group.position, target);
      worker.path = route.map(p => new THREE.Vector3(p.x, WORKER_GROUND, p.z));
      worker.pathIndex = 0; worker.wanderState = returning ? "waiting" : "going";
      worker.nextWanderAt = now + (returning ? 16000 : restroom ? 26000 : 7000);
    }
    const routeTarget = worker.path?.[worker.pathIndex] || worker.group.position;
    const distance = Math.hypot(worker.group.position.x - routeTarget.x, worker.group.position.z - routeTarget.z);
    const moving = distance > .035;
    const factor = state.options.reduceMotion ? 1 : Math.min(1, delta * 2.2 / Math.max(.01, distance));
    worker.group.position.lerp(routeTarget, factor);
    if (Math.hypot(worker.group.position.x - routeTarget.x, worker.group.position.z - routeTarget.z) < .035 && worker.pathIndex < (worker.path?.length || 0)) worker.pathIndex += 1;
    const facing = moving ? routeTarget : worker.lookTarget;
    worker.group.rotation.y = Math.atan2(facing.x - worker.group.position.x, facing.z - worker.group.position.z);
    const phase = time * 0.006 + worker.phase;
    const movingWave = moving && !state.options.reduceMotion ? Math.sin(phase * 2.2) * 0.62 : 0;
    const idleBob = ["Meeting", "Speaking", "Coffee"].includes(worker.status) && !state.options.reduceMotion ? Math.sin(phase) * 0.035 : 0;
    const seated = !worker.standingAtHome && !moving && worker.pathKey === "home" && Math.hypot(worker.group.position.x - worker.home.x, worker.group.position.z - worker.home.z) < .5;
    worker.leftLeg.rotation.x = seated ? -.85 : movingWave;
    worker.rightLeg.rotation.x = seated ? -.85 : -movingWave;
    worker.leftArm.rotation.x = seated ? -.55 : -movingWave * 0.48;
    worker.rightArm.rotation.x = seated ? -.55 : movingWave * 0.48;
    if (worker.status === "Speaking" && !state.options.reduceMotion) worker.rightArm.rotation.z = Math.sin(phase * 2.5) * 0.55 - 0.12;
    else worker.rightArm.rotation.z = 0;
    worker.group.position.y = (!moving && worker.pathKey === "home" ? worker.seatHeight : WORKER_GROUND) - (seated ? .2 : 0) + idleBob + (moving && !state.options.reduceMotion ? Math.abs(Math.sin(phase * 2.2)) * 0.055 : 0);
  });
  state.layout.tick?.(time);
  state.renderer.render(state.scene, state.camera);
  updateWorldLabels();
}

// Left-drag pans across the floor, right-drag (or Shift+drag) orbits, the
// wheel zooms toward the cursor, and arrows/WASD pan with Q/E to rotate.
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function groundPoint(clientX, clientY, rect) {
  state.pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
  state.raycaster.setFromCamera(state.pointer, state.camera);
  return state.raycaster.ray.intersectPlane(groundPlane, new THREE.Vector3());
}

function clampTarget() {
  const b = state.layout?.bounds;
  if (!b) return;
  state.target.x = THREE.MathUtils.clamp(state.target.x, b.minX, b.maxX);
  state.target.z = THREE.MathUtils.clamp(state.target.z, b.minZ, b.maxZ);
}

function panBy(dx, dy, width) {
  const theta = state.azimuth + state.dragAzimuth;
  const across = (state.camera.right - state.camera.left) / state.camera.zoom / Math.max(width, 1);
  const along = across / Math.max(0.35, Math.cos(state.polar));
  state.target.x += -Math.cos(theta) * dx * across - Math.sin(theta) * dy * along;
  state.target.z += Math.sin(theta) * dx * across - Math.cos(theta) * dy * along;
  clampTarget();
  updateCameraPosition();
}

function zoomAt(factor, clientX, clientY) {
  const rect = state.renderer.domElement.getBoundingClientRect();
  const before = clientX == null ? null : groundPoint(clientX, clientY, rect);
  state.camera.zoom = THREE.MathUtils.clamp(state.camera.zoom * factor, ZOOM_MIN, ZOOM_MAX);
  state.camera.updateProjectionMatrix();
  const after = before && groundPoint(clientX, clientY, rect);
  if (before && after) {
    state.target.x += before.x - after.x;
    state.target.z += before.z - after.z;
    clampTarget();
    updateCameraPosition();
  }
  state.options.mapScale = state.camera.zoom;
  state.lastMapScale = state.camera.zoom;
  if (state.onZoom) state.onZoom(state.camera.zoom);
}

function resetView() {
  const b = state.layout.bounds;
  state.target.set((b.minX + b.maxX) / 2, 0.2, (b.minZ + b.maxZ) / 2);
  state.dragAzimuth = 0;
  state.polar = 0.96;
  zoomAt(1 / state.camera.zoom);
  updateCameraPosition();
}

function setupInteraction() {
  const canvas = state.renderer.domElement;
  canvas.tabIndex = 0;
  let down = null;
  let dragged = false;
  const workerAt = (event) => {
    const rect = canvas.getBoundingClientRect();
    state.pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    state.raycaster.setFromCamera(state.pointer, state.camera);
    const roots = Array.from(state.workers.values()).map((worker) => worker.group);
    let node = state.raycaster.intersectObjects(roots, true)[0]?.object;
    while (node && !node.userData.employeeId) node = node.parent;
    return node ? state.workers.get(node.userData.employeeId) : null;
  };
  const updateHover = (event) => {
    // Touch has no hover; a lingering card would cover the scene after a tap.
    if (event.pointerType === "touch") return;
    const worker = workerAt(event);
    state.hovered = worker?.person.id || "";
    canvas.style.cursor = down ? "grabbing" : worker ? "pointer" : "grab";
    if (state.onHover) state.onHover(worker?.person || null, event, canvas.getBoundingClientRect());
  };
  // Every active pointer is tracked so a second finger pinches instead of hijacking the drag.
  const pointers = new Map();
  let pinch = null;
  const pinchGeometry = () => {
    const [a, b] = Array.from(pointers.values());
    return { distance: Math.hypot(b.x - a.x, b.y - a.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };
  canvas.addEventListener("contextmenu", (event) => event.preventDefault());
  canvas.addEventListener("pointerdown", (event) => {
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    try { canvas.setPointerCapture(event.pointerId); } catch { /* Synthetic or already-released pointers cannot be captured. */ }
    canvas.focus({ preventScroll: true });
    canvas.classList.add("dragging");
    if (pointers.size >= 2) {
      pinch = pinchGeometry();
      down = null;
      dragged = true;
      if (state.onHover) state.onHover(null, event, canvas.getBoundingClientRect());
      return;
    }
    const orbit = event.button === 2 || event.shiftKey;
    down = { x: event.clientX, y: event.clientY, lastX: event.clientX, lastY: event.clientY, orbit, azimuth: state.dragAzimuth, polar: state.polar };
    dragged = false;
  });
  canvas.addEventListener("pointermove", (event) => {
    if (pointers.has(event.pointerId)) pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pinch && pointers.size >= 2) {
      const next = pinchGeometry();
      panBy(next.x - pinch.x, next.y - pinch.y, canvas.clientWidth);
      zoomAt(next.distance / pinch.distance, next.x, next.y);
      pinch = next;
      return;
    }
    if (!down) {
      updateHover(event);
      return;
    }
    const dx = event.clientX - down.x;
    const dy = event.clientY - down.y;
    // Fingers wobble more than a mouse, so taps get a slightly larger dead zone.
    if (Math.abs(dx) + Math.abs(dy) > (event.pointerType === "touch" ? 10 : 5)) dragged = true;
    if (!dragged) { updateHover(event); return; }
    if (state.onHover && event.pointerType !== "touch") state.onHover(null, event, canvas.getBoundingClientRect());
    canvas.style.cursor = "grabbing";
    if (down.orbit) {
      state.dragAzimuth = down.azimuth + dx * 0.008;
      state.polar = THREE.MathUtils.clamp(down.polar + dy * 0.004, 0.44, 1.42);
      updateCameraPosition();
    } else panBy(event.clientX - down.lastX, event.clientY - down.lastY, canvas.clientWidth);
    down.lastX = event.clientX;
    down.lastY = event.clientY;
  });
  const release = (event) => {
    pointers.delete(event.pointerId);
    if (pinch) {
      if (pointers.size >= 2) { pinch = pinchGeometry(); return; }
      pinch = null;
      // The finger left behind keeps panning from where it is, without counting as a tap.
      const [rest] = Array.from(pointers.values());
      if (rest) down = { x: rest.x, y: rest.y, lastX: rest.x, lastY: rest.y, orbit: false, azimuth: state.dragAzimuth, polar: state.polar };
      else canvas.classList.remove("dragging");
      return;
    }
    if (!down) return;
    if (event.type === "pointerup" && !dragged && event.button !== 2) {
      const selected = workerAt(event)?.person.id;
      if (selected && state.onSelect) state.onSelect(selected);
    }
    down = null;
    canvas.classList.remove("dragging");
  };
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);
  canvas.addEventListener("pointerleave", (event) => {
    if (event.pointerType === "touch") return;
    state.hovered = "";
    if (state.onHover) state.onHover(null, event, canvas.getBoundingClientRect());
  });
  canvas.addEventListener("dblclick", resetView);
  canvas.addEventListener("wheel", (event) => {
    event.preventDefault();
    // Horizontal trackpad scrolling pans; vertical scrolling and pinch zoom.
    if (!event.ctrlKey && Math.abs(event.deltaX) > Math.abs(event.deltaY)) { panBy(-event.deltaX, 0, canvas.clientWidth); return; }
    zoomAt(Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.0015)), event.clientX, event.clientY);
  }, { passive: false });
  canvas.addEventListener("keydown", (event) => {
    const step = 60;
    const pans = { ArrowLeft: [step, 0], a: [step, 0], ArrowRight: [-step, 0], d: [-step, 0], ArrowUp: [0, step], w: [0, step], ArrowDown: [0, -step], s: [0, -step] };
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (pans[key]) panBy(pans[key][0], pans[key][1], canvas.clientWidth);
    else if (key === "q" || key === "e") { state.dragAzimuth += key === "q" ? -0.12 : 0.12; updateCameraPosition(); }
    else if (key === "+" || key === "=") zoomAt(1.15);
    else if (key === "-") zoomAt(1 / 1.15);
    else if (key === "0" || key === "Home") resetView();
    else return;
    event.preventDefault();
  });
}

// The lobby sign shows the workspace name and, once uploaded, its logo.
function updateBrandSign(name, logo) {
  const key = (name || "") + "|" + (logo || "");
  if (!state.layout?.setBrand || state.brandKey === key) return;
  state.brandKey = key;
  if (!logo) { state.layout.setBrand(name); return; }
  const image = new Image();
  image.onload = () => { if (state.brandKey === key) state.layout.setBrand(name, image); };
  image.onerror = () => { if (state.brandKey === key) state.layout.setBrand(name); };
  image.src = logo;
}

export function setOffice3DVisible(visible) {
  state.visible = visible;
  if (state.renderer) state.renderer.setAnimationLoop(visible ? animate : null);
}

export function mountOffice3D(container, employees, options = {}, onSelect, onHover, onZoom) {
  if (!state.renderer) buildOffice();
  state.container = container;
  state.visible = true;
  state.options = Object.assign({}, state.options, options);
  state.onSelect = onSelect || state.onSelect;
  state.onHover = onHover || state.onHover;
  state.onZoom = onZoom || state.onZoom;
  if (state.renderer.domElement.parentElement !== container) container.appendChild(state.renderer.domElement);
  ensureWorldLabelLayer(container);
  state.observer?.disconnect();
  state.observer = new ResizeObserver(buildCamera);
  state.observer.observe(container);
  const nextRotation = (Number(options.mapRotate) || 0) * Math.PI / 180;
  state.azimuth = 0.72 + nextRotation;
  const requestedZoom = Number(options.mapScale) || 1;
  if (state.lastMapScale == null || Math.abs(requestedZoom - state.lastMapScale) > 0.001) {
    state.camera.zoom = THREE.MathUtils.clamp(requestedZoom, ZOOM_MIN, ZOOM_MAX);
    state.lastMapScale = state.camera.zoom;
  }
  state.selectedEmployee = options.selectedEmployee || "";
  updateBrandSign(options.brandName, options.brandLogo);
  updateWorkers(employees);
  buildCamera();
  if (!state.interactionsReady) {
    setupInteraction();
    state.interactionsReady = true;
  }
  state.renderer.setAnimationLoop(animate);
  return state.renderer.domElement;
}

export function mountOfficeFallback(container, employees, options = {}, onSelect, onRetry) {
  const fallback = document.createElement("div");
  fallback.className = "office-fallback";
  fallback.setAttribute("role", "group");
  fallback.setAttribute("aria-label", "Interactive office plan");
  fallback.style.setProperty("--fallback-scale", String(Math.max(0.82, Math.min(1.35, (Number(options.mapScale) || 1.1) / 1.1))));

  const layout = document.createElement("div");
  layout.className = "office-fallback-layout";

  const header = document.createElement("div");
  header.className = "office-fallback-header";
  const headingGroup = document.createElement("div");
  const eyebrow = document.createElement("div");
  eyebrow.className = "office-fallback-eyebrow";
  eyebrow.textContent = "TEAM WORKSPACES";
  const heading = document.createElement("h2");
  heading.className = "office-fallback-title";
  heading.textContent = "Interactive office plan";
  headingGroup.append(eyebrow, heading);
  const badge = document.createElement("span");
  badge.className = "office-fallback-badge";
  badge.textContent = "2D BACKUP VIEW";
  const retryButton = document.createElement("button");
  retryButton.className = "office-fallback-retry";
  retryButton.type = "button";
  retryButton.textContent = "3D'yi yeniden dene";
  retryButton.addEventListener("click", () => onRetry?.());
  header.append(headingGroup, badge, retryButton);

  const notice = document.createElement("p");
  notice.className = "office-fallback-notice";
  notice.textContent = "3D başlatılamadı. Çalışma alanın hazır; yeniden deneyebilirsin.";

  const grid = document.createElement("div");
  grid.className = "office-fallback-grid";

  const peopleByDepartment = new Map(DEPARTMENTS.map((department) => [department, []]));
  employees.forEach((person) => {
    const department = peopleByDepartment.has(person.department) ? person.department : "Executive";
    peopleByDepartment.get(department).push(person);
  });

  DEPARTMENTS.forEach((department, index) => {
    const people = peopleByDepartment.get(department);
    const room = document.createElement("article");
    room.className = "office-fallback-room";
    room.style.setProperty("--department-color", getDepartmentColor(department));

    const roomHeading = document.createElement("div");
    roomHeading.className = "office-fallback-room-heading";
    const departmentName = document.createElement("h3");
    departmentName.textContent = department;
    const count = document.createElement("span");
    count.className = "office-fallback-count";
    count.textContent = people.length + " EMPLOYEE" + (people.length === 1 ? "" : "S");
    roomHeading.append(departmentName, count);

    const workstations = document.createElement("div");
    workstations.className = "office-fallback-workstations";
    people.forEach((person) => {
      const showName = options.showNames !== false;
      const teammate = document.createElement("button");
      teammate.className = "office-fallback-person" + (showName ? "" : " compact") + (person.id === options.selectedEmployee ? " selected" : "");
      teammate.type = "button";
      teammate.title = person.role || person.name;
      teammate.setAttribute("aria-label", person.name + ", " + (person.role || department));
      const dot = document.createElement("span");
      dot.className = "office-fallback-person-dot";
      const initials = document.createElement("span");
      initials.className = "office-fallback-person-initials";
      initials.textContent = String(person.name || "?").trim().split(/\s+/).slice(0, 2).map((part) => part[0] || "").join("").toUpperCase();
      teammate.appendChild(initials);
      if (showName) teammate.appendChild(dot);
      const name = document.createElement("span");
      name.className = "office-fallback-person-name";
      name.textContent = person.name;
      if (showName) teammate.appendChild(name);
      teammate.addEventListener("click", () => onSelect?.(person.id));
      workstations.appendChild(teammate);
    });

    if (!people.length) {
      const empty = document.createElement("span");
      empty.className = "office-fallback-empty";
      empty.textContent = "No teammates yet";
      workstations.appendChild(empty);
    }

    room.append(roomHeading, workstations);
    grid.appendChild(room);
  });

  layout.append(header, notice, grid);
  fallback.appendChild(layout);
  container.replaceChildren(fallback);
  container.classList.add("office-3d-fallback");

  const rotateButton = container.closest(".office-stage")?.querySelector('[data-action="rotate-map"]');
  if (rotateButton) rotateButton.classList.add("hidden");
  return fallback;
}
