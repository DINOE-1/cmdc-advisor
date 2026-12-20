/* Forge 3D — single-file 3D modeler (Three.js r149 UMD, vanilla JS) */
(function () {
  'use strict';

  if (typeof THREE === 'undefined') {
    var errEl = document.getElementById('webgl-error');
    if (errEl) {
      errEl.hidden = false;
      errEl.querySelector('strong').textContent = 'Three.js failed to load';
      errEl.querySelector('span').textContent = 'vendor/three.min.js could not be found next to index.html.';
    }
    return;
  }

  /* ================= Constants & DOM ================= */

  var TYPE_LABEL = { box: 'Box', sphere: 'Sphere', cylinder: 'Cylinder', cone: 'Cone', torus: 'Torus', plane: 'Plane', taper: 'Taper', prism: 'Prism', rock: 'Rock', pine: 'Pine', grass: 'Grass', cloud: 'Cloud', gull: 'Gull', skydome: 'Sky Dome' };
  var TYPE_DOT_COLOR = { box: '#e08e45', sphere: '#c85c8e', cylinder: '#5cb88e', cone: '#b8a24f', torus: '#7f6fd0', plane: '#5fa8c8', taper: '#d0a05f', prism: '#c87f5c', rock: '#8b8f98', pine: '#4f8f56', grass: '#6fae62', cloud: '#b8c4d8', gull: '#d8dce4', skydome: '#6f8fd0' };
  var STORAGE_KEY = 'forge3d.scene.v1';
  var MIN_SCALE = 0.01;
  var MAX_SCALE = 10000;

  var $ = function (id) { return document.getElementById(id); };
  var canvas = $('scene-canvas');
  var viewportEl = $('viewport');
  var outlinerList = $('outliner-list');
  var outlinerEmpty = $('outliner-empty');
  var objCountEl = $('obj-count');
  var emptyHint = $('empty-hint');
  var inspectorBody = $('inspector-body');
  var inspectorEmpty = $('inspector-empty');
  var toastsEl = $('toasts');
  var shortcutsOverlay = $('shortcuts-overlay');
  var confirmOverlay = $('confirm-overlay');

  /* ================= Renderer / scene init ================= */

  var renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
    if (!renderer.getContext()) throw new Error('no context');
  } catch (e) {
    $('webgl-error').hidden = false;
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  var scene = new THREE.Scene();
  scene.background = new THREE.Color('#14171c');

  var camera = new THREE.PerspectiveCamera(55, 1, 0.1, 600);

  // Lights
  var hemiLight = new THREE.HemisphereLight(0xbfd4ff, 0x2e323a, 0.55);
  scene.add(hemiLight);
  var dirLight = new THREE.DirectionalLight(0xffffff, 1.15);
  dirLight.position.set(7, 13, 5);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(2048, 2048);
  dirLight.shadow.camera.left = -26;
  dirLight.shadow.camera.right = 26;
  dirLight.shadow.camera.top = 26;
  dirLight.shadow.camera.bottom = -26;
  dirLight.shadow.camera.near = 1;
  dirLight.shadow.camera.far = 80;
  dirLight.shadow.bias = -0.0004;
  scene.add(dirLight);

  // Floor (receives shadows), grid & axes
  var floor = new THREE.Mesh(
    new THREE.PlaneGeometry(90, 90),
    new THREE.MeshStandardMaterial({ color: 0x1b2028, roughness: 0.95, metalness: 0 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.02;
  floor.receiveShadow = true;
  scene.add(floor);

  var grid = new THREE.GridHelper(24, 24, 0x3d4557, 0x252c38);
  grid.position.y = 0.001;
  scene.add(grid);

  var axesHelper = new THREE.AxesHelper(3);
  axesHelper.position.y = 0.002;
  scene.add(axesHelper);

  /* ================= Camera controls (custom orbit) ================= */

  var camCtl = { target: new THREE.Vector3(0, 0.9, 0), r: 11, theta: 0.72, phi: 1.08 };
  var CAM_DEFAULT = { r: 11, theta: 0.72, phi: 1.08, target: new THREE.Vector3(0, 0.9, 0) };

  function applyCamera() {
    var s = Math.sin(camCtl.phi);
    camera.position.set(
      camCtl.target.x + camCtl.r * s * Math.sin(camCtl.theta),
      camCtl.target.y + camCtl.r * Math.cos(camCtl.phi),
      camCtl.target.z + camCtl.r * s * Math.cos(camCtl.theta)
    );
    camera.lookAt(camCtl.target);
  }

  var sceneCamera = null; // camera state saved with the loaded scene, used by Reset

  function setView(name) {
    if (name === 'front') { camCtl.theta = 0; camCtl.phi = Math.PI / 2 - 0.0001; }
    else if (name === 'top') { camCtl.theta = 0; camCtl.phi = 0.06; }
    else if (name === 'right') { camCtl.theta = Math.PI / 2; camCtl.phi = Math.PI / 2 - 0.0001; }
    else if (name === 'iso') { camCtl.theta = Math.PI / 4; camCtl.phi = Math.PI / 3; }
    else if (name === 'reset') {
      var src = sceneCamera || CAM_DEFAULT;
      camCtl.r = src.r; camCtl.theta = src.theta; camCtl.phi = src.phi;
      camCtl.target.copy(src.target);
    }
    clampCam();
    applyCamera();
  }
  function clampCam() {
    camCtl.phi = Math.max(0.04, Math.min(Math.PI - 0.04, camCtl.phi));
    camCtl.r = Math.max(0.6, Math.min(300, camCtl.r));
  }
  applyCamera();

  /* ================= Object management ================= */

  var objects = []; // { id, name, type, mesh }
  var selection = null; // { id, name, type, mesh }
  var nextId = 1;
  var counters = { box: 0, sphere: 0, cylinder: 0, cone: 0, torus: 0, plane: 0, taper: 0, prism: 0, rock: 0, pine: 0, grass: 0, cloud: 0, gull: 0, skydome: 0 };
  var DEFAULT_LIGHT = {
    intensity: 1.15, shadows: true, bg: '#14171c',
    color: '#ffffff', ambient: 0.55, sky: '#bfd4ff', ground: '#2e323a',
    sunPos: [7, 13, 5],
    fog: { on: false, color: '#8fa3bf', near: 30, far: 140 }
  };
  var lightSettings = JSON.parse(JSON.stringify(DEFAULT_LIGHT));

  var geomCache = {};

  /* ---- procedural geometry utilities ---- */

  function strHash(s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function hash3(seed, x, y, z) {
    var h = seed >>> 0;
    var k = (Math.round(x * 256) * 73856093) ^ (Math.round(y * 256) * 19349663) ^ (Math.round(z * 256) * 83492791);
    h = Math.imul(h ^ (k >>> 0), 2654435761);
    h ^= h >>> 13;
    h = Math.imul(h, 2246822519);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967295;
  }
  // merges non-indexed parts into one flat-shaded geometry; parts may carry a baked vertex color
  function mergeParts(parts) {
    var anyColor = parts.some(function (p) { return p.color; });
    var pos = [], nor = [], col = [];
    parts.forEach(function (part) {
      var g = part.geo.index ? part.geo.toNonIndexed() : part.geo;
      var p = g.attributes.position;
      var n = g.attributes.normal;
      for (var i = 0; i < p.count; i++) pos.push(p.getX(i), p.getY(i), p.getZ(i));
      if (n) for (var j = 0; j < n.count; j++) nor.push(n.getX(j), n.getY(j), n.getZ(j));
      if (anyColor) {
        var c = part.color || { r: 1, g: 1, b: 1 };
        for (var k = 0; k < p.count; k++) col.push(c.r, c.g, c.b);
      }
      if (g !== part.geo) g.dispose();
      part.geo.dispose();
    });
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (nor.length === pos.length) geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    else geo.computeVertexNormals();
    if (anyColor) geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return geo;
  }
  function buildPrismGeo() {
    var hw = 0.65, d = 0.65, b = -0.65, t = 0.65;
    var v = [];
    function quad(a, b2, c, d2) {
      v.push(a[0], a[1], a[2], b2[0], b2[1], b2[2], c[0], c[1], c[2],
             a[0], a[1], a[2], c[0], c[1], c[2], d2[0], d2[1], d2[2]);
    }
    function tri(a, b2, c) { v.push(a[0], a[1], a[2], b2[0], b2[1], b2[2], c[0], c[1], c[2]); }
    quad([hw, b, d], [hw, b, -d], [0, t, -d], [0, t, d]);     // slope +x
    quad([-hw, b, -d], [-hw, b, d], [0, t, d], [0, t, -d]);  // slope -x
    tri([-hw, b, d], [hw, b, d], [0, t, d]);                 // gable +z
    tri([hw, b, -d], [-hw, b, -d], [0, t, -d]);              // gable -z
    quad([-hw, b, d], [-hw, b, -d], [hw, b, -d], [hw, b, d]); // bottom
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    geo.computeVertexNormals();
    return geo;
  }
  function buildRockGeo(seed) {
    var geo = new THREE.IcosahedronGeometry(0.75, 1);
    var p = geo.attributes.position;
    for (var i = 0; i < p.count; i++) {
      var x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      // position-keyed jitter keeps duplicated polyhedron vertices welded (no cracks)
      var j = 0.74 + 0.4 * hash3(seed, x, y, z);
      p.setXYZ(i, x * j, y * (j * 0.92), z * j);
    }
    geo.computeVertexNormals();
    return geo;
  }
  function buildPineGeo(seed) {
    var trunkC = new THREE.Color('#6b4a33');
    var tiers = [
      { geo: new THREE.ConeGeometry(0.44, 0.6, 9).translate(0, 0.62, 0), color: new THREE.Color('#3f6d46') },
      { geo: new THREE.ConeGeometry(0.33, 0.52, 9).translate(0, 1.0, 0), color: new THREE.Color('#477a4c') },
      { geo: new THREE.ConeGeometry(0.22, 0.46, 9).translate(0, 1.34, 0), color: new THREE.Color('#528554') },
      { geo: new THREE.CylinderGeometry(0.09, 0.14, 0.55, 8).translate(0, 0.27, 0), color: trunkC }
    ];
    var geo = mergeParts(tiers);
    geo.rotateY((hash3(seed, 1, 2, 3) - 0.5) * 0.8);
    return geo;
  }
  function buildGrassGeo(seed) {
    var parts = [];
    for (var i = 0; i < 9; i++) {
      var a = i * 2.39996 + hash3(seed, i, 1, 1) * 0.9;
      var tilt = 0.16 + hash3(seed, i, 2, 2) * 0.42;
      var h = 0.36 + hash3(seed, i, 3, 3) * 0.3;
      var w = 0.03 + hash3(seed, i, 4, 4) * 0.02;
      var dx = Math.cos(a), dz = Math.sin(a);
      var tipX = dx * tilt * h * 1.7, tipZ = dz * tilt * h * 1.7;
      var px = -dz * w, pz = dx * w;
      var shade = 0.8 + hash3(seed, i, 5, 5) * 0.35;
      var c = new THREE.Color('#5e9a52').multiplyScalar(shade);
      parts.push({
        geo: new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([
          px, 0, pz, -px, 0, -pz, tipX, h, tipZ
        ], 3)),
        color: c
      });
    }
    var geo = mergeParts(parts);
    geo.computeVertexNormals();
    return geo;
  }
  function buildCloudGeo(seed) {
    var specs = [
      [0, 0, 0, 0.55], [0.55, 0.06, 0.1, 0.4], [-0.52, 0.0, -0.06, 0.44],
      [0.18, 0.2, -0.14, 0.35], [-0.2, 0.16, 0.12, 0.3]
    ];
    var parts = specs.map(function (s, i) {
      var r = s[3] * (0.85 + hash3(seed, i, 7, 7) * 0.3);
      var ox = s[0] * (0.9 + hash3(seed, i, 8, 8) * 0.25);
      return { geo: new THREE.SphereGeometry(1, 10, 7).scale(r, r * 0.62, r).translate(ox, s[1], s[2]), color: null };
    });
    return mergeParts(parts);
  }
  function buildGullGeo() {
    var body = new THREE.SphereGeometry(1, 12, 8).scale(0.27, 0.1, 0.09);
    var head = new THREE.SphereGeometry(0.075, 8, 6).translate(0.27, 0.04, 0);
    var tail = new THREE.BoxGeometry(0.17, 0.015, 0.1).translate(-0.27, 0.01, 0);
    var wingR = new THREE.BoxGeometry(0.62, 0.014, 0.2);
    wingR.translate(0.32, 0.03, -0.03);
    wingR.rotateZ(0.42); wingR.rotateY(-0.3);
    var wingL = new THREE.BoxGeometry(0.62, 0.014, 0.2);
    wingL.translate(-0.32, 0.03, -0.03);
    wingL.rotateZ(-0.42); wingL.rotateY(0.3);
    return mergeParts([{ geo: body }, { geo: head }, { geo: tail }, { geo: wingR }, { geo: wingL }]);
  }
  function buildSkydomeGeo() {
    var geo = new THREE.SphereGeometry(1, 48, 28);
    var zen = new THREE.Color('#232f52');
    var hor = new THREE.Color('#e0814e');
    var low = new THREE.Color('#1c2a34');
    var p = geo.attributes.position;
    var colors = [];
    var c = new THREE.Color();
    for (var i = 0; i < p.count; i++) {
      var t = Math.max(-1, Math.min(1, p.getY(i)));
      if (t >= 0) c.copy(hor).lerp(zen, Math.pow(t, 0.62));
      else c.copy(hor).lerp(low, 1 - Math.exp(8 * t)); // darken fast below the horizon
      colors.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    return geo;
  }

  function getGeom(type, seed) {
    var key = type + '|' + (seed || 0);
    if (!geomCache[key]) {
      switch (type) {
        case 'box': geomCache[key] = new THREE.BoxGeometry(1.3, 1.3, 1.3); break;
        case 'sphere': geomCache[key] = new THREE.SphereGeometry(0.75, 32, 20); break;
        case 'cylinder': geomCache[key] = new THREE.CylinderGeometry(0.55, 0.55, 1.4, 32); break;
        case 'cone': geomCache[key] = new THREE.ConeGeometry(0.65, 1.4, 32); break;
        case 'torus': geomCache[key] = new THREE.TorusGeometry(0.65, 0.24, 18, 48); break;
        case 'plane': geomCache[key] = new THREE.PlaneGeometry(1.8, 1.8); break;
        case 'taper': geomCache[key] = new THREE.CylinderGeometry(0.42, 0.65, 1.4, 24); break;
        case 'prism': geomCache[key] = buildPrismGeo(); break;
        case 'rock': geomCache[key] = buildRockGeo(seed || 1); break;
        case 'pine': geomCache[key] = buildPineGeo(seed || 1); break;
        case 'grass': geomCache[key] = buildGrassGeo(seed || 1); break;
        case 'cloud': geomCache[key] = buildCloudGeo(seed || 1); break;
        case 'gull': geomCache[key] = buildGullGeo(); break;
        case 'skydome': geomCache[key] = buildSkydomeGeo(); break;
        default: geomCache[key] = new THREE.BoxGeometry(1, 1, 1);
      }
    }
    return geomCache[key];
  }

  var _box3 = new THREE.Box3();
  var _vec3a = new THREE.Vector3();
  var _vec3b = new THREE.Vector3();
  var _quat = new THREE.Quaternion();

  function makeMaterial(type, name) {
    if (type === 'skydome') {
      return new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, side: THREE.BackSide, fog: false });
    }
    var m = new THREE.MeshStandardMaterial({ color: 0x9aa7b8, metalness: 0.1, roughness: 0.6 });
    if (name === 'Sun') m.fog = false; // keep the sun disc bright through the haze
    if (type === 'pine' || type === 'grass') { m.vertexColors = true; m.roughness = 0.9; }
    if (type === 'grass' || type === 'plane') m.side = THREE.DoubleSide;
    return m;
  }

  function applyMaterialProps(rec) {
    var mat = rec.mesh.material;
    mat.opacity = rec.opacity == null ? 1 : rec.opacity;
    mat.transparent = mat.opacity < 0.999;
    if (mat.emissive) {
      mat.emissive.copy(mat.color);
      mat.emissiveIntensity = rec.glow || 0;
    }
    rec.mesh.castShadow = rec.type !== 'skydome' && mat.opacity >= 0.5;
  }

  function createObjectData(type, id, name) {
    var seed = strHash(name || String(id));
    var mesh = new THREE.Mesh(getGeom(type, seed), makeMaterial(type, name));
    mesh.name = name || '';
    mesh.receiveShadow = type !== 'skydome';
    mesh.userData.objId = id;
    if (type === 'plane') mesh.rotation.x = -Math.PI / 2;
    var rec = { id: id, name: name, type: type, mesh: mesh, glow: 0, opacity: 1 };
    applyMaterialProps(rec);
    return rec;
  }

  var spawnSeq = 0;
  function findSpawnY(rec) {
    var mesh = rec.mesh;
    // golden-angle spiral keeps spawns near the origin without forming a single tower
    var ang = (spawnSeq++) * 2.39996;
    mesh.position.set(Math.cos(ang) * 1.15, 0, Math.sin(ang) * 1.15);
    mesh.updateMatrixWorld(true);
    _box3.setFromObject(mesh);
    var y = Math.max(-_box3.min.y, 0.03);
    _box3.setFromObject(mesh);
    for (var i = 0; i < objects.length; i++) {
      var ob = new THREE.Box3().setFromObject(objects[i].mesh);
      if (ob.max.y < 0.06) continue; // ignore flat items on the floor
      var overlapX = (_box3.min.x - 0.02) < ob.max.x && (_box3.max.x + 0.02) > ob.min.x;
      var overlapZ = (_box3.min.z - 0.02) < ob.max.z && (_box3.max.z + 0.02) > ob.min.z;
      if (overlapX && overlapZ) y = Math.max(y, ob.max.y - _box3.min.y);
    }
    return y;
  }

  function addObject(type, opts) {
    opts = opts || {};
    counters[type] = (counters[type] || 0) + 1;
    var id = nextId++;
    var rec = createObjectData(type, id, TYPE_LABEL[type] + ' ' + counters[type]);
    rec.mesh.position.y = findSpawnY(rec);
    scene.add(rec.mesh);
    objects.push(rec);
    if (!opts.silent) {
      selectId(id);
      renderOutliner();
      updateEmptyState();
      toast('Added ' + rec.name, 'success');
    }
    scheduleSave();
    return rec;
  }

  function deleteObject(id, opts) {
    opts = opts || {};
    var idx = -1;
    for (var i = 0; i < objects.length; i++) if (objects[i].id === id) { idx = i; break; }
    if (idx < 0) return false;
    var rec = objects[idx];
    scene.remove(rec.mesh);
    if (rec.mesh.material) rec.mesh.material.dispose();
    objects.splice(idx, 1);
    if (selection && selection.id === id) select(null);
    if (!opts.silent) {
      renderOutliner();
      updateEmptyState();
      toast('Deleted ' + rec.name);
    }
    scheduleSave();
    return true;
  }

  function clearObjects() {
    for (var i = 0; i < objects.length; i++) {
      scene.remove(objects[i].mesh);
      if (objects[i].mesh.material) objects[i].mesh.material.dispose();
    }
    objects.length = 0;
    select(null);
  }

  /* ================= Selection & highlight ================= */

  var boxHelper = new THREE.BoxHelper(new THREE.Object3D(), 0xffa640);
  boxHelper.material.depthTest = false;
  boxHelper.material.transparent = true;
  boxHelper.material.opacity = 0.95;
  boxHelper.renderOrder = 900;
  boxHelper.visible = false;
  scene.add(boxHelper);

  function select(rec) {
    selection = rec;
    if (rec) {
      boxHelper.setFromObject(rec.mesh);
      boxHelper.visible = true;
    } else {
      boxHelper.visible = false;
    }
    syncGizmoVisibility();
    renderOutlinerSelection();
    syncInspector();
  }
  function selectId(id) {
    for (var i = 0; i < objects.length; i++) if (objects[i].id === id) { select(objects[i]); return; }
    select(null);
  }

  /* ================= Outliner ================= */

  var SVG_EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  var SVG_EYE_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.5 10.5 0 0 1 12 19c-6.5 0-10-7-10-7a19 19 0 0 1 5.06-5.94M9.9 4.24A9.7 9.7 0 0 1 12 5c6.5 0 10 7 10 7a19 19 0 0 1-2.16 3.19"/><path d="M1 1l22 22"/><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/></svg>';
  var SVG_TRASH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6h14z"/><path d="M10 11v6M14 11v6"/></svg>';

  function renderOutliner() {
    outlinerList.innerHTML = '';
    for (var i = 0; i < objects.length; i++) {
      var rec = objects[i];
      var row = document.createElement('div');
      row.className = 'row' + (rec.mesh.visible ? '' : ' hidden-obj') + (selection && selection.id === rec.id ? ' selected' : '');
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', selection && selection.id === rec.id ? 'true' : 'false');

      var dot = document.createElement('span');
      dot.className = 'type-dot';
      dot.style.background = TYPE_DOT_COLOR[rec.type] || '#888';
      row.appendChild(dot);

      var nameEl = document.createElement('span');
      nameEl.className = 'row-name';
      nameEl.textContent = rec.name;
      nameEl.title = rec.name;
      nameEl.setAttribute('role', 'button');
      nameEl.tabIndex = 0;
      nameEl.setAttribute('aria-label', 'Select ' + rec.name);
      row.appendChild(nameEl);

      var eye = document.createElement('button');
      eye.type = 'button';
      eye.className = 'icon-btn eye';
      eye.innerHTML = rec.mesh.visible ? SVG_EYE : SVG_EYE_OFF;
      eye.setAttribute('aria-label', (rec.mesh.visible ? 'Hide ' : 'Show ') + rec.name);
      eye.setAttribute('aria-pressed', String(rec.mesh.visible));
      row.appendChild(eye);

      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'icon-btn del';
      del.innerHTML = SVG_TRASH;
      del.setAttribute('aria-label', 'Delete ' + rec.name);
      row.appendChild(del);

      outlinerList.appendChild(row);
    }
    objCountEl.textContent = objects.length + (objects.length === 1 ? ' object' : ' objects');
    outlinerEmpty.style.display = objects.length ? 'none' : '';
  }

  function renderOutlinerSelection() {
    var rows = outlinerList.children;
    for (var i = 0; i < rows.length; i++) {
      var isSel = selection && objects[i] && selection.id === objects[i].id;
      rows[i].classList.toggle('selected', !!isSel);
      rows[i].setAttribute('aria-selected', isSel ? 'true' : 'false');
    }
  }

  outlinerList.addEventListener('click', function (e) {
    var row = e.target.closest('.row');
    if (!row) return;
    var idx = Array.prototype.indexOf.call(outlinerList.children, row);
    var rec = objects[idx];
    if (!rec) return;

    var eyeBtn = e.target.closest('.icon-btn.eye');
    if (eyeBtn) {
      var before = snapshot();
      rec.mesh.visible = !rec.mesh.visible;
      if (selection && selection.id === rec.id) syncGizmoVisibility();
      renderOutliner();
      commit(before, 'Visibility');
      scheduleSave();
      return;
    }
    if (e.target.closest('.icon-btn.del')) {
      var beforeDel = snapshot();
      deleteObject(rec.id);
      commit(beforeDel, 'Delete');
      return;
    }
    selectId(rec.id);
  });
  outlinerList.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var nameEl = e.target.closest('.row-name');
    if (!nameEl) return;
    e.preventDefault();
    var row = nameEl.closest('.row');
    var idx = Array.prototype.indexOf.call(outlinerList.children, row);
    if (objects[idx]) selectId(objects[idx].id);
  });

  function updateEmptyState() {
    emptyHint.hidden = objects.length > 0;
  }

  /* ================= Inspector ================= */

  var inpName = $('inp-name');
  var inpColor = $('inp-color');
  var inpMetal = $('inp-metalness');
  var inpRough = $('inp-roughness');
  var inpWire = $('inp-wireframe');
  var outMetal = $('out-metalness');
  var outRough = $('out-roughness');
  var inpOpacity = $('inp-opacity');
  var outOpacity = $('out-opacity');
  var inpGlow = $('inp-glow');
  var outGlow = $('out-glow');

  function makeVecInputs(containerId, prop) {
    var container = $(containerId);
    var axes = ['x', 'y', 'z'];
    var inputs = {};
    for (var i = 0; i < 3; i++) {
      var ax = axes[i];
      var field = document.createElement('div');
      field.className = 'vec-field axis-' + ax;
      var tag = document.createElement('span');
      tag.className = 'axis-tag';
      tag.textContent = ax.toUpperCase();
      tag.setAttribute('aria-hidden', 'true');
      var input = document.createElement('input');
      input.type = 'number';
      input.className = 'vec-input';
      input.step = '0.1';
      input.dataset.prop = prop;
      input.dataset.axis = ax;
      input.setAttribute('aria-label', prop.charAt(0).toUpperCase() + prop.slice(1) + ' ' + ax.toUpperCase());
      if (prop === 'scale') { input.min = String(MIN_SCALE); }
      field.appendChild(tag);
      field.appendChild(input);
      container.appendChild(field);
      inputs[ax] = input;

      input.addEventListener('input', function () {
        if (!selection) return;
        if (!editBefore) editBefore = snapshot();
        applyInspectorValue(this);
        scheduleSave();
      });
      input.addEventListener('change', function () {
        commitIfEditing(prop.charAt(0).toUpperCase() + prop.slice(1));
        syncInspectorValues();
      });
    }
    return inputs;
  }

  var vecInputs = {
    position: makeVecInputs('vec-position', 'position'),
    rotation: makeVecInputs('vec-rotation', 'rotation'),
    scale: makeVecInputs('vec-scale', 'scale')
  };

  var editBefore = null; // snapshot captured at start of an edit series
  function commitIfEditing(label) {
    if (editBefore) {
      commit(editBefore, label || 'Edit');
      editBefore = null;
    }
  }

  function clampScaleVal(v) {
    if (!isFinite(v)) return MIN_SCALE;
    return Math.max(MIN_SCALE, Math.min(MAX_SCALE, v));
  }

  function applyInspectorValue(input) {
    if (!selection) return;
    var prop = input.dataset.prop, ax = input.dataset.axis;
    var raw = parseFloat(input.value);
    if (prop === 'scale') {
      if (!isFinite(raw)) return;
      selection.mesh.scale[ax] = clampScaleVal(raw);
    } else if (prop === 'rotation') {
      if (!isFinite(raw)) return;
      selection.mesh.rotation[ax] = raw * Math.PI / 180;
    } else {
      if (!isFinite(raw)) return;
      selection.mesh.position[ax] = raw;
    }
    boxHelper.update();
  }

  function syncInspector() {
    if (!selection) {
      inspectorBody.hidden = true;
      inspectorEmpty.hidden = false;
      return;
    }
    inspectorBody.hidden = false;
    inspectorEmpty.hidden = true;
    var isStd = !!selection.mesh.material.isMeshStandardMaterial;
    inpName.value = selection.name;
    inpColor.value = '#' + selection.mesh.material.color.getHexString();
    inpMetal.value = isStd ? selection.mesh.material.metalness : 0;
    inpRough.value = isStd ? selection.mesh.material.roughness : 1;
    inpMetal.disabled = !isStd;
    inpRough.disabled = !isStd;
    outMetal.textContent = Number(isStd ? selection.mesh.material.metalness : 0).toFixed(2);
    outRough.textContent = Number(isStd ? selection.mesh.material.roughness : 1).toFixed(2);
    inpWire.checked = !!selection.mesh.material.wireframe;
    inpOpacity.value = selection.opacity == null ? 1 : selection.opacity;
    outOpacity.textContent = Number(selection.opacity == null ? 1 : selection.opacity).toFixed(2);
    inpGlow.value = selection.glow || 0;
    outGlow.textContent = Number(selection.glow || 0).toFixed(2);
    syncInspectorValues();
  }

  function syncInspectorValues() {
    if (!selection) return;
    var m = selection.mesh;
    var axes = ['x', 'y', 'z'];
    for (var i = 0; i < 3; i++) {
      var ax = axes[i];
      vecInputs.position[ax].value = round2(m.position[ax]);
      vecInputs.rotation[ax].value = round2(m.rotation[ax] * 180 / Math.PI);
      vecInputs.scale[ax].value = round2(m.scale[ax]);
    }
  }
  function round2(v) { return Math.round(v * 100) / 100; }

  inpName.addEventListener('change', function () {
    if (!selection) return;
    var v = inpName.value.trim();
    if (!v) { inpName.value = selection.name; return; }
    if (v !== selection.name) {
      var before = editBefore || snapshot();
      editBefore = null;
      selection.name = v;
      renderOutliner();
      commit(before, 'Rename');
      scheduleSave();
    }
  });
  inpName.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') inpName.blur();
  });

  inpColor.addEventListener('input', function () {
    if (!selection) return;
    if (!editBefore) editBefore = snapshot();
    selection.mesh.material.color.set(inpColor.value);
    applyMaterialProps(selection);
    scheduleSave();
  });
  inpColor.addEventListener('change', function () { commitIfEditing('Color'); });

  function bindSlider(input, output, prop) {
    input.addEventListener('input', function () {
      if (!selection) return;
      if (!editBefore) editBefore = snapshot();
      selection.mesh.material[prop] = parseFloat(input.value);
      output.textContent = Number(input.value).toFixed(2);
      scheduleSave();
    });
    input.addEventListener('change', function () { commitIfEditing(prop === 'metalness' ? 'Metalness' : 'Roughness'); });
  }
  bindSlider(inpMetal, outMetal, 'metalness');
  bindSlider(inpRough, outRough, 'roughness');

  function bindMatSlider(input, output, prop, label) {
    input.addEventListener('input', function () {
      if (!selection) return;
      if (!editBefore) editBefore = snapshot();
      selection[prop] = parseFloat(input.value);
      applyMaterialProps(selection);
      output.textContent = Number(input.value).toFixed(2);
      scheduleSave();
    });
    input.addEventListener('change', function () { commitIfEditing(label); });
  }
  bindMatSlider(inpOpacity, outOpacity, 'opacity', 'Opacity');
  bindMatSlider(inpGlow, outGlow, 'glow', 'Glow');

  inpWire.addEventListener('change', function () {
    if (!selection) return;
    var before = snapshot();
    selection.mesh.material.wireframe = inpWire.checked;
    commit(before, 'Wireframe');
    scheduleSave();
  });

  $('btn-insp-duplicate').addEventListener('click', duplicateSelected);
  $('btn-insp-delete').addEventListener('click', function () {
    if (selection) { var before = snapshot(); deleteObject(selection.id); commit(before, 'Delete'); }
  });

  /* ================= Transform gizmo ================= */

  var transformMode = 'translate'; // translate | rotate | scale
  var gizmo = new THREE.Group();
  gizmo.visible = false;
  scene.add(gizmo);

  var AXIS_DIRS = {
    x: new THREE.Vector3(1, 0, 0),
    y: new THREE.Vector3(0, 1, 0),
    z: new THREE.Vector3(0, 0, 1)
  };
  var AXIS_COLORS = { x: 0xe5493f, y: 0x43b95c, z: 0x3f7fe5 };

  function axisMat(hex) {
    return new THREE.MeshBasicMaterial({ color: hex, depthTest: false, transparent: true, opacity: 0.95 });
  }
  function pickMat() {
    return new THREE.MeshBasicMaterial({ visible: false, depthTest: false });
  }

  var gizmoPickables = { translate: [], rotate: [], scale: [] };
  var gizmoModeGroups = { translate: new THREE.Group(), rotate: new THREE.Group(), scale: new THREE.Group() };
  gizmo.add(gizmoModeGroups.translate, gizmoModeGroups.rotate, gizmoModeGroups.scale);

  (function buildGizmo() {
    var axes = [
      { ax: 'x', rot: function (m) { m.rotation.z = -Math.PI / 2; } },
      { ax: 'y', rot: function (m) { /* Y is cylinder default */ } },
      { ax: 'z', rot: function (m) { m.rotation.x = Math.PI / 2; } }
    ];

    // --- Translate: shaft + cone + invisible fat pick cylinder ---
    var shaftGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.72, 8);
    var coneGeo = new THREE.ConeGeometry(0.07, 0.2, 12);
    var pickCylGeo = new THREE.CylinderGeometry(0.1, 0.1, 1.15, 8);

    // --- Rotate: torus ring + fat pick torus ---
    var ringGeo = new THREE.TorusGeometry(1, 0.028, 8, 72);
    var pickRingGeo = new THREE.TorusGeometry(1, 0.085, 8, 72);

    // --- Scale: cube handle + pick sphere ---
    var cubeGeo = new THREE.BoxGeometry(0.13, 0.13, 0.13);
    var pickBallGeo = new THREE.SphereGeometry(0.12, 10, 8);

    axes.forEach(function (a) {
      var col = AXIS_COLORS[a.ax];

      // translate
      var shaft = new THREE.Mesh(shaftGeo, axisMat(col));
      shaft.position.y = 0.32 + 0.36;
      var cone = new THREE.Mesh(coneGeo, axisMat(col));
      cone.position.y = 1.02 + 0.1;
      var tPick = new THREE.Mesh(pickCylGeo, pickMat());
      tPick.position.y = 0.55;
      var tGroup = new THREE.Group();
      tGroup.add(shaft, cone, tPick);
      tGroup.traverse(function (m) { m.renderOrder = 1000; });
      a.rot(tGroup);
      tGroup.userData = { mode: 'translate', axis: a.ax };
      gizmoModeGroups.translate.add(tGroup);
      gizmoPickables.translate.push(tPick);
      tPick.userData = { mode: 'translate', axis: a.ax, root: tGroup };

      // rotate
      var ring = new THREE.Mesh(ringGeo, axisMat(col));
      var rPick = new THREE.Mesh(pickRingGeo, pickMat());
      var rGroup = new THREE.Group();
      rGroup.add(ring, rPick);
      rGroup.traverse(function (m) { m.renderOrder = 1000; });
      if (a.ax === 'x') { rGroup.rotation.y = Math.PI / 2; } // torus default axis Z -> X
      if (a.ax === 'y') { rGroup.rotation.x = Math.PI / 2; } // torus default axis Z -> Y
      // Z ring needs no rotation
      rGroup.userData = { mode: 'rotate', axis: a.ax };
      gizmoModeGroups.rotate.add(rGroup);
      rPick.userData = { mode: 'rotate', axis: a.ax, root: rGroup };
      gizmoPickables.rotate.push(rPick);

      // scale
      var cube = new THREE.Mesh(cubeGeo, axisMat(col));
      cube.position.y = 1;
      var sPick = new THREE.Mesh(pickBallGeo, pickMat());
      sPick.position.y = 1;
      var sGroup = new THREE.Group();
      sGroup.add(cube, sPick);
      sGroup.traverse(function (m) { m.renderOrder = 1000; });
      a.rot(sGroup);
      sGroup.userData = { mode: 'scale', axis: a.ax };
      gizmoModeGroups.scale.add(sGroup);
      sPick.userData = { mode: 'scale', axis: a.ax, root: sGroup };
      gizmoPickables.scale.push(sPick);
    });

    // uniform scale handle at center
    var uniCube = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.16), axisMat(0xf0f2f5));
    var uniPick = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), pickMat());
    var uniGroup = new THREE.Group();
    uniGroup.add(uniCube, uniPick);
    uniGroup.traverse(function (m) { m.renderOrder = 1000; });
    uniPick.userData = { mode: 'scale', axis: 'uniform' };
    gizmoModeGroups.scale.add(uniGroup);
    gizmoPickables.scale.push(uniPick);
  })();

  function syncGizmoVisibility() {
    var show = !!(selection && selection.mesh.visible);
    gizmo.visible = show;
    if (show) {
      gizmoModeGroups.translate.visible = transformMode === 'translate';
      gizmoModeGroups.rotate.visible = transformMode === 'rotate';
      gizmoModeGroups.scale.visible = transformMode === 'scale';
    }
  }

  function updateGizmo() {
    if (!gizmo.visible || !selection) return;
    var mesh = selection.mesh;
    gizmo.position.copy(mesh.position);
    gizmo.quaternion.copy(mesh.quaternion);
    var d = camera.position.distanceTo(mesh.position);
    gizmo.scale.setScalar(Math.max(0.0001, d * 0.16));
  }

  function setMode(mode) {
    transformMode = mode;
    var btns = document.querySelectorAll('.mode-btn');
    for (var i = 0; i < btns.length; i++) {
      var on = btns[i].dataset.mode === mode;
      btns[i].classList.toggle('active', on);
      btns[i].setAttribute('aria-pressed', String(on));
    }
    syncGizmoVisibility();
  }
  setMode('translate');

  /* ================= Pointer interaction ================= */

  var raycaster = new THREE.Raycaster();
  var ndc = new THREE.Vector2();
  var pointers = new Map();
  var dragMode = null; // 'orbit' | 'pan' | 'gizmo' | 'pinch' | null
  var downPos = { x: 0, y: 0 };
  var lastPos = { x: 0, y: 0 };
  var moved = 0;

  function eventNdc(e) {
    var rect = canvas.getBoundingClientRect();
    ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    return ndc;
  }
  function rayFromEvent(e) {
    raycaster.setFromCamera(eventNdc(e), camera);
    return raycaster.ray;
  }

  var gizDrag = null;

  function rayLineParam(ray, lineOrigin, lineDir) {
    // returns param t along the line, or null when ray and line are near-parallel
    _vec3a.subVectors(ray.origin, lineOrigin);
    var b = ray.direction.dot(lineDir);
    var d = ray.direction.dot(_vec3a);
    var e = lineDir.dot(_vec3a);
    var denom = 1 - b * b;
    if (Math.abs(denom) < 1e-8) return null;
    return (e - b * d) / denom;
  }

  function worldAxisOf(mesh, ax) {
    return _vec3b.copy(AXIS_DIRS[ax]).applyQuaternion(mesh.quaternion).normalize();
  }

  function startGizmoDrag(handle, e) {
    if (!selection) return false;
    var mesh = selection.mesh;
    var mode = handle.userData.mode;
    var axis = handle.userData.axis;
    var ray = rayFromEvent(e);

    var drag = {
      mode: mode,
      axis: axis,
      before: snapshot(),
      startPos: mesh.position.clone(),
      startScale: mesh.scale.clone(),
      startQuat: mesh.quaternion.clone(),
      changed: false
    };

    if (mode === 'translate' || (mode === 'scale' && axis !== 'uniform')) {
      var axDir = worldAxisOf(mesh, axis).clone();
      var t0 = rayLineParam(ray, mesh.position, axDir);
      if (t0 === null) return false;
      drag.axDir = axDir;
      drag.t0 = t0;
    } else if (mode === 'rotate') {
      var axDirR = worldAxisOf(mesh, axis).clone();
      var plane = new THREE.Plane().setFromNormalAndCoplanarPoint(axDirR, mesh.position);
      var p0 = new THREE.Vector3();
      if (!ray.intersectPlane(plane, p0)) return false;
      drag.axDir = axDirR;
      drag.center = mesh.position.clone();
      drag.u = new THREE.Vector3().crossVectors(
        axDirR, Math.abs(axDirR.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)
      ).normalize();
      drag.v = new THREE.Vector3().crossVectors(axDirR, drag.u).normalize();
      var d0 = new THREE.Vector3().subVectors(p0, drag.center);
      drag.a0 = Math.atan2(d0.dot(drag.v), d0.dot(drag.u));
    } else if (mode === 'scale' && axis === 'uniform') {
      var cScreen = mesh.position.clone().project(camera);
      drag.cx = (cScreen.x + 1) / 2 * canvas.clientWidth;
      drag.cy = (1 - (cScreen.y + 1) / 2) * canvas.clientHeight;
      var rect = canvas.getBoundingClientRect();
      var mx = e.clientX - rect.left, my = e.clientY - rect.top;
      drag.d0 = Math.max(8, Math.hypot(mx - drag.cx, my - drag.cy));
    }

    gizDrag = drag;
    dragMode = 'gizmo';
    return true;
  }

  function moveGizmoDrag(e) {
    if (!gizDrag || !selection) return;
    var mesh = selection.mesh;
    var ray = rayFromEvent(e);

    if (gizDrag.mode === 'translate') {
      var t = rayLineParam(ray, gizDrag.startPos, gizDrag.axDir);
      if (t === null) return;
      mesh.position.copy(gizDrag.startPos).addScaledVector(gizDrag.axDir, t - gizDrag.t0);
      gizDrag.changed = true;
    } else if (gizDrag.mode === 'rotate') {
      var plane = new THREE.Plane().setFromNormalAndCoplanarPoint(gizDrag.axDir, gizDrag.center);
      var p = new THREE.Vector3();
      if (!ray.intersectPlane(plane, p)) return;
      var d = new THREE.Vector3().subVectors(p, gizDrag.center);
      var a = Math.atan2(d.dot(gizDrag.v), d.dot(gizDrag.u));
      var delta = a - gizDrag.a0;
      while (delta > Math.PI) delta -= 2 * Math.PI;
      while (delta < -Math.PI) delta += 2 * Math.PI;
      _quat.setFromAxisAngle(gizDrag.axDir, delta);
      mesh.quaternion.copy(_quat).multiply(gizDrag.startQuat);
      gizDrag.changed = true;
    } else if (gizDrag.mode === 'scale' && gizDrag.axis !== 'uniform') {
      var t = rayLineParam(ray, gizDrag.startPos, gizDrag.axDir);
      if (t === null || gizDrag.t0 === null) return;
      var ratio = Math.abs(gizDrag.t0) > 1e-4 ? t / gizDrag.t0 : 1 + (t - gizDrag.t0);
      mesh.scale[gizDrag.axis] = clampScaleVal(gizDrag.startScale[gizDrag.axis] * ratio);
      gizDrag.changed = true;
    } else if (gizDrag.mode === 'scale' && gizDrag.axis === 'uniform') {
      var rect = canvas.getBoundingClientRect();
      var mx = e.clientX - rect.left, my = e.clientY - rect.top;
      var dist = Math.hypot(mx - gizDrag.cx, my - gizDrag.cy);
      var r = clampScaleVal(dist / gizDrag.d0);
      mesh.scale.copy(gizDrag.startScale).multiplyScalar(r);
      gizDrag.changed = true;
    }

    boxHelper.setFromObject(mesh);
    syncInspectorValues();
  }

  function endGizmoDrag() {
    if (!gizDrag) return;
    if (gizDrag.changed) commit(gizDrag.before, 'Transform');
    gizDrag = null;
  }

  function pickObject(e) {
    rayFromEvent(e);
    var meshes = [];
    for (var i = 0; i < objects.length; i++) if (objects[i].mesh.visible) meshes.push(objects[i].mesh);
    var hits = raycaster.intersectObjects(meshes, false);
    if (hits.length) {
      selectId(hits[0].object.userData.objId);
    } else {
      select(null);
    }
  }

  canvas.addEventListener('pointerdown', function (e) {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size === 2) {
      // begin pinch zoom
      var pts = Array.from(pointers.values());
      gizDrag = null;
      dragMode = 'pinch';
      pinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinchStartR = camCtl.r;
      return;
    }

    downPos = { x: e.clientX, y: e.clientY };
    lastPos = { x: e.clientX, y: e.clientY };
    moved = 0;

    // Gizmo first
    if (selection && selection.mesh.visible) {
      rayFromEvent(e);
      var pickables = gizmoPickables[transformMode] || [];
      var hits = raycaster.intersectObjects(pickables, false);
      if (hits.length) {
        if (startGizmoDrag(hits[0].object, e)) return;
      }
    }

    if (e.button === 2 || e.button === 1 || e.shiftKey) dragMode = 'pan';
    else dragMode = 'orbit';
  });

  var pinchDist = 0, pinchStartR = 1;

  canvas.addEventListener('pointermove', function (e) {
    if (!pointers.has(e.pointerId)) return;
    var prev = pointers.get(e.pointerId);
    var dx = e.clientX - prev.x, dy = e.clientY - prev.y;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (dragMode === 'pinch' && pointers.size === 2) {
      var pts = Array.from(pointers.values());
      var d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (d > 1) { camCtl.r = clampNum(pinchStartR * pinchDist / d, 0.6, 300); applyCamera(); }
      return;
    }

    moved += Math.abs(e.clientX - downPos.x) + Math.abs(e.clientY - downPos.y);

    if (dragMode === 'gizmo') {
      moveGizmoDrag(e);
      return;
    }
    if (dragMode === 'orbit') {
      camCtl.theta -= dx * 0.0052;
      camCtl.phi -= dy * 0.0052;
      clampCam();
      applyCamera();
      return;
    }
    if (dragMode === 'pan') {
      var panScale = camCtl.r * 0.0016;
      _vec3a.setFromMatrixColumn(camera.matrix, 0); // right
      _vec3b.setFromMatrixColumn(camera.matrix, 1); // up
      camCtl.target.addScaledVector(_vec3a, -dx * panScale);
      camCtl.target.addScaledVector(_vec3b, dy * panScale);
      applyCamera();
      return;
    }
  });

  function clampNum(v, a, b) { return Math.max(a, Math.min(b, v)); }

  canvas.addEventListener('pointerup', function (e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);

    if (dragMode === 'gizmo') {
      endGizmoDrag();
      if (pointers.size === 0) dragMode = null;
      return;
    }
    if (dragMode === 'pinch') {
      if (pointers.size < 2) dragMode = pointers.size === 1 ? 'orbit' : null;
      if (dragMode === 'orbit' && pointers.size === 1) {
        var remaining = Array.from(pointers.values())[0];
        downPos = lastPos = { x: remaining.x, y: remaining.y };
        moved = 100; // avoid accidental click-select after pinch
      }
      return;
    }
    if (dragMode === 'orbit' && moved < 6) {
      pickObject(e);
    }
    if (pointers.size === 0) dragMode = null;
  });

  canvas.addEventListener('pointercancel', function (e) {
    pointers.delete(e.pointerId);
    if (dragMode === 'gizmo') endGizmoDrag();
    if (pointers.size === 0) dragMode = null;
  });

  canvas.addEventListener('wheel', function (e) {
    e.preventDefault();
    camCtl.r *= Math.exp(e.deltaY * 0.0011);
    clampCam();
    applyCamera();
  }, { passive: false });

  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  /* ================= History (undo / redo) ================= */

  var history = { undo: [], redo: [], max: 60 };

  function snapshot() {
    var list = [];
    for (var i = 0; i < objects.length; i++) {
      var rec = objects[i];
      var m = rec.mesh;
      list.push({
        id: rec.id,
        name: rec.name,
        type: rec.type,
        position: [m.position.x, m.position.y, m.position.z],
        rotation: [m.rotation.x, m.rotation.y, m.rotation.z],
        scale: [m.scale.x, m.scale.y, m.scale.z],
        color: '#' + m.material.color.getHexString(),
        metalness: m.material.metalness,
        roughness: m.material.roughness,
        wireframe: !!m.material.wireframe,
        glow: rec.glow || 0,
        opacity: rec.opacity == null ? 1 : rec.opacity,
        visible: m.visible
      });
    }
    return { objects: list, counters: Object.assign({}, counters), nextId: nextId };
  }

  function restoreSnapshot(snap, selectIdWanted) {
    clearObjectsSilent();
    counters = Object.assign({}, snap.counters);
    nextId = snap.nextId;
    for (var i = 0; i < snap.objects.length; i++) {
      var d = snap.objects[i];
      var rec = createObjectData(d.type, d.id, d.name);
      rec.mesh.position.fromArray(d.position);
      rec.mesh.rotation.set(d.rotation[0], d.rotation[1], d.rotation[2]);
      rec.mesh.scale.fromArray(d.scale);
      rec.mesh.material.color.set(d.color);
      rec.mesh.material.metalness = d.metalness;
      rec.mesh.material.roughness = d.roughness;
      rec.mesh.material.wireframe = !!d.wireframe;
      rec.mesh.visible = d.visible !== false;
      rec.glow = d.glow || 0;
      rec.opacity = d.opacity == null ? 1 : d.opacity;
      applyMaterialProps(rec);
      scene.add(rec.mesh);
      objects.push(rec);
    }
    selectId(selectIdWanted != null ? selectIdWanted : null);
    renderOutliner();
    updateEmptyState();
    scheduleSave();
  }
  function clearObjectsSilent() {
    for (var i = 0; i < objects.length; i++) {
      scene.remove(objects[i].mesh);
      if (objects[i].mesh.material) objects[i].mesh.material.dispose();
    }
    objects.length = 0;
    selection = null;
  }

  function commit(beforeState, label) {
    history.undo.push({ state: beforeState, label: label || 'Edit' });
    if (history.undo.length > history.max) history.undo.shift();
    history.redo.length = 0;
    updateHistoryUI();
    scheduleSave();
  }

  function undo() {
    if (!history.undo.length) return;
    var entry = history.undo.pop();
    var current = snapshot();
    var selId = selection ? selection.id : null;
    history.redo.push({ state: current, label: entry.label, selectId: selId });
    if (history.redo.length > history.max) history.redo.shift();
    restoreSnapshot(entry.state, entry.selectId != null ? entry.selectId : selId);
    updateHistoryUI();
    toast('Undo: ' + entry.label);
  }

  function redo() {
    if (!history.redo.length) return;
    var entry = history.redo.pop();
    var current = snapshot();
    var selId = selection ? selection.id : null;
    history.undo.push({ state: current, label: entry.label, selectId: selId });
    if (history.undo.length > history.max) history.undo.shift();
    restoreSnapshot(entry.state, entry.selectId != null ? entry.selectId : selId);
    updateHistoryUI();
    toast('Redo: ' + entry.label);
  }

  function updateHistoryUI() {
    $('btn-undo').disabled = history.undo.length === 0;
    $('btn-redo').disabled = history.redo.length === 0;
  }

  /* ================= Toolbar / edit actions ================= */

  document.querySelectorAll('[data-add]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var before = snapshot();
      addObject(btn.dataset.add);
      commit(before, 'Add ' + TYPE_LABEL[btn.dataset.add]);
    });
  });
  document.querySelectorAll('.mode-btn').forEach(function (btn) {
    btn.addEventListener('click', function () { setMode(btn.dataset.mode); });
  });

  $('btn-undo').addEventListener('click', undo);
  $('btn-redo').addEventListener('click', redo);

  function duplicateSelected() {
    if (!selection) { toast('Nothing selected to duplicate', 'error'); return; }
    var before = snapshot();
    var src = selection;
    counters[src.type] = (counters[src.type] || 0) + 1;
    var id = nextId++;
    var rec = createObjectData(src.type, id, TYPE_LABEL[src.type] + ' ' + counters[src.type]);
    rec.mesh.position.copy(src.mesh.position);
    rec.mesh.rotation.copy(src.mesh.rotation);
    rec.mesh.scale.copy(src.mesh.scale);
    rec.mesh.material.copy(src.mesh.material);
    rec.glow = src.glow;
    rec.opacity = src.opacity;
    applyMaterialProps(rec);
    src.mesh.updateMatrixWorld(true);
    _box3.setFromObject(src.mesh);
    rec.mesh.position.x += Math.max(0.5, (_box3.max.x - _box3.min.x) * 0.75);
    scene.add(rec.mesh);
    objects.push(rec);
    selectId(id);
    renderOutliner();
    updateEmptyState();
    commit(before, 'Duplicate');
    toast('Duplicated as ' + rec.name, 'success');
    scheduleSave();
  }
  $('btn-duplicate').addEventListener('click', duplicateSelected);

  function deleteSelected() {
    if (!selection) { toast('Nothing selected to delete', 'error'); return; }
    var before = snapshot();
    var name = selection.name;
    deleteObject(selection.id);
    commit(before, 'Delete');
    toast('Deleted ' + name);
  }
  $('btn-delete').addEventListener('click', deleteSelected);

  $('btn-new-scene').addEventListener('click', function () {
    if (!objects.length) { toast('Scene is already empty'); return; }
    confirmOverlay.hidden = false;
    $('confirm-ok').focus();
  });
  $('confirm-cancel').addEventListener('click', function () { confirmOverlay.hidden = true; });
  $('confirm-ok').addEventListener('click', function () {
    confirmOverlay.hidden = true;
    var before = snapshot();
    clearObjects();
    counters = { box: 0, sphere: 0, cylinder: 0, cone: 0, torus: 0, plane: 0 };
    renderOutliner();
    updateEmptyState();
    commit(before, 'New Scene');
    toast('New scene created', 'success');
    scheduleSave();
  });

  /* ================= Environment controls ================= */

  function applyShadowSetting(on) {
    renderer.shadowMap.enabled = on;
    dirLight.castShadow = on;
    scene.traverse(function (o) {
      if (o.material) o.material.needsUpdate = true;
    });
  }
  $('env-shadows').addEventListener('change', function (e) {
    lightSettings.shadows = e.target.checked;
    applyShadowSetting(lightSettings.shadows);
    toast(lightSettings.shadows ? 'Shadows enabled' : 'Shadows disabled');
    scheduleSave();
  });
  $('env-intensity').addEventListener('input', function (e) {
    lightSettings.intensity = parseFloat(e.target.value);
    dirLight.intensity = lightSettings.intensity;
    $('env-intensity-val').textContent = Number(e.target.value).toFixed(2);
    scheduleSave();
  });
  $('env-bg').addEventListener('input', function (e) {
    lightSettings.bg = e.target.value;
    scene.background.set(lightSettings.bg);
    scheduleSave();
  });
  $('env-lightcolor').addEventListener('input', function (e) {
    lightSettings.color = e.target.value;
    dirLight.color.set(lightSettings.color);
    scheduleSave();
  });
  $('env-ambient').addEventListener('input', function (e) {
    lightSettings.ambient = parseFloat(e.target.value);
    hemiLight.intensity = lightSettings.ambient;
    $('env-ambient-val').textContent = Number(e.target.value).toFixed(2);
    scheduleSave();
  });
  $('env-fog').addEventListener('change', function (e) {
    lightSettings.fog.on = e.target.checked;
    applyLightSettings();
    scheduleSave();
  });
  $('env-fogcolor').addEventListener('input', function (e) {
    lightSettings.fog.color = e.target.value;
    if (scene.fog) scene.fog.color.set(lightSettings.fog.color);
    scheduleSave();
  });
  $('env-fogfar').addEventListener('input', function (e) {
    lightSettings.fog.far = parseFloat(e.target.value);
    if (scene.fog) scene.fog.far = lightSettings.fog.far;
    $('env-fogfar-val').textContent = Number(e.target.value).toFixed(0);
    scheduleSave();
  });

  function applyLightSettings() {
    dirLight.intensity = lightSettings.intensity;
    dirLight.color.set(lightSettings.color || '#ffffff');
    if (Array.isArray(lightSettings.sunPos)) dirLight.position.fromArray(lightSettings.sunPos);
    hemiLight.intensity = lightSettings.ambient != null ? lightSettings.ambient : DEFAULT_LIGHT.ambient;
    hemiLight.color.set(lightSettings.sky || DEFAULT_LIGHT.sky);
    hemiLight.groundColor.set(lightSettings.ground || DEFAULT_LIGHT.ground);
    scene.background.set(lightSettings.bg);
    var f = lightSettings.fog || DEFAULT_LIGHT.fog;
    if (f.on) {
      if (scene.fog) { scene.fog.color.set(f.color); scene.fog.near = f.near; scene.fog.far = f.far; }
      else scene.fog = new THREE.Fog(f.color, f.near, f.far);
    } else {
      scene.fog = null;
    }
    $('env-intensity').value = lightSettings.intensity;
    $('env-intensity-val').textContent = Number(lightSettings.intensity).toFixed(2);
    $('env-shadows').checked = lightSettings.shadows;
    $('env-bg').value = lightSettings.bg;
    $('env-lightcolor').value = lightSettings.color || '#ffffff';
    $('env-ambient').value = lightSettings.ambient;
    $('env-ambient-val').textContent = Number(lightSettings.ambient).toFixed(2);
    $('env-fog').checked = !!f.on;
    $('env-fogcolor').value = f.color;
    $('env-fogfar').value = f.far;
    $('env-fogfar-val').textContent = Number(f.far).toFixed(0);
    applyShadowSetting(lightSettings.shadows);
  }

  var chromeVisible = true;
  function setChromeVisible(v) {
    chromeVisible = !!v;
    floor.visible = chromeVisible;
    grid.visible = chromeVisible;
    axesHelper.visible = chromeVisible;
    $('btn-grid').setAttribute('aria-pressed', String(chromeVisible));
  }

  $('btn-grid').addEventListener('click', function () {
    setChromeVisible(!chromeVisible);
  });

  /* ================= View controls ================= */

  document.querySelectorAll('[data-view]').forEach(function (btn) {
    btn.addEventListener('click', function () { setView(btn.dataset.view); });
  });
  $('btn-reset-cam').addEventListener('click', function () { setView('reset'); });

  function focusSelected() {
    if (!selection) { toast('Nothing selected to focus', 'error'); return; }
    selection.mesh.updateMatrixWorld(true);
    var bs = new THREE.Box3().setFromObject(selection.mesh);
    var center = bs.getCenter(new THREE.Vector3());
    var size = bs.getSize(new THREE.Vector3()).length();
    camCtl.target.copy(center);
    camCtl.r = clampNum(size * 1.4 + 1.5, 1.5, 300);
    applyCamera();
    toast('Focused ' + selection.name);
  }
  $('btn-focus').addEventListener('click', focusSelected);

  /* ================= Serialize / validate / files ================= */

  function serialize() {
    return {
      app: 'forge3d',
      version: 2,
      objects: snapshot().objects,
      counters: counters,
      nextId: nextId,
      chrome: chromeVisible ? 'full' : 'minimal',
      light: {
        intensity: lightSettings.intensity,
        shadows: lightSettings.shadows,
        bg: lightSettings.bg,
        color: lightSettings.color,
        ambient: lightSettings.ambient,
        sky: lightSettings.sky,
        ground: lightSettings.ground,
        sunPos: lightSettings.sunPos,
        fog: {
          on: lightSettings.fog.on,
          color: lightSettings.fog.color,
          near: lightSettings.fog.near,
          far: lightSettings.fog.far
        }
      },
      camera: {
        target: camCtl.target.toArray(),
        r: camCtl.r, theta: camCtl.theta, phi: camCtl.phi
      }
    };
  }

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function isVec3(v) { return Array.isArray(v) && v.length === 3 && v.every(isNum); }

  function validateScene(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Not a valid Forge 3D scene file');
    if (data.app !== 'forge3d') throw new Error('This file was not exported by Forge 3D');
    if (!Array.isArray(data.objects)) throw new Error('Scene is missing an objects array');
    for (var i = 0; i < data.objects.length; i++) {
      var o = data.objects[i];
      var where = 'object ' + (i + 1);
      if (!o || typeof o !== 'object') throw new Error('Invalid ' + where);
      if (typeof o.name !== 'string' || !o.name) throw new Error('Invalid name in ' + where);
      if (!TYPE_LABEL[o.type]) throw new Error('Unknown primitive type "' + o.type + '" in ' + where);
      if (!isVec3(o.position)) throw new Error('Invalid position in ' + where);
      if (!isVec3(o.rotation)) throw new Error('Invalid rotation in ' + where);
      if (!isVec3(o.scale)) throw new Error('Invalid scale in ' + where);
      if (typeof o.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(o.color)) throw new Error('Invalid color in ' + where);
      if (!isNum(o.metalness) || !isNum(o.roughness)) throw new Error('Invalid material values in ' + where);
      if (isVec3(o.scale) && (o.scale[0] <= 0 || o.scale[1] <= 0 || o.scale[2] <= 0)) throw new Error('Non-positive scale in ' + where);
      if (o.glow != null && !isNum(o.glow)) throw new Error('Invalid glow in ' + where);
      if (o.opacity != null && !isNum(o.opacity)) throw new Error('Invalid opacity in ' + where);
    }
    return true;
  }

  function restoreFromData(data, opts) {
    opts = opts || {};
    validateScene(data);
    var before = snapshot();
    var selIdBefore = selection ? selection.id : null;

    clearObjectsSilent();
    counters = Object.assign({ box: 0, sphere: 0, cylinder: 0, cone: 0, torus: 0, plane: 0 }, data.counters || {});
    nextId = isNum(data.nextId) ? data.nextId : 1;
    for (var i = 0; i < data.objects.length; i++) {
      var d = data.objects[i];
      var rec = createObjectData(d.type, isNum(d.id) ? d.id : nextId++, d.name);
      rec.mesh.position.fromArray(d.position);
      rec.mesh.rotation.set(d.rotation[0], d.rotation[1], d.rotation[2]);
      rec.mesh.scale.fromArray(d.scale);
      rec.mesh.material.color.set(d.color);
      rec.mesh.material.metalness = clampNum(d.metalness, 0, 1);
      rec.mesh.material.roughness = clampNum(d.roughness, 0, 1);
      rec.mesh.material.wireframe = !!d.wireframe;
      rec.mesh.visible = d.visible !== false;
      rec.glow = isNum(d.glow) ? clampNum(d.glow, 0, 2) : 0;
      rec.opacity = isNum(d.opacity) ? clampNum(d.opacity, 0.02, 1) : 1;
      applyMaterialProps(rec);
      scene.add(rec.mesh);
      objects.push(rec);
    }
    if (data.light) {
      lightSettings.intensity = isNum(data.light.intensity) ? clampNum(data.light.intensity, 0, 3) : DEFAULT_LIGHT.intensity;
      lightSettings.shadows = data.light.shadows !== false;
      lightSettings.color = typeof data.light.color === 'string' ? data.light.color : DEFAULT_LIGHT.color;
      lightSettings.ambient = isNum(data.light.ambient) ? clampNum(data.light.ambient, 0, 2) : DEFAULT_LIGHT.ambient;
      lightSettings.sky = typeof data.light.sky === 'string' ? data.light.sky : DEFAULT_LIGHT.sky;
      lightSettings.ground = typeof data.light.ground === 'string' ? data.light.ground : DEFAULT_LIGHT.ground;
      lightSettings.sunPos = isVec3(data.light.sunPos) ? data.light.sunPos.slice() : DEFAULT_LIGHT.sunPos.slice();
      var df = data.light.fog;
      lightSettings.fog = {
        on: !!(df && df.on),
        color: df && typeof df.color === 'string' ? df.color : DEFAULT_LIGHT.fog.color,
        near: df && isNum(df.near) ? df.near : DEFAULT_LIGHT.fog.near,
        far: df && isNum(df.far) ? df.far : DEFAULT_LIGHT.fog.far
      };
      if (typeof data.light.bg === 'string') lightSettings.bg = data.light.bg;
      else lightSettings.bg = DEFAULT_LIGHT.bg;
      applyLightSettings();
    } else {
      lightSettings = JSON.parse(JSON.stringify(DEFAULT_LIGHT));
      applyLightSettings();
    }
    if (data.chrome === 'minimal') setChromeVisible(false);
    else if (data.chrome === 'full') setChromeVisible(true);
    if (opts.applyCamera && data.camera && isVec3(data.camera.target) && isNum(data.camera.r)) {
      camCtl.target.fromArray(data.camera.target);
      camCtl.r = clampNum(data.camera.r, 0.6, 300);
      camCtl.theta = data.camera.theta || 0;
      camCtl.phi = clampNum(data.camera.phi || 1, 0.04, Math.PI - 0.04);
      sceneCamera = { r: camCtl.r, theta: camCtl.theta, phi: camCtl.phi, target: camCtl.target.clone() };
      applyCamera();
    }
    selectId(opts.selectId != null ? opts.selectId : selIdBefore);
    renderOutliner();
    updateEmptyState();
    if (!opts.noHistory) commit(before, 'Import');
    scheduleSave();
  }

  // --- localStorage auto-save ---
  var saveTimer = null;
  function scheduleSave() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 400);
  }
  function saveNow() {
    saveTimer = null;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(serialize()));
    } catch (e) { /* storage unavailable — ignore */ }
  }
  window.addEventListener('beforeunload', saveNow);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') saveNow();
  });

  function download(filename, text, mime) {
    var blob = new Blob([text], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  $('btn-export-json').addEventListener('click', function () {
    var data = JSON.stringify(serialize(), null, 2);
    download('forge3d-scene.json', data, 'application/json');
    toast('Scene exported as JSON (' + objects.length + ' objects)', 'success');
  });

  $('btn-import-json').addEventListener('click', function () {
    $('import-file').click();
  });
  $('import-file').addEventListener('change', function (e) {
    var file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var data = JSON.parse(reader.result);
        restoreFromData(data, { applyCamera: true });
        toast('Scene imported (' + data.objects.length + ' objects)', 'success');
      } catch (err) {
        toast('Import failed: ' + (err && err.message ? err.message : 'invalid file'), 'error');
      }
    };
    reader.onerror = function () {
      toast('Import failed: could not read file', 'error');
    };
    reader.readAsText(file);
  });

  // --- OBJ export ---
  function fmt(n) { return (+n.toFixed(5)).toString(); }

  function buildOBJ() {
    scene.updateMatrixWorld(true);
    var meshes = [];
    if (selection && selection.mesh.visible) meshes.push(selection.mesh);
    else for (var i = 0; i < objects.length; i++) if (objects[i].mesh.visible) meshes.push(objects[i].mesh);
    if (!meshes.length) return null;

    var lines = ['# Forge 3D Wavefront OBJ export', '# generated locally — no materials'];
    var vOffset = 1;
    var tmp = new THREE.Vector3();
    meshes.forEach(function (mesh) {
      lines.push('o ' + mesh.name.replace(/\s+/g, '_'));
      var pos = mesh.geometry.attributes.position;
      for (var i = 0; i < pos.count; i++) {
        tmp.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        lines.push('v ' + fmt(tmp.x) + ' ' + fmt(tmp.y) + ' ' + fmt(tmp.z));
      }
      var idx = mesh.geometry.index;
      if (idx) {
        for (var f = 0; f < idx.count; f += 3) {
          lines.push('f ' + (idx.getX(f) + vOffset) + ' ' + (idx.getX(f + 1) + vOffset) + ' ' + (idx.getX(f + 2) + vOffset));
        }
      } else {
        for (var f2 = 0; f2 < pos.count; f2 += 3) {
          lines.push('f ' + (f2 + 1 + vOffset) + ' ' + (f2 + 2 + vOffset) + ' ' + (f2 + 3 + vOffset));
        }
      }
      vOffset += pos.count;
    });
    return lines.join('\n');
  }

  $('btn-export-obj').addEventListener('click', function () {
    var obj = buildOBJ();
    if (!obj) { toast('Nothing to export — add an object first', 'error'); return; }
    var name = selection ? ('forge3d-' + selection.name.replace(/\s+/g, '-').toLowerCase()) : 'forge3d-scene';
    download(name + '.obj', obj, 'text/plain');
    toast(selection ? ('Exported ' + selection.name + ' as OBJ') : 'Exported scene as OBJ', 'success');
  });

  /* ================= Toasts ================= */

  function toast(msg, kind) {
    var el = document.createElement('div');
    el.className = 'toast' + (kind ? ' ' + kind : '');
    el.textContent = msg;
    toastsEl.appendChild(el);
    while (toastsEl.children.length > 4) toastsEl.removeChild(toastsEl.firstChild);
    setTimeout(function () {
      el.style.transition = 'opacity 0.25s';
      el.style.opacity = '0';
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 260);
    }, 2400);
  }

  /* ================= Dialogs ================= */

  function closeDialogs() {
    shortcutsOverlay.hidden = true;
    confirmOverlay.hidden = true;
  }
  $('btn-shortcuts').addEventListener('click', function () {
    shortcutsOverlay.hidden = false;
    $('shortcuts-close').focus();
  });
  $('shortcuts-close').addEventListener('click', closeDialogs);
  [shortcutsOverlay, confirmOverlay].forEach(function (ov) {
    ov.addEventListener('mousedown', function (e) {
      if (e.target === ov) ov.hidden = true;
    });
  });

  /* ================= Keyboard ================= */

  window.addEventListener('keydown', function (e) {
    var dialogOpen = !shortcutsOverlay.hidden || !confirmOverlay.hidden;
    if (e.key === 'Escape') {
      if (dialogOpen) { closeDialogs(); e.preventDefault(); return; }
      var t = e.target;
      if (t && t.tagName === 'INPUT') { t.blur(); return; }
      if (selection) select(null);
      return;
    }
    if (dialogOpen) return;
    var tgt = e.target;
    if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA' || tgt.tagName === 'SELECT' || tgt.isContentEditable)) return;

    var mod = e.ctrlKey || e.metaKey;
    if (mod && !e.altKey) {
      var k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
      if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); redo(); return; }
      if (k === 'd') { e.preventDefault(); duplicateSelected(); return; }
      return;
    }
    switch (e.key) {
      case 'Delete':
      case 'Backspace':
        if (selection) { e.preventDefault(); deleteSelected(); }
        break;
      case 'w': case 'W': setMode('translate'); break;
      case 'e': case 'E': setMode('rotate'); break;
      case 'r': case 'R': setMode('scale'); break;
      case 'f': case 'F': focusSelected(); break;
    }
  });

  /* ================= Panel toggles (mobile) ================= */

  $('btn-toggle-outliner').addEventListener('click', function () {
    $('inspector').classList.remove('open');
    $('outliner').classList.toggle('open');
  });
  $('btn-toggle-inspector').addEventListener('click', function () {
    $('outliner').classList.remove('open');
    $('inspector').classList.toggle('open');
  });

  /* ================= Resize ================= */

  function resize() {
    var w = viewportEl.clientWidth, h = viewportEl.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(resize).observe(viewportEl);
  }
  resize();

  /* ================= Init ================= */

  var restored = false;
  try {
    var saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      var data = JSON.parse(saved);
      validateScene(data);
      restoreFromData(data, { applyCamera: true, noHistory: true });
      restored = true;
      toast('Restored autosaved scene', 'success');
    }
  } catch (e) {
    try { localStorage.removeItem(STORAGE_KEY); } catch (e2) { /* ignore */ }
  }
  if (!restored && typeof window.FORGE_DEFAULT_SCENE === 'object' && window.FORGE_DEFAULT_SCENE) {
    try {
      restoreFromData(window.FORGE_DEFAULT_SCENE, { applyCamera: true, noHistory: true });
      restored = true;
      toast('Loaded starter scene: Lighthouse Island Diorama', 'success');
    } catch (e) {
      console.error('Default scene failed to load', e);
    }
  }
  if (!restored) {
    applyLightSettings();
    renderOutliner();
    updateEmptyState();
  }
  updateHistoryUI();
  resize();

  /* ================= Render loop ================= */

  function tick() {
    requestAnimationFrame(tick);
    updateGizmo();
    if (boxHelper.visible && selection) boxHelper.update();
    renderer.render(scene, camera);
  }
  tick();

  /* ================= Test / debug hook ================= */

  window.forge = {
    objects: function () { return objects; },
    selection: function () { return selection; },
    snapshot: snapshot,
    serialize: serialize,
    buildOBJ: buildOBJ,
    validateScene: validateScene,
    restoreFromData: restoreFromData,
    undo: undo,
    redo: redo,
    history: function () { return history; },
    selectId: selectId,
    setMode: setMode,
    camera: function () { return camera; },
    gizmo: function () { return gizmo; },
    gizmoPickables: function () { return gizmoPickables; },
    setChromeVisible: setChromeVisible,
    applyCamera: applyCamera,
    setView: setView,
    chromeVisible: function () { return chromeVisible; },
    download: download,
    lightSettings: function () { return lightSettings; },
    raycastGizmo: function (clientX, clientY) {
      var rect = canvas.getBoundingClientRect();
      raycaster.setFromCamera(new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1), camera);
      var hits = raycaster.intersectObjects(gizmoPickables[transformMode] || [], false);
      return hits.map(function (h) { return { mode: h.object.userData.mode, axis: h.object.userData.axis, dist: h.distance }; });
    },
    camCtl: camCtl,
    addObject: addObject,
    transformMode: function () { return transformMode; },
    handleScreenPos: function (axis) {
      if (!selection) return null;
      var pick = null;
      var list = gizmoPickables[transformMode];
      for (var i = 0; i < list.length; i++) if (list[i].userData.axis === axis) { pick = list[i]; break; }
      if (!pick) return null;
      var rect = canvas.getBoundingClientRect();
      var center = selection.mesh.position.clone();
      var world;
      if (transformMode === 'rotate') {
        // return a point ON the ring (the ring's own origin is its center / the hole)
        var axisDir = new THREE.Vector3(AXIS_DIRS[axis].x, AXIS_DIRS[axis].y, AXIS_DIRS[axis].z)
          .applyQuaternion(selection.mesh.quaternion).normalize();
        var camDir = new THREE.Vector3().subVectors(camera.position, center).normalize();
        var u = new THREE.Vector3().crossVectors(axisDir, camDir).normalize();
        world = center.clone().addScaledVector(u, gizmo.scale.x);
      } else {
        world = pick.getWorldPosition(new THREE.Vector3());
      }
      var pr = world.project(camera);
      return {
        x: rect.left + (pr.x + 1) / 2 * rect.width,
        y: rect.top + (1 - (pr.y + 1) / 2) * rect.height
      };
    }
  };
})();
