import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type CheckoutResult,
  clientColourNames,
  type ClientFilamentMargin,
  type CustomRequestListItem,
  type CustomRequestView,
  CUSTOM_REQUEST_STATUS_LABELS,
  filamentToSend,
  isRequestExpired,
  type KeptRequestPrice,
  type Page,
  type PrintFile,
  type RequestEstimate,
  type RequestPrice,
  type ShelfColour,
  type StaffCustomRequest,
  withClientColours,
} from '@forgea/types';
import type {
  AcceptQuoteDto,
  CreateCustomRequestDto,
  CursorPageQuery,
  CustomRequestListQuery,
  EstimateRequestDto,
  QuoteCustomRequestDto,
  RequestPriceDto,
} from '@forgea/validation';
import { toPage } from '../common/pagination/keyset.js';
import { studioDay } from '../common/studio-day.js';
import {
  CustomRequestStatus,
  UploadPurpose,
} from '../generated/prisma/enums.js';
import { LeadsService } from '../leads/leads.service.js';
import { Notifications } from '../mail/notifications.service.js';
import { CheckoutService } from '../orders/checkout.service.js';
import { clientColoursOn } from '../stock/client-colours.js';
import { StockService } from '../stock/stock.service.js';
import { StoreSettingsService } from '../store-settings/store-settings.service.js';
import { UploadsService } from '../uploads/uploads.service.js';
import {
  CustomRequestsRepository,
  type RequestRow,
} from './custom-requests.repository.js';
import { adjustmentsOf, keptPrice, quoteAdjustments } from './kept-price.js';
import { RequestEstimator } from './request-estimator.js';

const DAY_MS = 86_400_000;
const CHANGED =
  'This request changed meanwhile. Reload the page to see where it stands.';

/**
 * "Make me something": the customer describes it (optionally with a file and an instant
 * estimate), the studio quotes, and accepting the quote creates the order. Every status
 * change goes through the repository's guarded updates; the database records the history.
 */
@Injectable()
export class CustomRequestsService {
  constructor(
    private readonly requests: CustomRequestsRepository,
    private readonly uploads: UploadsService,
    private readonly estimator: RequestEstimator,
    private readonly settings: StoreSettingsService,
    private readonly checkout: CheckoutService,
    private readonly notifications: Notifications,
    private readonly leads: LeadsService,
    private readonly stock: StockService,
  ) {}

  materials(): Promise<{ id: string; code: string; name: string }[]> {
    return this.requests.activeMaterials();
  }

  /**
   * The colours on the shelf (reels with filament left), one per material and name, for the
   * request form: what a customer can ask for today (never how much is left or its cost).
   */
  async shelfColours(): Promise<ShelfColour[]> {
    const seen = new Set<string>();
    return (await this.stock.filaments(studioDay()))
      .filter((f) => f.stockGrams > 0 && f.colour !== '')
      .filter((f) => {
        const key = `${f.material}\n${f.colour.toLowerCase()}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((f) => ({
        material: f.material,
        colour: f.colour,
        hex: f.swatchHex,
      }))
      .sort(
        (a, b) =>
          a.material.localeCompare(b.material) ||
          a.colour.localeCompare(b.colour),
      );
  }

  async estimate(
    dto: EstimateRequestDto,
    userId: string,
  ): Promise<{ estimate: RequestEstimate | null }> {
    const file = await this.ownFile(dto.fileKey, userId);
    return {
      estimate: await this.estimator.estimate(
        file,
        dto.materialId ?? null,
        dto.quantity,
        dto.clientColours ?? [],
      ),
    };
  }

  async create(
    dto: CreateCustomRequestDto,
    userId: string,
  ): Promise<CustomRequestView> {
    const materialId = dto.materialId ?? null;
    if (materialId && !(await this.requests.materialFor(materialId))) {
      throw new BadRequestException('That material is not available');
    }
    const file = dto.fileKey ? await this.ownFile(dto.fileKey, userId) : null;
    const { estimate, printFile } = file
      ? await this.estimator.assess(
          file,
          materialId,
          dto.quantity,
          dto.clientColours ?? [],
        )
      : { estimate: null, printFile: null };
    const created = await this.requests.create({
      userId,
      title: dto.title,
      description: dto.description,
      quantity: dto.quantity,
      materialId,
      colour: dto.colour ?? null,
      fileKey: file?.key ?? null,
      estimate: estimate && { low: estimate.low, high: estimate.high },
      printFile,
    });
    // It shows in the sales pipeline too, linked to the request.
    await this.leads.fromCustomRequest({
      id: created.id,
      requestNumber: created.requestNumber,
      title: created.title,
      description: created.description,
      customer: { id: userId, ...created.user },
    });
    this.notifications.alertStudio(
      `New custom request ${created.requestNumber}: ${created.title}`,
      [
        `${created.user.name ?? created.user.email} asked for "${created.title}" (${created.quantity} piece${created.quantity === 1 ? '' : 's'}).`,
        file ? 'A file is attached.' : 'No file attached.',
      ],
      `/admin/requests/${created.id}`,
    );
    // A sliced 3MF has its exact price: quoted at once, if the owner wants it so, and the
    // customer can order straight away (the quote email tells them). Not when they send some
    // of the filament: the studio checks that first.
    if (
      estimate?.exact &&
      (dto.clientColours ?? []).length === 0 &&
      (await this.settings.get()).requests.autoQuoteSlicedFiles
    ) {
      await this.quote(
        created.id,
        { price: estimate.price, note: AUTO_QUOTE_NOTE },
        null,
      );
      return this.mineOne(userId, created.requestNumber);
    }
    this.tellCustomer(created, CustomRequestStatus.SUBMITTED, null);
    return toView(created, await this.margin());
  }

  async mine(
    userId: string,
    query: CursorPageQuery,
  ): Promise<Page<CustomRequestView>> {
    const margin = await this.margin();
    return toPage(await this.requests.listMine(userId, query), (r) =>
      toView(r, margin),
    );
  }

  async mineOne(userId: string, number: string): Promise<CustomRequestView> {
    return toView(await this.findMine(userId, number), await this.margin());
  }

  /** The customer turns the quote down. */
  async decline(
    userId: string,
    number: string,
    note: string | undefined,
  ): Promise<CustomRequestView> {
    const r = await this.findMine(userId, number);
    if (r.status !== CustomRequestStatus.QUOTED) {
      throw new BadRequestException('Only a quote can be declined');
    }
    if (r.quotation) throw new ConflictException(answerThere(r.quotation));
    const view = await this.closed(
      r.id,
      [CustomRequestStatus.QUOTED],
      CustomRequestStatus.DECLINED,
      userId,
      note,
    );
    this.tellBoth(r, CustomRequestStatus.DECLINED, note, 'declined the quote');
    await this.leads.requestQuoteChanged(
      r.id,
      { kind: 'declined', number: r.requestNumber, reason: note ?? null },
      userId,
    );
    return view;
  }

  /** The customer withdraws a request the studio hasn't quoted yet. */
  async cancelMine(
    userId: string,
    number: string,
    note: string | undefined,
  ): Promise<CustomRequestView> {
    const r = await this.findMine(userId, number);
    if (r.status !== CustomRequestStatus.SUBMITTED) {
      throw new BadRequestException('Once quoted, decline the quote instead');
    }
    const view = await this.closed(
      r.id,
      [CustomRequestStatus.SUBMITTED],
      CustomRequestStatus.CANCELLED,
      userId,
      note,
    );
    this.tellBoth(
      r,
      CustomRequestStatus.CANCELLED,
      note,
      'withdrew the request',
    );
    return view;
  }

  /** Accepting creates the order (awaiting the deposit) and closes the request, together. */
  async accept(
    userId: string,
    number: string,
    dto: AcceptQuoteDto,
  ): Promise<CheckoutResult> {
    const r = await this.findMine(userId, number);
    if (isRequestExpired(r.status, r.quoteExpiresAt)) {
      throw new ConflictException(
        'This quote has expired. Ask us on WhatsApp for a new one.',
      );
    }
    // An accepted request still goes through checkout: a repeated submit (same key) gets
    // its order back, and any other is refused there, inside the order's transaction.
    if (r.quotation) throw new ConflictException(answerThere(r.quotation));
    const answerable =
      r.status === CustomRequestStatus.QUOTED ||
      r.status === CustomRequestStatus.ACCEPTED;
    if (!answerable || !r.quotedPrice) {
      throw new ConflictException('This request has no quote to accept');
    }
    // The price the customer saw must still be the quote (the studio may have re-quoted).
    if (!r.quotedPrice.equals(dto.quotedPrice)) {
      throw new ConflictException(
        'The studio updated this quote. Check the new price, then accept again.',
      );
    }
    const result = await this.checkout.acceptQuote(dto, userId, {
      id: r.id,
      requestNumber: r.requestNumber,
      title: r.title,
      quotedPrice: r.quotedPrice.toFixed(2),
      // The order is one line for the whole request: its file's grams for every piece, from
      // the studio's design when it is a 3MF (it prints from that), else the customer's.
      printFile: (() => {
        const figures = printFigures(r);
        return figures ? timesPieces(figures.file, r.quantity) : null;
      })(),
    });
    // Accepted now (a repeated submit gets its order back): its lead is won.
    if (r.status === CustomRequestStatus.QUOTED)
      await this.leads.requestQuoteChanged(
        r.id,
        {
          kind: 'accepted',
          number: r.requestNumber,
          orderNumber: result.orderNumber,
        },
        userId,
      );
    return result;
  }

  counts(): Promise<Partial<Record<CustomRequestStatus, number>>> {
    return this.requests.countByStatus();
  }

  async list(
    query: CustomRequestListQuery,
  ): Promise<Page<CustomRequestListItem>> {
    return toPage(await this.requests.list(query), (r) => ({
      id: r.id,
      requestNumber: r.requestNumber,
      status: r.status,
      expired: isRequestExpired(r.status, r.quoteExpiresAt),
      title: r.title,
      customerEmail: r.user.email,
      quotedPrice: r.quotedPrice?.toFixed(2) ?? null,
      hasFile: r.fileKey !== null,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  /** `withPricing`: the kept price, which shows the studio's costs (`pricing.manage`). */
  async detail(id: string, withPricing = false): Promise<StaffCustomRequest> {
    const r = await this.requests.findById(id);
    if (!r) throw new NotFoundException('Request not found');
    return toStaffView(r, withPricing, await this.margin());
  }

  /** How much more of their own filament to ask for (the owner's margin for a restart). */
  private async margin(): Promise<ClientFilamentMargin> {
    return (await this.settings.get()).requests;
  }

  /** Sends or replaces the quote; it stays open for the owner's number of days. */
  /** `actorId` null: the shop quoted it itself (a sliced file's exact price). */
  async quote(
    id: string,
    dto: Pick<QuoteCustomRequestDto, 'price' | 'note'>,
    actorId: string | null,
  ): Promise<StaffCustomRequest> {
    const { requests: rules } = await this.settings.get();
    const quoted = await this.requests.quote(id, actorId, {
      price: dto.price,
      note: dto.note ?? null,
      expiresAt: new Date(Date.now() + rules.quoteValidityDays * DAY_MS),
    });
    if (!quoted) await this.explainRefusal(id, 'quoted');
    const r = await this.detail(id);
    this.notifications.send('quoteReady', {
      to: r.customer.email,
      requestNumber: r.requestNumber,
      title: r.title,
      price: dto.price,
      note: dto.note ?? null,
      expiresAt: new Date(r.quote!.expiresAt),
    });
    this.notifications.whatsapp(r.customer.phone, {
      about: `Request ${r.requestNumber}, "${r.title}"`,
      update: `Your quote is ready: $${dto.price}. Accept it to place the order.`,
      path: `/requests/${r.requestNumber}`,
    });
    this.notifications.alertStudio(
      `Quote sent for ${r.requestNumber}: ${r.title}`,
      [`${r.customer.email} was quoted $${dto.price} for "${r.title}".`],
      `/admin/requests/${r.id}`,
    );
    await this.leads.requestQuoteChanged(
      r.id,
      { kind: 'sent', number: r.requestNumber, total: dto.price },
      actorId,
    );
    return r;
  }

  /**
   * The studio's design, while the request is open (waiting for a quote or quoted). A 3MF or STL
   * is the studio's own print file (a sliced 3MF's figures are the slicer's; others are
   * estimated from the volume): it prices the quote, as a product is priced, and the order prints
   * from it.
   */
  async attachDesign(
    id: string,
    file: { key: string; mimeType: string },
  ): Promise<StaffCustomRequest> {
    const r = await this.requests.findById(id);
    if (!r) throw new NotFoundException('Request not found');
    // Any 3D design prices like a product: a sliced 3MF by its own numbers, an unsliced 3MF
    // or an STL from its volume (in the request's material, else the shop's cheapest).
    const printFile = ['model/3mf', 'model/stl'].includes(file.mimeType)
      ? await this.estimator.designPrintFile(file.key, r.materialId)
      : null;
    if (!(await this.requests.setDesignPreview(id, file.key, printFile))) {
      await this.explainRefusal(id, 'given a design');
    }
    return this.detail(id);
  }

  /** The request priced by the shop's rules from its print figures, as the owner adjusts it. */
  async price(id: string, dto: RequestPriceDto): Promise<RequestPrice> {
    return (await this.priced(id, dto)).price;
  }

  /**
   * Keeps the price worked out (and how) for the request's quotation: a quotation line made
   * from the file that priced it starts at it, and the quotation shows its cost and profit.
   */
  async keepPrice(
    id: string,
    dto: RequestPriceDto,
    actorId: string,
  ): Promise<StaffCustomRequest> {
    const { price, fileKey } = await this.priced(id, dto);
    const kept: KeptRequestPrice = {
      ...price,
      adjustments: adjustmentsOf(dto),
      fileKey,
      keptAt: new Date().toISOString(),
      keptBy: await this.requests.nameOf(actorId),
    };
    if (!(await this.requests.setPricing(id, kept))) {
      await this.explainRefusal(id, 'priced');
    }
    return this.detail(id, true);
  }

  private async priced(
    id: string,
    dto: RequestPriceDto,
  ): Promise<{ price: RequestPrice; fileKey: string }> {
    const r = await this.requests.findById(id);
    if (!r) throw new NotFoundException('Request not found');
    const figures = printFigures(r);
    if (!figures) {
      throw new ConflictException(
        'This request has no 3D file to price from: add your design (3MF, STL or GLB), or quote by hand',
      );
    }
    // The colours the client sends themselves cost nothing.
    const q = await this.estimator.price(
      clientColoursOn(figures.file, dto.clientColours),
      r.quantity,
      quoteAdjustments(adjustmentsOf(dto)),
    );
    return {
      fileKey: figures.file.fileKey,
      price: { ...q, source: figures.source, sliced: figures.file.sliced },
    };
  }

  /** The studio closes a request it can't make (the note tells the customer why). */
  async cancel(
    id: string,
    note: string | undefined,
    actorId: string,
  ): Promise<StaffCustomRequest> {
    const done = await this.requests.close(
      id,
      [CustomRequestStatus.SUBMITTED, CustomRequestStatus.QUOTED],
      CustomRequestStatus.CANCELLED,
      actorId,
      note ?? null,
    );
    if (!done) await this.explainRefusal(id, 'cancelled');
    const r = await this.detail(id);
    this.notifications.send('requestStatus', {
      to: r.customer.email,
      requestNumber: r.requestNumber,
      title: r.title,
      status: r.status,
      note: note ?? null,
    });
    this.notifications.whatsapp(r.customer.phone, {
      about: `Request ${r.requestNumber}, "${r.title}"`,
      update: `Closed by the studio.${note ? ` ${note}` : ''}`,
      path: `/requests/${r.requestNumber}`,
    });
    this.notifications.alertStudio(
      `Request ${r.requestNumber} closed`,
      [
        `${r.requestNumber} "${r.title}" (${r.customer.email}) was closed by the studio.`,
        ...(note ? [`Note to the customer: ${note}`] : []),
      ],
      `/admin/requests/${r.id}`,
    );
    return r;
  }

  private async closed(
    id: string,
    from: CustomRequestStatus[],
    to: CustomRequestStatus,
    actorId: string,
    note: string | undefined,
  ): Promise<CustomRequestView> {
    if (!(await this.requests.close(id, from, to, actorId, note ?? null))) {
      throw new ConflictException(CHANGED);
    }
    const r = await this.requests.findById(id);
    if (!r) throw new NotFoundException('Request not found');
    return toView(r, await this.margin());
  }

  /** The customer's copy of a step: what it means for them, with the note if any. */
  private tellCustomer(
    r: Pick<RequestRow, 'requestNumber' | 'title'> & {
      user: { email: string; phone: string | null };
    },
    status: CustomRequestStatus,
    note: string | null,
  ): void {
    this.notifications.send('requestStatus', {
      to: r.user.email,
      requestNumber: r.requestNumber,
      title: r.title,
      status,
      note,
    });
    const label = CUSTOM_REQUEST_STATUS_LABELS[status];
    this.notifications.whatsapp(r.user.phone, {
      about: `Request ${r.requestNumber}, "${r.title}"`,
      update: `${label.title}. ${label.detail}${note ? ` ${note}` : ''}`,
      path: `/requests/${r.requestNumber}`,
    });
  }

  /** A step the customer took: their copy, and the studio's. */
  private tellBoth(
    r: RequestRow,
    status: CustomRequestStatus,
    note: string | undefined,
    what: string,
  ): void {
    this.tellCustomer(r, status, note ?? null);
    this.notifications.alertStudio(
      `${r.requestNumber}: the customer ${what}`,
      [
        `${r.user.name ?? r.user.email} ${what} for "${r.title}".`,
        ...(note ? [`Their note: ${note}`] : []),
      ],
      `/admin/requests/${r.id}`,
    );
  }

  private async explainRefusal(id: string, verb: string): Promise<never> {
    const r = await this.requests.findById(id);
    if (!r) throw new NotFoundException('Request not found');
    if (r.quotation && r.status === CustomRequestStatus.QUOTED)
      throw new ConflictException(
        `Quotation ${r.quotation.number} is this request's quote: change or cancel it there`,
      );
    throw new ConflictException(
      `A request that is ${r.status.toLowerCase()} can't be ${verb}`,
    );
  }

  private async findMine(userId: string, number: string): Promise<RequestRow> {
    const r = await this.requests.findMine(userId, number);
    if (!r) throw new NotFoundException('Request not found');
    return r;
  }

  private async ownFile(key: string, userId: string) {
    const { mimeType } = await this.uploads.requireOwn(
      key,
      UploadPurpose.CUSTOM_REQUEST_FILE,
      userId,
    );
    return { key, mimeType };
  }
}

const MODEL_FILE = /\.(stl|glb|3mf)$/;

/** The history note (and the customer's) of a quote the shop made from a sliced file. */
const AUTO_QUOTE_NOTE =
  'Priced from your sliced file: the grams and print time your slicer worked out.';

/** What a whole request takes: one piece's file numbers × its pieces. */
function timesPieces(p: PrintFile, pieces: number): PrintFile {
  const times = (v: string) => (Number(v) * pieces).toFixed(2);
  return {
    ...p,
    grams: times(p.grams),
    printHours: times(p.printHours),
    colours: p.colours.map((c) => ({ ...c, grams: times(c.grams) })),
  };
}

/** The customer answers the quotation itself. */
const answerThere = (q: { number: string }) =>
  `Quotation ${q.number} answers this request: open it to accept or decline it`;

const fileView = (key: string | null): CustomRequestView['file'] =>
  key ? { key, kind: MODEL_FILE.test(key) ? 'model' : 'image' } : null;

function toView(
  r: RequestRow,
  margin: ClientFilamentMargin,
): CustomRequestView {
  return {
    requestNumber: r.requestNumber,
    status: r.status,
    expired: isRequestExpired(r.status, r.quoteExpiresAt),
    title: r.title,
    description: r.description,
    quantity: r.quantity,
    material: r.material,
    colour: r.colour,
    file: fileView(r.fileKey),
    design: fileView(r.designPreviewKey),
    estimate:
      r.estimateLow && r.estimateHigh
        ? { low: r.estimateLow.toFixed(2), high: r.estimateHigh.toFixed(2) }
        : null,
    quote:
      r.quotedPrice && r.quotedAt && r.quoteExpiresAt
        ? {
            price: r.quotedPrice.toFixed(2),
            note: r.quoteNote,
            quotedAt: r.quotedAt.toISOString(),
            expiresAt: r.quoteExpiresAt.toISOString(),
          }
        : null,
    quotationNumber: r.quotation?.number ?? null,
    orderNumber: r.order?.orderNumber ?? null,
    // What they said they send of their own 3MF's colours (the quotation says it for its lines).
    clientFilament: r.printFile
      ? filamentToSend(r.printFile as unknown as PrintFile, r.quantity, margin)
      : [],
    history: r.statusHistory.map((h) => ({
      status: h.status,
      changedAt: h.changedAt.toISOString(),
      note: h.note,
    })),
    createdAt: r.createdAt.toISOString(),
  };
}

function toStaffView(
  r: RequestRow,
  withPricing: boolean,
  margin: ClientFilamentMargin,
): StaffCustomRequest {
  const figures = printFigures(r);
  return {
    ...toView(r, margin),
    id: r.id,
    customer: r.user,
    printFigures: figures && {
      source: figures.source,
      sliced: figures.file.sliced,
      grams: figures.file.grams,
      printHours: figures.file.printHours,
      // The colours the customer said they send, on our design too (by name).
      colours: withClientColours(figures.file, claimedColours(r)).colours,
    },
    pricing: withPricing ? keptPrice(r.pricing) : null,
  };
}

/** The colours of their own 3MF the customer said they send themselves. */
const claimedColours = (r: Pick<RequestRow, 'printFile'>): string[] =>
  r.printFile ? clientColourNames(r.printFile as unknown as PrintFile) : [];

/** The 3MF that prices a request and that its order prints: the studio's design, else the customer's. */
function printFigures(
  r: Pick<RequestRow, 'designPrintFile' | 'printFile'>,
): { source: 'design' | 'customer'; file: PrintFile } | null {
  if (r.designPrintFile)
    return {
      source: 'design',
      file: r.designPrintFile as unknown as PrintFile,
    };
  if (r.printFile)
    return { source: 'customer', file: r.printFile as unknown as PrintFile };
  return null;
}
