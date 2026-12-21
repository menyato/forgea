import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { LightMode, LightPanelShape } from '@forgea/text3d/light';
import type {
  LightLogoChoice,
  LightPanelMeasure,
  LightPanelView,
  OrderedLight,
  ProductLightPanel,
} from '@forgea/types';
import type {
  LightChoiceDto,
  LightLogoPanelDto,
  LightPicturePanelDto,
} from '@forgea/validation';
import { LogosService } from '../text-studio/logos.service.js';
import { TextShaper } from '../text-studio/text-shaper.js';
import {
  LightPanelsRepository,
  type StoredPanel,
} from './light-panels.repository.js';
import {
  estimateOf,
  filamentsOf,
  lightOf,
  measureOf,
  panelExtra,
  previewMeasure,
  ROLES_ALLOWED,
  ROLES_NEEDED,
  shapeOf,
} from './product-light.js';

/** A gzipped layer map is far smaller than this, even for the largest panel. */
export const LIGHT_MAP_MAX_BYTES = 1024 * 1024;

/** A product as pricing a panel needs it. */
export interface PanelProduct {
  id: string;
  light: unknown;
  printParts: unknown;
}

/** A line's panel, priced: what it takes and what it changes in the product's print. */
export interface PricedPanel {
  /** Null: measured in the browser for a price check (not stored). */
  panelId: string | null;
  panel: ProductLightPanel;
  estimate: LightPanelMeasure;
  extra: { grams: string; printHours: string };
  logo: LightLogoChoice | null;
}

/**
 * A stored panel of this product, priced with today's settings; null when the product no
 * longer takes a panel (the line can't be bought as it is) or the panel is another product's.
 */
export function pricedPanel(
  product: PanelProduct,
  stored: Pick<StoredPanel, 'id' | 'productId' | 'logo' | 'measure'>,
): PricedPanel | null {
  const panel = lightOf(product.light)?.panel;
  const measure = measureOf(stored.measure);
  if (!panel || !measure || stored.productId !== product.id) return null;
  if (!panel.modes.includes(measure.mode)) return null;
  const estimate = estimateOf(panel, measure);
  return {
    panelId: stored.id,
    panel,
    estimate,
    extra: panelExtra(panel, product.printParts, estimate),
    logo: (stored.logo as LightLogoChoice | null) ?? null,
  };
}

/**
 * Customers' own light panels: a picture made into layers in their browser, or a logo inlaid
 * in flat colours, checked and measured in the text worker (never on the API's main thread),
 * stored once for their cart and order; and the print project of an ordered one.
 */
@Injectable()
export class LightPanelsService {
  constructor(
    private readonly panels: LightPanelsRepository,
    private readonly shaper: TextShaper,
    private readonly logos: LogosService,
  ) {}

  /** A picture's layer map (gzipped, made in the browser): checked, cleaned, measured, kept. */
  async picture(
    dto: LightPicturePanelDto,
    gz: Uint8Array | undefined,
  ): Promise<LightPanelView> {
    if (!gz || gz.length === 0)
      throw new BadRequestException('Choose a picture first');
    const { product, panel } = await this.offered(dto.productId, dto.mode);
    const shape = shapeOf(panel);
    const made = await this.shaper.light({
      task: 'light-map',
      shape,
      mode: dto.mode,
      gz: new Uint8Array(gz),
    });
    if ('problem' in made) throw new BadRequestException(made.problem);
    const row = await this.panels.create({
      productId: product.id,
      mode: dto.mode,
      map: made.gz ?? null,
      logo: null,
      shape,
      measure: made.measure,
    });
    return this.view(row, panel);
  }

  /** A logo (studio's or the customer's own) inlaid in flat colours: measured, kept. */
  async logo(dto: LightLogoPanelDto): Promise<LightPanelView> {
    const { product, panel, roles } = await this.offered(dto.productId, 'FLAT');
    const [found] = await this.logos.outlines([dto.logoId]);
    if (!found) throw new BadRequestException('Bring your logo again');
    const logo = found[1];
    if (dto.roles.length !== Math.max(1, logo.inks?.length ?? 0))
      throw new BadRequestException(
        'Choose a filament for each colour of your logo',
      );
    if (dto.roles.some((r) => !roles.includes(r)))
      throw new BadRequestException(
        'Choose among the filaments this light box offers',
      );
    const shape = shapeOf(panel);
    const made = await this.shaper.light({
      task: 'light-logo',
      shape,
      logo,
      roles: dto.roles,
      place: { ...dto.place },
    });
    if ('problem' in made) throw new BadRequestException(made.problem);
    const choice: LightLogoChoice = {
      logoId: dto.logoId,
      roles: dto.roles,
      place: { ...dto.place },
    };
    const row = await this.panels.create({
      productId: product.id,
      mode: 'FLAT',
      map: null,
      logo: choice,
      shape,
      measure: made.measure,
    });
    return this.view(row, panel);
  }

  /**
   * The customer's panel for a price check or a cart line: a stored panel of this product
   * (`panelId`), or, for a price check only, what the browser measured. Null: the shop's own
   * panel (or a product that takes none).
   */
  async forLine(
    product: PanelProduct,
    choice: LightChoiceDto | undefined,
    storedOnly: boolean,
  ): Promise<PricedPanel | null> {
    if (!choice) return null;
    const panel = lightOf(product.light)?.panel;
    if (!panel)
      throw new BadRequestException('This product takes no panel of your own');
    if (choice.panelId) {
      const stored = await this.panels.find(choice.panelId);
      const priced = stored && pricedPanel(product, stored);
      if (!priced) throw new BadRequestException('Make your panel again');
      return priced;
    }
    if (storedOnly) throw new BadRequestException('Make your panel again');
    const measure = previewMeasure(panel, {
      ...(choice.mode ? { mode: choice.mode } : {}),
      ...(choice.volumes ? { volumes: { ...choice.volumes } } : {}),
      ...(choice.swaps !== undefined ? { swaps: choice.swaps } : {}),
    });
    if (!measure) throw new BadRequestException('Make your panel again');
    const estimate = estimateOf(panel, measure);
    return {
      panelId: null,
      panel,
      estimate,
      extra: panelExtra(panel, product.printParts, estimate),
      logo: null,
    };
  }

  /** An ordered panel's print project (3MF): one body per filament, face down, ready to slice. */
  async project(light: OrderedLight, title: string): Promise<Uint8Array> {
    const stored = await this.panels.findWhole(light.panelId);
    if (!stored) throw new NotFoundException('This panel is not kept any more');
    const shape = stored.shape as unknown as LightPanelShape;
    const filaments = light.filaments.map((f) => ({
      role: f.role,
      name: f.name,
      hex: f.hex,
    }));
    const made =
      stored.mode === 'FLAT'
        ? await this.flatProject(stored, shape, filaments, title)
        : await this.shaper.lightProject({
            task: 'light-project',
            title,
            shape,
            filaments,
            mode: stored.mode as 'WHITE' | 'BLENDED',
            gz: new Uint8Array(stored.map ?? []),
          });
    if ('problem' in made) throw new BadRequestException(made.problem);
    return made.project;
  }

  private async flatProject(
    stored: NonNullable<
      Awaited<ReturnType<LightPanelsRepository['findWhole']>>
    >,
    shape: LightPanelShape,
    filaments: {
      role: OrderedLight['filaments'][number]['role'];
      name: string;
      hex: string;
    }[],
    title: string,
  ) {
    const choice = stored.logo as unknown as LightLogoChoice;
    const [found] = await this.logos.outlines([choice.logoId]);
    if (!found)
      throw new NotFoundException(
        'This panel\u2019s logo is not kept any more',
      );
    return this.shaper.lightProject({
      task: 'light-project',
      title,
      shape,
      filaments,
      mode: 'FLAT',
      logo: found[1],
      roles: choice.roles,
      place: choice.place,
    });
  }

  /** The product's panel, offered this way, with the filaments it needs on its reels. */
  private async offered(productId: string, mode: LightMode) {
    const product = await this.panels.productFor(productId);
    const panel = product ? lightOf(product.light)?.panel : null;
    if (!product || !panel)
      throw new NotFoundException('This product takes no panel of your own');
    if (!panel.modes.includes(mode))
      throw new BadRequestException(
        'This light box isn\u2019t made that way; choose another',
      );
    const roles = filamentsOf(product.lightFilaments).map((f) => f.role);
    if (ROLES_NEEDED[mode].some((r) => !roles.includes(r)))
      throw new BadRequestException(
        'This panel can\u2019t be made right now: its filament is missing',
      );
    return {
      product,
      panel,
      roles: roles.filter((r) => ROLES_ALLOWED[mode].includes(r)),
    };
  }

  private view(row: StoredPanel, panel: ProductLightPanel): LightPanelView {
    const measure = measureOf(row.measure)!;
    return {
      id: row.id,
      productId: row.productId,
      mode: measure.mode,
      measure: estimateOf(panel, measure),
      logo: (row.logo as LightLogoChoice | null) ?? null,
    };
  }
}
