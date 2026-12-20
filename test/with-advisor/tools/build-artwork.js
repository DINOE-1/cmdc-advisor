#!/usr/bin/env node
/* Forge 3D artwork builder — "Low-Poly Lighthouse Island Diorama".
   Builds the scene as a THREE.Object3D hierarchy for placement, then flattens
   each leaf's world transform (TRS decompose) into Forge 3D scene objects.
   Outputs artwork-scene.json and js/artwork-embedded.js (same data). */
'use strict';

const fs = require('fs');
const path = require('path');
const THREE = require('../vendor/three.min.js');

const DEG = Math.PI / 180;
const BG = '#3b4a6b'; // dusk sky; the sea haze fades into exactly this color

/* ---------------- placement graph ---------------- */
const root = new THREE.Object3D();
let seq = 0;

function r2(n) { return Math.round(n * 100) / 100; }
function r1(n) { return Math.round(n * 10) / 10; }

/** Group node — uniform scale only (keeps TRS decompose shear-free). */
function node(parent, x, y, z, rx, ry, rz, s) {
  const g = new THREE.Object3D();
  g.position.set(x, y, z);
  g.rotation.set((rx || 0) * DEG, (ry || 0) * DEG, (rz || 0) * DEG);
  if (s !== undefined && s !== 1) g.scale.setScalar(s);
  (parent || root).add(g);
  return g;
}

/** Scene-object leaf. mat shorthand:
    c color, m metalness, r roughness, o opacity, e emissive hex, g glow,
    f flatShading, seg segments, seed, rt rTop, amp rock amp, detail,
    cs castShadow:false, dw depthWrite:false, ro renderOrder, ds doubleSide */
function leaf(parent, type, name, opt) {
  const o = new THREE.Object3D();
  const p = opt.pos || [0, 0, 0], r = opt.rot || [0, 0, 0], s = opt.scale || [1, 1, 1];
  o.position.set(p[0], p[1], p[2]);
  o.rotation.set(r[0] * DEG, r[1] * DEG, r[2] * DEG);
  o.scale.set(s[0], s[1], s[2]);
  o.userData = { type, name, mat: opt.mat || {} };
  (parent || root).add(o);
  return o;
}

/* ---------------- rock geometry mirror (must match js/app.js) ---------------- */
function noise2(seed, x, y, z) {
  const s = (typeof seed === 'number' ? seed : 1) + 0.13;
  return Math.sin(x * 2.13 + s * 12.9898) * Math.sin(y * 1.71 + s * 78.233) * Math.sin(z * 2.37 + s * 37.719) * 0.65 +
         Math.sin(x * 4.71 + s * 93.989) * Math.sin(y * 3.93 + s * 53.771) * Math.sin(z * 5.13 + s * 17.397) * 0.35;
}

const rockGeoCache = {};
function rockGeo(seed, amp, detail) {
  const key = seed + '|' + amp + '|' + detail;
  if (rockGeoCache[key]) return rockGeoCache[key];
  const g = new THREE.IcosahedronGeometry(1, detail || 2);
  const p = g.attributes.position, v = new THREE.Vector3(), d = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    d.copy(v).normalize();
    v.addScaledVector(d, noise2(seed, d.x, d.y, d.z) * (amp === undefined ? 0.34 : amp));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  rockGeoCache[key] = g;
  return g;
}

/** Highest surface point of a scaled rock within a disc around (px,pz). */
function rockTopAt(seed, amp, detail, scale, px, pz, probeR) {
  const g = rockGeo(seed, amp, detail);
  const p = g.attributes.position;
  let top = -1e9;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) * scale[0] - px, z = p.getZ(i) * scale[2] - pz;
    if (x * x + z * z <= probeR * probeR) top = Math.max(top, p.getY(i) * scale[1]);
  }
  return top;
}

/** Lowest point of a scaled rock (for sinking into water/ground). */
function rockBottom(seed, amp, detail, scale) {
  const g = rockGeo(seed, amp, detail);
  const p = g.attributes.position;
  let bot = 1e9;
  for (let i = 0; i < p.count; i++) bot = Math.min(bot, p.getY(i) * scale[1]);
  return bot;
}

/** Place a rock so its bottom sits `sink` below groundY. Returns the leaf. */
function rock(parent, name, seed, scale, x, z, groundY, mat, amp, detail, sink, rotY) {
  const y = groundY - sink - rockBottom(seed, amp, detail, scale);
  return leaf(parent, 'rock', name, {
    pos: [x, r2(y), z], rot: [0, rotY || 0, 0], scale,
    mat: Object.assign({ f: true, seed, amp, detail: detail || 2 }, mat || {})
  });
}

/* ---------------- palette ---------------- */
const C = {
  rockCliff: '#7c6b56', rockDark: '#5a4c3f', rockGray: '#6f6a62', rockWet: '#4c443c',
  grass: '#5f8f4c', grassDark: '#4c7740', earth: '#8a6a4c', sand: '#d9c491',
  stone: '#8d8579', stoneDark: '#6b655c',
  lightWhite: '#f4eee0', lightRed: '#cf4436',
  iron: '#3a3f47', wood: '#8a6642', woodDark: '#6e4f33', woodLight: '#a17a4e',
  cottage: '#e9dcc2', roof: '#b4573e', door: '#7a4a35', glow: '#ffcf7f',
  foliage: '#4e7d44', foliage2: '#5e9350',
  cloud: '#e9e0ea', bird: '#f2f2f0',
  glass: '#cfd8e0', lamp: '#ffe9b0', beam: '#ffd9a0',
  buoy: '#d64840', teal: '#37c8c3'
};

/* =================================================================== */
/* SEA                                                                  */
/* =================================================================== */
leaf(root, 'sea', 'Sea', {
  pos: [0, 0, 0],
  mat: { c: '#ffffff', r: 0.42, m: 0.08, ds: true, cs: false }
});

// foam rings hugging the shoreline
leaf(root, 'ring', 'Shore Foam Inner', {
  pos: [0.0, 0.07, 0.0], scale: [7.2, 1, 6.8], rot: [0, 0.35, 0],
  mat: { c: '#eef7f5', r: 0.6, o: 0.65, cs: false, ro: 5 }
});
leaf(root, 'ring', 'Shore Foam Outer', {
  pos: [0.2, 0.05, 0.2], scale: [9.6, 1, 9.0], rot: [0, -0.5, 0],
  mat: { c: '#e6f3f2', r: 0.65, o: 0.32, cs: false, ro: 5 }
});
leaf(root, 'ring', 'Beach Foam', {
  pos: [3.0, 0.05, 7.8], scale: [3.8, 1, 2.2], rot: [0, 0.2, 0],
  mat: { c: '#eef7f5', r: 0.6, o: 0.5, cs: false, ro: 5 }
});

/* =================================================================== */
/* ISLAND                                                               */
/* =================================================================== */
// rocky core under the plateau (mostly hidden)
leaf(root, 'rock', 'Island Core Rock', {
  pos: [0.1, 0.9, 0.1], scale: [6.4, 1.15, 5.4], rot: [0, 0.4, 0],
  mat: { c: C.rockDark, r: 0.9, f: true, seed: 1, amp: 0.3, detail: 3 }
});

// clean vertical cliff face meeting the water (offset away from the dock side)
leaf(root, 'cylinder', 'Island Cliff Body', {
  pos: [-0.3, 1.0, -0.4], scale: [6.6, 1.09, 6.2],
  mat: { c: C.rockCliff, r: 0.85, rt: 0.985, seg: 48 }
});

// jagged boulders straddling the cliff rim (kept low so they never overhang)
rock(root, 'Cliff Rock North', 21, [2.6, 1.3, 2.0], 1.2, -5.4, 0.1, { c: C.rockGray, r: 0.85 }, 0.34, 2, 0.5);
rock(root, 'Cliff Rock East', 22, [2.2, 1.2, 1.9], 5.9, 1.9, 0.1, { c: C.rockCliff, r: 0.85 }, 0.34, 2, 0.5);
rock(root, 'Cliff Rock South', 23, [2.4, 1.2, 2.0], 0.4, 5.6, 0.0, { c: C.rockGray, r: 0.85 }, 0.34, 2, 0.55);
rock(root, 'Cliff Rock West', 24, [2.0, 1.3, 1.8], -5.7, -0.6, 0.1, { c: C.rockDark, r: 0.85 }, 0.34, 2, 0.5);
rock(root, 'Cliff Rock Southwest', 25, [1.9, 1.0, 1.7], -4.3, 4.4, 0.0, { c: C.rockCliff, r: 0.85 }, 0.34, 2, 0.55);

// grass plateau (flat-topped) + dirt ring at its edge
leaf(root, 'cylinder', 'Island Grass Plateau', {
  pos: [0.1, 2.42, 0.3], scale: [6.4, 0.25, 5.4], rot: [0, 0.2, 0],
  mat: { c: C.grass, r: 0.85, rt: 0.92, seg: 44 }
});
leaf(root, 'cylinder', 'Island Dirt Ring', {
  pos: [0.1, 2.2, 0.3], scale: [6.55, 0.114, 5.6], rot: [0, 0.2, 0],
  mat: { c: C.earth, r: 0.9, rt: 0.97, seg: 44 }
});

// cottage terrace
leaf(root, 'cylinder', 'Cottage Terrace', {
  pos: [3.2, 2.6, 1.0], scale: [2.95, 0.2, 2.45], rot: [0, 0.25, 0],
  mat: { c: C.grassDark, r: 0.85, rt: 0.94, seg: 36 }
});

// lighthouse knoll (rocky bump on the plateau, kept inside the cliff rim)
const knoll = { seed: 5, amp: 0.2, detail: 3, scale: [3.0, 0.85, 2.7] };
rock(root, 'Lighthouse Knoll', knoll.seed, knoll.scale, -2.3, -1.9, 2.3, { c: C.rockGray, r: 0.8 }, knoll.amp, knoll.detail, 0.6, 0.6);
const knollTopY = 2.3 + rockTopAt(knoll.seed, knoll.amp, knoll.detail, knoll.scale, 0, 0, 1.4);

// scattered boulders on the island
rock(root, 'Rock A', 31, [1.1, 0.7, 0.9], 4.6, -0.4, 2.65, { c: C.rockGray, r: 0.8 }, 0.3, 2, 0.1, 0.8);
rock(root, 'Rock B', 32, [0.8, 0.55, 0.7], -4.4, 1.8, 2.65, { c: C.rockCliff, r: 0.8 }, 0.3, 2, 0.1, 2.1);
rock(root, 'Rock C', 33, [0.7, 0.5, 0.6], -0.6, -4.0, 2.65, { c: C.rockGray, r: 0.8 }, 0.3, 2, 0.1, 4.0);
rock(root, 'Rock D', 34, [0.6, 0.4, 0.55], 1.0, 3.6, 2.65, { c: C.rockCliff, r: 0.8 }, 0.3, 2, 0.08, 1.2);

// beach slope bridging plateau -> shore, plus sand and shore rocks
leaf(root, 'rock', 'Beach Slope', {
  pos: [2.6, 1.25, 4.9], scale: [3.0, 1.3, 2.6], rot: [0, -0.5, 0],
  mat: { c: C.earth, r: 0.9, f: true, seed: 41, amp: 0.15, detail: 3 }
});
leaf(root, 'cylinder', 'Beach Sand', {
  pos: [2.7, 0.26, 6.9], scale: [3.0, 0.15, 2.2], rot: [0, -0.45, 0],
  mat: { c: C.sand, r: 0.95, rt: 0.8, seg: 30 }
});
rock(root, 'Beach Rock', 42, [1.5, 0.8, 1.2], 0.2, 7.0, 0, { c: C.rockWet, r: 0.9 }, 0.3, 2, 0.3, 1.3);
rock(root, 'Shore Rock NW', 43, [2.0, 1.2, 1.6], -5.2, -4.4, 0, { c: C.rockWet, r: 0.9 }, 0.3, 2, 0.55, 0.4);
rock(root, 'Shore Rock N', 44, [1.6, 1.0, 1.3], 2.8, -6.2, 0, { c: C.rockDark, r: 0.9 }, 0.3, 2, 0.5, 2.0);
rock(root, 'Shore Rock SE', 45, [1.4, 0.9, 1.2], 5.6, 4.4, 0, { c: C.rockWet, r: 0.9 }, 0.3, 2, 0.45, 4.2);
rock(root, 'Shore Rock W', 46, [1.2, 0.8, 1.1], -6.6, 1.6, 0, { c: C.rockDark, r: 0.9 }, 0.3, 2, 0.4, 1.0);

// rocks poking out of the water
rock(root, 'Sea Rock A', 51, [0.9, 0.7, 0.8], -8.6, 4.6, -0.2, { c: C.rockWet, r: 0.9 }, 0.3, 2, 0.35);
rock(root, 'Sea Rock B', 52, [0.7, 0.5, 0.6], 8.4, -5.2, -0.2, { c: C.rockWet, r: 0.9 }, 0.3, 2, 0.3);
rock(root, 'Sea Rock C', 53, [0.6, 0.45, 0.55], 9.8, 2.2, -0.2, { c: C.rockDark, r: 0.9 }, 0.3, 2, 0.3);

/* =================================================================== */
/* LIGHTHOUSE (local origin at knoll top, faces +z, group tilted +18°)   */
/* =================================================================== */
const LH = node(root, -2.6, r2(knollTopY - 0.3), -2.2, 0, 18 * DEG, 0);

leaf(LH, 'cylinder', 'Lighthouse Foundation Plinth', {
  pos: [0, 0.28, 0], scale: [1.66, 0.26, 1.66],
  mat: { c: C.stone, r: 0.9, seg: 26 }
});
leaf(LH, 'cylinder', 'Lighthouse Foundation Ring', {
  pos: [0, 0.5, 0], scale: [1.5, 0.05, 1.5],
  mat: { c: C.stoneDark, r: 0.9, seg: 26 }
});

// striped tower: 7 tapered frustum bands, r 1.5 -> 0.85
const N_BANDS = 7, R0 = 1.5, R1 = 0.85, Y0 = 0.55, BAND_H = 0.95;
const LH_TOP = Y0 + BAND_H * N_BANDS; // 7.2
for (let i = 0; i < N_BANDS; i++) {
  const rB = R0 + (R1 - R0) * (i / N_BANDS);
  const rT = R0 + (R1 - R0) * ((i + 1) / N_BANDS);
  leaf(LH, 'cylinder', 'Lighthouse Band ' + (i + 1) + (i % 2 ? ' (Red)' : ' (White)'), {
    pos: [0, Y0 + BAND_H * i + BAND_H / 2, 0],
    scale: [rB + 0.02, BAND_H / 2.2, rB + 0.02],
    mat: {
      c: i % 2 ? C.lightRed : C.lightWhite,
      r: i % 2 ? 0.55 : 0.62, rt: rT / rB, seg: 26, f: false
    }
  });
}

// door (front) + steps
leaf(LH, 'box', 'Lighthouse Door Frame', {
  pos: [0, 1.05, 1.42], scale: [0.34, 0.55, 0.03],
  mat: { c: C.woodDark, r: 0.8 }
});
leaf(LH, 'box', 'Lighthouse Door', {
  pos: [0, 1.03, 1.47], scale: [0.27, 0.5, 0.03],
  mat: { c: C.door, r: 0.7 }
});
leaf(LH, 'sphere', 'Lighthouse Door Knob', {
  pos: [0.09, 1.0, 1.52], scale: [0.035, 0.035, 0.035],
  mat: { c: '#d9b23a', m: 0.85, r: 0.35 }
});
leaf(LH, 'box', 'Lighthouse Step Lower', {
  pos: [0, 0.2, 2.02], scale: [0.44, 0.11, 0.3],
  mat: { c: C.stone, r: 0.9 }
});
leaf(LH, 'box', 'Lighthouse Step Upper', {
  pos: [0, 0.38, 1.82], scale: [0.4, 0.1, 0.26],
  mat: { c: C.stone, r: 0.9 }
});

// windows along the tower
[2.0, 3.7, 5.4].forEach(function (wy, k) {
  const rLocal = R0 + (R1 - R0) * ((wy - Y0) / (BAND_H * N_BANDS));
  const bearing = (-50 + k * 50) * DEG;
  const wx = Math.sin(bearing) * (rLocal + 0.02), wz = Math.cos(bearing) * (rLocal + 0.02);
  leaf(LH, 'box', 'Lighthouse Window Frame ' + (k + 1), {
    pos: [wx * 0.985, wy, wz * 0.985], rot: [0, -bearing, 0], scale: [0.24, 0.32, 0.04],
    mat: { c: C.iron, r: 0.7 }
  });
  leaf(LH, 'box', 'Lighthouse Window ' + (k + 1), {
    pos: [wx, wy, wz], rot: [0, -bearing, 0], scale: [0.17, 0.24, 0.04],
    mat: { c: '#2a2e35', e: C.glow, g: 1.1, cs: false }
  });
});

// gallery: corbels, deck, railing
leaf(LH, 'torus', 'Lighthouse Gallery Corbel', {
  pos: [0, LH_TOP - 0.06, 0], scale: [1.06, 1.06, 1.06], rot: [90, 0, 0],
  mat: { c: C.iron, r: 0.6, seg: 32, m: 0.4, tube: 0.13 }
});
leaf(LH, 'cylinder', 'Lighthouse Gallery Deck', {
  pos: [0, LH_TOP + 0.08, 0], scale: [1.32, 0.075, 1.32],
  mat: { c: C.iron, r: 0.55, m: 0.4, seg: 30 }
});
const DECK_TOP = LH_TOP + 0.245; // 7.45
const RAIL = '#d8d4c8'; // weathered white railing reads against the dusk sky
for (let k = 0; k < 12; k++) {
  const a = (k / 12) * Math.PI * 2;
  leaf(LH, 'cylinder', 'Lighthouse Railing Post ' + (k + 1), {
    pos: [Math.sin(a) * 1.2, DECK_TOP + 0.3, Math.cos(a) * 1.2], scale: [0.05, 0.28, 0.05],
    mat: { c: RAIL, r: 0.55, seg: 8 }
  });
}
leaf(LH, 'torus', 'Lighthouse Railing Top Rail', {
  pos: [0, DECK_TOP + 0.6, 0], scale: [1.2, 1.2, 1.2], rot: [90, 0, 0],
  mat: { c: RAIL, r: 0.55, seg: 40, f: true, tube: 0.05 }
});
leaf(LH, 'torus', 'Lighthouse Railing Mid Rail', {
  pos: [0, DECK_TOP + 0.32, 0], scale: [1.2, 1.2, 1.2], rot: [90, 0, 0],
  mat: { c: RAIL, r: 0.55, seg: 40, f: true, tube: 0.04 }
});

// lifebuoy hanging on the railing
leaf(LH, 'torus', 'Lighthouse Lifebuoy', {
  pos: [0.58, DECK_TOP + 0.33, 1.05], scale: [0.17, 0.17, 0.17],
  mat: { c: '#f2f2ee', r: 0.7, seg: 28 }
});
[[0.58, DECK_TOP + 0.44], [0.58, DECK_TOP + 0.22]].forEach(function (p, i) {
  leaf(LH, 'box', 'Lighthouse Lifebuoy Band ' + (i + 1), {
    pos: [p[0], p[1], 1.08], scale: [0.055, 0.028, 0.02],
    mat: { c: C.buoy, r: 0.6 }
  });
});

// lantern room
const LANT_Y = DECK_TOP + 0.72; // 8.17
leaf(LH, 'cylinder', 'Lantern Base Ring', {
  pos: [0, LANT_Y, 0], scale: [0.8, 0.07, 0.8],
  mat: { c: C.iron, r: 0.55, m: 0.4, seg: 24 }
});
leaf(LH, 'cylinder', 'Lantern Glass', {
  pos: [0, LANT_Y + 0.49, 0], scale: [0.68, 0.385, 0.68],
  mat: { c: C.glass, r: 0.15, o: 0.42, e: '#ffb54d', g: 2.0, cs: false, ds: true, ro: 20 }
});
for (let k = 0; k < 6; k++) {
  const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
  leaf(LH, 'cylinder', 'Lantern Mullion ' + (k + 1), {
    pos: [Math.sin(a) * 0.68, LANT_Y + 0.49, Math.cos(a) * 0.68], scale: [0.032, 0.21, 0.032],
    mat: { c: C.iron, r: 0.5, m: 0.4, seg: 6 }
  });
}
leaf(LH, 'sphere', 'Lantern Lamp', {
  pos: [0, LANT_Y + 0.49, 0], scale: [0.34, 0.34, 0.34],
  mat: { c: C.lamp, e: '#fff3c4', g: 3.2, r: 0.4, cs: false }
});
leaf(LH, 'cylinder', 'Lantern Cap Ring', {
  pos: [0, LANT_Y + 0.95, 0], scale: [0.74, 0.045, 0.74],
  mat: { c: C.iron, r: 0.55, m: 0.4, seg: 24 }
});

// roof + finial
leaf(LH, 'cone', 'Lantern Roof', {
  pos: [0, LANT_Y + 1.32, 0], scale: [0.775, 0.34, 0.775],
  mat: { c: C.lightRed, r: 0.6, seg: 24, f: true }
});
leaf(LH, 'cylinder', 'Lantern Finial Rod', {
  pos: [0, LANT_Y + 1.78, 0], scale: [0.028, 0.14, 0.028],
  mat: { c: C.iron, r: 0.5, m: 0.4, seg: 6 }
});
leaf(LH, 'sphere', 'Lantern Finial Ball', {
  pos: [0, LANT_Y + 1.94, 0], scale: [0.075, 0.075, 0.075],
  mat: { c: '#d9b23a', m: 0.8, r: 0.35 }
});

// sweeping light beams
leaf(LH, 'beam', 'Lighthouse Beam Port', {
  pos: [0, LANT_Y + 0.49, 0], rot: [0, 140 * DEG, 0], scale: [2.4, 2.4, 5.0],
  mat: { c: '#ffe2b0', e: C.beam, g: 2.0, o: 0.16, dw: false, ro: 30, blend: 'add' }
});
leaf(LH, 'beam', 'Lighthouse Beam Starboard', {
  pos: [0, LANT_Y + 0.49, 0], rot: [0, -40 * DEG, 0], scale: [2.4, 2.4, 5.0],
  mat: { c: '#ffe2b0', e: C.beam, g: 2.0, o: 0.16, dw: false, ro: 30, blend: 'add' }
});

/* =================================================================== */
/* KEEPER'S COTTAGE (on the terrace)                                    */
/* =================================================================== */
const CO = node(root, 3.2, 2.82, 1.0, 0, 25 * DEG, 0);

leaf(CO, 'box', 'Cottage Foundation', {
  pos: [0, 0.14, 0], scale: [1.5, 0.14, 1.13],
  mat: { c: C.stone, r: 0.9 }
});
leaf(CO, 'box', 'Cottage Walls', {
  pos: [0, 1.0, 0], scale: [1.32, 0.68, 0.96],
  mat: { c: C.cottage, r: 0.85 }
});
// corner timbers
[[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (c, i) {
  leaf(CO, 'box', 'Cottage Corner Timber ' + (i + 1), {
    pos: [c[0] * 0.655, 1.0, c[1] * 0.475], scale: [0.065, 0.68, 0.065],
    mat: { c: C.woodDark, r: 0.85 }
  });
});

// pyramid roof (4-seg cone, 45° rotation baked into the geometry)
leaf(CO, 'pyramid', 'Cottage Roof', {
  pos: [0, 1.98, 0], scale: [2.0, 0.92, 1.5], rot: [0, 0, 0],
  mat: { c: C.roof, r: 0.75, f: true, seg: 4 }
});
leaf(CO, 'pyramid', 'Cottage Roof Eave', {
  pos: [0, 1.76, 0], scale: [2.06, 0.24, 1.56], rot: [0, 0, 0],
  mat: { c: '#8f4632', r: 0.8, f: true, seg: 4 }
});

// chimney + smoke
leaf(CO, 'box', 'Cottage Chimney', {
  pos: [0.62, 2.28, -0.26], scale: [0.19, 0.5, 0.19],
  mat: { c: '#9c5544', r: 0.85 }
});
leaf(CO, 'box', 'Cottage Chimney Cap', {
  pos: [0.62, 2.56, -0.26], scale: [0.25, 0.06, 0.25],
  mat: { c: C.stoneDark, r: 0.9 }
});
leaf(CO, 'sphere', 'Chimney Smoke 1', {
  pos: [0.68, 2.78, -0.32], scale: [0.14, 0.12, 0.14],
  mat: { c: '#d8d5de', r: 1, o: 0.55, cs: false, ro: 15 }
});
leaf(CO, 'sphere', 'Chimney Smoke 2', {
  pos: [0.8, 3.05, -0.44], scale: [0.19, 0.16, 0.19],
  mat: { c: '#d8d5de', r: 1, o: 0.4, cs: false, ro: 15 }
});
leaf(CO, 'sphere', 'Chimney Smoke 3', {
  pos: [0.96, 3.4, -0.58], scale: [0.25, 0.2, 0.25],
  mat: { c: '#d8d5de', r: 1, o: 0.28, cs: false, ro: 15 }
});

// door + lantern
leaf(CO, 'box', 'Cottage Door Frame', {
  pos: [-0.42, 0.75, 0.47], scale: [0.31, 0.52, 0.03],
  mat: { c: C.woodDark, r: 0.8 }
});
leaf(CO, 'box', 'Cottage Door', {
  pos: [-0.42, 0.73, 0.5], scale: [0.26, 0.48, 0.03],
  mat: { c: C.door, r: 0.7 }
});
leaf(CO, 'sphere', 'Cottage Door Knob', {
  pos: [-0.31, 0.72, 0.53], scale: [0.025, 0.025, 0.025],
  mat: { c: '#d9b23a', m: 0.85, r: 0.35 }
});
leaf(CO, 'box', 'Cottage Door Step', {
  pos: [-0.42, 0.44, 0.62], scale: [0.36, 0.08, 0.22],
  mat: { c: C.stone, r: 0.9 }
});
leaf(CO, 'box', 'Cottage Porch Lantern Bracket', {
  pos: [-0.72, 1.28, 0.5], scale: [0.03, 0.03, 0.12],
  mat: { c: C.iron, r: 0.6 }
});
leaf(CO, 'sphere', 'Cottage Porch Lantern', {
  pos: [-0.72, 1.2, 0.58], scale: [0.075, 0.075, 0.075],
  mat: { c: C.lamp, e: '#ffcf7f', g: 2.0, r: 0.4, cs: false }
});

// windows (2 front, 1 side) with cross mullions
function cottageWindow(name, x, y, z, ry) {
  const w = node(CO, x, y, z, 0, ry, 0);
  leaf(w, 'box', name + ' Frame', {
    pos: [0, 0, 0], scale: [0.28, 0.28, 0.03],
    mat: { c: C.woodDark, r: 0.8 }
  });
  leaf(w, 'box', name + ' Glass', {
    pos: [0, 0, 0.02], scale: [0.24, 0.24, 0.03],
    mat: { c: '#5a4632', e: C.glow, g: 1.7, cs: false }
  });
  leaf(w, 'box', name + ' Mullion H', {
    pos: [0, 0, 0.045], scale: [0.24, 0.025, 0.01],
    mat: { c: C.woodDark, r: 0.8 }
  });
  leaf(w, 'box', name + ' Mullion V', {
    pos: [0, 0, 0.045], scale: [0.025, 0.24, 0.01],
    mat: { c: C.woodDark, r: 0.8 }
  });
  return w;
}
cottageWindow('Cottage Window Left', -0.62, 1.05, 0.49, 0);
cottageWindow('Cottage Window Right', 0.42, 1.05, 0.49, 0);
cottageWindow('Cottage Window Side', 0.68, 1.05, -0.2, 90);

/* =================================================================== */
/* PATH, STEPS, FENCE                                                   */
/* =================================================================== */
const pathStones = [
  [2.5, 2.4], [2.2, 2.75], [1.7, 3.1], [1.1, 3.35],
  [0.4, 3.4], [-0.4, 3.3], [-1.2, 3.1]
];
pathStones.forEach(function (p, i) {
  rock(root, 'Path Stone ' + (i + 1), 61 + i, [0.5, 0.09, 0.38], p[0], p[1], 2.72,
    { c: i % 2 ? C.stone : C.stoneDark, r: 0.9 }, 0.08, 1, 0.03, i * 1.3);
});

// steps down the beach slope toward the dock
[[1.9, 2.42, 4.4], [1.85, 2.0, 4.9], [1.8, 1.6, 5.4], [1.8, 1.2, 5.85]].forEach(function (p, i) {
  leaf(root, 'box', 'Beach Step ' + (i + 1), {
    pos: p, rot: [0, (i % 2 ? 4 : -3) * DEG, 0], scale: [0.55, 0.09, 0.42],
    mat: { c: i % 2 ? C.stone : C.stoneDark, r: 0.9 }
  });
});

// fence along the terrace edge
const fencePosts = [[4.55, 2.1], [4.95, 2.85], [5.15, 3.6]];
fencePosts.forEach(function (p, i) {
  leaf(root, 'cylinder', 'Fence Post ' + (i + 1), {
    pos: [p[0], 3.0, p[1]], rot: [0, 0, (i - 1) * 2 * DEG], scale: [0.045, 0.14, 0.045],
    mat: { c: C.woodDark, r: 0.85, seg: 7 }
  });
});
leaf(root, 'box', 'Fence Rail Upper', {
  pos: [4.86, 3.18, 2.85], rot: [0, 71 * DEG, 0], scale: [0.78, 0.035, 0.025],
  mat: { c: C.wood, r: 0.85 }
});
leaf(root, 'box', 'Fence Rail Lower', {
  pos: [4.85, 3.03, 2.85], rot: [0, 71 * DEG, 0], scale: [0.78, 0.03, 0.025],
  mat: { c: C.wood, r: 0.85 }
});

/* =================================================================== */
/* DOCK                                                                 */
/* =================================================================== */
const DOCK_X = 1.8, DECK_Y = 0.98, DOCK_Z0 = 6.9;
for (let i = 0; i < 10; i++) {
  leaf(root, 'box', 'Dock Plank ' + (i + 1), {
    pos: [DOCK_X + (i % 2 ? 0.015 : -0.015), DECK_Y + (i % 3 ? 0 : 0.012), DOCK_Z0 + 0.15 + i * 0.5],
    rot: [0, (i % 2 ? 1.6 : -1.3) * DEG, 0], scale: [0.85, 0.045, 0.21],
    mat: { c: i % 2 ? C.wood : C.woodLight, r: 0.85 }
  });
}
leaf(root, 'box', 'Dock Stringer Left', {
  pos: [DOCK_X - 0.72, 0.88, DOCK_Z0 + 2.3], scale: [0.09, 0.06, 2.6],
  mat: { c: C.woodDark, r: 0.9 }
});
leaf(root, 'box', 'Dock Stringer Right', {
  pos: [DOCK_X + 0.72, 0.88, DOCK_Z0 + 2.3], scale: [0.09, 0.06, 2.6],
  mat: { c: C.woodDark, r: 0.9 }
});
// support posts
const postZ = [DOCK_Z0, DOCK_Z0 + 1.1, DOCK_Z0 + 2.2, DOCK_Z0 + 3.3, DOCK_Z0 + 4.4];
postZ.forEach(function (z, i) {
  leaf(root, 'cylinder', 'Dock Post L' + (i + 1), {
    pos: [DOCK_X - 0.78, 0.08, z], rot: [(i % 2 ? 1.5 : -1) * DEG, 0, (i % 3 - 1) * 1.5 * DEG],
    scale: [0.09, 0.46, 0.09],
    mat: { c: C.woodDark, r: 0.95, seg: 9 }
  });
  leaf(root, 'cylinder', 'Dock Post R' + (i + 1), {
    pos: [DOCK_X + 0.78, 0.08, z], rot: [(i % 2 ? -1.5 : 1) * DEG, 0, (i % 3 - 1) * -1.5 * DEG],
    scale: [0.09, 0.46, 0.09],
    mat: { c: C.woodDark, r: 0.95, seg: 9 }
  });
});
// cross braces
[DOCK_Z0 + 1.1, DOCK_Z0 + 3.3].forEach(function (z, i) {
  leaf(root, 'box', 'Dock Brace ' + (i + 1), {
    pos: [DOCK_X, 0.55, z], scale: [0.82, 0.05, 0.07],
    mat: { c: C.woodDark, r: 0.9 }
  });
});
// bollard + mooring ring
leaf(root, 'cylinder', 'Dock Bollard', {
  pos: [DOCK_X + 0.45, 1.15, DOCK_Z0 + 4.35], scale: [0.11, 0.09, 0.11],
  mat: { c: C.iron, r: 0.6, m: 0.5, seg: 14 }
});
leaf(root, 'cylinder', 'Dock Bollard Cap', {
  pos: [DOCK_X + 0.45, 1.24, DOCK_Z0 + 4.35], scale: [0.15, 0.03, 0.15],
  mat: { c: C.iron, r: 0.6, m: 0.5, seg: 14 }
});
leaf(root, 'torus', 'Dock Mooring Ring', {
  pos: [DOCK_X - 0.78, 1.06, DOCK_Z0 + 3.3], scale: [0.1, 0.1, 0.1],
  mat: { c: C.iron, r: 0.55, m: 0.5, seg: 20, f: true }
});
// dock lamp post
leaf(root, 'cylinder', 'Dock Lamp Post', {
  pos: [DOCK_X - 0.62, 1.8, DOCK_Z0 + 4.2], scale: [0.05, 0.4, 0.05],
  mat: { c: C.iron, r: 0.6, m: 0.4, seg: 8 }
});
leaf(root, 'box', 'Dock Lamp Arm', {
  pos: [DOCK_X - 0.5, 2.52, DOCK_Z0 + 4.2], scale: [0.14, 0.03, 0.03],
  mat: { c: C.iron, r: 0.6, m: 0.4 }
});
leaf(root, 'box', 'Dock Lamp Housing', {
  pos: [DOCK_X - 0.38, 2.42, DOCK_Z0 + 4.2], scale: [0.1, 0.11, 0.1],
  mat: { c: C.iron, r: 0.6, m: 0.4 }
});
leaf(root, 'sphere', 'Dock Lamp Light', {
  pos: [DOCK_X - 0.38, 2.42, DOCK_Z0 + 4.2], scale: [0.075, 0.075, 0.075],
  mat: { c: C.lamp, e: '#ffcf7f', g: 2.2, r: 0.4, cs: false }
});
leaf(root, 'pyramid', 'Dock Lamp Cap', {
  pos: [DOCK_X - 0.38, 2.55, DOCK_Z0 + 4.2], scale: [0.17, 0.09, 0.17],
  mat: { c: C.iron, r: 0.6, m: 0.4, f: true, seg: 4 }
});

// crates on the dock head + barrels by the cottage
leaf(root, 'box', 'Crate 1', {
  pos: [DOCK_X - 0.35, 1.24, DOCK_Z0 + 3.9], rot: [0, 12 * DEG, 0], scale: [0.26, 0.26, 0.26],
  mat: { c: C.woodLight, r: 0.85 }
});
leaf(root, 'box', 'Crate 2', {
  pos: [DOCK_X + 0.28, 1.22, DOCK_Z0 + 4.0], rot: [0, -7 * DEG, 0], scale: [0.22, 0.22, 0.22],
  mat: { c: C.wood, r: 0.85 }
});
leaf(root, 'barrel', 'Barrel 1', {
  pos: [4.9, 2.82 + 0.27, 0.3], rot: [0, 20 * DEG, 0], scale: [0.85, 0.85, 0.85],
  mat: { c: '#ffffff', r: 0.8, f: true }
});
leaf(root, 'barrel', 'Barrel 2', {
  pos: [5.15, 2.82 + 0.24, 0.8], rot: [0, -15 * DEG, 0], scale: [0.75, 0.75, 0.75],
  mat: { c: '#ffffff', r: 0.8, f: true }
});

/* =================================================================== */
/* BOATS                                                                */
/* =================================================================== */
const boat1 = node(root, 4.7, 0.18, 13.2, 0, 35 * DEG, 0, 0.85);
leaf(boat1, 'boat', 'Boat Hull', {
  pos: [0, 0, 0],
  mat: { c: '#ffffff', r: 0.75, f: true }
});
leaf(boat1, 'plane', 'Boat Sail', {
  pos: [0.12, 1.05, 0.02], rot: [-6, 8, 4], scale: [0.36, 0.3, 0.3],
  mat: { c: '#f5f0e6', r: 0.9, cs: false }
});
leaf(boat1, 'cone', 'Boat Pennant', {
  pos: [0.12, 1.62, 0.02], rot: [0, 35, -90], scale: [0.09, 0.05, 0.05],
  mat: { c: C.buoy, r: 0.8, f: true, seg: 4 }
});

const boat2 = node(root, -20, 0.12, -13, 0, 25 * DEG, 0, 0.7);
leaf(boat2, 'boat', 'Distant Boat Hull', {
  pos: [0, 0, 0],
  mat: { c: '#ffffff', r: 0.75, f: true }
});
leaf(boat2, 'plane', 'Distant Boat Sail', {
  pos: [0.12, 1.05, 0.02], rot: [-6, 12, 4], scale: [0.36, 0.3, 0.3],
  mat: { c: '#efeae0', r: 0.9, cs: false }
});

/* =================================================================== */
/* VEGETATION                                                           */
/* =================================================================== */
const LAWN_TOP = 2.7; // plateau surface (cylinder top)

leaf(root, 'pine', 'Pine 1', {
  pos: [-4.3, LAWN_TOP - 0.03, 1.9], rot: [0, 0.7, 0], scale: [1.15, 1.25, 1.15],
  mat: { c: '#ffffff', r: 0.85, f: true }
});
leaf(root, 'pine', 'Pine 2', {
  pos: [0.9, LAWN_TOP - 0.03, -3.6], rot: [0, 2.4, 0], scale: [1.35, 1.5, 1.35],
  mat: { c: '#ffffff', r: 0.85, f: true }
});
leaf(root, 'pine', 'Pine 3', {
  pos: [5.0, 2.8 - 0.03, -0.7], rot: [0, 4.1, 0], scale: [0.9, 1.0, 0.9],
  mat: { c: '#ffffff', r: 0.85, f: true }
});
leaf(root, 'tree', 'Round Tree 1', {
  pos: [4.6, 2.8 - 0.02, 2.0], rot: [0, 1.2, 0], scale: [1.0, 1.05, 1.0],
  mat: { c: '#ffffff', r: 0.85, f: true, seed: 3 }
});
leaf(root, 'tree', 'Round Tree 2', {
  pos: [-1.6, LAWN_TOP - 0.02, -3.1], rot: [0, 3.6, 0], scale: [0.8, 0.85, 0.8],
  mat: { c: '#ffffff', r: 0.85, f: true, seed: 9 }
});

// bushes (flattened green rocks)
rock(root, 'Bush 1', 71, [0.9, 0.45, 0.75], -3.4, -1.2, LAWN_TOP - 0.05, { c: C.foliage, r: 0.9 }, 0.22, 2, 0.08, 1.0);
rock(root, 'Bush 2', 72, [0.75, 0.4, 0.65], 2.6, -1.9, 2.78, { c: C.foliage2, r: 0.9 }, 0.22, 2, 0.08, 2.2);
rock(root, 'Bush 3', 73, [0.7, 0.35, 0.6], -5.0, -2.6, LAWN_TOP - 0.05, { c: C.foliage, r: 0.9 }, 0.22, 2, 0.08, 0.3);

// grass tufts
const tufts = [
  [1.6, 3.7], [-2.0, 0.6], [0.2, 1.9], [3.9, 0.2], [-4.6, 0.0],
  [-0.9, -2.4], [2.9, -2.9], [-3.1, 2.6], [4.9, 1.1], [0.8, -1.3]
];
tufts.forEach(function (p, i) {
  const onTerrace = i === 8;
  leaf(root, 'grass', 'Grass Tuft ' + (i + 1), {
    pos: [p[0], (onTerrace ? 2.8 : LAWN_TOP) - 0.04, p[1]], rot: [0, i * 0.9, 0],
    scale: [1, 0.9 + (i % 3) * 0.18, 1],
    mat: { c: '#ffffff', r: 0.9, f: true, seed: 80 + i }
  });
});

/* =================================================================== */
/* SKY: sun, clouds, birds, distant silhouettes                         */
/* =================================================================== */
leaf(root, 'sphere', 'Sun', {
  pos: [-30, 8.5, -40], scale: [2.6, 2.6, 2.6],
  mat: { c: '#2a1d12', e: '#ffb469', g: 2.2, r: 1, cs: false, ro: 2 }
});
leaf(root, 'sphere', 'Sun Halo', {
  pos: [-30, 8.5, -40], scale: [5.2, 5.2, 5.2],
  mat: { c: '#2a1d12', e: '#ff9e4f', g: 1.6, r: 1, o: 0.14, dw: false, cs: false, ro: 1, blend: 'add' }
});

const clouds = [
  [-20, 15, -20, 2.6, 0.3, 1], [14, 18, -30, 3.2, 1.2, 2], [30, 16, 0, 2.2, 2.6, 3],
  [-30, 19, 8, 2.6, 4.0, 4], [4, 21, -42, 2.8, 5.1, 5], [-40, 14, -6, 1.8, 5.9, 6],
  [20, 13, 20, 1.6, 0.8, 7]
];
clouds.forEach(function (c) {
  leaf(root, 'cloud', 'Cloud ' + c[5], {
    pos: [c[0], c[1], c[2]], rot: [0, c[4], 0], scale: [c[3], c[3] * 0.75, c[3]],
    mat: { c: '#ffffff', r: 1, f: true, seed: 200 + c[5], cs: false }
  });
});

const birds = [
  [-8, 9, -7, 1.0, 0.5, 1], [6, 10.5, -12, 0.8, 2.4, 2],
  [-16, 11, -19, 0.65, 4.2, 3], [14, 8.5, -16, 0.7, 5.3, 4]
];
birds.forEach(function (b) {
  leaf(root, 'bird', 'Gull ' + b[5], {
    pos: [b[0], b[1], b[2]], rot: [0, b[4], 0], scale: [b[3], b[3], b[3]],
    mat: { c: '#ffffff', r: 0.7, f: true, cs: false }
  });
});
// gull perched on a dock post
leaf(root, 'bird', 'Perched Gull', {
  pos: [DOCK_X - 0.78, 1.14, DOCK_Z0], rot: [0, 210 * DEG, 0], scale: [0.45, 0.45, 0.45],
  mat: { c: '#ffffff', r: 0.7, f: true, cs: false }
});

// distant islands fading into the haze (low, far, pale silhouettes)
leaf(root, 'rock', 'Distant Isle A', {
  pos: [-42, -0.75, -34], scale: [12, 0.7, 7], rot: [0, 0.8, 0],
  mat: { c: '#59627a', r: 1, f: true, seed: 91, amp: 0.3, detail: 2 }
});
leaf(root, 'rock', 'Distant Isle B', {
  pos: [34, -0.8, -46], scale: [14, 0.8, 8], rot: [0, 2.4, 0],
  mat: { c: '#59627a', r: 1, f: true, seed: 92, amp: 0.3, detail: 2 }
});

/* =================================================================== */
/* BUOY                                                                 */
/* =================================================================== */
leaf(root, 'cylinder', 'Buoy Body', {
  pos: [7.6, 0.22, 6.4], scale: [0.3, 0.11, 0.3],
  mat: { c: C.buoy, r: 0.6, seg: 14 }
});
leaf(root, 'cone', 'Buoy Cone', {
  pos: [7.6, 0.55, 6.4], scale: [0.3, 0.14, 0.3],
  mat: { c: C.buoy, r: 0.6, seg: 14, f: true }
});
leaf(root, 'sphere', 'Buoy Light', {
  pos: [7.6, 0.78, 6.4], scale: [0.11, 0.11, 0.11],
  mat: { c: C.teal, e: C.teal, g: 2.0, r: 0.4, cs: false }
});

/* =================================================================== */
/* FLATTEN + SERIALIZE                                                  */
/* =================================================================== */
root.updateMatrixWorld(true);

const objects = [];
root.traverse(function (o) {
  if (!o.userData || !o.userData.type) return;
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  o.matrixWorld.decompose(p, q, s);
  const e = new THREE.Euler().setFromQuaternion(q, 'XYZ');
  const mat = o.userData.mat;
  const rec = {
    id: 'a' + String(++seq).padStart(3, '0'),
    name: o.userData.name,
    type: o.userData.type,
    position: [r2(p.x), r2(p.y), r2(p.z)],
    rotation: [r1(e.x / DEG), r1(e.y / DEG), r1(e.z / DEG)],
    scale: [r2(s.x), r2(s.y), r2(s.z)],
    color: mat.c || '#ffffff',
    metalness: mat.m !== undefined ? mat.m : 0.1,
    roughness: mat.r !== undefined ? mat.r : 0.6,
    wireframe: false,
    visible: true,
    opacity: mat.o !== undefined ? mat.o : 1,
    emissive: mat.e || '#000000',
    glow: mat.g !== undefined ? mat.g : 1,
    flat: !!mat.f,
    doubleSide: !!mat.ds
  };
  if (mat.cs) rec.castShadow = false;
  if (mat.dw) rec.depthWrite = false;
  if (mat.ro) rec.renderOrder = mat.ro;
  if (mat.seed !== undefined) rec.seed = mat.seed;
  if (mat.seg !== undefined) rec.segments = mat.seg;
  if (mat.rt !== undefined) rec.rTop = mat.rt;
  if (mat.amp !== undefined) rec.amp = mat.amp;
  if (mat.detail !== undefined) rec.detail = mat.detail;
  objects.push(rec);
});

const scene = {
  app: 'forge3d',
  version: 1,
  selectedId: null,
  settings: {
    background: BG,
    lightIntensity: 1.5,
    shadows: true,
    gridVisible: false,
    showFloor: false,
    sunColor: '#ffb168',
    skyColor: '#7b8bb8',
    groundColor: '#4a3a32',
    sunPosition: [-24, 12, -30],
    fogDensity: 0.009
  },
  camera: {
    theta: 0.55, phi: 1.1, radius: 26,
    target: [0, 2.9, 0]
  },
  objects: objects
};

const json = JSON.stringify(scene, null, 2) + '\n';
const here = path.join(__dirname, '..');
fs.writeFileSync(path.join(here, 'artwork-scene.json'), json);
fs.writeFileSync(path.join(here, 'js', 'artwork-embedded.js'),
  '/* Auto-generated by tools/build-artwork.js — do not edit. */\n' +
  'window.FORGE_ARTWORK = ' + JSON.stringify(scene) + ';\n');

console.log('Objects:', objects.length);
console.log('Types:', objects.reduce(function (m, o) { m[o.type] = (m[o.type] || 0) + 1; return m; }, {}));
console.log('Knoll top:', knollTopY.toFixed(2));
console.log('Wrote artwork-scene.json + js/artwork-embedded.js');
