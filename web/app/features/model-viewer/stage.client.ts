import {
  CanvasTexture,
  DirectionalLight,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  PCFShadowMap,
  PlaneGeometry,
  type Scene,
  type WebGLRenderer,
} from 'three';

/** Shadow map pixels a side: the shop's cards need fewer. */
const SHARP = { page: 2048, card: 1024 } as const;

/**
 * The light a product is photographed in: a key light that throws real shadows on the piece (the
 * chin on the neck, a relief on its plate), a rim light so dark filament keeps its outline, and
 * the soft shadow it stands in. Sized to the piece. The lights stand still while the camera goes
 * round, so its shadows are worked out once, not every frame: `changed()` when the piece does.
 */
export class Stage {
  private readonly key = new DirectionalLight('#fff6ec', 1.9);
  private readonly rim = new DirectionalLight('#ffffff', 0.9);
  private readonly floor = new Mesh(
    new PlaneGeometry(2, 2).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      color: '#000000',
    }),
  );

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly scene: Scene,
    sharpness: keyof typeof SHARP,
  ) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    this.key.castShadow = true;
    this.key.shadow.mapSize.setScalar(SHARP[sharpness]);
    this.key.shadow.radius = 3;
    this.floor.material.map = softSpot();
    this.floor.renderOrder = -1;
    scene.add(this.key, this.key.target, this.rim, this.floor);
  }

  /** Round a piece: its middle, its size and where it stands. `dim`: its own light is on. */
  around(
    middle: { x: number; y: number; z: number },
    size: { x: number; y: number; z: number },
    dim = 1,
  ): void {
    const r = Math.max(Math.hypot(size.x, size.y, size.z) / 2, 1e-6);
    const { x, y, z } = middle;
    this.key.position.set(x + r * 1.5, y + r * 2.6, z + r * 2.4);
    this.key.target.position.set(x, y, z);
    this.rim.position.set(x - r * 3, y + r * 2, z - r * 4);
    this.key.intensity = 1.9 * dim;
    this.rim.intensity = 0.9 * dim;
    const { shadow } = this.key;
    const c = shadow.camera;
    [c.left, c.right, c.bottom, c.top] = [-r, r, -r, r];
    [c.near, c.far] = [r * 0.5, r * 7];
    c.updateProjectionMatrix();
    // In the scene's own units: models come in millimetres and in metres.
    shadow.normalBias = (r * 2 * 2.5) / shadow.mapSize.x;
    shadow.bias = -0.0008;
    // Wider than the piece, or a wide one would hide the shadow it stands in.
    const spread = Math.min(size.x, size.z) * 0.35 + size.y * 0.12;
    this.floor.scale.set(size.x / 2 + spread, 1, size.z / 2 + spread);
    this.floor.position.set(x, y - size.y / 2 - r * 0.004, z);
    this.floor.material.opacity = 0.5 * dim;
    this.changed();
  }

  /** The piece looks different now: its shadows are worked out again. */
  changed(): void {
    this.renderer.shadowMap.needsUpdate = true;
  }

  dispose(): void {
    this.scene.remove(this.key, this.key.target, this.rim, this.floor);
    this.key.dispose();
    this.rim.dispose();
    this.floor.geometry.dispose();
    this.floor.material.map?.dispose();
    this.floor.material.dispose();
  }
}

/** Every solid part of a piece throws and takes shadows. */
export function shadowed(piece: Object3D): void {
  piece.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    o.castShadow = true;
    o.receiveShadow = true;
  });
}

/** Dark in the middle, gone at the rim. */
function softSpot(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(0,0,0,1)');
  g.addColorStop(0.45, 'rgba(0,0,0,0.62)');
  g.addColorStop(0.75, 'rgba(0,0,0,0.16)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new CanvasTexture(canvas);
}
