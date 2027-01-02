import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  type EnvironmentVariables,
  isProduction,
} from '../config/environment.js';
import { PrismaService } from '../database/prisma.service.js';
import { ModelVariants } from './model-variants.js';

/**
 * After a release, makes the copies the shop's products are missing (a new kind of copy, or one
 * made a new way), one after another behind the scenes, so that no visitor waits for them. Only
 * on the servers: elsewhere a copy is made when it is first asked for.
 */
@Injectable()
export class ModelWarmUp implements OnApplicationBootstrap {
  private readonly logger = new Logger(ModelWarmUp.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly variants: ModelVariants,
    private readonly config: ConfigService<EnvironmentVariables, true>,
  ) {}

  onApplicationBootstrap(): void {
    const NODE_ENV = this.config.get('NODE_ENV', { infer: true });
    if (isProduction({ NODE_ENV })) void this.run();
  }

  async run(): Promise<void> {
    try {
      const products = await this.prisma.product.findMany({
        where: { active: true, modelFileKey: { not: null } },
        select: { modelFileKey: true },
        distinct: ['modelFileKey'],
        orderBy: { createdAt: 'desc' },
      });
      for (const { modelFileKey: key } of products)
        await this.variants.complete(key!).catch((error: unknown) => {
          this.logger.warn(`No copies of ${key}: ${String(error)}`);
        });
      this.logger.log(`Copies ready for ${products.length} models`);
    } catch (error) {
      this.logger.warn(`Could not make the models' copies: ${String(error)}`);
    }
  }
}
