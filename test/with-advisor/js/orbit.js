/* Forge 3D — custom orbit controls (Three r149 core has no OrbitControls).
   Exposes methods that app.js routes pointer input into, plus wheel/contextmenu handling. */
(function () {
  'use strict';

  function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }

  class OrbitControls {
    constructor(camera, dom) {
      this.camera = camera;
      this.dom = dom;
      this.target = new THREE.Vector3();
      this.radius = 18;
      this.theta = Math.PI * 0.25;   // azimuth (0 = +Z)
      this.phi = Math.PI * 0.36;     // polar from +Y

      this.tween = null;

      dom.addEventListener('wheel', (e) => {
        e.preventDefault();
        this.dolly(e.deltaY);
      }, { passive: false });

      dom.addEventListener('contextmenu', (e) => e.preventDefault());
    }

    /** Place the camera from spherical coordinates. */
    update() {
      if (this.tween) {
        const t = clamp((performance.now() - this.tween.t0) / this.tween.dur, 0, 1);
        const k = t * t * (3 - 2 * t); // smoothstep
        const from = this.tween.from, to = this.tween.to;
        this.theta = from.theta + (to.theta - from.theta) * k;
        this.phi = from.phi + (to.phi - from.phi) * k;
        this.radius = from.radius + (to.radius - from.radius) * k;
        this.target.lerpVectors(from.target, to.target, k);
        if (t >= 1) this.tween = null;
      }
      const sp = Math.sin(this.phi), cp = Math.cos(this.phi);
      this.camera.position.set(
        this.target.x + this.radius * sp * Math.sin(this.theta),
        this.target.y + this.radius * cp,
        this.target.z + this.radius * sp * Math.cos(this.theta)
      );
      this.camera.lookAt(this.target);
    }

    orbit(dx, dy) {
      this.tween = null;
      this.theta -= dx * 0.006;
      this.phi = clamp(this.phi - dy * 0.006, 0.02, Math.PI - 0.02);
      this.update();
    }

    pan(dx, dy) {
      this.tween = null;
      const dist = this.camera.position.distanceTo(this.target);
      const h = this.dom.clientHeight || 1;
      const worldPerPixel = (2 * dist * Math.tan((this.camera.fov * Math.PI) / 360)) / h;
      const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 1);
      this.target.addScaledVector(right, -dx * worldPerPixel);
      this.target.addScaledVector(up, dy * worldPerPixel);
      this.update();
    }

    /** Zoom: positive deltaY zooms out. */
    dolly(deltaY) {
      this.tween = null;
      this.radius = clamp(this.radius * Math.pow(1.0016, deltaY), 1.2, 220);
      this.update();
    }

    pinchZoom(scaleFactor) {
      this.tween = null;
      this.radius = clamp(this.radius / scaleFactor, 1.2, 220);
      this.update();
    }

    /** Smoothly move to a view. angles in radians; target optional Vector3. */
    tweenTo(theta, phi, radius, target, dur) {
      this.tween = {
        t0: performance.now(),
        dur: dur || 320,
        from: { theta: this.theta, phi: this.phi, radius: this.radius, target: this.target.clone() },
        to: {
          theta: this._nearestTheta(theta),
          phi: clamp(phi, 0.02, Math.PI - 0.02),
          radius: clamp(radius, 1.2, 220),
          target: (target || new THREE.Vector3()).clone()
        }
      };
    }

    _nearestTheta(goal) {
      // unwrap to the closest equivalent angle so tweens take the short way around
      let g = goal;
      while (g - this.theta > Math.PI) g -= Math.PI * 2;
      while (g - this.theta < -Math.PI) g += Math.PI * 2;
      return g;
    }

    serialize() {
      return {
        theta: this.theta, phi: this.phi, radius: this.radius,
        target: [this.target.x, this.target.y, this.target.z]
      };
    }

    restore(data) {
      if (!data) return;
      if (isFinite(data.theta)) this.theta = data.theta;
      if (isFinite(data.phi)) this.phi = clamp(data.phi, 0.02, Math.PI - 0.02);
      if (isFinite(data.radius)) this.radius = clamp(data.radius, 1.2, 220);
      if (Array.isArray(data.target) && data.target.every(isFinite)) this.target.fromArray(data.target);
      this.tween = null;
      this.update();
    }
  }

  window.ForgeOrbit = OrbitControls;
})();
