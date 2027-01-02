import { Box3, type Object3D, PerspectiveCamera, Scene, Vector3 } from 'three';
import { cameraAt, framing } from '@forgea/types';
import { loadModel, paint, studioLook } from './model-assets.client';
import { renderer } from './three-console.client';
import { smoothed } from './smoothed';
import { shadowed, Stage } from './stage.client';

export interface PreparedModel {
  model: Object3D;
  center: Vector3;
  size: Vector3;
}

/**
 * Draws product models for the shop's cards. Browsers allow only a few WebGL contexts per
 * page (about 16), so every card shares this one: it renders a frame here and copies the
 * pixels into the card's own 2D canvas.
 */
export class ThumbnailRenderer {
  private readonly renderer = renderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  })({});
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(30, 4 / 3, 1, 10_000);
  private readonly stage: Stage;
  private readonly prepared = new Map<string, Promise<PreparedModel>>();

  constructor() {
    studioLook(this.renderer, this.scene, 0.6);
    this.stage = new Stage(this.renderer, this.scene, 'card');
  }

  /** Loads (once per model and colour) and measures a model for framing. */
  prepare(modelKey: string, color: string): Promise<PreparedModel> {
    const id = `${modelKey}|${color}`;
    let pending = this.prepared.get(id);
    if (!pending) {
      pending = loadModel(modelKey, 'lite').then((loaded) => {
        paint(loaded, color);
        const model = smoothed(loaded);
        const box = new Box3().setFromObject(model);
        shadowed(model);
        return {
          model,
          center: box.getCenter(new Vector3()),
          size: box.getSize(new Vector3()),
        };
      });
      pending.catch(() => this.prepared.delete(id));
      this.prepared.set(id, pending);
    }
    return pending;
  }

  /** Renders the model turned by `angle` (radians) into the card's canvas. */
  draw(target: HTMLCanvasElement, p: PreparedModel, angle: number): void {
    const { width, height } = target;
    if (width === 0 || height === 0) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;

    const from = framing(p, this.camera.fov, this.camera.aspect);
    const [x, y, z] = cameraAt(from, angle);
    this.camera.position.set(p.center.x + x, p.center.y + y, p.center.z + z);
    this.camera.near = from.distance / 100;
    this.camera.far = from.distance * 100;
    this.camera.lookAt(p.center);
    this.camera.updateProjectionMatrix();
    this.stage.around(p.center, p.size);

    this.scene.add(p.model);
    this.renderer.render(this.scene, this.camera);
    this.scene.remove(p.model);

    const ctx = target.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(this.renderer.domElement, 0, 0);
  }
}

let instance: ThumbnailRenderer | null = null;

/** The page's one renderer, created on first use. Throws when WebGL is unavailable. */
export function thumbnailRenderer(): ThumbnailRenderer {
  return (instance ??= new ThumbnailRenderer());
}
