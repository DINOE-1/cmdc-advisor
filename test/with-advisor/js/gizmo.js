/* Forge 3D — custom transform gizmo (Three r149 core has no TransformControls).
   Translate: arrows. Rotate: rings. Scale: axis boxes + center cube (uniform).
   The gizmo is aligned to the selected object's local axes and kept at a
   roughly constant on-screen size by scaling with camera distance. */
(function () {
  'use strict';

  var Y_AXIS = new THREE.Vector3(0, 1, 0);
  var AXES = [
    { key: 'x', dir: new THREE.Vector3(1, 0, 0), color: 0xe5484d },
    { key: 'y', dir: new THREE.Vector3(0, 1, 0), color: 0x46a758 },
    { key: 'z', dir: new THREE.Vector3(0, 0, 1), color: 0x3e82f7 }
  ];

  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

  function invisibleMat() {
    return new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0,
      depthWrite: false, depthTest: false, side: THREE.DoubleSide
    });
  }

  class TransformGizmo {
    constructor(scene) {
      this.root = new THREE.Group();
      this.root.visible = false;
      scene.add(this.root);

      this.object = null;
      this.mode = 'translate';
      this.dragging = null;

      this.groups = {};
      this.pickTargets = [];
      // Raycaster ignores group visibility, so picking must be mode-aware:
      // only handles of the active mode are pickable.
      this.pickByMode = { translate: [], rotate: [], scale: [] };

      this._buildTranslate();
      this._buildRotate();
      this._buildScale();
      this._applyMode();
    }

    /* ---------- construction ---------- */

    _axisGroup(dir) {
      var g = new THREE.Group();
      g.quaternion.setFromUnitVectors(Y_AXIS, dir);
      return g;
    }

    _buildTranslate() {
      var group = new THREE.Group();
      AXES.forEach(function (ax) {
        var g = this._axisGroup(ax.dir);
        var mat = new THREE.MeshBasicMaterial({ color: ax.color });

        var shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.05, 12), mat);
        shaft.position.y = 0.525;
        var tip = new THREE.Mesh(new THREE.ConeGeometry(0.115, 0.32, 14), mat);
        tip.position.y = 1.2;
        g.add(shaft, tip);

        // fat invisible pick handle covering the whole arrow
        var hit = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 1.55, 8), invisibleMat());
        hit.position.y = 0.72;
        hit.userData = { gizmo: true, type: 'translate', axis: ax.key };
        g.add(hit);
        this.pickTargets.push(hit);
        this.pickByMode.translate.push(hit);

        group.add(g);
      }, this);
      this.groups.translate = group;
      this.root.add(group);
    }

    _buildRotate() {
      var group = new THREE.Group();
      AXES.forEach(function (ax) {
        var g = new THREE.Group();
        g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), ax.dir); // torus hole axis -> axis dir
        var mat = new THREE.MeshBasicMaterial({ color: ax.color });
        var ring = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.055, 10, 56), mat);
        g.add(ring);

        var hit = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.24, 8, 40), invisibleMat());
        hit.userData = { gizmo: true, type: 'rotate', axis: ax.key };
        g.add(hit);
        this.pickTargets.push(hit);
        this.pickByMode.rotate.push(hit);

        group.add(g);
      }, this);
      this.groups.rotate = group;
      this.root.add(group);
    }

    _buildScale() {
      var group = new THREE.Group();
      AXES.forEach(function (ax) {
        var g = this._axisGroup(ax.dir);
        var mat = new THREE.MeshBasicMaterial({ color: ax.color });
        var box = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.26, 0.26), mat);
        box.position.y = 1.2;
        g.add(box);

        var hit = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 0.55), invisibleMat());
        hit.position.y = 1.2;
        hit.userData = { gizmo: true, type: 'scale', axis: ax.key };
        g.add(hit);
        this.pickTargets.push(hit);
        this.pickByMode.scale.push(hit);

        group.add(g);
      }, this);

      // center cube: uniform scale
      var center = new THREE.Mesh(
        new THREE.BoxGeometry(0.26, 0.26, 0.26),
        new THREE.MeshBasicMaterial({ color: 0xffffff })
      );
      center.userData = { gizmo: true, type: 'scale', axis: 'xyz' };
      group.add(center);
      this.pickTargets.push(center);
      this.pickByMode.scale.push(center);

      this.groups.scale = group;
      this.root.add(group);
    }

    /* ---------- mode / attach / per-frame sync ---------- */

    setMode(mode) {
      if (!this.groups[mode]) return;
      this.mode = mode;
      this._applyMode();
    }

    _applyMode() {
      var mode = this.mode;
      Object.keys(this.groups).forEach(function (k) {
        this.groups[k].visible = (k === mode);
      }, this);
    }

    attach(object) {
      this.object = object || null;
      this.dragging = null;
      if (!object) this.root.visible = false;
    }

    /** Call every frame: follow the object, keep a constant screen size. */
    sync(camera) {
      if (!this.object) { this.root.visible = false; return; }
      var o = this.object;
      this.root.visible = o.visible !== false;
      this.root.position.copy(o.position);
      this.root.quaternion.copy(o.quaternion);
      var d = camera.position.distanceTo(o.position);
      this.root.scale.setScalar(clamp(d * 0.085, 0.35, 8));
    }

    /* ---------- picking ---------- */

    pick(raycaster) {
      if (!this.object || !this.root.visible) return null;
      var targets = this.pickByMode[this.mode] || [];
      var hits = raycaster.intersectObjects(targets, false);
      return hits.length ? hits[0].object : null;
    }

    /* ---------- drag math ---------- */

    _ray(ndc, camera) {
      var rc = new THREE.Raycaster();
      rc.setFromCamera(ndc, camera);
      return rc;
    }

    /** Parameter t of the closest point on the axis line to the ray. null if near-parallel. */
    _axisParam(ray, linePoint, axisDir) {
      var w0 = new THREE.Vector3().subVectors(ray.origin, linePoint);
      var b = ray.direction.dot(axisDir);
      var d = ray.direction.dot(w0);
      var e = axisDir.dot(w0);
      var denom = 1 - b * b;
      if (Math.abs(denom) < 1e-6) return null;
      return (e - b * d) / denom;
    }

    /** Perpendicular distance from the ray to a point. */
    _rayDistToPoint(ray, point) {
      var v = new THREE.Vector3().subVectors(point, ray.origin);
      var t = v.dot(ray.direction);
      var closest = ray.origin.clone().addScaledVector(ray.direction, t);
      return closest.distanceTo(point);
    }

    /** Angle of the ray/plane intersection around the axis, or null when the plane is edge-on. */
    _angleAt(ray, center, axisDir, plane) {
      var hit = new THREE.Vector3();
      if (!ray.intersectPlane(plane, hit)) return null;
      var v = hit.sub(center);
      var u = Math.abs(axisDir.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
      u.addScaledVector(axisDir, -u.dot(axisDir)).normalize();
      var w = new THREE.Vector3().crossVectors(axisDir, u);
      return Math.atan2(v.dot(w), v.dot(u));
    }

    beginDrag(object, handle, ndc, camera) {
      if (!object || !handle || !handle.userData || !handle.userData.gizmo) return false;
      var type = handle.userData.type;
      var axis = handle.userData.axis;

      var worldAxis = null;
      if (axis !== 'xyz') {
        worldAxis = AXES.find(function (a) { return a.key === axis; }).dir.clone()
          .applyQuaternion(object.quaternion).normalize();
      }

      var ray = this._ray(ndc, camera).ray;
      var drag = {
        object: object,
        type: type,
        axis: axis,
        worldAxis: worldAxis,
        start: {
          position: object.position.clone(),
          quaternion: object.quaternion.clone(),
          scale: object.scale.clone()
        },
        lastT: 0, lastAngle: null, lastDist: 0
      };

      if (type === 'translate' || (type === 'scale' && axis !== 'xyz')) {
        drag.t0 = this._axisParam(ray, object.position, worldAxis);
        if (drag.t0 === null || Math.abs(drag.t0) < 1e-3) drag.t0 = 1e-3;
        drag.lastT = drag.t0;
      } else if (type === 'scale') { // uniform
        drag.d0 = this._rayDistToPoint(ray, object.position);
        drag.lastDist = drag.d0;
      } else if (type === 'rotate') {
        drag.plane = new THREE.Plane().setFromNormalAndCoplanarPoint(worldAxis, object.position);
        drag.a0 = this._angleAt(ray, object.position, worldAxis, drag.plane);
        drag.lastAngle = drag.a0;
      }

      this.dragging = drag;
      return true;
    }

    updateDrag(ndc, camera) {
      var drag = this.dragging;
      if (!drag) return;
      var ray = this._ray(ndc, camera).ray;
      var o = drag.object;
      var start = drag.start;

      if (drag.type === 'translate') {
        var t = this._axisParam(ray, start.position, drag.worldAxis);
        if (t !== null) drag.lastT = t;
        o.position.copy(start.position).addScaledVector(drag.worldAxis, drag.lastT - drag.t0);
      } else if (drag.type === 'scale' && drag.axis !== 'xyz') {
        var ts = this._axisParam(ray, start.position, drag.worldAxis);
        if (ts !== null) drag.lastT = ts;
        var ratio = clamp(drag.lastT / drag.t0, 0.001, 1000);
        var ax = drag.axis;
        o.scale[ax] = clamp(start.scale[ax] * ratio, 0.01, 1e4);
      } else if (drag.type === 'scale') { // uniform
        var dist = this._rayDistToPoint(ray, start.position);
        if (drag.d0 > 1e-3) drag.lastDist = dist;
        var ur = clamp(drag.lastDist / drag.d0, 0.001, 1000);
        o.scale.set(
          clamp(start.scale.x * ur, 0.01, 1e4),
          clamp(start.scale.y * ur, 0.01, 1e4),
          clamp(start.scale.z * ur, 0.01, 1e4)
        );
      } else if (drag.type === 'rotate') {
        var a = this._angleAt(ray, start.position, drag.worldAxis, drag.plane);
        if (a === null && drag.lastAngle !== null) {
          // plane edge-on: keep last angle
          a = drag.lastAngle;
        }
        if (a !== null) {
          drag.lastAngle = a;
          if (drag.a0 === null) {
            // first frame the intersection became available: use it as baseline
            drag.a0 = a;
          } else {
            var delta = a - drag.a0;
            var q = new THREE.Quaternion().setFromAxisAngle(drag.worldAxis, delta);
            o.quaternion.copy(start.quaternion).premultiply(q);
          }
        }
      }
    }

    endDrag() {
      var d = this.dragging;
      this.dragging = null;
      return !!d;
    }

    /** Abort an in-flight drag, restoring the object's start transform. */
    cancelDrag() {
      var drag = this.dragging;
      if (!drag) return;
      drag.object.position.copy(drag.start.position);
      drag.object.quaternion.copy(drag.start.quaternion);
      drag.object.scale.copy(drag.start.scale);
      this.dragging = null;
    }
  }

  window.ForgeGizmo = TransformGizmo;
})();
