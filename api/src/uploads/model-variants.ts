import { Injectable, Logger } from '@nestjs/common';
import { MODEL_VARIANTS, modelVariantKey } from '@forgea/validation';
import { lightOf } from '../light-panels/product-light.js';
import { PrismaService } from '../database/prisma.service.js';
import { FileStorage } from './file-storage.js';
import { ModelOptimizer, ModelRefusedError } from './model-optimizer.js';

/** The copies that are 3D models; the still is made from the lite one. */
const MODELS = ['view', 'lite'] as const;
const RETRY_AFTER_MS = 24 * 60 * 60 * 1000;

/** True for the uploads that get compressed copies: STL, GLB and 3MF models. */
export const isModelKey = (key: string) => /\.(stl|glb|3mf)$/.test(key);

/** An STL has no colours of its own: the shop draws it in the product's (3D). */
const hasStill = (key: string) => !key.endsWith('.stl');

/** How the detailed copy was named before it was made as it is now. */
const oldViewKeys = (key: string) =>
  ['.view.glb', '.view2.glb'].map((end) => key.replace(/\.[a-z0-9]+$/, end));

/** Every file made from a model. */
export const modelCopies = (key: string): string[] => [
  ...MODEL_VARIANTS.map((v) => modelVariantKey(key, v)),
  ...oldViewKeys(key),
];

/**
 * Stores the compressed copies of an uploaded model next to it. Made right after the upload is
 * accepted; models uploaded before this existed get theirs the first time one is requested.
 */
@Injectable()
export class ModelVariants {
  private readonly logger = new Logger(ModelVariants.name);
  /** One run per copy at a time, however many visitors ask for it at once. */
  private readonly running = new Map<string, Promise<void>>();
  /**
   * Models whose file was refused (bad, hostile or too big), and when: asking for their copies
   * again fails at once for a day instead of re-running the work each time. A time-out or a
   * busy queue is not remembered: the next request tries again. Bounded; forgotten on restart.
   */
  private readonly failed = new Map<string, number>();

  constructor(
    private readonly storage: FileStorage,
    private readonly optimizer: ModelOptimizer,
    private readonly prisma: PrismaService,
  ) {}

  /** Makes the 3D copies of `originalKey` (an accepted model) unless they exist. */
  ensure(originalKey: string): Promise<void> {
    return this.once(originalKey, () => this.make(originalKey));
  }

  /** Makes a model's picture unless it exists, and the lite copy it is taken from. */
  still(originalKey: string): Promise<void> {
    if (!hasStill(originalKey))
      return Promise.reject(new Error('An STL has no colours to be shown in'));
    const key = modelVariantKey(originalKey, 'still');
    return this.once(key, async () => {
      if (await this.exists(key)) return;
      await this.ensure(originalKey);
      // The parts a light shines through look different from their filament.
      const product = await this.prisma.product.findFirst({
        where: { modelFileKey: originalKey },
        select: { light: true },
      });
      const still = await this.optimizer.still(
        () => readAll(this.storage, modelVariantKey(originalKey, 'lite')),
        lightOf(product?.light)?.glow ?? [],
      );
      await this.storage.put(key, still);
    });
  }

  /** Makes every copy a model is missing. */
  async complete(originalKey: string): Promise<void> {
    await this.ensure(originalKey);
    if (hasStill(originalKey)) await this.still(originalKey);
  }

  /** One run of `make` at a time for `key`, and none for a day after the file was refused. */
  private once(key: string, make: () => Promise<void>): Promise<void> {
    const failedAt = this.failed.get(key);
    if (failedAt !== undefined && Date.now() - failedAt < RETRY_AFTER_MS) {
      return Promise.reject(new Error('This model could not be compressed'));
    }
    let run = this.running.get(key);
    if (!run) {
      run = make()
        .catch((error: unknown) => {
          if (error instanceof ModelRefusedError) {
            if (this.failed.size >= 1000) {
              this.failed.delete(this.failed.keys().next().value!);
            }
            this.failed.set(key, Date.now());
          }
          throw error;
        })
        .finally(() => this.running.delete(key));
      this.running.set(key, run);
    }
    return run;
  }

  /**
   * Starts making the copies of a just-accepted upload and returns at once: the upload never
   * waits for it, and its bytes are read again from storage only when its turn comes. A model
   * that can't be compressed is only logged (the original still works), and anyone asking for
   * a copy meanwhile waits for this same run.
   */
  startInBackground(originalKey: string): void {
    this.behindTheScenes(originalKey, this.ensure(originalKey));
  }

  /** The same for a product's picture, once it is saved; `anew`: one it has is replaced. */
  pictureInBackground(originalKey: string, anew: boolean): void {
    if (!hasStill(originalKey)) return;
    const old = modelVariantKey(originalKey, 'still');
    this.behindTheScenes(
      originalKey,
      (anew ? this.storage.remove(old) : Promise.resolve()).then(() =>
        this.still(originalKey),
      ),
    );
  }

  private behindTheScenes(originalKey: string, work: Promise<void>): void {
    work.catch((error: unknown) => {
      this.logger.warn(
        `No compressed copies of ${originalKey}: ${(error as Error).message}`,
      );
    });
  }

  private async make(originalKey: string): Promise<void> {
    const missing: (typeof MODELS)[number][] = [];
    for (const variant of MODELS)
      if (!(await this.exists(modelVariantKey(originalKey, variant))))
        missing.push(variant);
    if (missing.length === 0) return;
    const extension = originalKey.slice(originalKey.lastIndexOf('.') + 1);
    const copies = await this.optimizer.variants(
      () => readAll(this.storage, originalKey),
      extension,
    );
    for (const variant of missing) {
      await this.storage.put(
        modelVariantKey(originalKey, variant),
        copies[variant],
      );
    }
    for (const old of oldViewKeys(originalKey)) await this.storage.remove(old);
  }

  private async exists(key: string): Promise<boolean> {
    const file = await this.storage.open(key);
    file?.stream.destroy();
    return file !== null;
  }
}

/** A stored file's bytes. */
async function readAll(storage: FileStorage, key: string): Promise<Uint8Array> {
  const file = await storage.open(key);
  if (!file) throw new Error('The original file is missing');
  const chunks: Buffer[] = [];
  for await (const chunk of file.stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}
