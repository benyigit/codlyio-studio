import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { createOfficeInterior, findOfficePath, officeStationKey } from '../office-layout.js';

// Only texture painting is stubbed; geometry, furniture footprints, station
// assignment data and the navigation graph are the production implementation.
const context = new Proxy({}, {
  get: (object, key) => object[key] ?? (() => {}),
  set: (object, key, value) => (object[key] = value, true)
});
globalThis.document = { createElement: () => ({ width: 128, height: 128, getContext: () => context }) };
const scene = new THREE.Scene();
const layout = createOfficeInterior(THREE, scene);
const app = await readFile(new URL('../app.js', import.meta.url), 'utf8');
const roster = JSON.parse(app.match(/const SEED_EMPLOYEES = (\[[\s\S]*?\n  \]);/)[1]);
const counts = new Map(), occupied = new Set();
for (const [name, role, department] of roster) {
  const key = officeStationKey({department,role});
  const index = counts.get(key) || 0;
  counts.set(key, index + 1);
  const seats = layout.stations.get(key);
  assert.ok(seats?.[index], `${name} needs a dedicated workstation in ${key}`);
  const seat = seats[index];
  const coordinate = `${seat.x},${seat.z}`;
  assert.ok(!occupied.has(coordinate), `${name} shares an occupied seat`);
  occupied.add(coordinate);
}
assert.ok(layout.stations.has('__server'), 'DevOps station must exist inside the server annex');
assert.ok(layout.labels.some(label => label.text === 'Server room'), 'Server room must be visibly labeled');
let checked = 0;
for (const [department, seats] of layout.stations) {
  for (const seat of seats) {
    for (const destination of [...layout.meetingSeats, ...layout.coffeeSeats]) {
      const path = findOfficePath(layout, seat, destination);
      assert.ok(path.length, `No route from ${department} to shared space`);
      assert.ok(Math.hypot(path[0].x - seat.x, path[0].z - seat.z) < .8, 'Route starts away from workstation');
      assert.ok(Math.hypot(path.at(-1).x - destination.x, path.at(-1).z - destination.z) < .8, 'Destination blocked');
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1], b = path[i];
        const samples = Math.max(1, Math.ceil(Math.hypot(a.x - b.x, a.z - b.z) / .1));
        for (let j = 0; j <= samples; j++) {
          const x = a.x + (b.x - a.x) * j / samples;
          const z = a.z + (b.z - a.z) * j / samples;
          assert.ok(!layout.obstacles.some(o => x >= o.minX && x <= o.maxX && z >= o.minZ && z <= o.maxZ), `${department} route crosses furniture or a wall`);
        }
      }
      checked++;
    }
  }
}
const floors=[];
scene.traverse(object => {
  if(object.userData.floorSurface)floors.push(object.userData.floorSurface);
  if (!object.isMesh) return;
  assert.ok(object.geometry.attributes.position.array.every(Number.isFinite), 'Non-finite geometry');
});
// Regress the zoom-dependent flicker: overlapping finishes cannot share a plane.
for(let i=0;i<floors.length;i++)for(let j=i+1;j<floors.length;j++){
  const a=floors[i],b=floors[j];
  const overlap=Math.abs(a.x-b.x)<(a.w+b.w)/2 && Math.abs(a.z-b.z)<(a.d+b.d)/2;
  assert.ok(!overlap||Math.abs(a.top-b.top)>=.025,'Overlapping floor finishes need physical separation');
}
console.log(`${roster.length} unique employee seats; ${checked} unobstructed shared-space routes; geometry valid.`);
