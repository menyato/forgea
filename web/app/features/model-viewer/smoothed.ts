import {
  type Material,
  MeshStandardMaterial,
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  type Object3D,
} from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

/** Facets meeting flatter than this are one curved surface; sharper, an edge (radians). */
const CREASE = 0.7;
const MM = 1000;

/**
 * A light copy shaded as the smooth piece it stands for: few triangles, but their facets don't
 * show, while a letter's or a plate's edges stay sharp. A new object, in millimetres, its meshes
 * laid out flat.
 */
export function smoothed(model: Object3D): Object3D {
  model.updateMatrixWorld(true);
  const out = new Group();
  model.traverseVisible((o) => {
    if (!(o instanceof Mesh)) return;
    const from: BufferGeometry = o.geometry;
    const at = from.getAttribute('position');
    const index = from.getIndex();
    const count = index ? index.count : at.count;
    const spots = new BufferAttribute(new Float32Array(count * 3), 3);
    for (let i = 0; i < count; i++) {
      const k = index ? index.getX(i) : i;
      spots.setXYZ(i, at.getX(k), at.getY(k), at.getZ(k));
    }
    const flat = new BufferGeometry()
      .setAttribute('position', spots)
      .applyMatrix4(o.matrixWorld)
      .scale(MM, MM, MM);
    out.add(new Mesh(toCreasedNormals(flat, CREASE), round(o.material)));
  });
  return out;
}

/** Its colour, without the facets a mesh that came with no normals is shown in. */
function round(material: Material | Material[]): Material | Material[] {
  if (Array.isArray(material)) return material.map((m) => round(m) as Material);
  const own = material.clone();
  if (own instanceof MeshStandardMaterial) own.flatShading = false;
  return own;
}
