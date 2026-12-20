/* Forge 3D — main application */
(function () {
  'use strict';

  /* ================= WebGL availability check ================= */
  function webglAvailable() {
    try {
      var c = document.createElement('canvas');
      return !!(window.WebGLRenderingContext && (c.getContext('webgl') || c.getContext('experimental-webgl')));
    } catch (err) {
      return false;
    }
  }

  var canvas = document.getElementById('viewport');
  var emptyHint = document.getElementById('empty-hint');
  var webglFallback = document.getElementById('webgl-fallback');

  if (!webglAvailable()) {
    webglFallback.hidden = false;
    return; // nothing else is initialized; no console errors expected
  }

  /* ================= Helpers ================= */
  function $(id) { return document.getElementById(id); }

  var $count = $('object-count');
  var $outlinerList = $('outliner-list');
  var $outlinerEmpty = $('outliner-empty');
  var $insBody = $('inspector-body');
  var $insEmpty = $('inspector-empty');
  var $statusMsg = $('status-msg');
  var $toastStack = $('toast-stack');

  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

  function deg2rad(d) { return d * Math.PI / 180; }
  function rad2deg(r) { return r * 180 / Math.PI; }

  function srgb(hex) { return new THREE.Color(hex).convertSRGBToLinear(); }

  function status(msg) { $statusMsg.textContent = msg; }

  function toast(msg, type) {
    var el = document.createElement('div');
    el.className = 'toast' + (type ? ' ' + type : '');
    el.textContent = msg;
    $toastStack.appendChild(el);
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 2600);
  }

  function download(text, filename, mime) {
    var blob = new Blob([text], { type: mime || 'application/octet-stream' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  /* ================= Three.js setup ================= */
  var renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
  } catch (err) {
    webglFallback.hidden = false;
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  var scene = new THREE.Scene();
  var DEFAULT_BG = '#191d24';
  scene.background = srgb(DEFAULT_BG);

  var camera = new THREE.PerspectiveCamera(50, 1, 0.1, 500);

  var hemiLight = new THREE.HemisphereLight(0xbfd4ff, 0x40322a, 0.55);
  var ambLight = new THREE.AmbientLight(0xffffff, 0.28);
  var dirLight = new THREE.DirectionalLight(0xffffff, 1.15);
  dirLight.position.set(7, 12, 5);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(2048, 2048);
  dirLight.shadow.camera.left = -18;
  dirLight.shadow.camera.right = 18;
  dirLight.shadow.camera.top = 18;
  dirLight.shadow.camera.bottom = -18;
  dirLight.shadow.camera.near = 4;
  dirLight.shadow.camera.far = 90;
  dirLight.shadow.bias = -0.0004;
  scene.add(hemiLight, ambLight, dirLight);
  scene.add(dirLight.target);

  // Studio floor: a lit surface so shadows actually show (GridHelper cannot receive shadows)
  var floor = new THREE.Mesh(
    new THREE.PlaneGeometry(80, 80),
    new THREE.MeshStandardMaterial({ color: srgb('#20242d'), roughness: 0.95, metalness: 0 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.002;
  floor.receiveShadow = true;
  scene.add(floor);

  var gridGroup = new THREE.Group();
  var grid = new THREE.GridHelper(24, 24, 0x4a5568, 0x2b323e);
  var axes = new THREE.AxesHelper(2.4);
  axes.position.y = 0.001;
  gridGroup.add(grid, axes);
  scene.add(gridGroup);

  var worldGroup = new THREE.Group();
  scene.add(worldGroup);

  var orbit = new ForgeOrbit(camera, canvas);
  orbit.theta = Math.PI * 0.25;
  orbit.phi = Math.PI / 3;
  orbit.radius = 18;
  orbit.target.set(0, 0.6, 0);
  orbit.update();

  var gizmo = new ForgeGizmo(scene);

  var selectionHelper = new THREE.BoxHelper(undefined, 0xf9a03f);
  selectionHelper.material.depthTest = false;
  selectionHelper.material.transparent = true;
  selectionHelper.renderOrder = 900;
  selectionHelper.visible = false;
  scene.add(selectionHelper);

  /* ================= Primitive catalog ================= */

  /** Deterministic tri-planar noise in [-1, 1] (2 octaves), stable per seed. */
  function noise2(seed, x, y, z) {
    var s = (typeof seed === 'number' ? seed : 1) + 0.13;
    return Math.sin(x * 2.13 + s * 12.9898) * Math.sin(y * 1.71 + s * 78.233) * Math.sin(z * 2.37 + s * 37.719) * 0.65 +
           Math.sin(x * 4.71 + s * 93.989) * Math.sin(y * 3.93 + s * 53.771) * Math.sin(z * 5.13 + s * 17.397) * 0.35;
  }

  /** Merge transformed primitive parts into one BufferGeometry with vertex colors (linear space). */
  function mergeParts(parts) {
    var pos = [], nor = [], col = [];
    var v = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3();
    var white = new THREE.Color(1, 1, 1);
    parts.forEach(function (p) {
      var g = p.geo.index ? p.geo.toNonIndexed() : p.geo;
      var pa = g.attributes.position, na = g.attributes.normal;
      var m = p.m || new THREE.Matrix4();
      nm.getNormalMatrix(m);
      var c = p.c ? (p.c.isColor ? p.c : srgb(p.c)) : white;
      for (var i = 0; i < pa.count; i++) {
        v.fromBufferAttribute(pa, i).applyMatrix4(m);
        pos.push(v.x, v.y, v.z);
        if (na) {
          n.fromBufferAttribute(na, i).applyMatrix3(nm).normalize();
          nor.push(n.x, n.y, n.z);
        }
        col.push(c.r, c.g, c.b);
      }
      if (g !== p.geo) g.dispose();
      p.geo.dispose();
    });
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return geo;
  }

  function mat4(x, y, z, rx, ry, rz, sx, sy, sz) {
    var m = new THREE.Matrix4();
    var q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0));
    m.compose(new THREE.Vector3(x || 0, y || 0, z || 0), q,
      new THREE.Vector3(sx === undefined ? 1 : sx, sy === undefined ? 1 : sy, sz === undefined ? 1 : sz));
    return m;
  }

  /** Displaced icosahedron rock, unit radius. amp/detail tune the shape. */
  function rockGeometry(rec) {
    var seed = typeof rec.seed === 'number' ? rec.seed : 1;
    var amp = (typeof rec.amp === 'number') ? clamp(rec.amp, 0, 0.6) : 0.34;
    var detail = (typeof rec.detail === 'number') ? Math.round(clamp(rec.detail, 1, 4)) : 2;
    var g = new THREE.IcosahedronGeometry(1, detail);
    var p = g.attributes.position, v = new THREE.Vector3(), d = new THREE.Vector3();
    for (var i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      d.copy(v).normalize();
      v.addScaledVector(d, noise2(seed, d.x, d.y, d.z) * amp);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    return g;
  }

  /** Displaced blob (smaller amplitude, for foliage clumps / hulls). */
  function blobGeometry(seed, amp) {
    var g = new THREE.IcosahedronGeometry(1, 1);
    var p = g.attributes.position, v = new THREE.Vector3(), d = new THREE.Vector3();
    for (var i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      d.copy(v).normalize();
      v.addScaledVector(d, noise2(seed, d.x, d.y, d.z) * amp);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    return g;
  }

  function frac(seed, k) {
    var s = Math.sin((seed || 1) * 127.1 + k * 311.7) * 43758.5453;
    return s - Math.floor(s);
  }

  /** Wavy sea plane with baked depth gradient + dusk haze toward the horizon. */
  function seaGeometry() {
    var S = 120, N = 88;
    var g = new THREE.PlaneGeometry(S, S, N, N);
    g.rotateX(-Math.PI / 2);
    var p = g.attributes.position;
    var col = new Float32Array(p.count * 3);
    var deep = srgb('#1d566e'), shallow = srgb('#43a0a0'), haze = srgb('#3b4a6b'), tmp = new THREE.Color();
    for (var i = 0; i < p.count; i++) {
      var x = p.getX(i), z = p.getZ(i);
      var d = Math.sqrt(x * x + z * z);
      var shelter = Math.min(1, Math.max(0.22, (d - 8) / 9));
      var y = Math.sin(x * 0.55 + z * 0.23) * 0.085 * shelter +
              Math.sin(x * 0.23 - z * 0.47 + 1.7) * 0.1 * shelter +
              Math.sin((x + z) * 0.31 + 3.1) * 0.06 +
              Math.sin(x * 0.11 + z * 0.13 + 0.5) * 0.17 * Math.min(1, Math.max(0, (d - 14) / 16));
      p.setY(i, y);
      var t = Math.min(1, Math.max(0, (d - 7) / 10)); // shallow near shore -> deep
      tmp.copy(shallow).lerp(deep, t);
      var hz = Math.min(1, Math.max(0, (d - 26) / 30));
      tmp.lerp(haze, hz * 0.85);
      col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    return g;
  }

  function grassTuftGeometry(rec) {
    var seed = typeof rec.seed === 'number' ? rec.seed : 1;
    var parts = [];
    for (var k = 0; k < 9; k++) {
      var h = 0.4 + frac(seed, k) * 0.5;
      var a = (k / 9) * Math.PI * 2 + frac(seed, k + 20) * 0.9;
      var rr = 0.08 + frac(seed, k + 40) * 0.17;
      var tilt = 0.28 + frac(seed, k + 60) * 0.38;
      var g = new THREE.ConeGeometry(0.045 + frac(seed, k + 80) * 0.03, h, 5);
      g.translate(0, h / 2, 0);
      var m = new THREE.Matrix4().makeRotationAxis(
        new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), tilt);
      m.setPosition(Math.cos(a) * rr, 0, Math.sin(a) * rr);
      parts.push({ geo: g, m: m, c: k % 2 ? '#4c7740' : '#5f8f4c' });
    }
    return mergeParts(parts);
  }

  function pineGeometry() {
    return mergeParts([
      { geo: new THREE.CylinderGeometry(0.09, 0.16, 0.6, 7), m: mat4(0, 0.3, 0), c: '#6e5238' },
      { geo: new THREE.ConeGeometry(0.62, 0.75, 8), m: mat4(0, 0.82, 0), c: '#4e7d44' },
      { geo: new THREE.ConeGeometry(0.48, 0.62, 8), m: mat4(0, 1.24, 0), c: '#5e9350' },
      { geo: new THREE.ConeGeometry(0.32, 0.55, 8), m: mat4(0, 1.62, 0), c: '#5e9350' }
    ]);
  }

  function treeGeometry(rec) {
    var seed = typeof rec.seed === 'number' ? rec.seed : 3;
    return mergeParts([
      { geo: new THREE.CylinderGeometry(0.11, 0.18, 0.75, 7), m: mat4(0, 0.37, 0), c: '#6e5238' },
      { geo: blobGeometry(seed, 0.22), m: mat4(0, 1.05, 0, 0, 0.7, 0, 0.78, 0.62, 0.78), c: '#4e7d44' },
      { geo: blobGeometry(seed + 7, 0.22), m: mat4(0.38, 1.32, 0.14, 0, 1.9, 0, 0.48, 0.42, 0.48), c: '#5e9350' },
      { geo: blobGeometry(seed + 13, 0.22), m: mat4(-0.3, 1.28, -0.18, 0, 4.1, 0, 0.4, 0.36, 0.4), c: '#4c7740' }
    ]);
  }

  function cloudGeometry(rec) {
    var seed = typeof rec.seed === 'number' ? rec.seed : 2;
    var parts = [];
    for (var k = 0; k < 6; k++) {
      var sx = 0.55 + frac(seed, k) * 0.55;
      parts.push({
        geo: new THREE.SphereGeometry(1, 9, 7),
        m: mat4((k - 2.5) * (0.5 + frac(seed, k + 30) * 0.3), frac(seed, k + 10) * 0.34, (frac(seed, k + 50) - 0.5) * 0.7,
          0, frac(seed, k + 70) * Math.PI, 0, sx, sx * 0.52, sx * 0.72),
        c: k % 3 === 2 ? '#d8cddd' : '#e9e0ea'
      });
    }
    return mergeParts(parts);
  }

  function birdGeometry() {
    return mergeParts([
      { geo: new THREE.SphereGeometry(1, 10, 8), m: mat4(0, 0, 0, 0, 0, 0, 0.28, 0.22, 0.44), c: '#f2f2f0' },
      { geo: new THREE.SphereGeometry(1, 8, 6), m: mat4(0, 0.13, 0.38, 0, 0, 0, 0.16, 0.15, 0.16), c: '#f2f2f0' },
      { geo: new THREE.ConeGeometry(0.05, 0.14, 6), m: mat4(0, 0.12, 0.55, Math.PI / 2, 0, 0), c: '#e8923a' },
      { geo: new THREE.BoxGeometry(0.14, 0.035, 0.26), m: mat4(0, 0.03, -0.5, 0.14, 0, 0), c: '#d8dade' },
      { geo: new THREE.BoxGeometry(0.6, 0.035, 0.24), m: mat4(-0.36, 0.06, 0.04, 0, 0, 0.26), c: '#cdd2d8' },
      { geo: new THREE.BoxGeometry(0.6, 0.035, 0.24), m: mat4(0.36, 0.06, 0.04, 0, 0, -0.26), c: '#cdd2d8' }
    ]);
  }

  function barrelGeometry() {
    return mergeParts([
      { geo: new THREE.CylinderGeometry(0.3, 0.3, 0.62, 12), m: mat4(0, 0.31, 0), c: '#8a6642' },
      { geo: new THREE.TorusGeometry(0.305, 0.022, 6, 22), m: mat4(0, 0.14, 0, Math.PI / 2), c: '#4a4e56' },
      { geo: new THREE.TorusGeometry(0.305, 0.022, 6, 22), m: mat4(0, 0.48, 0, Math.PI / 2), c: '#4a4e56' }
    ]);
  }

  function boatGeometry() {
    var hull = new THREE.BoxGeometry(2, 0.55, 0.95);
    var p = hull.attributes.position, v = new THREE.Vector3();
    for (var i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      if (v.y < -0.1) { v.x *= 0.62; v.z *= 0.55; }        // taper the keel
      if (Math.abs(v.x) > 0.9) { v.z *= 0.4; v.y += 0.2; } // pinch bow & stern, raise stem
      p.setXYZ(i, v.x, v.y, v.z);
    }
    hull.computeVertexNormals();
    return mergeParts([
      { geo: hull, m: mat4(0, 0.28, 0), c: '#8a5a3a' },
      { geo: new THREE.BoxGeometry(2, 0.06, 0.07), m: mat4(0, 0.56, 0.44), c: '#6e4f33' },
      { geo: new THREE.BoxGeometry(2, 0.06, 0.07), m: mat4(0, 0.56, -0.44), c: '#6e4f33' },
      { geo: new THREE.BoxGeometry(0.09, 0.07, 0.72), m: mat4(0.38, 0.3, 0), c: '#a17a4e' },
      { geo: new THREE.BoxGeometry(0.09, 0.07, 0.72), m: mat4(-0.42, 0.3, 0), c: '#a17a4e' },
      { geo: new THREE.CylinderGeometry(0.035, 0.045, 1.5, 6), m: mat4(0.12, 1.0, 0), c: '#6e4f33' }
    ]);
  }

  var TYPES = {
    box: {
      label: 'Box', y: 1, r: 1.35,
      geometry: function () { return new THREE.BoxGeometry(2, 2, 2); }
    },
    sphere: {
      label: 'Sphere', y: 1.1, r: 1.1,
      geometry: function (rec) {
        var s = Math.max(4, Math.min(64, (rec && rec.segments) || 32));
        return new THREE.SphereGeometry(1.1, s, Math.max(3, Math.round(s / 2)));
      }
    },
    cylinder: {
      label: 'Cylinder', y: 1.1, r: 1,
      geometry: function (rec) {
        var s = Math.max(3, Math.min(64, (rec && rec.segments) || 28));
        var rTop = rec && typeof rec.rTop === 'number' ? Math.max(0.01, Math.min(1, rec.rTop)) : 1;
        return new THREE.CylinderGeometry(rTop, 1, 2.2, s);
      }
    },
    cone: {
      label: 'Cone', y: 1.1, r: 1.1,
      geometry: function (rec) {
        var s = Math.max(3, Math.min(64, (rec && rec.segments) || 28));
        return new THREE.ConeGeometry(1.1, 2.2, s);
      }
    },
    torus: {
      label: 'Torus', y: 0.4, r: 1.4, rotX: -Math.PI / 2,
      geometry: function (rec) {
        var s = Math.max(3, Math.min(64, (rec && rec.segments) || 44));
        var tube = (rec && typeof rec.tube === 'number') ? clamp(rec.tube, 0.02, 0.6) : 0.4;
        return new THREE.TorusGeometry(1, tube, 14, s);
      }
    },
    plane: {
      label: 'Plane', y: 0.02, r: 1.6, castShadow: false,
      geometry: function () { return new THREE.PlaneGeometry(3, 3); },
      doubleSide: true
    },
    pyramid: {
      label: 'Pyramid', y: 0.5, r: 1.2, rotY: Math.PI / 4,
      geometry: function () { return new THREE.ConeGeometry(1, 1, 4, 1).rotateY(Math.PI / 4); }
    },
    rock: {
      label: 'Rock', y: 0.55, r: 1.4,
      geometry: function (rec) { return rockGeometry(rec); }
    },
    grass: {
      label: 'Grass Tuft', y: 0.2, r: 0.5,
      geometry: function (rec) { return grassTuftGeometry(rec); }
    },
    pine: {
      label: 'Pine', y: 0.9, r: 1.1,
      geometry: function () { return pineGeometry(); }
    },
    tree: {
      label: 'Tree', y: 0.9, r: 1.2,
      geometry: function (rec) { return treeGeometry(rec); }
    },
    cloud: {
      label: 'Cloud', y: 8, r: 2.4, castShadow: false,
      geometry: function (rec) { return cloudGeometry(rec); }
    },
    bird: {
      label: 'Bird', y: 3, r: 0.8, castShadow: false,
      geometry: function () { return birdGeometry(); }
    },
    barrel: {
      label: 'Barrel', y: 0.31, r: 0.7,
      geometry: function () { return barrelGeometry(); }
    },
    boat: {
      label: 'Boat', y: 0.3, r: 1.6,
      geometry: function () { return boatGeometry(); }
    },
    sea: {
      label: 'Sea', y: 0, r: 2, castShadow: false,
      geometry: function () { return seaGeometry(); },
      doubleSide: true
    },
    ring: {
      label: 'Foam Ring', y: 0.05, r: 2, castShadow: false,
      geometry: function () { return new THREE.TorusGeometry(1, 0.045, 8, 72).rotateX(Math.PI / 2); }
    },
    beam: {
      label: 'Light Beam', y: 1, r: 1.6, castShadow: false,
      geometry: function () { return new THREE.ConeGeometry(1, 2, 20, 1, true).rotateX(Math.PI / 2).translate(0, 0, -1); },
      doubleSide: true
    }
  };

  var PALETTE = ['#e5484d', '#f5a623', '#3e82f7', '#46a758', '#a06bfa', '#2ab8b8', '#e5484d'];
  var paletteIdx = 0;

  /* ================= State ================= */
  var state = {
    objects: [],        // [{ id, name, type, mesh }]
    selectedId: null,
    settings: {
      background: DEFAULT_BG,
      lightIntensity: 1.15,
      shadows: true,
      gridVisible: true,
      showFloor: true,
      sunColor: '#ffffff',
      skyColor: '#bfd4ff',
      groundColor: '#40322a',
      sunPosition: [7, 12, 5],
      fogDensity: 0
    }
  };

  var defaultCamera = null; // camera snapshot of the loaded scene, used by Reset Cam

  var byId = {};          // id -> record
  var nameCounters = {};  // label -> next candidate index
  var uidCounter = 0;

  function uid() { return 'o' + (++uidCounter) + '-' + Math.random().toString(36).slice(2, 7); }

  function uniqueName(label) {
    var n = (nameCounters[label] || 0) + 1;
    while (nameExists(label + ' ' + n)) n++;
    nameCounters[label] = n;
    return label + ' ' + n;
  }

  function nameExists(name) {
    return state.objects.some(function (o) { return o.name === name; });
  }

  /* ================= Building objects ================= */
  function buildMesh(rec) {
    var def = TYPES[rec.type];
    var geo = def.geometry(rec);
    var opacity = (typeof rec.opacity === 'number') ? clamp(rec.opacity, 0.02, 1) : 1;
    var mat = new THREE.MeshStandardMaterial({
      color: srgb(rec.color),
      metalness: rec.metalness,
      roughness: rec.roughness,
      wireframe: !!rec.wireframe,
      side: (def.doubleSide || rec.doubleSide) ? THREE.DoubleSide : THREE.FrontSide,
      transparent: opacity < 1,
      opacity: opacity,
      flatShading: !!rec.flat,
      emissive: srgb(rec.emissive || '#000000'),
      emissiveIntensity: (typeof rec.glow === 'number') ? clamp(rec.glow, 0, 5) : 1
    });
    if (opacity < 1 && rec.depthWrite === false) mat.depthWrite = false;
    if (rec.blend === 'add') { mat.blending = THREE.AdditiveBlending; mat.transparent = true; }
    if (geo.attributes.color) mat.vertexColors = true;
    var mesh = new THREE.Mesh(geo, mat);
    mesh.name = rec.name;
    mesh.position.fromArray(rec.position);
    mesh.rotation.set(deg2rad(rec.rotation[0]), deg2rad(rec.rotation[1]), deg2rad(rec.rotation[2]));
    mesh.scale.fromArray(rec.scale);
    mesh.visible = rec.visible !== false;
    mesh.castShadow = def.castShadow !== false && rec.castShadow !== false;
    mesh.receiveShadow = true;
    mesh.renderOrder = rec.renderOrder || 0;
    mesh.userData.id = rec.id;
    mesh.userData.colorHex = rec.color;
    mesh.userData.emissiveHex = rec.emissive || '#000000';
    return mesh;
  }

  function registerRecord(rec, mesh) {
    var record = { id: rec.id, name: rec.name, type: rec.type, mesh: mesh, seed: rec.seed, segments: rec.segments, rTop: rec.rTop, amp: rec.amp, detail: rec.detail, tube: rec.tube };
    state.objects.push(record);
    byId[rec.id] = record;
    worldGroup.add(mesh);
    var n = parseInt(rec.name.match(/ (\d+)$/), 10);
    if (n && n > (nameCounters[TYPES[rec.type].label] || 0)) nameCounters[TYPES[rec.type].label] = n;
    return record;
  }

  /** Find a non-overlapping spot on the grid, spiralling out from the origin.
      Uses each object's actual world bounding sphere so scaled objects are respected. */
  function findSpot(def) {
    var occupied = state.objects.map(function (o) {
      var box = new THREE.Box3().setFromObject(o.mesh);
      var sphere = box.getBoundingSphere(new THREE.Sphere());
      return { x: sphere.center.x, z: sphere.center.z, r: sphere.radius };
    });
    for (var ring = 0; ring < 24; ring++) {
      var steps = ring === 0 ? 1 : ring * 8;
      for (var k = 0; k < steps; k++) {
        var angle = (k / steps) * Math.PI * 2 + ring * 0.4;
        var rad = ring * 2.8;
        var x = Math.sin(angle) * rad, z = Math.cos(angle) * rad;
        var clear = occupied.every(function (o) {
          var dx = x - o.x, dz = z - o.z;
          return Math.sqrt(dx * dx + dz * dz) > (def.r + o.r + 0.2);
        });
        if (clear) return [x, z];
      }
    }
    return [0, 0];
  }

  function addPrimitive(type) {
    var def = TYPES[type];
    if (!def) return null;
    var color = PALETTE[(paletteIdx++) % PALETTE.length];
    var rec = {
      id: uid(),
      name: uniqueName(def.label),
      type: type,
      position: [0, 0, 0],
      rotation: [def.rotX ? rad2deg(def.rotX) : 0, 0, 0],
      scale: [1, 1, 1],
      color: color,
      metalness: 0.1,
      roughness: 0.6,
      wireframe: false,
      visible: true
    };
    var spot = findSpot(def);
    rec.position[0] = spot[0];
    rec.position[1] = def.y;
    rec.position[2] = spot[1];

    var mesh = buildMesh(rec);
    registerRecord(rec, mesh);
    refreshOutliner();
    select(rec.id);
    updateEmptyStates();
    commit('Added ' + rec.name);
    toast(rec.name + ' added', 'success');
    return rec.id;
  }

  /* ================= Serialization / history ================= */
  function serializeScene() {
    return {
      app: 'forge3d',
      version: 1,
      selectedId: state.selectedId,
      settings: {
        background: state.settings.background,
        lightIntensity: state.settings.lightIntensity,
        shadows: state.settings.shadows,
        gridVisible: state.settings.gridVisible,
        showFloor: state.settings.showFloor,
        sunColor: state.settings.sunColor,
        skyColor: state.settings.skyColor,
        groundColor: state.settings.groundColor,
        sunPosition: state.settings.sunPosition,
        fogDensity: state.settings.fogDensity
      },
      camera: orbit.serialize(),
      objects: state.objects.map(function (o) {
        var m = o.mesh;
        var rec = {
          id: o.id,
          name: m.name,
          type: o.type,
          position: [round2(m.position.x), round2(m.position.y), round2(m.position.z)],
          rotation: [round1(rad2deg(m.rotation.x)), round1(rad2deg(m.rotation.y)), round1(rad2deg(m.rotation.z))],
          scale: [round2(m.scale.x), round2(m.scale.y), round2(m.scale.z)],
          color: m.userData.colorHex,
          metalness: round2(m.material.metalness),
          roughness: round2(m.material.roughness),
          wireframe: !!m.material.wireframe,
          visible: m.visible,
          opacity: round2(m.material.opacity),
          emissive: m.userData.emissiveHex,
          glow: round2(m.material.emissiveIntensity),
          flat: !!m.material.flatShading,
          doubleSide: m.material.side === THREE.DoubleSide
        };
        if (o.seed !== undefined) rec.seed = o.seed;
        if (o.segments !== undefined) rec.segments = o.segments;
        if (o.rTop !== undefined) rec.rTop = o.rTop;
        if (o.amp !== undefined) rec.amp = o.amp;
        if (o.detail !== undefined) rec.detail = o.detail;
        if (o.tube !== undefined) rec.tube = o.tube;
        if (!m.castShadow) rec.castShadow = false;
        if (!m.material.depthWrite) rec.depthWrite = false;
        if (m.material.blending === THREE.AdditiveBlending) rec.blend = 'add';
        if (m.renderOrder) rec.renderOrder = m.renderOrder;
        return rec;
      })
    };
  }

  function round1(n) { return Math.round(n * 10) / 10; }
  function round2(n) { return Math.round(n * 100) / 100; }

  function disposeRecord(record) {
    record.mesh.geometry.dispose();
    record.mesh.material.dispose();
  }

  function updateFog() {
    var d = state.settings.fogDensity;
    scene.fog = (d > 0) ? new THREE.FogExp2(srgb(state.settings.background), d) : null;
  }

  function applyLightIntensity(v) {
    dirLight.intensity = v;
    hemiLight.intensity = v * 0.48;
    ambLight.intensity = v * 0.24;
  }

  function hexOk(s) { return typeof s === 'string' && /^#[0-9a-fA-F]{6}$/.test(s); }

  function applySettings(s) {
    if (hexOk(s.background)) {
      state.settings.background = s.background;
      scene.background = srgb(s.background);
      $('set-bg').value = s.background;
      updateFog();
    }
    if (typeof s.lightIntensity === 'number' && isFinite(s.lightIntensity)) {
      state.settings.lightIntensity = clamp(s.lightIntensity, 0, 3);
      applyLightIntensity(state.settings.lightIntensity);
      $('set-light').value = state.settings.lightIntensity;
    }
    if (typeof s.shadows === 'boolean') {
      state.settings.shadows = s.shadows;
      $('set-shadows').checked = s.shadows;
      applyShadows(s.shadows);
    }
    if (typeof s.gridVisible === 'boolean') {
      state.settings.gridVisible = s.gridVisible;
      gridGroup.visible = s.gridVisible;
      updateGridButton();
    }
    if (hexOk(s.sunColor)) dirLight.color = srgb(state.settings.sunColor = s.sunColor);
    if (hexOk(s.skyColor)) hemiLight.color = srgb(state.settings.skyColor = s.skyColor);
    if (hexOk(s.groundColor)) hemiLight.groundColor = srgb(state.settings.groundColor = s.groundColor);
    if (Array.isArray(s.sunPosition) && s.sunPosition.every(isFinite)) {
      state.settings.sunPosition = s.sunPosition.slice();
      dirLight.position.fromArray(state.settings.sunPosition);
    }
    if (typeof s.showFloor === 'boolean') {
      state.settings.showFloor = s.showFloor;
      floor.visible = s.showFloor;
    }
    if (typeof s.fogDensity === 'number' && isFinite(s.fogDensity)) {
      state.settings.fogDensity = clamp(s.fogDensity, 0, 0.1);
      updateFog();
    }
  }

  function applyShadows(on) {
    renderer.shadowMap.enabled = on;
    dirLight.castShadow = on;
    scene.traverse(function (obj) {
      if (obj.isMesh && obj.material) obj.material.needsUpdate = true;
    });
  }

  /** Rebuild the whole scene from a snapshot (used by undo/redo/import/load). */
  function restoreScene(data) {
    gizmo.attach(null);
    state.selectedId = null;

    state.objects.forEach(disposeRecord);
    state.objects = [];
    byId = {};
    nameCounters = {};
    while (worldGroup.children.length) worldGroup.remove(worldGroup.children[0]);

    (data.objects || []).forEach(function (rec) {
      var def = TYPES[rec.type];
      if (!def) return;
      var mesh = buildMesh(rec);
      registerRecord(rec, mesh);
    });

    if (data.settings) applySettings(data.settings);
    if (data.camera) orbit.restore(data.camera);

    var selId = data.selectedId;
    if (selId && byId[selId]) select(selId, true); else select(null, true);

    refreshOutliner();
    updateEmptyStates();
  }

  var history = { stack: [], index: -1, limit: 40 };

  // Inspector edits commit on a short debounce so a burst of "input" events
  // (slider drags, typing) becomes one history entry, flushed early on
  // change/blur or before any other action records a state.
  var commitTimer = null, pendingLabel = null;

  function scheduleCommit(label) {
    pendingLabel = label;
    if (commitTimer) clearTimeout(commitTimer);
    // persist the live state right away so a reload never loses an uncommitted edit
    persist(serializeScene());
    commitTimer = setTimeout(flushCommit, 350);
  }

  function flushCommit() {
    if (commitTimer) { clearTimeout(commitTimer); commitTimer = null; }
    if (!pendingLabel) return;
    var l = pendingLabel;
    pendingLabel = null;
    pushHistory(l);
  }

  function pushHistory(label) {
    var snap = serializeScene();
    history.stack.length = history.index + 1;
    history.stack.push(snap);
    if (history.stack.length > history.limit) history.stack.shift();
    history.index = history.stack.length - 1;
    persist(snap);
    updateHistoryButtons();
    if (label) status(label);
  }

  function commit(label) {
    if (pendingLabel) { // give a pending inspector edit its own history entry
      if (commitTimer) { clearTimeout(commitTimer); commitTimer = null; }
      var pl = pendingLabel;
      pendingLabel = null;
      pushHistory(pl);
    }
    pushHistory(label);
  }

  function undo() {
    flushCommit();
    if (history.index <= 0) { status('Nothing to undo'); return; }
    history.index--;
    // undo restores object/material state but keeps the user's current camera
    var camNow = orbit.serialize();
    restoreScene(history.stack[history.index]);
    orbit.restore(camNow);
    persist(history.stack[history.index]);
    updateHistoryButtons();
    toast('Undo', 'success');
  }

  function redo() {
    flushCommit();
    if (history.index >= history.stack.length - 1) { status('Nothing to redo'); return; }
    history.index++;
    var camNow = orbit.serialize();
    restoreScene(history.stack[history.index]);
    orbit.restore(camNow);
    persist(history.stack[history.index]);
    updateHistoryButtons();
    toast('Redo', 'success');
  }

  function updateHistoryButtons() {
    $('btn-undo').disabled = history.index <= 0;
    $('btn-redo').disabled = history.index >= history.stack.length - 1;
  }

  /* ================= Persistence ================= */
  var LS_KEY = 'forge3d.scene.v2';

  function persist(snap) {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(snap));
    } catch (err) {
      /* storage unavailable (private mode / quota) — non-fatal */
    }
  }

  function loadPersisted() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (!raw) return null;
      var data = JSON.parse(raw);
      return validateSceneData(data); // throws on invalid shape
    } catch (err) {
      return null;
    }
  }

  /* ================= Validation (import + persisted data) ================= */
  function num3(arr, what) {
    if (!Array.isArray(arr) || arr.length !== 3 || !arr.every(function (n) { return typeof n === 'number' && isFinite(n); })) {
      throw new Error('"' + what + '" must be an array of 3 finite numbers');
    }
    return arr.slice();
  }

  function clampNum(v, lo, hi, dflt) {
    v = typeof v === 'number' && isFinite(v) ? v : dflt;
    return clamp(v, lo, hi);
  }

  function validateSceneData(data) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('not a scene object');
    if (!Array.isArray(data.objects)) throw new Error('missing "objects" array');
    var objects = data.objects.map(function (o, i) {
      if (!o || typeof o !== 'object') throw new Error('object #' + i + ' is invalid');
      var type = o.type;
      if (!TYPES[type]) throw new Error('unknown object type "' + type + '"');
      var scale = num3(o.scale, 'scale');
      if (scale.some(function (s) { return s <= 0; })) throw new Error('scale values must be positive');
      var out = {
        id: typeof o.id === 'string' && o.id ? o.id : null,
        name: typeof o.name === 'string' && o.name.trim() ? o.name.trim() : TYPES[type].label,
        type: type,
        position: num3(o.position, 'position'),
        rotation: num3(o.rotation, 'rotation'),
        scale: scale,
        color: typeof o.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(o.color) ? o.color : '#e5484d',
        metalness: clampNum(o.metalness, 0, 1, 0.1),
        roughness: clampNum(o.roughness, 0, 1, 0.6),
        wireframe: !!o.wireframe,
        visible: o.visible !== false,
        opacity: clampNum(o.opacity, 0.02, 1, 1),
        emissive: hexOk(o.emissive) ? o.emissive : '#000000',
        glow: clampNum(o.glow, 0, 5, 1),
        flat: !!o.flat,
        doubleSide: !!o.doubleSide,
        blend: o.blend === 'add' ? 'add' : undefined,
        castShadow: o.castShadow === false ? false : true,
        depthWrite: o.depthWrite === false ? false : true,
        renderOrder: (typeof o.renderOrder === 'number' && isFinite(o.renderOrder)) ? Math.round(o.renderOrder) : 0
      };
      if (typeof o.seed === 'number' && isFinite(o.seed)) out.seed = o.seed;
      if (typeof o.segments === 'number' && isFinite(o.segments)) out.segments = Math.round(clamp(o.segments, 3, 64));
      if (typeof o.rTop === 'number' && isFinite(o.rTop)) out.rTop = clamp(o.rTop, 0.01, 1);
      if (typeof o.amp === 'number' && isFinite(o.amp)) out.amp = clamp(o.amp, 0, 0.6);
      if (typeof o.detail === 'number' && isFinite(o.detail)) out.detail = Math.round(clamp(o.detail, 1, 4));
      if (typeof o.tube === 'number' && isFinite(o.tube)) out.tube = clamp(o.tube, 0.02, 0.6);
      return out;
    });
    // ensure ids are unique / present
    var seen = {};
    objects.forEach(function (o, i) {
      if (!o.id || seen[o.id]) o.id = uid();
      seen[o.id] = true;
    });
    var settings = {};
    if (data.settings && typeof data.settings === 'object') {
      var s = data.settings;
      settings.background = hexOk(s.background) ? s.background : DEFAULT_BG;
      settings.lightIntensity = clampNum(s.lightIntensity, 0, 3, 1.15);
      settings.shadows = s.shadows !== false;
      settings.gridVisible = s.gridVisible !== false;
      settings.showFloor = s.showFloor !== false;
      settings.sunColor = hexOk(s.sunColor) ? s.sunColor : '#ffffff';
      settings.skyColor = hexOk(s.skyColor) ? s.skyColor : '#bfd4ff';
      settings.groundColor = hexOk(s.groundColor) ? s.groundColor : '#40322a';
      settings.sunPosition = (Array.isArray(s.sunPosition) && s.sunPosition.every(isFinite)) ? s.sunPosition.slice() : [7, 12, 5];
      settings.fogDensity = clampNum(s.fogDensity, 0, 0.1, 0);
    }
    var camera = (data.camera && typeof data.camera === 'object') ? data.camera : null;
    var selectedId = (typeof data.selectedId === 'string' && seen[data.selectedId]) ? data.selectedId : null;
    return { app: 'forge3d', version: 1, objects: objects, settings: settings, camera: camera, selectedId: selectedId };
  }

  /* ================= Selection ================= */
  function selectedRecord() {
    return state.selectedId ? byId[state.selectedId] : null;
  }

  /** Selection highlight = base emissive + a tint of the object color. */
  function selectionTint(rec, on) {
    var m = rec.mesh.material;
    if (on) {
      m.emissive.copy(srgb(rec.mesh.userData.emissiveHex))
        .add(srgb(rec.mesh.userData.colorHex).multiplyScalar(0.35));
    } else {
      m.emissive.copy(srgb(rec.mesh.userData.emissiveHex));
    }
  }

  function select(id, silent) {
    var rec = id ? byId[id] : null;
    state.selectedId = rec ? rec.id : null;

    if (rec) {
      selectionHelper.setFromObject(rec.mesh);
      selectionHelper.visible = rec.mesh.visible;
      gizmo.attach(rec.mesh);
      selectionTint(rec, true);
    } else {
      selectionHelper.visible = false;
      gizmo.attach(null);
    }

    refreshOutlinerHighlight();
    fillInspector();
    updateEmptyStates();
    updateModeButtons();
    if (!silent) {
      if (rec) status('Selected ' + rec.name);
      else status('Deselected');
    }
  }

  /* ================= Outliner ================= */
  var ICON_EYE = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  var ICON_EYE_OFF = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M17.94 17.94A10.5 10.5 0 0 1 12 19c-7 0-11-7-11-7a19 19 0 0 1 5.06-5.94M9.9 4.24A9.5 9.5 0 0 1 12 5c7 0 11 7 11 7a18.6 18.6 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
  var ICON_TRASH = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';

  function refreshOutliner() {
    $outlinerList.textContent = '';
    state.objects.forEach(function (o) {
      var li = document.createElement('li');
      li.className = 'outliner-row' + (o.id === state.selectedId ? ' selected' : '');
      li.setAttribute('role', 'button');
      li.tabIndex = 0;
      li.dataset.id = o.id;
      li.title = o.name;

      var dot = document.createElement('span');
      dot.className = 'type-dot';
      dot.style.background = o.mesh.userData.colorHex;
      dot.setAttribute('aria-hidden', 'true');

      var name = document.createElement('span');
      name.className = 'obj-name';
      name.textContent = o.name;

      var eye = document.createElement('button');
      eye.type = 'button';
      eye.className = 'icon-btn' + (o.mesh.visible ? '' : ' dimmed');
      eye.innerHTML = o.mesh.visible ? ICON_EYE : ICON_EYE_OFF;
      eye.setAttribute('aria-label', (o.mesh.visible ? 'Hide ' : 'Show ') + o.name);
      eye.addEventListener('click', function (e) {
        e.stopPropagation();
        toggleVisibility(o.id);
      });

      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'icon-btn del';
      del.innerHTML = ICON_TRASH;
      del.setAttribute('aria-label', 'Delete ' + o.name);
      del.addEventListener('click', function (e) {
        e.stopPropagation();
        deleteObject(o.id);
      });

      li.append(dot, name, eye, del);
      li.addEventListener('click', function () { select(o.id); });
      li.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(o.id); }
      });
      $outlinerList.appendChild(li);
    });

    $count.textContent = state.objects.length + (state.objects.length === 1 ? ' object' : ' objects');
    $outlinerEmpty.hidden = state.objects.length > 0;
    updateEmptyStates();
  }

  function refreshOutlinerHighlight() {
    var rows = $outlinerList.children;
    for (var i = 0; i < rows.length; i++) {
      rows[i].classList.toggle('selected', rows[i].dataset.id === state.selectedId);
    }
  }

  function toggleVisibility(id) {
    var rec = byId[id];
    if (!rec) return;
    rec.mesh.visible = !rec.mesh.visible;
    if (rec.id === state.selectedId) {
      selectionHelper.visible = rec.mesh.visible;
    }
    refreshOutliner();
    fillInspector();
    commit((rec.mesh.visible ? 'Showed ' : 'Hid ') + rec.name);
  }

  /* ================= Delete / duplicate / new scene ================= */
  function deleteObject(id) {
    var rec = byId[id];
    if (!rec) return;
    var wasSelected = state.selectedId === id;
    disposeRecord(rec);
    worldGroup.remove(rec.mesh);
    state.objects = state.objects.filter(function (o) { return o.id !== id; });
    delete byId[id];
    if (wasSelected) select(null, true);
    refreshOutliner();
    updateEmptyStates();
    commit('Deleted ' + rec.name);
    toast(rec.name + ' deleted', 'success');
  }

  function deleteSelected() {
    if (!state.selectedId) { toast('Nothing selected to delete', 'error'); return; }
    deleteObject(state.selectedId);
  }

  function duplicateSelected() {
    var rec = selectedRecord();
    if (!rec) { toast('Nothing selected to duplicate', 'error'); return; }
    var m = rec.mesh;
    var dup = {
      id: uid(),
      name: uniqueName(TYPES[rec.type].label),
      type: rec.type,
      position: [m.position.x + 0.75, m.position.y, m.position.z + 0.75],
      rotation: [rad2deg(m.rotation.x), rad2deg(m.rotation.y), rad2deg(m.rotation.z)],
      scale: [m.scale.x, m.scale.y, m.scale.z],
      color: m.userData.colorHex,
      metalness: m.material.metalness,
      roughness: m.material.roughness,
      wireframe: !!m.material.wireframe,
      visible: m.visible,
      opacity: m.material.opacity,
      emissive: m.userData.emissiveHex,
      glow: m.material.emissiveIntensity,
      flat: !!m.material.flatShading,
      doubleSide: m.material.side === THREE.DoubleSide,
      blend: m.material.blending === THREE.AdditiveBlending ? 'add' : undefined,
      castShadow: m.castShadow,
      depthWrite: m.material.depthWrite,
      renderOrder: m.renderOrder,
      seed: rec.seed,
      segments: rec.segments,
      rTop: rec.rTop,
      amp: rec.amp,
      detail: rec.detail,
      tube: rec.tube
    };
    var mesh = buildMesh(dup);
    var newRec = registerRecord(dup, mesh);
    refreshOutliner();
    select(newRec.id);
    commit('Duplicated ' + rec.name);
    toast(newRec.name + ' created', 'success');
  }

  function newScene() {
    openModal({
      title: 'New Scene',
      body: '<p>Remove all ' + state.objects.length + ' object' + (state.objects.length === 1 ? '' : 's') + ' from the scene?</p><p>You can undo this with Ctrl+Z.</p>',
      actions: [
        { label: 'Cancel', className: 'tbtn', onClick: closeModal },
        {
          label: 'Clear Scene', className: 'tbtn danger', onClick: function () {
            closeModal();
            restoreScene({ objects: [], settings: state.settings });
            commit('New scene');
            toast('Scene cleared', 'success');
          }
        }
      ]
    });
  }

  /* ================= Inspector ================= */
  var INS_FIELDS = {};
  ['px', 'py', 'pz', 'rx', 'ry', 'rz', 'sx', 'sy', 'sz'].forEach(function (k) {
    INS_FIELDS[k] = $('ins-' + k);
  });
  var insName = $('ins-name'), insColor = $('ins-color');
  var insMetal = $('ins-metal'), insRough = $('ins-rough'), insWire = $('ins-wire');
  var insMetalVal = $('ins-metal-val'), insRoughVal = $('ins-rough-val');
  var insOpacity = $('ins-opacity'), insOpacityVal = $('ins-opacity-val');
  var insEmissive = $('ins-emissive');

  function fmt(v, d) { return Number(v.toFixed(d)).toString(); }

  function fillInspector() {
    var rec = selectedRecord();
    $insBody.hidden = !rec;
    $insEmpty.hidden = !!rec;
    if (!rec) return;
    var m = rec.mesh;
    var active = document.activeElement;
    function set(el, value) { if (el !== active) el.value = value; }
    set(INS_FIELDS.px, fmt(m.position.x, 2));
    set(INS_FIELDS.py, fmt(m.position.y, 2));
    set(INS_FIELDS.pz, fmt(m.position.z, 2));
    set(INS_FIELDS.rx, fmt(rad2deg(m.rotation.x), 1));
    set(INS_FIELDS.ry, fmt(rad2deg(m.rotation.y), 1));
    set(INS_FIELDS.rz, fmt(rad2deg(m.rotation.z), 1));
    set(INS_FIELDS.sx, fmt(m.scale.x, 2));
    set(INS_FIELDS.sy, fmt(m.scale.y, 2));
    set(INS_FIELDS.sz, fmt(m.scale.z, 2));
    if (insName !== active) insName.value = m.name;
    if (insColor !== active) insColor.value = m.userData.colorHex;
    if (insMetal !== active) { insMetal.value = m.material.metalness; insMetalVal.textContent = Number(m.material.metalness).toFixed(2); }
    if (insRough !== active) { insRough.value = m.material.roughness; insRoughVal.textContent = Number(m.material.roughness).toFixed(2); }
    if (insWire !== active) insWire.checked = !!m.material.wireframe;
    if (insOpacity !== active) { insOpacity.value = m.material.opacity; insOpacityVal.textContent = Number(m.material.opacity).toFixed(2); }
    if (insEmissive !== active) insEmissive.value = m.userData.emissiveHex;
  }

  function applyTransformField(key, raw) {
    var rec = selectedRecord();
    if (!rec) return;
    var m = rec.mesh;
    var axis = key[1]; // 'x' | 'y' | 'z'
    var v = parseFloat(raw);
    if (!isFinite(v)) return;
    if (key[0] === 'p') {
      m.position[axis] = v;
    } else if (key[0] === 'r') {
      m.rotation[axis] = deg2rad(v);
    } else if (key[0] === 's') {
      m.scale[axis] = clamp(v, 0.01, 1e4); // disallow zero/negative scale
    }
    selectionHelper.setFromObject(m);
  }

  ['px', 'py', 'pz', 'rx', 'ry', 'rz', 'sx', 'sy', 'sz'].forEach(function (k) {
    var el = INS_FIELDS[k];
    el.addEventListener('input', function () {
      var rec = selectedRecord();
      if (!rec) return;
      applyTransformField(k, el.value);
      scheduleCommit('Updated ' + rec.name);
    });
    function onCommit() {
      flushCommit();
      // reflect clamped scale back into the field (e.g. typed -2 becomes 0.01)
      var rec = selectedRecord();
      if (rec && k[0] === 's') el.value = fmt(rec.mesh.scale[k[1]], 2);
    }
    el.addEventListener('change', onCommit);
    el.addEventListener('blur', onCommit);
  });

  insName.addEventListener('change', function () {
    applyRename();
  });
  // some browsers/flows only fire change on blur; commit the rename then too
  var renameDirty = false;
  insName.addEventListener('input', function () {
    var rec = selectedRecord();
    renameDirty = !!rec && insName.value.trim() !== rec.mesh.name;
  });
  insName.addEventListener('blur', function () {
    if (renameDirty) applyRename();
  });

  function applyRename() {
    renameDirty = false;
    var rec = selectedRecord();
    if (!rec) return;
    var newName = insName.value.trim();
    if (!newName || newName === rec.mesh.name) { insName.value = rec.mesh.name; return; }
    var old = rec.mesh.name;
    rec.mesh.name = newName;
    rec.name = newName;
    refreshOutliner();
    commit('Renamed ' + old + ' to ' + newName);
    status('Renamed to ' + newName);
  }

  insColor.addEventListener('input', function () {
    var rec = selectedRecord();
    if (!rec) return;
    rec.mesh.userData.colorHex = insColor.value;
    rec.mesh.material.color = srgb(insColor.value);
    selectionTint(rec, true);
    refreshOutlinerColors();
    scheduleCommit('Changed color of ' + rec.name);
  });
  insColor.addEventListener('change', flushCommit);
  insColor.addEventListener('blur', flushCommit);

  insOpacity.addEventListener('input', function () {
    var rec = selectedRecord();
    if (!rec) return;
    var v = parseFloat(insOpacity.value);
    rec.mesh.material.opacity = v;
    rec.mesh.material.transparent = v < 0.999;
    insOpacityVal.textContent = Number(v).toFixed(2);
    scheduleCommit('Changed opacity of ' + rec.name);
  });
  insOpacity.addEventListener('change', flushCommit);
  insOpacity.addEventListener('blur', flushCommit);

  insEmissive.addEventListener('input', function () {
    var rec = selectedRecord();
    if (!rec) return;
    rec.mesh.userData.emissiveHex = insEmissive.value;
    selectionTint(rec, true);
    scheduleCommit('Changed glow color of ' + rec.name);
  });
  insEmissive.addEventListener('change', flushCommit);
  insEmissive.addEventListener('blur', flushCommit);

  insMetal.addEventListener('input', function () {
    var rec = selectedRecord();
    if (!rec) return;
    rec.mesh.material.metalness = parseFloat(insMetal.value);
    insMetalVal.textContent = Number(rec.mesh.material.metalness).toFixed(2);
    scheduleCommit('Changed metalness of ' + rec.name);
  });
  insMetal.addEventListener('change', flushCommit);
  insMetal.addEventListener('blur', flushCommit);

  insRough.addEventListener('input', function () {
    var rec = selectedRecord();
    if (!rec) return;
    rec.mesh.material.roughness = parseFloat(insRough.value);
    insRoughVal.textContent = Number(rec.mesh.material.roughness).toFixed(2);
    scheduleCommit('Changed roughness of ' + rec.name);
  });
  insRough.addEventListener('change', flushCommit);
  insRough.addEventListener('blur', flushCommit);

  insWire.addEventListener('change', function () {
    var rec = selectedRecord();
    if (!rec) return;
    rec.mesh.material.wireframe = insWire.checked;
    commit((insWire.checked ? 'Enabled' : 'Disabled') + ' wireframe on ' + rec.name);
  });

  function refreshOutlinerColors() {
    var dots = $outlinerList.querySelectorAll('.type-dot');
    // keep dot colors in sync for the selected row
    for (var i = 0; i < dots.length; i++) {
      var rec = byId[$outlinerList.children[i].dataset.id];
      if (rec) dots[i].style.background = rec.mesh.userData.colorHex;
    }
  }

  /* ================= Empty states ================= */
  function updateEmptyStates() {
    var hasObjects = state.objects.length > 0;
    emptyHint.hidden = hasObjects;
    $outlinerEmpty.hidden = hasObjects;
    var rec = selectedRecord();
    $insBody.hidden = !rec;
    $insEmpty.hidden = !!rec;
  }

  /* ================= Transform gizmo modes ================= */
  function setMode(mode) {
    gizmo.setMode(mode);
    updateModeButtons();
    status('Mode: ' + mode.charAt(0).toUpperCase() + mode.slice(1) + ' (' + ({ translate: 'W', rotate: 'E', scale: 'R' }[mode]) + ')');
  }

  function updateModeButtons() {
    var hasSel = !!selectedRecord();
    ['translate', 'rotate', 'scale'].forEach(function (m) {
      var btn = document.querySelector('[data-mode="' + m + '"]');
      btn.classList.toggle('active', gizmo.mode === m);
      btn.disabled = !hasSel;
    });
  }

  /* ================= Pointer interaction ================= */
  function getNDC(clientX, clientY) {
    var rect = canvas.getBoundingClientRect();
    return new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
  }

  function pickObjectAt(clientX, clientY) {
    var ndc = getNDC(clientX, clientY);
    var rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, camera);
    var meshes = state.objects.filter(function (o) { return o.mesh.visible; }).map(function (o) { return o.mesh; });
    var hits = rc.intersectObjects(meshes, false);
    return hits.length ? hits[0].object.userData.id : null;
  }

  var pointers = new Map();
  var gesture = null;

  canvas.addEventListener('pointerdown', function (e) {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size === 2) {
      // second finger: switch to pinch-zoom/pan, aborting anything else
      if (gesture && gesture.kind === 'gizmo') gizmo.cancelDrag();
      var pts = Array.from(pointers.values());
      gesture = {
        kind: 'touch',
        moved: 0,
        lastDist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
        lastMidX: (pts[0].x + pts[1].x) / 2,
        lastMidY: (pts[0].y + pts[1].y) / 2
      };
      return;
    }
    if (pointers.size > 2) return;

    var ndc = getNDC(e.clientX, e.clientY);
    var rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, camera);
    var hitHandle = gizmo.pick(rc);

    if (hitHandle && selectedRecord()) {
      if (gizmo.beginDrag(selectedRecord().mesh, hitHandle, ndc, camera)) {
        gesture = { kind: 'gizmo', moved: false, startX: e.clientX, startY: e.clientY };
        return;
      }
    }

    gesture = {
      kind: (e.button === 2 || e.shiftKey) ? 'pan' : 'orbit',
      moved: 0,
      startX: e.clientX, startY: e.clientY,
      lastX: e.clientX, lastY: e.clientY,
      button: e.button
    };
  });

  canvas.addEventListener('pointermove', function (e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (!gesture) return;

    if (gesture.kind === 'touch' && pointers.size >= 2) {
      var pts = Array.from(pointers.values());
      var dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      var midX = (pts[0].x + pts[1].x) / 2;
      var midY = (pts[0].y + pts[1].y) / 2;
      if (gesture.lastDist > 0 && dist > 0) orbit.pinchZoom(dist / gesture.lastDist);
      orbit.pan(midX - gesture.lastMidX, midY - gesture.lastMidY);
      gesture.moved += Math.abs(dist - gesture.lastDist) + Math.hypot(midX - gesture.lastMidX, midY - gesture.lastMidY);
      gesture.lastDist = dist;
      gesture.lastMidX = midX;
      gesture.lastMidY = midY;
      return;
    }

    if (gesture.kind === 'gizmo') {
      var dx = e.clientX - gesture.startX, dy = e.clientY - gesture.startY;
      if (Math.hypot(dx, dy) > 3) gesture.moved = true;
      gizmo.updateDrag(getNDC(e.clientX, e.clientY), camera);
      if (gesture.moved) fillInspector();
      return;
    }

    var mdx = e.clientX - gesture.lastX;
    var mdy = e.clientY - gesture.lastY;
    gesture.moved += Math.abs(mdx) + Math.abs(mdy);
    gesture.lastX = e.clientX;
    gesture.lastY = e.clientY;
    if (gesture.kind === 'orbit') orbit.orbit(mdx, mdy);
    else orbit.pan(mdx, mdy);
  });

  function endPointer(e, cancelled) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);

    if (gesture && gesture.kind === 'gizmo') {
      if (cancelled) {
        gizmo.cancelDrag();
        fillInspector();
      } else {
        gizmo.updateDrag(getNDC(e.clientX, e.clientY), camera);
        gizmo.endDrag();
        fillInspector();
        if (gesture.moved) {
          var rec = selectedRecord();
          commit('Transformed ' + (rec ? rec.name : 'object'));
        }
      }
      if (pointers.size === 0) gesture = null;
      return;
    }

    if (gesture && gesture.kind === 'touch') {
      if (pointers.size < 2) gesture = null;
      if (pointers.size === 0) return;
      return;
    }

    if (gesture && !cancelled && gesture.kind === 'orbit' && gesture.button === 0 && gesture.moved < 6) {
      var id = pickObjectAt(e.clientX, e.clientY);
      select(id);
    }

    if (pointers.size === 0) gesture = null;
  }

  canvas.addEventListener('pointerup', function (e) { endPointer(e, false); });
  canvas.addEventListener('pointercancel', function (e) { endPointer(e, true); });

  /* ================= Scene settings controls ================= */
  $('set-shadows').addEventListener('change', function () {
    state.settings.shadows = $('set-shadows').checked;
    applyShadows(state.settings.shadows);
    commit((state.settings.shadows ? 'Enabled' : 'Disabled') + ' shadows');
  });

  $('set-light').addEventListener('input', function () {
    state.settings.lightIntensity = parseFloat($('set-light').value);
    applyLightIntensity(state.settings.lightIntensity);
    scheduleCommit('Changed light intensity');
  });
  $('set-light').addEventListener('change', flushCommit);
  $('set-light').addEventListener('blur', flushCommit);

  $('set-bg').addEventListener('input', function () {
    state.settings.background = $('set-bg').value;
    scene.background = srgb(state.settings.background);
    scheduleCommit('Changed background color');
  });
  $('set-bg').addEventListener('change', flushCommit);
  $('set-bg').addEventListener('blur', flushCommit);

  function updateGridButton() {
    var btn = $('btn-grid');
    btn.classList.toggle('active', state.settings.gridVisible);
    btn.setAttribute('aria-pressed', String(state.settings.gridVisible));
  }

  /* ================= Camera views ================= */
  function resetCamera() {
    if (defaultCamera && defaultCamera.target) {
      orbit.tweenTo(defaultCamera.theta, defaultCamera.phi, defaultCamera.radius,
        new THREE.Vector3().fromArray(defaultCamera.target));
    } else {
      orbit.tweenTo(Math.PI * 0.25, Math.PI / 3, 18, new THREE.Vector3(0, 0.6, 0));
    }
    status('Camera reset');
  }

  function viewFront() {
    orbit.tweenTo(0, Math.PI / 2.25, Math.max(orbit.radius, 32), new THREE.Vector3(0, 3.2, 0));
    status('Front view');
  }

  function viewTop() {
    orbit.tweenTo(0, 0.04, Math.max(orbit.radius, 26), new THREE.Vector3(0, 0, 0));
    status('Top view');
  }

  function viewIso() {
    orbit.tweenTo(Math.PI * 0.25, 0.86, Math.max(orbit.radius, 30), new THREE.Vector3(0, 2.4, 0));
    status('Isometric view');
  }

  function focusSelected() {
    var rec = selectedRecord();
    if (!rec) { toast('Nothing selected to focus', 'error'); return; }
    var box = new THREE.Box3().setFromObject(rec.mesh);
    var center = box.getCenter(new THREE.Vector3());
    var sphere = box.getBoundingSphere(new THREE.Sphere());
    var radius = clamp(sphere.radius * 3.2, 4, 120);
    var dir = new THREE.Vector3().subVectors(camera.position, orbit.target).normalize();
    var theta = Math.atan2(dir.x, dir.z);
    var phi = Math.acos(clamp(dir.y / dir.length(), -1, 1));
    orbit.tweenTo(theta, phi, radius, center);
    status('Focused ' + rec.name);
  }

  /* ================= Import / Export ================= */
  function exportJSON() {
    download(JSON.stringify(serializeScene(), null, 2), 'forge3d-scene.json', 'application/json');
    toast('Scene exported as JSON', 'success');
    status('Exported forge3d-scene.json');
  }

  var importFile = $('import-file');

  function importJSON() {
    importFile.click();
  }

  importFile.addEventListener('change', function () {
    var file = importFile.files && importFile.files[0];
    importFile.value = ''; // allow re-selecting the same file
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      try {
        var data = JSON.parse(reader.result);
        var valid = validateSceneData(data);
        restoreScene(valid);
        commit('Imported scene');
        toast('Scene imported: ' + valid.objects.length + ' object' + (valid.objects.length === 1 ? '' : 's'), 'success');
      } catch (err) {
        toast('Import failed: invalid scene file (' + err.message + ')', 'error');
        status('Import failed');
      }
    };
    reader.onerror = function () {
      toast('Import failed: could not read file', 'error');
    };
    reader.readAsText(file);
  });

  function exportOBJ() {
    var rec = selectedRecord();
    var meshes, filename, name;
    if (rec) {
      meshes = [rec.mesh];
      filename = 'forge3d-' + rec.name.replace(/[^\w-]+/g, '_') + '.obj';
      name = rec.name;
    } else {
      meshes = state.objects.map(function (o) { return o.mesh; });
      if (!meshes.length) { toast('Nothing to export — the scene is empty', 'error'); return; }
      filename = 'forge3d-scene.obj';
      name = 'forge3d_scene';
    }
    var text = ForgeOBJ.exportOBJ(meshes, name);
    download(text, filename, 'text/plain');
    toast('Exported ' + filename, 'success');
  }

  /* ================= Modal ================= */
  var modalOverlay = $('modal-overlay');
  var modalTitle = $('modal-title');
  var modalBody = $('modal-body');
  var modalActions = $('modal-actions');
  var modalIsOpen = false;

  function openModal(opts) {
    modalTitle.textContent = opts.title || '';
    modalBody.innerHTML = opts.body || '';
    modalActions.textContent = '';
    (opts.actions || []).forEach(function (a) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = a.className || 'tbtn';
      b.textContent = a.label;
      b.addEventListener('click', a.onClick);
      modalActions.appendChild(b);
    });
    modalOverlay.hidden = false;
    modalIsOpen = true;
    var first = modalActions.querySelector('button') || $('modal-close');
    if (first) first.focus();
  }

  function closeModal() {
    modalOverlay.hidden = true;
    modalIsOpen = false;
  }

  $('modal-close').addEventListener('click', closeModal);
  modalOverlay.addEventListener('click', function (e) {
    if (e.target === modalOverlay) closeModal();
  });

  function openShortcuts() {
    openModal({
      title: 'Keyboard Shortcuts',
      body:
        '<table class="shortcuts-table">' +
        '<tr><td>Add primitives</td><td>Toolbar buttons</td></tr>' +
        '<tr><td>Translate / Rotate / Scale mode</td><td><kbd>W</kbd><kbd>E</kbd><kbd>R</kbd></td></tr>' +
        '<tr><td>Undo</td><td><kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Cmd</kbd>+<kbd>Z</kbd></td></tr>' +
        '<tr><td>Redo</td><td><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Y</kbd></td></tr>' +
        '<tr><td>Duplicate selected</td><td><kbd>Ctrl</kbd>+<kbd>D</kbd></td></tr>' +
        '<tr><td>Delete selected</td><td><kbd>Delete</kbd> / <kbd>Backspace</kbd></td></tr>' +
        '<tr><td>Focus selected</td><td><kbd>F</kbd></td></tr>' +
        '<tr><td>Deselect</td><td><kbd>Esc</kbd></td></tr>' +
        '<tr><td>Close dialogs</td><td><kbd>Esc</kbd></td></tr>' +
        '<tr><td>Orbit / Pan / Zoom</td><td>Drag / Right-drag or Shift-drag / Wheel</td></tr>' +
        '<tr><td>Touch</td><td>1 finger orbit &middot; 2 fingers zoom + pan</td></tr>' +
        '</table>',
      actions: [{ label: 'Close', className: 'tbtn', onClick: closeModal }]
    });
  }

  /* ================= Toolbar / actions dispatch ================= */
  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-action]');
    if (!btn) return;
    var action = btn.dataset.action;
    switch (action) {
      case 'add': addPrimitive(btn.dataset.type); break;
      case 'duplicate': duplicateSelected(); break;
      case 'delete': deleteSelected(); break;
      case 'new-scene': newScene(); break;
      case 'undo': undo(); break;
      case 'redo': redo(); break;
      case 'export-json': exportJSON(); break;
      case 'import-json': importJSON(); break;
      case 'export-obj': exportOBJ(); break;
      case 'reset-cam': resetCamera(); break;
      case 'view-front': viewFront(); break;
      case 'view-top': viewTop(); break;
      case 'view-iso': viewIso(); break;
      case 'focus': focusSelected(); break;
      case 'toggle-grid':
        state.settings.gridVisible = !state.settings.gridVisible;
        gridGroup.visible = state.settings.gridVisible;
        updateGridButton();
        commit((state.settings.gridVisible ? 'Showed' : 'Hid') + ' grid overlay');
        break;
      case 'help': openShortcuts(); break;
      case 'toggle-drawer': toggleDrawer(btn.dataset.panel); break;
      case 'close-drawer': closeDrawer(btn.dataset.panel); break;
    }
  });

  document.querySelectorAll('[data-mode]').forEach(function (btn) {
    btn.addEventListener('click', function () { setMode(btn.dataset.mode); });
  });

  /* ================= Mobile drawers ================= */
  function toggleDrawer(panel) {
    var el = $(panel);
    var open = !el.classList.contains('open');
    closeDrawer('outliner');
    closeDrawer('inspector');
    if (open) el.classList.add('open');
    document.querySelectorAll('.dtab').forEach(function (t) {
      t.classList.toggle('active', t.dataset.panel === panel && open);
    });
  }

  function closeDrawer(panel) {
    $(panel).classList.remove('open');
    document.querySelectorAll('.dtab').forEach(function (t) {
      if (t.dataset.panel === panel) t.classList.remove('active');
    });
  }

  /* ================= Keyboard ================= */
  window.addEventListener('keydown', function (e) {
    var t = e.target;
    var typing = t && t !== document.body &&
      (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);

    if (e.key === 'Escape') {
      if (modalIsOpen) { closeModal(); return; }
      if (gizmo.dragging) { gizmo.cancelDrag(); fillInspector(); return; }
      if (typing) { t.blur(); return; }
      select(null);
      return;
    }

    if (typing) return;

    var mod = e.ctrlKey || e.metaKey;
    var key = e.key.toLowerCase();

    if (mod && key === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (mod && key === 'z' && e.shiftKey) { e.preventDefault(); redo(); }
    else if (mod && key === 'y') { e.preventDefault(); redo(); }
    else if (mod && key === 'd') { e.preventDefault(); duplicateSelected(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelected(); }
    else if (!mod && key === 'w') setMode('translate');
    else if (!mod && key === 'e') setMode('rotate');
    else if (!mod && key === 'r') setMode('scale');
    else if (!mod && key === 'f') focusSelected();
    else if (e.key === '?') { e.preventDefault(); openShortcuts(); }
  });

  /* ================= Resize & render loop ================= */
  var lastW = 0, lastH = 0;

  function checkResize() {
    var w = canvas.clientWidth, h = canvas.clientHeight;
    if (w !== lastW || h !== lastH) {
      lastW = w; lastH = h;
      if (w > 0 && h > 0) {
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
      }
    }
  }

  function animate() {
    requestAnimationFrame(animate);
    orbit.update();
    var rec = selectedRecord();
    if (rec) {
      selectionHelper.update();
      selectionHelper.visible = rec.mesh.visible;
    }
    gizmo.sync(camera);
    checkResize();
    renderer.render(scene, camera);
  }

  /* ================= Boot ================= */
  function boot() {
    var restored = null;
    try { restored = loadPersisted(); } catch (err) { restored = null; }

    // Prefer a real saved scene; an empty/invalid snapshot falls back to the
    // embedded artwork so a fresh profile always opens the diorama.
    var data = null;
    if (restored && restored.objects.length) {
      data = restored;
    } else if (window.FORGE_ARTWORK) {
      try { data = validateSceneData(window.FORGE_ARTWORK); } catch (err) { data = null; }
    }

    if (data) {
      restoreScene(data);
      defaultCamera = data.camera;
      status(restored ? 'Scene restored from last session' : 'Loaded artwork — Lighthouse Island Diorama');
    } else {
      applySettings(state.settings);
      refreshOutliner();
      updateEmptyStates();
      status('Welcome to Forge 3D — add a primitive to get started');
    }

    updateGridButton();
    updateHistoryButtons();
    setMode('translate');
    select(state.selectedId, true);
    commit(null);
    animate();
  }

  boot();

  /* ================= Debug / test API ================= */
  window.FORGE = {
    objects: function () {
      return state.objects.map(function (o) { return { id: o.id, name: o.name, type: o.type }; });
    },
    getSelected: function () { return state.selectedId; },
    selectById: function (id) { select(id); },
    add: function (type) { return addPrimitive(type); },
    undo: undo,
    redo: redo,
    canUndo: function () { return history.index > 0; },
    canRedo: function () { return history.index < history.stack.length - 1; },
    historyLen: function () { return history.stack.length; },
    historyIndex: function () { return history.index; },
    serialize: serializeScene,
    exportOBJText: function () {
      var meshes = state.objects.map(function (o) { return o.mesh; });
      if (!meshes.length) return '';
      return ForgeOBJ.exportOBJ(meshes, 'artwork');
    },
    cam: function (theta, phi, radius, tx, ty, tz) {
      orbit.tweenTo(theta, phi, radius, new THREE.Vector3(tx || 0, ty || 0, tz || 0), 50);
    },
    camNow: function () { return orbit.serialize(); },
    renderInfo: function () {
      var i = renderer.info.render;
      return { calls: i.calls, tris: i.triangles, objects: state.objects.length };
    },
    getTransform: function (id) {
      var rec = byId[id];
      if (!rec) return null;
      var m = rec.mesh;
      return {
        name: m.name,
        position: [m.position.x, m.position.y, m.position.z],
        rotationDeg: [rad2deg(m.rotation.x), rad2deg(m.rotation.y), rad2deg(m.rotation.z)],
        scale: [m.scale.x, m.scale.y, m.scale.z],
        visible: m.visible,
        color: m.userData.colorHex,
        metalness: m.material.metalness,
        roughness: m.material.roughness,
        wireframe: !!m.material.wireframe
      };
    },
    projectPoint: function (x, y, z) {
      var v = new THREE.Vector3(x, y, z).project(camera);
      var rect = canvas.getBoundingClientRect();
      return {
        x: rect.left + (v.x + 1) / 2 * rect.width,
        y: rect.top + (1 - v.y) / 2 * rect.height
      };
    },
    gizmoScale: function () { return gizmo.root.scale.x; },
    gizmoMode: function () { return gizmo.mode; },
    worldAxisDir: function (id, axis) {
      var rec = byId[id];
      if (!rec) return null;
      var d = axis === 'x' ? new THREE.Vector3(1, 0, 0)
        : axis === 'y' ? new THREE.Vector3(0, 1, 0)
          : new THREE.Vector3(0, 0, 1);
      return d.applyQuaternion(rec.mesh.quaternion).toArray();
    },
    setMode: setMode,
    selectedName: function () {
      var rec = selectedRecord();
      return rec ? rec.name : null;
    },
    openShortcuts: openShortcuts,
    modalIsOpen: function () { return modalIsOpen; },
    closeDrawer: closeDrawer
  };
})();
