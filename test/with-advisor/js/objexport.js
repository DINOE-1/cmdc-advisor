/* Forge 3D — Wavefront OBJ export with real vertex (v) and face (f) data.
   Transforms vertices by matrixWorld and normals by the normal matrix.
   Handles both indexed and non-indexed BufferGeometry. */
(function () {
  'use strict';

  function fmt(n) {
    // trim float noise for smaller files
    return (Math.round(n * 1e5) / 1e5).toString();
  }

  function exportOBJ(meshes, sceneName) {
    var lines = ['# Exported from Forge 3D', 'o ' + (sceneName || 'forge3d_scene')];
    var vOffset = 1;
    var vnOffset = 1;
    var v = new THREE.Vector3();
    var n = new THREE.Vector3();
    var normalMatrix = new THREE.Matrix3();

    meshes.forEach(function (mesh) {
      mesh.updateMatrixWorld(true);
      var geom = mesh.geometry;
      if (!geom || !geom.attributes || !geom.attributes.position) return;
      var pos = geom.attributes.position;
      var nor = geom.attributes.normal;
      normalMatrix.getNormalMatrix(mesh.matrixWorld);

      lines.push('o ' + (mesh.name || 'object'));
      for (var i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        lines.push('v ' + fmt(v.x) + ' ' + fmt(v.y) + ' ' + fmt(v.z));
      }
      if (nor) {
        for (var j = 0; j < nor.count; j++) {
          n.fromBufferAttribute(nor, j).applyMatrix3(normalMatrix).normalize();
          lines.push('vn ' + fmt(n.x) + ' ' + fmt(n.y) + ' ' + fmt(n.z));
        }
      }

      var index = geom.index;
      function face(a, b, c) {
        if (nor) {
          lines.push('f ' + (a + vOffset) + '//' + (a + vnOffset) +
            ' ' + (b + vOffset) + '//' + (b + vnOffset) +
            ' ' + (c + vOffset) + '//' + (c + vnOffset));
        } else {
          lines.push('f ' + (a + vOffset) + ' ' + (b + vOffset) + ' ' + (c + vOffset));
        }
      }
      if (index) {
        for (var k = 0; k < index.count; k += 3) {
          face(index.getX(k), index.getX(k + 1), index.getX(k + 2));
        }
      } else {
        for (var m = 0; m < pos.count; m += 3) {
          face(m, m + 1, m + 2);
        }
      }

      vOffset += pos.count;
      if (nor) vnOffset += nor.count;
    });

    return lines.join('\n') + '\n';
  }

  window.ForgeOBJ = { exportOBJ: exportOBJ };
})();
