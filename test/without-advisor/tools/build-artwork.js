/* Forge 3D artwork builder — "Low-Poly Lighthouse Island Diorama"
 * Generates the scene in Forge 3D's own JSON format and writes:
 *   - artwork-scene.json   (scene export)
 *   - default-scene.js     (window.FORGE_DEFAULT_SCENE, loaded as the startup scene)
 * Geometry conventions (base sizes from app.js):
 *   box 1.3^3 | sphere r0.75 | cylinder r0.55 h1.4 | cone r0.65 h1.4 | torus R0.65 t0.24 (XY plane)
 *   plane 1.8^2 (XY) | taper r0.65->r0.42 h1.4 | prism 1.3w ridge+0.65 | rock r~0.75 jitter
 *   pine base y=0 h~1.6 | grass base y=0 h~0.65 | cloud ~2 x 1 | gull span ~1.2 faces +x
 */
'use strict';

const fs = require('fs');
const path = require('path');

const D = (deg) => (deg * Math.PI) / 180;
const R3 = (v) => Math.round(v * 1000) / 1000;

const data = {
  app: 'forge3d',
  version: 2,
  chrome: 'minimal',
  objects: [],
  counters: { box: 0, sphere: 0, cylinder: 0, cone: 0, torus: 0, plane: 0, taper: 0, prism: 0, rock: 0, pine: 0, grass: 0, cloud: 0, gull: 0, skydome: 0 },
  nextId: 1,
  light: {
    intensity: 1.55,
    shadows: true,
    bg: '#1a2333',
    color: '#ffb26b',
    ambient: 0.62,
    sky: '#7d7ba0',
    ground: '#4a3b45',
    sunPos: [-11, 7, -13],
    fog: { on: true, color: '#e0814e', near: 40, far: 240 }
  },
  camera: {
    target: [0.3, 1.8, 0.3],
    r: 25,
    theta: 0.72,
    phi: 1.29
  }
};

function obj(name, type, pos, scale, color, o) {
  o = o || {};
  data.objects.push({
    id: data.nextId++,
    name: name,
    type: type,
    position: pos.map(R3),
    rotation: (o.r || [0, 0, 0]).map(R3),
    scale: scale.map(R3),
    color: color,
    metalness: o.m != null ? o.m : 0.0,
    roughness: o.ro != null ? o.ro : 0.75,
    wireframe: false,
    glow: o.g || 0,
    opacity: o.o != null ? o.o : 1,
    visible: true
  });
}
const box = (n, c, p, s, o) => obj(n, 'box', p, s, c, o);
const sph = (n, c, p, s, o) => obj(n, 'sphere', p, s, c, o);
const cyl = (n, c, p, s, o) => obj(n, 'cylinder', p, s, c, o);
const cone = (n, c, p, s, o) => obj(n, 'cone', p, s, c, o);
const tor = (n, c, p, s, o) => obj(n, 'torus', p, s, c, o);
const plane = (n, c, p, s, o) => obj(n, 'plane', p, s, c, o);
const taper = (n, c, p, s, o) => obj(n, 'taper', p, s, c, o);
const prism = (n, c, p, s, o) => obj(n, 'prism', p, s, c, o);
const rock = (n, c, p, s, o) => obj(n, 'rock', p, s, c, o);
const pine = (n, p, s, o) => obj(n, 'pine', p, s, '#ffffff', o);
const grass = (n, p, s, o) => obj(n, 'grass', p, s, '#ffffff', o);
const cloud = (n, p, s, c, o) => obj(n, 'cloud', p, s, c, o);
const gull = (n, p, s, o) => obj(n, 'gull', p, s, '#45423e', o);

/* ================= Sea & diorama base ================= */

cyl('Sea Surface', '#2e5f6e', [0, -1.35, 0], [23.6, 1.93, 23.6], { m: 0.3, ro: 0.16 });
cyl('Sea Depth Layer 2', '#27525f', [0, -3.15, 0], [22.0, 0.75, 22.0]);
cyl('Sea Depth Layer 3', '#224652', [0, -3.95, 0], [17.5, 0.75, 17.5]);
cone('Sea Depth Layer 4', '#1d3f4b', [0, -5.47, 0], [7.4, 1.43, 7.4], { r: [D(180), 0, 0] });
cyl('Shallow Water Ring', '#4f95a0', [0.3, -0.01, 0.15], [6.6, 0.05, 5.9], { o: 0.6, ro: 0.3 });

/* ================= Island terrain ================= */

rock('Island Rock Mass West', '#6e5d54', [-0.7, -0.5, -0.3], [3.4, 2.6, 3.1], { ro: 0.9 });
rock('Island Rock Mass East', '#66564e', [1.8, -0.7, 0.6], [3.0, 2.2, 2.8], { ro: 0.9 });
rock('Island Rock Mass North', '#5f5149', [-0.3, -0.75, -1.6], [2.4, 1.9, 2.0], { ro: 0.9 });
rock('Cliff Rock NW', '#6e5d54', [-2.9, -0.35, -1.5], [1.5, 1.5, 1.4], { ro: 0.9 });
rock('Cliff Rock NE', '#66564e', [2.2, -0.45, -1.9], [1.4, 1.3, 1.3], { ro: 0.9 });
rock('Cliff Rock SE', '#756258', [2.9, -0.3, 1.9], [1.5, 1.2, 1.4], { ro: 0.9 });
rock('Cliff Rock W', '#6e5d54', [-3.4, -0.5, 0.2], [1.6, 1.4, 1.5], { ro: 0.9 });
rock('Cliff Rock S', '#756258', [0.6, -0.4, 2.6], [1.7, 1.3, 1.2], { ro: 0.9 });
rock('Lighthouse Knoll', '#756258', [-2.0, 0.9, -0.5], [1.9, 1.5, 1.8], { ro: 0.9 });

cyl('Plateau Grass West', '#5d8f4e', [-0.8, 1.1, -0.35], [2.9, 0.22, 2.5], { ro: 0.95 });
cyl('Plateau Grass East', '#61994f', [1.8, 0.72, 0.55], [2.3, 0.2, 2.0], { ro: 0.95 });
cyl('Earth Bank South', '#8a6b46', [0.9, 0.48, 1.6], [1.8, 0.18, 1.4], { ro: 0.95 });
cyl('Knoll Grass Cap', '#5d8f4e', [-2.0, 1.574, -0.5], [1.5, 0.18, 1.4], { ro: 0.95 });

sph('Beach Sand Flat', '#d8c290', [1.5, -0.2, 2.9], [2.2, 0.35, 1.5], { ro: 1.0 });
rock('Beach Sand Pebble A', '#c9b183', [0.4, 0.02, 3.2], [0.5, 0.3, 0.45], { ro: 1.0 });
rock('Beach Sand Pebble B', '#c9b183', [2.6, 0.0, 3.0], [0.4, 0.25, 0.4], { ro: 1.0 });
rock('Shore Rock A', '#756258', [3.3, 0.05, 2.4], [0.7, 0.5, 0.6], { ro: 0.95 });

rock('Sea Stack', '#66564e', [-5.0, -0.2, -2.6], [1.3, 1.6, 1.2], { ro: 0.9 });
rock('Water Rock A', '#756258', [4.8, -0.05, 0.6], [0.9, 0.7, 0.8], { ro: 0.9 });
rock('Water Rock B', '#756258', [-3.8, -0.1, 2.8], [0.7, 0.55, 0.65], { ro: 0.9 });

/* foam puffs around the island waterline (skipping the dock sector) */
const foamAngles = [-160, -130, -100, -70, -45, -20, -5, 140, 170, 195];
foamAngles.forEach((deg, i) => {
  const a = D(deg);
  const rad = 3.8 + (i % 3) * 0.4;
  const x = 0.3 + Math.cos(a) * rad, z = 0.15 + Math.sin(a) * rad;
  sph('Foam Puff ' + (i + 1), '#f4efe2', [x, 0.015, z], [0.5 + (i % 4) * 0.08, 0.055, 0.42 + (i % 3) * 0.06], { o: 0.7, ro: 0.9 });
});
const capSpecs = [[5.5, -3.5], [-7, 1.5], [2.5, -6.5], [-1.5, -7.5], [7.5, 2.5]];
capSpecs.forEach((p, i) => {
  sph('Whitecap ' + (i + 1), '#f4efe2', [p[0], 0.012, p[1]], [0.26, 0.05, 0.22], { o: 0.7, ro: 0.9 });
});

/* ================= Lighthouse (hero) ================= */

const LH = { x: -2.0, z: -0.5 };
cyl('Lighthouse Plinth', '#8d8477', [LH.x, 1.96, LH.z], [1.5, 0.35, 1.5], { ro: 0.9 });
box('Lighthouse Step 1', '#8d8477', [LH.x, 1.8, 0.55], [0.5, 0.1, 0.24], { ro: 0.9 });
box('Lighthouse Step 2', '#8d8477', [LH.x, 1.95, 0.38], [0.44, 0.1, 0.22], { ro: 0.9 });
box('Lighthouse Door', '#5f4326', [LH.x, 2.49, 0.115], [0.28, 0.42, 0.08], { ro: 0.8 });

const segs = [
  ['Lighthouse Body Red 1', '#cf4a38', 2.73, 0.90],
  ['Lighthouse Body White 2', '#f2ece1', 3.78, 0.62],
  ['Lighthouse Body Red 3', '#cf4a38', 4.83, 0.50],
  ['Lighthouse Body White 4', '#f2ece1', 5.88, 0.42]
];
segs.forEach((s) => taper(s[0], s[1], [LH.x, s[2], LH.z], [s[3], 0.75, s[3]], { ro: 0.55 }));

box('Lighthouse Window 1', '#ffc97e', [LH.x, 3.6, -0.124], [0.13, 0.18, 0.06], { g: 1.3 });
box('Lighthouse Window 2', '#ffc97e', [LH.x, 4.7, -0.198], [0.13, 0.18, 0.06], { g: 1.3 });
box('Lighthouse Window 3', '#ffc97e', [LH.x, 5.8, -0.248], [0.13, 0.18, 0.06], { g: 1.3 });

cyl('Gallery Deck', '#f2ece1', [LH.x, 6.49, LH.z], [1.05, 0.12, 1.05], { ro: 0.6 });
tor('Gallery Rim', '#4a4038', [LH.x, 6.49, LH.z], [0.89, 0.35, 0.89], { r: [D(-90), 0, 0], ro: 0.6 });
for (let i = 0; i < 8; i++) {
  const a = (i / 8) * Math.PI * 2;
  cyl('Gallery Rail Post ' + (i + 1), '#4a4038', [LH.x + Math.cos(a) * 0.52, 6.693, LH.z + Math.sin(a) * 0.52], [0.05, 0.17, 0.05], { ro: 0.5 });
}
tor('Gallery Rail Ring', '#4a4038', [LH.x, 6.812, LH.z], [0.8, 0.1, 0.8], { r: [D(-90), 0, 0], ro: 0.5 });

cyl('Lantern Glazing', '#ffdf9e', [LH.x, 6.9, LH.z], [0.98, 0.45, 0.98], { o: 0.35, g: 1.6, ro: 0.2 });
for (let i = 0; i < 6; i++) {
  const a = (i / 6) * Math.PI * 2 + 0.26;
  box('Lantern Post ' + (i + 1), '#3a332c', [LH.x + Math.cos(a) * 0.55, 6.9, LH.z + Math.sin(a) * 0.55], [0.06, 0.5, 0.06], { ro: 0.5 });
}
cyl('Lantern Cap', '#3a332c', [LH.x, 7.245, LH.z], [0.9, 0.08, 0.9], { ro: 0.5 });
cone('Lantern Roof', '#cf4a38', [LH.x, 7.65, LH.z], [0.9, 0.55, 0.9], { ro: 0.55 });
sph('Lighthouse Finial', '#e8b25a', [LH.x, 8.1, LH.z], [0.14, 0.14, 0.14], { m: 0.6, ro: 0.3 });
cyl('Lightning Rod', '#4a4038', [LH.x, 8.35, LH.z], [0.04, 0.3, 0.04], { m: 0.5, ro: 0.4 });
sph('Lightning Rod Knob', '#4a4038', [LH.x, 8.6, LH.z], [0.08, 0.08, 0.08], { m: 0.5, ro: 0.4 });

/* rotating light beams (both sides, one sweeps past the camera) */
const beamLen = 5, beamHalf = 2.5;
const beamA = D(235), beamB = D(55);
const dA = [Math.cos(beamA), 0, -Math.sin(beamA)];
const dB = [Math.cos(beamB), 0, -Math.sin(beamB)];
cone('Lighthouse Beam A', '#ffedb8',
  [LH.x + dA[0] * beamHalf, 6.9, LH.z + dA[2] * beamHalf],
  [1.54, 3.57, 1.54], { r: [0, beamA, D(90)], o: 0.08, g: 1.5, ro: 1 });
cone('Lighthouse Beam B', '#ffedb8',
  [LH.x + dB[0] * beamHalf, 6.9, LH.z + dB[2] * beamHalf],
  [1.54, 3.57, 1.54], { r: [0, beamB, D(90)], o: 0.08, g: 1.5, ro: 1 });

/* ================= Keeper's cottage ================= */

const CO = { x: 1.8, z: 0.55 };
box('Cottage Walls', '#ead9bd', [CO.x, 1.3, CO.z], [1.35, 0.72, 1.05], { ro: 0.85 });
prism('Cottage Roof', '#b0533a', [CO.x, 1.99, CO.z], [1.385, 0.385, 1.735], { r: [0, D(90), 0], ro: 0.8 });
box('Cottage Chimney', '#9a8a7c', [2.4, 2.15, 0.62], [0.16, 0.5, 0.16], { ro: 0.9 });
box('Chimney Cap', '#6e6258', [2.4, 2.51, 0.62], [0.2, 0.06, 0.2], { ro: 0.9 });
box('Cottage Door', '#5f4326', [CO.x, 1.15, 1.26], [0.3, 0.44, 0.06], { ro: 0.8 });
box('Cottage Window Front 1', '#ffcf8e', [1.55, 1.25, 1.255], [0.2, 0.2, 0.05], { g: 1.6 });
box('Cottage Window Front 2', '#ffcf8e', [2.15, 1.25, 1.255], [0.2, 0.2, 0.05], { g: 1.6 });
box('Cottage Window Side', '#ffcf8e', [2.7, 1.2, 0.9], [0.05, 0.2, 0.2], { g: 1.6 });
tor('Life Ring', '#e06a3f', [1.28, 1.45, 1.273], [0.17, 0.17, 0.17], { ro: 0.6 });

/* garden fence */
for (let i = 0; i < 5; i++) {
  box('Garden Fence Post ' + (i + 1), '#8a6a48', [1.0 + i * 0.4, 1.01, 1.75], [0.06, 0.3, 0.06], { ro: 0.85 });
}
box('Garden Fence Rail Top', '#8a6a48', [1.8, 1.13, 1.75], [1.7, 0.035, 0.045], { ro: 0.85 });
box('Garden Fence Rail Bottom', '#8a6a48', [1.8, 1.02, 1.75], [1.7, 0.035, 0.045], { ro: 0.85 });

/* path stones down to the dock */
const pathStones = [[1.5, 0.93, 1.5], [1.1, 0.78, 1.75], [0.7, 0.63, 1.95], [0.3, 0.48, 2.1], [-0.05, 0.33, 2.25]];
pathStones.forEach((p, i) => {
  cyl('Path Stone ' + (i + 1), '#9a9186', p, [0.32, 0.05, 0.26], { ro: 0.95 });
});
/* steps up to the lighthouse knoll */
const knollSteps = [[-1.45, 1.32, -0.15], [-1.7, 1.45, -0.3], [-1.95, 1.58, -0.42]];
knollSteps.forEach((p, i) => {
  box('Knoll Step ' + (i + 1), '#8d8477', p, [0.5, 0.1, 0.3], { ro: 0.9 });
});

/* ================= Dock & lamp ================= */

for (let i = 0; i < 8; i++) {
  box('Dock Plank ' + (i + 1), i % 2 ? '#8f6238' : '#9a6b42', [-0.2, 0.52, 2.55 + i * 0.4], [0.8, 0.05, 0.3], { r: [0, D(i % 2 ? 2 : -2), 0], ro: 0.8 });
}
let postN = 0;
[[2.7], [4.0], [5.3]].forEach((zs) => {
  [-0.55, 0.15].forEach((x) => {
    postN++;
    cyl('Dock Post ' + postN, '#6b4a33', [x, 0.195, zs[0]], [0.075, 0.52, 0.075], { ro: 0.85 });
  });
});
cyl('Dock Bollard', '#4a4038', [-0.45, 0.63, 5.15], [0.1, 0.14, 0.1], { m: 0.3, ro: 0.6 });
cyl('Dock Lamp Post', '#3a332c', [0.15, 0.85, 2.45], [0.05, 0.45, 0.05], { ro: 0.5 });
sph('Dock Lamp Head', '#ffd98e', [0.15, 1.24, 2.45], [0.13, 0.13, 0.13], { g: 1.5 });
cone('Dock Lamp Cap', '#3a332c', [0.15, 1.36, 2.45], [0.14, 0.1, 0.14], { ro: 0.5 });

/* ================= Boat ================= */

const BO = { x: 1.5, z: 6.2, yaw: -20 };
taper('Boat Hull', '#7a4e2e', [BO.x, 0.02, BO.z], [0.5, 1.43, 0.33], { r: [D(90), D(BO.yaw), 0], ro: 0.6 });
tor('Boat Gunwale', '#5f3d22', [BO.x, 0.22, BO.z], [0.4, 0.33, 0.26], { r: [D(90), D(BO.yaw), 0], ro: 0.6 });
box('Boat Bench', '#6b4a33', [BO.x, 0.26, BO.z], [0.4, 0.05, 0.14], { r: [0, D(BO.yaw), 0], ro: 0.8 });
cyl('Boat Mast', '#5f4326', [BO.x, 0.55, BO.z], [0.035, 0.75, 0.035], { ro: 0.7 });
plane('Boat Sail', '#dcc9b6', [BO.x + 0.06, 0.7, BO.z + 0.04], [0.36, 0.3, 1], { r: [0, D(35), 0], ro: 0.9 });
box('Boat Flag', '#cf4a38', [BO.x + 0.1, 0.98, BO.z + 0.04], [0.11, 0.06, 0.02], { r: [0, D(35), 0], ro: 0.7 });

/* ================= Vegetation ================= */

pine('Pine Tall', [-1.15, 1.22, -1.15], [0.9, 1.05, 0.9]);
pine('Pine Crooked', [-2.75, 1.35, -1.3], [0.7, 0.8, 0.7]);
pine('Pine East', [2.6, 0.82, -0.4], [0.65, 0.75, 0.65]);
pine('Islet Pine', [-5.0, 0.72, -2.6], [0.5, 0.55, 0.5]);

sph('Bush A', '#4e8f4a', [0.7, 1.44, -0.9], [0.9, 0.6, 0.85], { ro: 0.9 });
sph('Bush B', '#5a9a52', [3.15, 1.08, 1.5], [0.7, 0.5, 0.7], { ro: 0.9 });
sph('Bush C', '#477f45', [-3.1, 0.97, 0.9], [0.6, 0.45, 0.6], { ro: 0.9 });

const tufts = [
  [-0.1, 1.24, -0.9, 1.0], [-1.6, 1.23, 0.5, 0.9], [0.6, 1.22, -0.2, 0.8],
  [2.3, 0.85, 0.0, 0.75], [1.3, 0.85, 1.2, 0.85], [-2.5, 1.58, -1.0, 0.7],
  [0.3, 0.55, 1.7, 0.8], [-3.0, 0.75, 1.6, 0.9]
];
tufts.forEach((t, i) => {
  grass('Grass Tuft ' + (i + 1), [t[0], t[1], t[2]], [t[3], t[3] * 0.9, t[3]]);
});
plane('Grass Patch A', '#6da05a', [-0.6, 1.256, -0.2], [0.7, 0.6, 1], { r: [D(-90), 0, 0], ro: 0.95 });
plane('Grass Patch B', '#6da05a', [2.0, 0.866, 0.9], [0.6, 0.5, 1], { r: [D(-90), 0, D(20)], ro: 0.95 });

/* ================= Sky, sun, clouds, birds ================= */

obj('Sky Dome', 'skydome', [0, 0, 0], [160, 160, 160], '#ffffff');
sph('Sun', '#ffb457', [-52, 10, -48], [6.5, 6.5, 6.5], { m: 0, ro: 1, g: 0.85 });

cloud('Cloud A', [-16, 10, -14], [3.0, 2.0, 3.0], '#f2c9b4', { g: 0.35, ro: 1 });
cloud('Cloud B', [12, 12, -18], [3.4, 2.2, 3.2], '#eec4ae', { g: 0.3, ro: 1 });
cloud('Cloud C', [-10, 14, 10], [2.6, 1.7, 2.8], '#f6d4bd', { g: 0.4, ro: 1 });
cloud('Cloud D', [18, 9, 6], [2.8, 1.8, 2.8], '#eec4ae', { g: 0.3, ro: 1 });
cloud('Cloud E', [-22, 7, 16], [3.4, 2.1, 3.4], '#f2c9b4', { g: 0.35, ro: 1 });

gull('Gull 1', [2.5, 3.4, 0.5], [0.65, 0.65, 0.65], { r: [0, D(140), 0] });
gull('Gull 2', [4.5, 4.4, -2.0], [0.55, 0.55, 0.55], { r: [0, D(-30), 0] });
gull('Gull 3', [-4.5, 5.6, 4.0], [0.7, 0.7, 0.7], { r: [0, D(80), 0] });
gull('Gull 4', [7.5, 2.6, 1.5], [0.5, 0.5, 0.5], { r: [0, D(-110), 0] });

/* ================= Extra props ================= */

box('Crate A', '#a5794e', [2.7, 0.31, 2.55], [0.32, 0.32, 0.32], { r: [0, D(15), 0], ro: 0.8 });
box('Crate B', '#a5794e', [2.62, 0.66, 2.62], [0.26, 0.26, 0.26], { r: [0, D(28), 0], ro: 0.8 });
cyl('Barrel Dock', '#8a5a33', [-0.75, 0.74, 4.6], [0.38, 0.28, 0.38], { ro: 0.7 });
tor('Barrel Band Top', '#7a6a55', [-0.75, 0.82, 4.6], [0.34, 0.1, 0.34], { r: [D(90), 0, 0], m: 0.3, ro: 0.5 });
tor('Barrel Band Bottom', '#7a6a55', [-0.75, 0.66, 4.6], [0.34, 0.1, 0.34], { r: [D(90), 0, 0], m: 0.3, ro: 0.5 });
cyl('Barrel Cottage', '#8a5a33', [1.05, 1.06, 1.5], [0.36, 0.27, 0.36], { ro: 0.7 });
tor('Barrel Cottage Band', '#7a6a55', [1.05, 1.06, 1.5], [0.32, 0.1, 0.32], { r: [D(90), 0, 0], m: 0.3, ro: 0.5 });
sph('Mooring Buoy', '#e06a3f', [-3.2, 0.0, 4.2], [0.26, 0.22, 0.26], { g: 0.15, ro: 0.6 });
cyl('Buoy Pole', '#4a4038', [-3.2, 0.2, 4.2], [0.025, 0.1, 0.025], { ro: 0.5 });
sph('Buoy Light', '#ffd98e', [-3.2, 0.29, 4.2], [0.05, 0.05, 0.05], { g: 1.4 });

/* ================= Write files ================= */

const json = JSON.stringify(data, null, 2);
const outJson = path.join(__dirname, '..', 'artwork-scene.json');
const outJs = path.join(__dirname, '..', 'default-scene.js');
fs.writeFileSync(outJson, json + '\n');
fs.writeFileSync(outJs, '/* Forge 3D — default startup scene (generated by tools/build-artwork.js) */\nwindow.FORGE_DEFAULT_SCENE = ' + JSON.stringify(data) + ';\n');
console.log('objects:', data.objects.length);
console.log('wrote', outJson);
console.log('wrote', outJs);
