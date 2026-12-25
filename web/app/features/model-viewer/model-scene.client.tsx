import { renderer } from './three-console.client';
import { meshVolume } from '@forgea/pricing';
import {
  Canvas,
  type ThreeEvent,
  useLoader,
  useThree,
} from '@react-three/fiber';
import {
  type MutableRefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Box3,
  BufferGeometry,
  Color,
  DataTexture,
  FrontSide,
  type Group,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Object3D,
  PerspectiveCamera,
  Plane as Plane3,
  RGBAFormat,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import {
  gltfLoader,
  markPaintable,
  paint,
  recolourable,
  showLooks,
  studioLook,
  uprightStl,
  wearPieces,
} from './model-assets.client';
import type { MovableSlot } from '@forgea/text3d';
import { draggedTo } from '@forgea/text3d/design';
import type {
  ExtraLook,
  ModelExtra,
  ModelLamp,
  ModelMeasurement,
  ModelPick,
  MoveExtra,
  PartLooks,
} from './model-viewer';
import { useSceneColors } from './theme-colors';

/** How an STL shows when no colour was chosen: it carries none of its own. */
const STL_COLOUR = '#b87333';

export interface SceneProps {
  src: string;
  format: 'stl' | 'glb';
  /** A GLB made from an STL: it takes `color` too. */
  paintable: boolean;
  /**
   * The colour chosen for it. STL models (they carry none) show `STL_COLOUR` without one; a GLB
   * keeps its own materials, unless one is chosen for a one-colour 3MF.
   */
  color: string | undefined;
  /**
   * A multi-colour (3MF) copy: its parts' file colours (#rrggbb, the materials' names) shown in
   * the colours the customer chose instead.
   */
  recolour?: Readonly<Record<string, string>> | undefined;
  /** Of a model in swappable pieces, the ones to show: choice -> value, by name. */
  picked?: Readonly<Record<string, string>> | undefined;
  /** Slow turntable; off when the visitor prefers reduced motion. */
  spin: boolean;
  /** Looked at straight on, as a face is, instead of from above. */
  eyeLevel?: boolean | undefined;
  onMeasured?: ((m: ModelMeasurement) => void) | undefined;
  extras?: readonly ModelExtra[] | undefined;
  /** Extras that can be dragged on the model, kept in their room; `onMove` hears the end. */
  movable?: readonly MovableSlot[] | undefined;
  onMove?: MoveExtra | undefined;
  onPick?: ((pick: ModelPick) => void) | undefined;
  /** Pressing on the model and dragging: the spot under the pointer as it moves, then where it was let go. */
  onDrag?: ((pick: ModelPick, done: boolean) => void) | undefined;
  /** A GLB's named parts as they show now (by node name). */
  parts?: PartLooks | undefined;
  /** The light inside is on: the room dims, glowing parts and lit faces give off light. */
  lit?: boolean | undefined;
  lamp?: ModelLamp | undefined;
}

/** How much of the studio's light is left in the room with a piece's own light on. */
const LIT_ROOM = 0.2;
/** The lamp's strength for its size (it lights what is within about its reach). */
const LAMP_STRENGTH = 0.12;

/** The WebGL scene. Imported lazily, in the browser only: three.js never runs on the server. */
export default function ModelScene(props: SceneProps) {
  return (
    <Canvas
      camera={{ fov: 35, near: 0.1, far: 10_000 }}
      dpr={[1, 2]}
      gl={renderer({ antialias: true, preserveDrawingBuffer: false })}
      // Rendered only when something changes, except while it spins: kind to phone batteries.
      frameloop={props.spin ? 'always' : 'demand'}
    >
      <StudioLight dim={props.lit ? LIT_ROOM : 1} />
      <directionalLight
        position={[2, 4, 3]}
        intensity={1.4 * (props.lit ? LIT_ROOM : 1)}
      />
      {/* A rim light from behind, so dark filament keeps its outline. */}
      <directionalLight
        position={[-3, 2, -4]}
        intensity={0.9 * (props.lit ? LIT_ROOM : 1)}
      />
      {props.format === 'stl' ? <Stl {...props} /> : <Glb {...props} />}
    </Canvas>
  );
}

function Stl({
  src,
  color,
  spin,
  eyeLevel,
  onMeasured,
  extras,
  movable,
  onMove,
  onPick,
  onDrag,
  parts,
  lit = false,
  lamp,
}: SceneProps) {
  const controls = useRef<OrbitControls | null>(null);
  const drag = useDrag(onDrag, 1, controls);
  const loaded = useLoader(STLLoader, src);
  const { geometry, mesh } = useMemo(() => {
    const g = uprightStl(loaded);
    // Measured and framed without a material; the JSX mesh below is what renders.
    return { geometry: g, mesh: new Mesh(g) };
  }, [loaded]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => {
    onMeasured?.(measure(mesh, 1));
  }, [mesh, onMeasured]);
  return (
    <Framed
      object={mesh}
      spin={spin}
      eyeLevel={eyeLevel}
      lit={lit}
      controlsRef={controls}
    >
      <mesh geometry={geometry} onClick={picker(onPick, 1)} {...drag}>
        <meshStandardMaterial
          color={new Color(color ?? STL_COLOUR)}
          roughness={0.5}
          metalness={0.05}
        />
      </mesh>
      <Extras
        extras={extras}
        scale={1}
        movable={movable}
        onMove={onMove}
        controls={controls}
        parts={parts}
        lit={lit}
      />
      <Lamp lamp={lamp} lit={lit} unit={1} />
    </Framed>
  );
}

/**
 * Whether the model's shaders are ready: compiled in the background (`compileAsync`) before it
 * joins the scene, so its first frame never stops the page while the GPU compiles them (a
 * second or more for a big assembled piece). Where that can't be done, at once.
 */
function useCompiled(model: Object3D): boolean {
  const { gl, camera, scene, invalidate } = useThree();
  const [ready, setReady] = useState<Object3D | null>(null);
  useEffect(() => {
    let off = false;
    gl.compileAsync(model, camera, scene)
      .catch(() => undefined)
      .finally(() => {
        if (off) return;
        setReady(model);
        invalidate();
      });
    return () => {
      off = true;
    };
  }, [gl, camera, scene, model, invalidate]);
  return ready === model;
}

function Glb({
  src,
  paintable,
  color,
  recolour,
  picked,
  spin,
  eyeLevel,
  onMeasured,
  extras,
  movable,
  onMove,
  onPick,
  onDrag,
  parts,
  lit = false,
  lamp,
}: SceneProps) {
  const gltf = useLoader(GLTFLoader, src, (loader) => gltfLoader(loader));
  const controls = useRef<OrbitControls | null>(null);
  const drag = useDrag(onDrag, 1000, controls);
  // A copy made from an STL takes the chosen colour, like the STL itself.
  const own = !paintable && (recolour !== undefined || parts !== undefined);
  const model = useMemo(() => {
    if (own) return recolourable(gltf.scene);
    // Its own copy (meshes shared): the loader caches one scene per file, and an object lives
    // in one scene only. Two viewers of one model (a product's preview and its text editor)
    // would otherwise share it, the second framing it with the first one's offset.
    // A 3MF printed in one colour takes the colour chosen in the shop, as an STL does; one
    // in several colours keeps its own (its parts are recoloured one by one, above).
    if (!paintable && !(color && oneColour(gltf.scene)))
      return gltf.scene.clone();
    const painted = markPaintable(gltf.scene.clone());
    paint(painted, color ?? STL_COLOUR);
    return painted;
  }, [gltf, paintable, color, own]);
  // A 3MF's parts in the customer's colours and the named parts' looks: the same meshes,
  // their own materials changed (glTF is in metres).
  const { invalidate } = useThree();
  useEffect(() => {
    wearPieces(model, picked);
    invalidate();
  }, [model, picked, invalidate]);
  useEffect(() => {
    if (!own) return;
    showLooks(model, { recolour, parts, lit, unit: 0.001 });
    invalidate();
  }, [model, own, recolour, parts, lit, invalidate]);
  useEffect(() => {
    // glTF is in metres; printing (and the estimate) works in millimetres.
    onMeasured?.(measure(model, 1000));
  }, [model, onMeasured]);
  const compiled = useCompiled(model);
  return (
    <Framed
      object={model}
      spin={spin}
      eyeLevel={eyeLevel}
      lit={lit}
      controlsRef={controls}
    >
      {compiled && (
        <primitive object={model} onClick={picker(onPick, 1000)} {...drag} />
      )}
      {/* glTF is in metres: the extras, in millimetres, shrink to match. */}
      <Extras
        extras={extras}
        scale={0.001}
        movable={movable}
        onMove={onMove}
        controls={controls}
        parts={parts}
        lit={lit}
      />
      <Lamp lamp={lamp} lit={lit} unit={0.001} />
    </Framed>
  );
}

/**
 * The piece's own light, with it on: it shines out of its face onto what is near (a frame,
 * the base). `unit`: scene units per millimetre; placed in the model's frame (Y up).
 */
function Lamp({
  lamp,
  lit,
  unit,
}: {
  lamp: ModelLamp | undefined;
  lit: boolean;
  unit: number;
}) {
  if (!lamp || !lit) return null;
  const out = lamp.reachMm * 0.35;
  const [x, y, z] = lamp.origin.map((v, i) => v + lamp.normal[i]! * out) as [
    number,
    number,
    number,
  ];
  const reach = lamp.reachMm * unit;
  return (
    <pointLight
      position={[x * unit, z * unit, -y * unit]}
      color={lamp.colour}
      intensity={LAMP_STRENGTH * reach * reach}
      decay={2}
    />
  );
}

/**
 * Text and logos on the model: given in the model file's frame (millimetres, Z up) and turned
 * upright as the model itself is (Y up), scaled to the scene's units.
 */
function Extras({
  extras,
  scale,
  movable,
  onMove,
  controls,
  parts,
  lit,
}: {
  extras: readonly ModelExtra[] | undefined;
  scale: number;
  movable: readonly MovableSlot[] | undefined;
  onMove: MoveExtra | undefined;
  controls: MutableRefObject<OrbitControls | null>;
  parts: PartLooks | undefined;
  lit: boolean;
}) {
  const { gl, invalidate } = useThree();
  const group = useRef<Group>(null);
  // The logo being dragged: from where, and how far it is now, along its face.
  // (Kept in a ref too: a quick press, move and let-go all come before the next render.)
  const [drag, showDrag] = useState<Drag | null>(null);
  const now = useRef<Drag | null>(null);
  const setDrag = useCallback((d: Drag | null) => {
    now.current = d;
    showDrag(d);
  }, []);
  useEffect(() => invalidate(), [extras, drag, invalidate]);
  // Made again where it was let go: no longer shifted.
  useEffect(() => {
    if (!now.current?.active) setDrag(null);
  }, [extras, setDrag]);
  // A finger on a logo drags it; anywhere else it still scrolls the page or turns the model.
  const held = useRef(false);
  useEffect(() => {
    const hold = (e: TouchEvent) => {
      if (held.current) e.preventDefault();
    };
    const el = gl.domElement;
    el.addEventListener('touchmove', hold, { passive: false });
    el.addEventListener('touchstart', hold, { passive: false });
    return () => {
      el.removeEventListener('touchmove', hold);
      el.removeEventListener('touchstart', hold);
    };
  }, [gl]);
  if (!extras?.length) return null;

  /** Where a pointer is on the logo's face (mm, its flat frame). */
  const onFace = (e: ThreeEvent<PointerEvent>, m: MovableSlot) => {
    if (!group.current) return null;
    const ray = e.ray
      .clone()
      .applyMatrix4(group.current.matrixWorld.clone().invert());
    const origin = new Vector3(...m.frame.origin);
    const out = new Vector3(...m.frame.out);
    // Seen from behind (the model turned round), it isn't there to be grabbed.
    if (ray.direction.dot(out) >= 0) return null;
    const hit = ray.intersectPlane(
      new Plane3().setFromNormalAndCoplanarPoint(out, origin),
      new Vector3(),
    );
    if (!hit) return null;
    hit.sub(origin);
    return {
      x: hit.dot(new Vector3(...m.frame.right)),
      y: hit.dot(new Vector3(...m.frame.up)),
    };
  };
  const handlers = (slotId: string | undefined) => {
    const m = onMove && movable?.find((one) => one.slotId === slotId);
    if (!m) return {};
    return {
      onPointerOver: () => {
        gl.domElement.style.cursor = 'grab';
      },
      onPointerOut: () => {
        gl.domElement.style.cursor = '';
      },
      onPointerDown: (e: ThreeEvent<PointerEvent>) => {
        const p = onFace(e, m);
        if (!p) return;
        e.stopPropagation();
        held.current = true;
        (e.target as Element).setPointerCapture(e.pointerId);
        // It stays still from now on: what is being arranged must not turn away.
        if (controls.current) {
          controls.current.enabled = false;
          controls.current.autoRotate = false;
        }
        setDrag({
          slotId: m.slotId,
          grip: { x: p.x - m.at.x, y: p.y - m.at.y },
          at: { x: m.at.x, y: m.at.y },
          active: true,
        });
      },
      onPointerMove: (e: ThreeEvent<PointerEvent>) => {
        const going = now.current;
        if (!going?.active || going.slotId !== m.slotId) return;
        const p = onFace(e, m);
        const to =
          p &&
          draggedTo(
            [p.x - going.grip.x, p.y - going.grip.y],
            m.room,
            m.reach,
            m.half,
          );
        if (!to) return;
        e.stopPropagation();
        setDrag({ ...going, at: { x: to[0], y: to[1] } });
      },
      onPointerUp: (e: ThreeEvent<PointerEvent>) => {
        held.current = false;
        const dropped = now.current;
        if (!dropped?.active) return;
        e.stopPropagation();
        if (controls.current) controls.current.enabled = true;
        if (dropped.at.x === m.at.x && dropped.at.y === m.at.y)
          return setDrag(null);
        setDrag({ ...dropped, active: false });
        onMove(m.slotId, { ...m.at, ...dropped.at });
      },
      onPointerCancel: () => {
        held.current = false;
        if (controls.current) controls.current.enabled = true;
        setDrag(null);
      },
    };
  };
  const shift = (slotId: string | undefined): [number, number, number] => {
    const m = movable?.find((one) => one.slotId === slotId);
    if (!m || drag?.slotId !== slotId) return [0, 0, 0];
    const [dx, dy] = [drag!.at.x - m.at.x, drag!.at.y - m.at.y];
    return m.frame.right.map((r, i) => r * dx + m.frame.up[i]! * dy) as [
      number,
      number,
      number,
    ];
  };
  // As a named part (a light panel pulled out with the product's own): hidden or moved with it.
  const at = (e: ModelExtra): [number, number, number] => {
    const moved = shift(e.slotId);
    const offset = e.part ? parts?.[e.part]?.offset : undefined;
    return offset
      ? [moved[0] + offset[0], moved[1] + offset[1], moved[2] + offset[2]]
      : moved;
  };
  return (
    <group ref={group} rotation={[-Math.PI / 2, 0, 0]} scale={scale}>
      {extras.map((e, i) =>
        e.part && parts?.[e.part]?.hidden ? null : e.look ? (
          <LookMesh
            key={i}
            extra={e}
            look={e.look}
            lit={lit}
            position={at(e)}
          />
        ) : (
          <mesh
            key={i}
            geometry={e.geometry}
            position={at(e)}
            {...handlers(e.slotId)}
          >
            <meshStandardMaterial
              color={new Color(e.color)}
              roughness={0.5}
              metalness={0.05}
            />
          </mesh>
        ),
      )}
    </group>
  );
}

/**
 * An extra shown with its face as a picture (a light panel): with the light off, the face's
 * colours under the room's light; on, the light through it exactly as worked out (unlit by
 * the scene, not tone mapped). The rest of it (edge, back) is plain plastic of its colour.
 */
function LookMesh({
  extra,
  look,
  lit,
  position,
}: {
  extra: ModelExtra;
  look: ExtraLook;
  lit: boolean;
  position: [number, number, number];
}) {
  const materials = useMemo(() => {
    const texture = (rgba: Uint8ClampedArray) => {
      const t = new DataTexture(
        new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength),
        look.width,
        look.height,
        RGBAFormat,
      );
      t.colorSpace = SRGBColorSpace;
      t.magFilter = LinearFilter;
      t.minFilter = LinearFilter;
      t.generateMipmaps = false;
      t.needsUpdate = true;
      return t;
    };
    const day = texture(look.day);
    const shine = texture(look.lit);
    // Its geometry carries no normals: shaded by its facets, as the shop's models are.
    const body = new MeshStandardMaterial({
      color: extra.color,
      roughness: 0.55,
      metalness: 0,
      flatShading: true,
    });
    return {
      day: [
        new MeshStandardMaterial({
          map: day,
          roughness: 0.55,
          metalness: 0,
          flatShading: true,
        }),
        body,
      ],
      lit: [new MeshBasicMaterial({ map: shine, toneMapped: false }), body],
      textures: [day, shine],
    };
  }, [look, extra.color]);
  useEffect(
    () => () => {
      for (const m of new Set([...materials.day, ...materials.lit]))
        m.dispose();
      for (const t of materials.textures) t.dispose();
    },
    [materials],
  );
  return (
    <mesh
      geometry={extra.geometry}
      position={position}
      material={lit ? materials.lit : materials.day}
    />
  );
}

interface Drag {
  slotId: string;
  /** Where it was grabbed, from its centre. */
  grip: { x: number; y: number };
  at: { x: number; y: number };
  active: boolean;
}

/**
 * A click on the model, as the dashboard places text: the spot and the face's outward
 * direction, back in the model file's frame (millimetres, Z up). `toMm`: the scene's units.
 */
function picker(onPick: ((pick: ModelPick) => void) | undefined, toMm: number) {
  if (!onPick) return undefined;
  return (e: ThreeEvent<MouseEvent>) => {
    // A drag to turn the model is not a click on it.
    if (e.delta > 4) return;
    const pick = pickOf(e, toMm);
    if (!pick) return;
    e.stopPropagation();
    onPick(pick);
  };
}

/** The spot under the pointer and the face's outward direction, in the model file's frame. */
function pickOf(
  e: ThreeEvent<MouseEvent> | ThreeEvent<PointerEvent>,
  toMm: number,
): ModelPick | null {
  if (!e.face) return null;
  const root = e.eventObject;
  const local = root.worldToLocal(e.point.clone());
  const normal = e.face.normal
    .clone()
    .transformDirection(e.object.matrixWorld)
    .transformDirection(root.matrixWorld.clone().invert())
    .normalize();
  // Y up (the scene) back to Z up (the file): x, y, z = x, -z, y.
  return {
    origin: [local.x * toMm, -local.z * toMm, local.y * toMm],
    normal: [normal.x, -normal.z, normal.y],
    triangles: () => fileTriangles(root, toMm),
  };
}

/**
 * Drag and drop on the model: pressing on it stops the turntable controls (the model holds
 * still), each move reports the spot under the pointer, letting go anywhere reports the last.
 */
function useDrag(
  onDrag: SceneProps['onDrag'],
  toMm: number,
  controls: MutableRefObject<OrbitControls | null>,
) {
  const last = useRef<ModelPick | null>(null);
  const active = useRef(false);
  useEffect(() => {
    if (!onDrag) return;
    const up = () => {
      if (!active.current) return;
      active.current = false;
      if (controls.current) controls.current.enabled = true;
      if (last.current) onDrag(last.current, true);
    };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [onDrag, controls]);
  if (!onDrag) return {};
  return {
    onPointerDown: (e: ThreeEvent<PointerEvent>) => {
      const pick = pickOf(e, toMm);
      if (!pick) return;
      e.stopPropagation();
      active.current = true;
      if (controls.current) controls.current.enabled = false;
      last.current = pick;
      onDrag(pick, false);
    },
    onPointerMove: (e: ThreeEvent<PointerEvent>) => {
      if (!active.current) return;
      const pick = pickOf(e, toMm);
      if (!pick) return;
      e.stopPropagation();
      last.current = pick;
      onDrag(pick, false);
    },
  };
}

/** Whether every mesh of a model is drawn in one colour (a one-colour print). */
function oneColour(model: Object3D): boolean {
  const colours = new Set<string>();
  model.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material])
      if (m && 'color' in m && m.color instanceof Color)
        colours.add(m.color.getHexString());
  });
  return colours.size === 1;
}

/** Every mesh's triangles under `root`, in the file's millimetres (Z up). */
function fileTriangles(root: Object3D, toMm: number): Float32Array {
  root.updateWorldMatrix(true, true);
  const toRoot = root.matrixWorld.clone().invert();
  const out: number[] = [];
  const p = new Vector3();
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const g: BufferGeometry = o.geometry;
    const pos = g.getAttribute('position');
    if (!pos) return;
    const m = toRoot.clone().multiply(o.matrixWorld);
    const index = g.getIndex();
    const count = index ? index.count : pos.count;
    for (let i = 0; i < count; i++) {
      p.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(m);
      // Y up (the scene) back to Z up (the file), as the pick itself.
      out.push(p.x * toMm, -p.z * toMm, p.y * toMm);
    }
  });
  return new Float32Array(out);
}

/** The studio's look (its reflections, true colours); `dim` with a piece's own light on. */
export function StudioLight({ dim = 1 }: { dim?: number }) {
  const { gl, scene, invalidate } = useThree();
  useEffect(() => {
    studioLook(gl, scene, 0.6 * dim);
    invalidate();
  }, [gl, scene, invalidate, dim]);
  return null;
}

/** The print plate the model stands on, in the theme's plate colour. */
export function Plate({ radius, y }: { radius: number; y: number }) {
  const { plate } = useSceneColors();
  // Only its top face, drawn from above: turned to look under the model, the plate is not
  // there, so the underside's details show.
  return (
    <mesh position={[0, y - radius * 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <circleGeometry args={[radius, 64]} />
      {/* The theme's colour as it is, whatever the lights: lit, it would vanish into the page. */}
      <meshBasicMaterial color={plate} side={FrontSide} toneMapped={false} />
    </mesh>
  );
}

/** Where the camera starts, in shares of its distance: a little to the side, or facing a face. */
const FROM_ABOVE = [0.75, 0.55, 0.9] as const;
const EYE_LEVEL = [0.35, 0.16, 0.98] as const;

/** Centres the model on the turntable and moves the camera back until all of it fits. */
function Framed({
  object,
  spin,
  eyeLevel = false,
  lit,
  controlsRef,
  children,
}: {
  object: Object3D;
  spin: boolean;
  eyeLevel?: boolean | undefined;
  lit: boolean;
  /** Where the turntable controls are kept, so a drag on the model can hold them still. */
  controlsRef?: MutableRefObject<OrbitControls | null>;
  children: React.ReactNode;
}) {
  const { camera, gl, invalidate } = useThree();
  const { center, radius, bottom } = useMemo(() => {
    const box = new Box3().setFromObject(object);
    const center = box.getCenter(new Vector3());
    return {
      center,
      radius: Math.max(box.getSize(new Vector3()).length() / 2, 1e-3),
      bottom: box.min.y - center.y,
    };
  }, [object]);

  useEffect(() => {
    if (!(camera instanceof PerspectiveCamera)) return;
    const distance = radius / Math.sin((camera.fov * Math.PI) / 360);
    const [x, y, z] = eyeLevel ? EYE_LEVEL : FROM_ABOVE;
    camera.position.set(distance * x, distance * y, distance * z);
    camera.near = distance / 100;
    camera.far = distance * 100;
    camera.updateProjectionMatrix();
    const controls = new OrbitControls(camera, gl.domElement);
    controls.enableDamping = true;
    controls.autoRotate = spin;
    controls.autoRotateSpeed = 1.2;
    controls.minDistance = radius * 1.2;
    controls.maxDistance = distance * 4;
    controls.addEventListener('change', () => invalidate());
    if (controlsRef) controlsRef.current = controls;
    // OrbitControls claims every touch; give vertical swipes back to the page so phones can
    // scroll past the viewer. Sideways drags still turn the model, two fingers still zoom.
    gl.domElement.style.touchAction = 'pan-y';
    let frame = 0;
    const tick = () => {
      controls.update();
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(frame);
      controls.dispose();
      if (controlsRef) controlsRef.current = null;
    };
  }, [camera, gl, invalidate, radius, spin, eyeLevel, controlsRef]);

  return (
    <>
      {/* In the dark room it would only be a grey disc. */}
      {!lit && <Plate radius={radius * 0.95} y={bottom} />}
      <group position={[-center.x, -center.y, -center.z]}>{children}</group>
    </>
  );
}

/** Size and volume in millimetres, for the dashboard's grams and hours suggestion. */
function measure(object: Object3D, toMm: number): ModelMeasurement {
  object.updateMatrixWorld(true);
  let volume = 0;
  object.traverse((child) => {
    if (!(child instanceof Mesh) || !(child.geometry instanceof BufferGeometry))
      return;
    const flat = child.geometry.index
      ? child.geometry.toNonIndexed()
      : child.geometry.clone();
    flat.applyMatrix4(child.matrixWorld);
    volume += meshVolume(flat.getAttribute('position').array);
    flat.dispose();
  });
  const box = new Box3().setFromObject(object);
  const size = box.getSize(new Vector3());
  // The scene is Y up; the file is Z up (x, y, z = x, -z, y).
  return {
    volumeMm3: volume * toMm ** 3,
    sizeMm: [size.x * toMm, size.y * toMm, size.z * toMm],
    box: {
      min: [box.min.x * toMm, -box.max.z * toMm, box.min.y * toMm],
      max: [box.max.x * toMm, -box.min.z * toMm, box.max.y * toMm],
    },
  };
}
