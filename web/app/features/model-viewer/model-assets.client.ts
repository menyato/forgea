import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Matrix3,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  NeutralToneMapping,
  type Object3D,
  PMREMGenerator,
  PropertyBinding,
  type Scene,
  type Texture,
  Triangle,
  Vector3,
  type WebGLRenderer,
} from 'three';
import {
  isWorn,
  type ModelPieces,
  type Move,
  poseOf,
  thinColour,
  type Wear,
  wornChoices,
} from '@forgea/types';
import type { PartLook, PartLooks } from './model-viewer';
import type { ModelVariant } from '@forgea/validation/constants';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { modelSource } from './model-source';
import { takePrefetched } from './model-prefetch';

/**
 * Printing files are Z-up in millimetres; three.js is Y-up. Stands the model upright and fills
 * in normals some exporters leave empty. Works on a copy: loaded files are cached and shared.
 */
export function uprightStl(loaded: BufferGeometry): BufferGeometry {
  const g = loaded.clone().rotateX(-Math.PI / 2);
  const normals = g.getAttribute('normal');
  if (!normals || Array.from(normals.array).every((n) => n === 0)) {
    g.computeVertexNormals();
  }
  return g;
}

/**
 * How printed plastic looks: slightly glossy, never metallic (copper silk is a colour). A mesh
 * without normals (an STL's, a 3MF's) shows its facets.
 */
const plasticMaterial = (color: string, geometry: BufferGeometry) =>
  new MeshStandardMaterial({
    color,
    roughness: 0.5,
    metalness: 0.05,
    flatShading: !geometry.hasAttribute('normal'),
  });

/** Reads GLB, including the API's compressed copies (meshopt; the decoder ships with three). */
export const gltfLoader = (loader: GLTFLoader = new GLTFLoader()) =>
  loader.setMeshoptDecoder(MeshoptDecoder);

/** Marks the meshes of a model that came from an STL, so `paint` recolours them. */
export function markPaintable(model: Object3D): Object3D {
  model.traverse((child) => {
    if (child instanceof Mesh) {
      child.userData['paintable'] = true;
      child.material = plasticMaterial('#888888', child.geometry);
    }
  });
  return model;
}

const loaded = new Map<string, Promise<Object3D>>();

/**
 * A model ready to place in a scene, in millimetres, Y-up. Each file is fetched once per page;
 * callers get their own clone. Pass a variant to load the API's compressed copy (the `lite`
 * one for small views); without one, the uploaded file itself.
 */
export async function loadModel(
  key: string,
  variant?: ModelVariant,
): Promise<Object3D> {
  const { src, format, paintable } = modelSource(key, variant);
  let pending = loaded.get(src);
  if (!pending) {
    // Downloaded early (the home page's bed) when three.js wasn't here yet: read those bytes;
    // if that download failed, fetch it now as usual.
    const early = takePrefetched(src);
    pending =
      format === 'stl'
        ? (early
            ? early
                .then((b) => new STLLoader().parse(b))
                .catch(() => new STLLoader().loadAsync(src))
            : new STLLoader().loadAsync(src)
          ).then((g) => markPaintable(new Mesh(uprightStl(g))))
        : (early
            ? early
                .then((b) => gltfLoader().parseAsync(b, ''))
                .catch(() => gltfLoader().loadAsync(src))
            : gltfLoader().loadAsync(src)
          ).then((gltf) => {
            // glTF is in metres.
            gltf.scene.scale.setScalar(1000);
            return paintable ? markPaintable(gltf.scene) : gltf.scene;
          });
    // A failed download may be retried by the next caller.
    pending.catch(() => loaded.delete(src));
    loaded.set(src, pending);
  }
  return (await pending).clone();
}

/**
 * Of a model in swappable pieces (noses, hair styles…, said in its scene's and nodes' `extras`)
 * shows only the picked ones, the head turned as picked; without a pick, as it starts. Any other
 * model is left alone.
 */
export function wearPieces(
  model: Object3D,
  picked: Readonly<Record<string, string>> = {},
): void {
  const pieces = model.userData['pieces'] as ModelPieces | undefined;
  if (!pieces) return;
  const worn = wornChoices(pieces, picked);
  const pose = poseOf(pieces.forms, worn);
  const key = pose
    ? Object.keys(pieces.forms!.choices)
        .map((c) => worn[c])
        .join()
    : '';
  model.traverse((node) => {
    const wear = node.userData['wear'] as Wear | undefined;
    if (wear) node.visible = isWorn(wear, worn);
  });
  // The pointer goes through what isn't shown (three.js would still hit it).
  model.traverse((node) => {
    if (node instanceof Mesh)
      node.raycast = isShown(node, model) ? Mesh.prototype.raycast : () => {};
  });
  model.traverseVisible((node) => {
    if (node instanceof Mesh) poseMesh(node, model, pose, key);
  });
}

/** A mesh's own shape (shared by every copy of its file) and the pose it is shown in. */
const posed = new WeakMap<Mesh, { own: BufferGeometry; key: string }>();

/** Shows a mesh in a pose: a copy of its corners, moved. Its triangles stay shared. */
function poseMesh(
  mesh: Mesh,
  model: Object3D,
  pose: Move | null,
  key: string,
): void {
  const was = posed.get(mesh) ?? {
    own: mesh.geometry as BufferGeometry,
    key: '',
  };
  if (was.key === key) return;
  if (mesh.geometry !== was.own) (mesh.geometry as BufferGeometry).dispose();
  posed.set(mesh, { own: was.own, key });
  mesh.geometry = pose
    ? movedCopy(was.own, frameIn(mesh, model), pose)
    : was.own;
}

function isShown(node: Object3D, model: Object3D): boolean {
  for (let o: Object3D | null = node; o && o !== model; o = o.parent)
    if (!o.visible) return false;
  return true;
}

/**
 * A spot on a mesh as its file has it, whatever pose it is shown in (`at` on the triangle a, b,
 * c, in the mesh's own numbers), and the choices the mesh belongs to: what is drawn there turns
 * and goes with it.
 */
export function ownSpot(
  mesh: Mesh,
  model: Object3D,
  { a, b, c }: { a: number; b: number; c: number },
  at: Vector3,
): { origin: Vector3; normal: Vector3; wear: Wear | undefined } {
  const corners = (g: BufferGeometry) =>
    [a, b, c].map((i) =>
      new Vector3().fromBufferAttribute(g.getAttribute('position'), i),
    ) as [Vector3, Vector3, Vector3];
  const shares =
    Triangle.getBarycoord(
      at,
      ...corners(mesh.geometry as BufferGeometry),
      new Vector3(),
    ) ?? new Vector3(1, 0, 0);
  const frame = frameIn(mesh, model);
  const own = corners(
    posed.get(mesh)?.own ?? (mesh.geometry as BufferGeometry),
  ).map((p) => p.applyMatrix4(frame)) as [Vector3, Vector3, Vector3];
  let wear: Wear | undefined;
  for (let o: Object3D | null = mesh; o && !wear; o = o.parent)
    wear = o.userData['wear'] as Wear | undefined;
  return {
    origin: new Vector3()
      .addScaledVector(own[0], shares.x)
      .addScaledVector(own[1], shares.y)
      .addScaledVector(own[2], shares.z),
    normal: new Triangle(...own).getNormal(new Vector3()),
    wear,
  };
}

/** From a mesh's numbers to its file's own frame: millimetres, Z up (glTF: metres, Y up). */
function frameIn(mesh: Object3D, model: Object3D): Matrix4 {
  const frame = new Matrix4();
  for (let o: Object3D | null = mesh; o && o !== model; o = o.parent) {
    o.updateMatrix();
    frame.premultiply(o.matrix);
  }
  return frame.premultiply(
    new Matrix4()
      .makeRotationX(Math.PI / 2)
      .scale(new Vector3(1000, 1000, 1000)),
  );
}

function movedCopy(
  own: BufferGeometry,
  frame: Matrix4,
  pose: Move,
): BufferGeometry {
  const from = own.getAttribute('position');
  const points = new Float32Array(from.count * 3);
  const p = new Vector3();
  for (let i = 0; i < from.count; i++)
    p.fromBufferAttribute(from, i)
      .applyMatrix4(frame)
      .toArray(points, i * 3);
  pose(points);
  const copy = new BufferGeometry();
  copy.setAttribute('position', new BufferAttribute(points, 3));
  copy.setIndex(own.getIndex());
  copy.applyMatrix4(frame.invert());
  // Light falls on it as it is posed now. (Edges stay sharp: their corners are apart.)
  if (own.hasAttribute('normal')) copy.computeVertexNormals();
  return copy;
}

const FILE_COLOUR = /^#[0-9a-f]{6}$/;

/**
 * A copy of a multi-colour model whose parts can be recoloured: its own materials, so the
 * loaded file (shared by every view of it) keeps its colours.
 */
export function recolourable(model: Object3D): Object3D {
  const copy = model.clone();
  copy.traverse((child) => {
    if (child instanceof Mesh && child.material instanceof MeshStandardMaterial)
      child.material = child.material.clone();
  });
  return copy;
}

/**
 * Shows a 3MF copy's parts in other colours: each material is named after its file colour
 * (#rrggbb); one listed in `colours` takes the colour given for it, the others their file's.
 */
export function recolourParts(
  model: Object3D,
  colours: Readonly<Record<string, string>>,
): void {
  model.traverse((child) => {
    if (!(child instanceof Mesh)) return;
    const m: unknown = child.material;
    if (!(m instanceof MeshStandardMaterial)) return;
    const file = m.name.toLowerCase();
    if (FILE_COLOUR.test(file)) m.color.set(colours[file] ?? file);
  });
}

/** A material's own look as the file gave it, kept the first time a part's look changes it. */
interface Original {
  color: Color;
  emissive: Color;
  emissiveIntensity: number;
}
const ORIGINAL = 'forgeaOriginal';
/** A node's own place, kept the first time a part's look moves or hides it. */
const PLACE = 'forgeaPlace';

/** How much of its own colour a glowing part keeps with the room dark: its light shows. */
const GLOWING_BODY = 0.25;

/**
 * A model's own copy (from `recolourable`) as the customer sees it now: every material back to
 * the file's, then the 3MF colours chosen (`recolour`, by file colour), then the named parts'
 * looks (`parts`, by node name: hidden, moved, recoloured), and with the light on (`lit`) the
 * glowing parts giving off their light. `unit`: the model's scene units per millimetre.
 */
export function showLooks(
  model: Object3D,
  {
    recolour,
    parts,
    lit,
    unit,
  }: {
    recolour: Readonly<Record<string, string>> | undefined;
    parts: PartLooks | undefined;
    lit: boolean;
    unit: number;
  },
): void {
  model.traverse((child) => {
    if (!(child instanceof Mesh)) return;
    const m: unknown = child.material;
    if (!(m instanceof MeshStandardMaterial)) return;
    const original = (m.userData[ORIGINAL] ??= {
      color: m.color.clone(),
      emissive: m.emissive.clone(),
      emissiveIntensity: m.emissiveIntensity,
    }) as Original;
    m.color.copy(original.color);
    m.emissive.copy(original.emissive);
    m.emissiveIntensity = original.emissiveIntensity;
  });
  if (recolour) recolourParts(model, recolour);
  const named = new Map(
    Object.entries(parts ?? {}).map(([name, look]) => [
      PropertyBinding.sanitizeNodeName(name),
      look,
    ]),
  );
  model.updateMatrixWorld(true);
  const toModel = model.matrixWorld.clone().invert();
  // A part may be named by its node or by its material (a model with one mesh per colour).
  const byMaterial = (node: Object3D) =>
    node instanceof Mesh && node.material instanceof MeshStandardMaterial
      ? parts?.[node.material.name]
      : undefined;
  const visit = (node: Object3D, inherited: PartLook | undefined) => {
    const own =
      node === model ? undefined : (named.get(node.name) ?? byMaterial(node));
    place(node, own, toModel, unit);
    const look = own ?? inherited;
    if (
      look &&
      node instanceof Mesh &&
      node.material instanceof MeshStandardMaterial
    ) {
      const m = node.material;
      if (look.colour) m.color.set(look.colour);
      else if (look.glow && !lit)
        m.color.setRGB(
          ...thinColour([m.color.r, m.color.g, m.color.b], look.glow),
        );
      if (lit && look.glow) {
        m.color.multiplyScalar(GLOWING_BODY);
        m.emissive.set(look.glow);
        m.emissiveIntensity = 1;
      }
    }
    for (const c of node.children) visit(c, look);
  };
  visit(model, undefined);
}

/** A named part's place: hidden or moved out (millimetres, file frame), else its own. */
function place(
  node: Object3D,
  look: PartLook | undefined,
  toModel: Matrix4,
  unit: number,
): void {
  const kept = node.userData[PLACE] as
    { position: Vector3; visible: boolean } | undefined;
  if (!look) {
    if (kept) {
      node.position.copy(kept.position);
      node.visible = kept.visible;
    }
    return;
  }
  const own = (node.userData[PLACE] ??= {
    position: node.position.clone(),
    visible: node.visible,
  }) as { position: Vector3; visible: boolean };
  node.visible = own.visible && !look.hidden;
  node.position.copy(own.position);
  if (!look.offset || !node.parent) return;
  // File millimetres (Z up) to the model's frame (Y up), then into the part's parent's frame.
  const [x, y, z] = look.offset;
  const out = new Vector3(x, z, -y).multiplyScalar(unit);
  const parentToModel = toModel.clone().multiply(node.parent.matrixWorld);
  node.position.add(
    out.applyMatrix3(new Matrix3().setFromMatrix4(parentToModel.invert())),
  );
}

/** Gives models that came from an STL the chosen colour; GLB models keep their own. */
export function paint(model: Object3D, color: string): void {
  model.traverse((child) => {
    if (child instanceof Mesh && child.userData['paintable'] === true) {
      child.material = plasticMaterial(color, child.geometry);
    }
  });
}

const environments = new WeakMap<WebGLRenderer, Texture | null>();

/**
 * WebGL drawn by the CPU (no GPU, or one the browser blocks): SwiftShader, Mesa's llvmpipe,
 * Windows' Basic Render Driver. Browsers that hide the renderer's name count as GPU.
 */
function softwareRendered(renderer: WebGLRenderer): boolean {
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = info
    ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))
    : '';
  return /swiftshader|llvmpipe|softpipe|basic render driver/i.test(name);
}

/**
 * Soft studio reflections generated in the browser (no HDR file to download), so dark
 * filament reads as plastic instead of a black silhouette. Skipped where WebGL runs on the
 * CPU: generating them there takes seconds per scene (about 6 s on two cores), during which
 * the model stays hidden; the scene's own lights still show it.
 */
function studioEnvironment(renderer: WebGLRenderer): Texture | null {
  if (environments.has(renderer)) return environments.get(renderer) ?? null;
  let texture: Texture | null = null;
  if (!softwareRendered(renderer)) {
    const pmrem = new PMREMGenerator(renderer);
    texture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
  }
  environments.set(renderer, texture);
  return texture;
}

/**
 * Every scene's look: the studio's reflections, and colours shown as they are. The film curve
 * canvases start with (ACES) fades bright colours: a yellow filament turned cream and a green one
 * pale, so what was picked was not what was shown. The neutral one keeps a colour's own hue
 * and strength, and only softens highlights.
 */
export function studioLook(
  renderer: WebGLRenderer,
  scene: Scene,
  reflections: number,
): void {
  renderer.toneMapping = NeutralToneMapping;
  scene.environment = studioEnvironment(renderer);
  scene.environmentIntensity = reflections;
}
