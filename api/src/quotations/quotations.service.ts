import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type CheckoutResult,
  type ClientFilamentMargin,
  filamentToSend,
  type Page,
  type PrintFile,
  type LinkedQuotations,
  type Permission,
  type QuotationContact,
  type QuotationLinkChoice,
  type ProductQuotations,
  type QuotationDetail,
  type QuotationTally,
  type QuotationListItem,
} from '@forgea/types';
import type {
  LinkedQuotationsQuery,
  LinkQuotationDto,
  QuotationListQuery,
  SaveQuotationDto,
} from '@forgea/validation';
import { QuotationLinkTokens } from '../authorization/quotation-link-tokens.js';
import { toPage } from '../common/pagination/keyset.js';
import { Prisma } from '../generated/prisma/client.js';
import {
  OrderStatus,
  QuotationStatus,
  Role,
} from '../generated/prisma/enums.js';
import { Notifications } from '../mail/notifications.service.js';
import { CheckoutService } from '../orders/checkout.service.js';
import { RequestQuotations } from '../custom-requests/request-quotations.js';
import { QuotationPrintFiles } from './quotation-print-files.js';
import { OrderStatusService } from '../orders/order-status.service.js';
import { LeadsService } from '../leads/leads.service.js';
import { StoreSettingsService } from '../store-settings/store-settings.service.js';
import {
  type QuotationData,
  type QuotationRow,
  QuotationsRepository,
} from './quotations.repository.js';
import { studioToday } from '../common/studio-day.js';

/** The discounted unit price, to the cent: what the order line gets once confirmed. */
const discountedUnit = (l: { unitPrice: string; discountPercent: string }) =>
  new Prisma.Decimal(l.unitPrice)
    .times(new Prisma.Decimal(100).minus(l.discountPercent))
    .div(100)
    .toDecimalPlaces(2)
    .toFixed(2);

/**
 * The line's total exactly as the order will compute it (the rounded unit price × quantity),
 * so the quotation the customer accepts and the order they are charged always agree.
 */
const lineTotal = (l: {
  quantity: number;
  unitPrice: string;
  discountPercent: string;
}) => new Prisma.Decimal(discountedUnit(l)).times(l.quantity);

const todayUtc = () => studioToday();

const NOT_FOUND = 'Quotation not found';

/**
 * Quotations (Odoo `sale.order` before confirmation): the team writes one for any email
 * address, sends it, and it is confirmed — by staff, or by the customer accepting it online —
 * into a normal order. The email carries a link that opens the quotation without an account;
 * accepting it needs one with that address (ordering always does). Every status change is
 * recorded by the database trigger, with who made it.
 */
@Injectable()
export class QuotationsService {
  constructor(
    private readonly quotations: QuotationsRepository,
    private readonly checkout: CheckoutService,
    private readonly notifications: Notifications,
    private readonly links: QuotationLinkTokens,
    private readonly store: StoreSettingsService,
    private readonly leads: LeadsService,
    private readonly orderStatus: OrderStatusService,
    private readonly printFiles: QuotationPrintFiles,
    private readonly requestQuotes: RequestQuotations,
  ) {}

  counts(): Promise<Partial<Record<QuotationStatus, number>>> {
    return this.quotations.countByStatus();
  }

  async list(query: QuotationListQuery): Promise<Page<QuotationListItem>> {
    return toPage(await this.quotations.list(query), toListItem);
  }

  contact(email: string): Promise<QuotationContact> {
    return this.quotations.contact(email);
  }

  /**
   * How often a product was quoted, overall and per variant (a quotation with lines in two of
   * its variants counts for each), and its latest quotations.
   */
  async forProduct(productId: string): Promise<ProductQuotations> {
    const [rows, sizes] = await Promise.all([
      this.quotations.forProduct(productId),
      this.quotations.sizesOfProduct(productId),
    ]);
    const tally = (list: readonly (typeof rows)[number][]): QuotationTally => {
      const n = (s: QuotationStatus) =>
        list.filter((q) => q.status === s).length;
      return {
        written: list.length,
        draft: n(QuotationStatus.DRAFT),
        // Sent: every one the customer got, whatever they answered.
        sent:
          n(QuotationStatus.SENT) +
          n(QuotationStatus.CONFIRMED) +
          n(QuotationStatus.DECLINED),
        accepted: n(QuotationStatus.CONFIRMED),
        declined: n(QuotationStatus.DECLINED),
        cancelled: n(QuotationStatus.CANCELLED),
      };
    };
    const of = (sizeId: string | null) =>
      rows.filter((q) => q.lines.some((l) => l.productSizeId === sizeId));
    const label = new Map(sizes.map((s) => [s.id, s.label]));
    const unsized = of(null);
    return {
      counts: tally(rows),
      variants: [
        ...sizes.map((s) => ({
          sizeId: s.id,
          label: s.label,
          counts: tally(of(s.id)),
        })),
        ...(sizes.length > 0 && unsized.length > 0
          ? [
              {
                sizeId: null,
                label: 'No variant chosen',
                counts: tally(unsized),
              },
            ]
          : []),
      ],
      recent: rows.slice(0, 10).map((q) => ({
        id: q.id,
        number: q.number,
        status: q.status,
        customer: q.customerName || q.customerEmail,
        variants: [
          ...new Set(
            q.lines.flatMap((l) =>
              l.productSizeId && label.has(l.productSizeId)
                ? [label.get(l.productSizeId)!]
                : [],
            ),
          ),
        ],
        total: q.total.toFixed(2),
        createdAt: q.createdAt.toISOString(),
        requestNumber: q.customRequest?.requestNumber ?? null,
      })),
    };
  }

  /** The team's view: with each line's 3MF. */
  async detail(id: string): Promise<QuotationDetail> {
    return this.shown(await this.require(id), true);
  }

  async create(
    dto: SaveQuotationDto,
    actorId: string,
  ): Promise<QuotationDetail> {
    const data = await this.prepare(dto);
    return this.shown(await this.quotations.create(data, actorId), true);
  }

  async update(id: string, dto: SaveQuotationDto): Promise<QuotationDetail> {
    await this.require(id);
    if (!(await this.quotations.update(id, await this.prepare(dto)))) {
      throw new ConflictException(
        'A confirmed or cancelled quotation can no longer change',
      );
    }
    // With the customer as a request's quote: its price and date there follow.
    await this.requestQuotes.changed(await this.require(id));
    return this.detail(id);
  }

  /** A lead's or custom request's quotations, and this customer's that are linked to nothing. */
  async linked(query: LinkedQuotationsQuery): Promise<LinkedQuotations> {
    const request = query.customRequestId
      ? await this.quotations.request(query.customRequestId)
      : null;
    const lead = query.leadId ? await this.quotations.lead(query.leadId) : null;
    if (!request && !lead) throw new NotFoundException('Nothing to link to');
    const emails = [
      ...new Set(
        request
          ? [request.user.email]
          : [lead!.email, ...(lead!.customer ? [lead!.customer.email] : [])],
      ),
    ];
    const leadId = lead?.id ?? request?.lead?.id;
    const requestId = request?.id ?? lead?.customRequest?.id;
    const [linked, others] = await Promise.all([
      this.quotations.linkedTo({
        OR: [
          ...(leadId ? [{ leadId }] : []),
          ...(requestId ? [{ customRequestId: requestId }] : []),
        ],
      }),
      this.quotations.linkedTo({
        customerEmail: { in: emails },
        leadId: null,
        customRequestId: null,
        status: { not: QuotationStatus.CANCELLED },
      }),
    ]);
    return { linked: linked.map(toListItem), others: others.map(toListItem) };
  }

  /** What it may be linked to: its customer's leads and requests the caller may see. */
  async linkChoices(
    id: string,
    permissions: readonly Permission[],
  ): Promise<QuotationLinkChoice[]> {
    const q = await this.require(id);
    const { leads, requests } = await this.quotations.linkChoices(
      q.customerEmail,
    );
    const said = (text: string) =>
      text.replace(/\s+/g, ' ').trim().slice(0, 60);
    return [
      ...(permissions.includes('leads.view')
        ? leads.map((l) => ({
            leadId: l.id,
            customRequestId: l.customRequest?.id ?? null,
            label: l.customRequest
              ? `Request ${l.customRequest.requestNumber} and its lead: ${said(l.message)}`
              : `Lead ${l.name}: ${said(l.message)}`,
          }))
        : []),
      ...(permissions.includes('requests.view')
        ? requests.map((r) => ({
            leadId: null,
            customRequestId: r.id,
            label: `Request ${r.requestNumber}: ${said(r.title)}`,
          }))
        : []),
    ];
  }

  /**
   * Links it to a lead or a custom request (or to nothing), whenever that is noticed: one the
   * customer already has moves what it is linked to, as sending it would have.
   */
  async link(
    id: string,
    dto: LinkQuotationDto,
    actorId: string,
  ): Promise<QuotationDetail> {
    const before = await this.require(id);
    if (before.status === QuotationStatus.CANCELLED)
      throw new ConflictException('A cancelled quotation is linked to nothing');
    const links = await this.linksOf(dto, before.customerEmail);
    if (
      before.customRequestId &&
      before.customRequestId !== links.customRequestId
    )
      await this.requestQuotes.withdrawn(id, actorId);
    await this.quotations.setLinks(id, links);
    const q = await this.require(id);
    if (q.status === QuotationStatus.SENT)
      await this.requestQuotes.sent(q, actorId);
    if (q.leadId && q.leadId !== before.leadId) {
      if (q.status === QuotationStatus.SENT)
        await this.leads.quotationChanged(
          q.leadId,
          { kind: 'sent', number: q.number, total: q.total.toFixed(2) },
          actorId,
        );
      if (q.status === QuotationStatus.CONFIRMED && q.order)
        await this.leads.quotationChanged(
          q.leadId,
          {
            kind: 'accepted',
            number: q.number,
            orderNumber: q.order.orderNumber,
          },
          actorId,
        );
    }
    return this.detail(id);
  }

  /**
   * The lead and request it is for, completed from each other: a request's own lead, a lead's own
   * request when it is the same customer's.
   */
  private async linksOf(
    dto: LinkQuotationDto,
    customerEmail: string,
  ): Promise<{ leadId: string | null; customRequestId: string | null }> {
    const lead = dto.leadId ? await this.quotations.lead(dto.leadId) : null;
    if (dto.leadId && !lead) throw new BadRequestException('Lead not found');
    if (dto.customRequestId) {
      const request = await this.quotations.request(dto.customRequestId);
      if (!request) throw new BadRequestException('Request not found');
      if (request.user.email !== customerEmail)
        throw new BadRequestException(
          `Request ${request.requestNumber} is ${request.user.email}'s: write the quotation to that address`,
        );
      return {
        customRequestId: request.id,
        leadId: lead?.id ?? request.lead?.id ?? null,
      };
    }
    return {
      leadId: lead?.id ?? null,
      customRequestId:
        lead?.customRequest?.user.email === customerEmail
          ? lead.customRequest.id
          : null,
    };
  }

  /**
   * Emails it, in full, to the address it was written for, with a link that needs no account;
   * a draft becomes "sent" (a sent one is sent again, e.g. after a change).
   */
  async send(id: string, actorId: string): Promise<QuotationDetail> {
    await this.require(id);
    // Sent only if it still can be (cancelled or confirmed a moment ago: refused, nothing
    // goes to the customer). A declined one goes out again (changed, usually): it is open to
    // them once more; a sent one is sent again.
    const open = await this.quotations.setStatus(
      id,
      [QuotationStatus.DRAFT, QuotationStatus.SENT, QuotationStatus.DECLINED],
      QuotationStatus.SENT,
      actorId,
      null,
    );
    if (!open)
      throw new ConflictException(
        'Only a draft, sent or declined quotation can be sent',
      );
    // As it is now: an edit saved a moment ago is what the customer reads.
    const q = await this.require(id);
    const [token, wording, store] = await Promise.all([
      this.links.issue(q.id, q.customerEmail, q.validUntil),
      this.store.quotationEmail(),
      this.store.get(),
    ]);
    const detail = toDetail(q, store.requests);
    this.notifications.send('quotationSent', {
      to: q.customerEmail,
      name: q.customerName,
      number: q.number,
      total: detail.total,
      validUntil: q.validUntil,
      lines: detail.lines,
      note: q.note,
      delivery: q.delivery,
      token,
      wording,
      whatsappPhone: store.whatsappPhone,
    });
    this.notifications.whatsapp(q.phone, {
      about: `Quotation ${q.number}`,
      update: `Ready for you: $${detail.total}. Open it to see every line and accept it.`,
      path: `/q/${token}`,
    });
    this.notifications.alertStudio(
      `Quotation ${q.number} sent`,
      [
        `Quotation ${q.number} ($${detail.total}) went to ${q.customerName} (${q.customerEmail}).`,
      ],
      `/admin/quotations/${q.id}`,
    );
    await this.requestQuotes.sent(q, actorId);
    if (q.leadId)
      await this.leads.quotationChanged(
        q.leadId,
        { kind: 'sent', number: q.number, total: detail.total },
        actorId,
      );
    return this.detail(id);
  }

  /** Staff confirm it (e.g. the customer said yes on the phone). */
  async confirm(id: string, actorId: string): Promise<CheckoutResult> {
    const q = await this.require(id);
    const result = await this.place(await this.withAccount(q), actorId, [
      QuotationStatus.DRAFT,
      QuotationStatus.SENT,
      QuotationStatus.DECLINED,
    ]);
    // The studio said yes for them: the order is confirmed at once, ready to print. One that
    // waits for its deposit keeps waiting (confirming it would record the deposit as paid).
    if (result.status !== OrderStatus.PENDING) return result;
    const placed = await this.require(id);
    if (!placed.orderId) return result;
    await this.orderStatus.change(
      placed.orderId,
      OrderStatus.CONFIRMED,
      actorId,
      `Confirmed by the studio with quotation ${q.number}`,
      { expected: OrderStatus.PENDING },
    );
    return { ...result, status: OrderStatus.CONFIRMED };
  }

  /**
   * The customer accepts it online. Only once it was sent to them: a draft (prices still being
   * worked out) is as invisible here as it is on their quotation page.
   */
  async accept(
    customerId: string,
    number: string,
    seen?: string,
  ): Promise<CheckoutResult> {
    const q = await this.quotations.findMine(customerId, number);
    if (!q || q.status === QuotationStatus.DRAFT) {
      throw new NotFoundException(NOT_FOUND);
    }
    refuseIfChanged(q, seen);
    return this.place({ ...q, customerId }, customerId, [QuotationStatus.SENT]);
  }

  /** The customer says no, from their account: the studio is told, the lead waits on the team. */
  async declineMine(
    customerId: string,
    number: string,
    reason: string | null,
  ): Promise<QuotationDetail> {
    const q = await this.quotations.findMine(customerId, number);
    if (!q || q.status === QuotationStatus.DRAFT) {
      throw new NotFoundException(NOT_FOUND);
    }
    return this.decline(q, customerId, reason);
  }

  /** The customer says no from the emailed link (no account needed: it commits them to nothing). */
  async declineByLink(
    token: string,
    reason: string | null,
  ): Promise<QuotationDetail> {
    const q = await this.fromLink(token);
    return this.decline(q, q.customerId, reason);
  }

  async mine(customerId: string, number: string): Promise<QuotationDetail> {
    const q = await this.quotations.findMine(customerId, number);
    if (!q || q.status === QuotationStatus.DRAFT) {
      throw new NotFoundException(NOT_FOUND);
    }
    return this.shown(q);
  }

  /** The emailed link: the quotation, for anyone holding the link. */
  async byLink(token: string): Promise<QuotationDetail> {
    return this.shown(await this.fromLink(token));
  }

  /**
   * Accepting from the emailed link. The signed-in account must have the address it was sent
   * to (the link alone proves nothing about who holds it); the quotation is then theirs.
   */
  async acceptByLink(
    token: string,
    userId: string,
    seen?: string,
  ): Promise<CheckoutResult> {
    const q = await this.fromLink(token);
    refuseIfChanged(q, seen);
    const user = await this.quotations.account(userId);
    if (
      !user ||
      user.disabledAt ||
      user.role !== Role.CUSTOMER ||
      user.email !== q.customerEmail
    ) {
      throw new ConflictException(
        `This quotation was sent to ${q.customerEmail}: sign in with that address to accept it`,
      );
    }
    if (q.customerId === null) {
      // Someone else may have linked it a moment ago; only then is it not ours to take.
      await this.quotations.linkCustomer(q.id, user.id);
    }
    const now = await this.require(q.id);
    if (now.customerId !== user.id) throw new NotFoundException(NOT_FOUND);
    return this.place({ ...now, customerId: user.id }, user.id, [
      QuotationStatus.SENT,
    ]);
  }

  async cancel(
    id: string,
    actorId: string,
    note: string | null,
  ): Promise<QuotationDetail> {
    const q = await this.require(id);
    if (q.status === QuotationStatus.CONFIRMED && q.orderId) {
      // A sales order: the order is cancelled, and the quotation with it. The order's own
      // rules apply (one already delivered can't be cancelled), and its emails tell the
      // customer.
      await this.orderStatus.change(
        q.orderId,
        OrderStatus.CANCELLED,
        actorId,
        note ?? undefined,
      );
      if (q.leadId)
        await this.leads.quotationChanged(
          q.leadId,
          { kind: 'cancelled', number: q.number },
          actorId,
        );
      return this.detail(id);
    }
    const done = await this.quotations.setStatus(
      id,
      [QuotationStatus.DRAFT, QuotationStatus.SENT, QuotationStatus.DECLINED],
      QuotationStatus.CANCELLED,
      actorId,
      note,
    );
    if (!done)
      throw new ConflictException('This quotation is already cancelled');
    await this.requestQuotes.withdrawn(id, actorId);
    // Withdrawn: the customer only hears of one they were sent.
    if (q.status !== QuotationStatus.DRAFT)
      this.notifications.send('quotationStatus', {
        to: q.customerEmail,
        name: q.customerName,
        number: q.number,
        status: QuotationStatus.CANCELLED,
      });
    if (q.status !== QuotationStatus.DRAFT)
      this.notifications.whatsapp(q.phone, {
        about: `Quotation ${q.number}`,
        update:
          'Withdrawn: it can no longer be accepted. Ask us for a new one.',
        path: '/',
      });
    this.notifications.alertStudio(
      `Quotation ${q.number} cancelled`,
      [`Quotation ${q.number} for ${q.customerEmail} was cancelled.`],
      `/admin/quotations/${q.id}`,
    );
    if (q.leadId)
      await this.leads.quotationChanged(
        q.leadId,
        { kind: 'cancelled', number: q.number },
        actorId,
      );
    return this.detail(id);
  }

  private async decline(
    q: QuotationRow,
    actorId: string | null,
    reason: string | null,
  ): Promise<QuotationDetail> {
    const done = await this.quotations.setStatus(
      q.id,
      [QuotationStatus.SENT],
      QuotationStatus.DECLINED,
      actorId,
      reason,
    );
    if (!done)
      throw new ConflictException(
        q.status === QuotationStatus.DECLINED
          ? 'You already declined this quotation'
          : 'This quotation can no longer be declined',
      );
    await this.requestQuotes.declined(q.id, actorId, reason);
    this.notifications.send('quotationStatus', {
      to: q.customerEmail,
      name: q.customerName,
      number: q.number,
      status: QuotationStatus.DECLINED,
    });
    this.notifications.whatsapp(q.phone, {
      about: `Quotation ${q.number}`,
      update:
        'Declined. Thank you for letting us know; tell us if a change would help.',
      path: '/',
    });
    this.notifications.alertStudio(
      `Quotation ${q.number} declined`,
      [
        `${q.customerName} (${q.customerEmail}) declined quotation ${q.number}.`,
        reason ? `Their reason: ${reason}` : 'They gave no reason.',
        q.leadId
          ? 'Its lead is waiting for you: mark it as lost, or keep it open.'
          : 'You can change it and send it again.',
      ],
      q.leadId ? `/admin/leads/${q.leadId}` : `/admin/quotations/${q.id}`,
    );
    if (q.leadId)
      await this.leads.quotationChanged(
        q.leadId,
        { kind: 'declined', number: q.number, reason },
        actorId,
      );
    return this.detail(q.id);
  }

  /** A valid link to a quotation that was sent, still for the address in the link. */
  private async fromLink(token: string): Promise<QuotationRow> {
    const claims = await this.links.verify(token);
    const q = claims && (await this.quotations.findById(claims.quotationId));
    if (
      !claims ||
      !q ||
      q.status === QuotationStatus.DRAFT ||
      q.customerEmail !== claims.email
    ) {
      throw new NotFoundException(
        'This link is not valid any more. Ask the studio to send the quotation again.',
      );
    }
    return q;
  }

  /** The order needs an account: the existing one for the address, or a new one. */
  private async withAccount(
    q: QuotationRow,
  ): Promise<QuotationRow & { customerId: string }> {
    if (q.customerId !== null) return { ...q, customerId: q.customerId };
    const existing = await this.quotations.customerByEmail(q.customerEmail);
    if (existing && existing.role !== Role.CUSTOMER) {
      throw new BadRequestException(
        'This address belongs to a team account, not a customer',
      );
    }
    const customerId =
      existing?.id ??
      (
        await this.quotations.createCustomer(
          q.customerEmail,
          q.customerName,
          q.phone,
        )
      ).id;
    await this.quotations.linkCustomer(q.id, customerId);
    // Read again: linking it changed it (its version), not its prices.
    return { ...(await this.require(q.id)), customerId };
  }

  private async place(
    q: QuotationRow & { customerId: string },
    actorId: string,
    openStatuses: QuotationStatus[],
  ): Promise<CheckoutResult> {
    const result = await this.placeOrder(q, actorId, openStatuses);
    if (q.leadId && q.status !== QuotationStatus.CONFIRMED)
      await this.leads.quotationChanged(
        q.leadId,
        { kind: 'accepted', number: q.number, orderNumber: result.orderNumber },
        actorId,
      );
    return result;
  }

  private placeOrder(
    q: QuotationRow & { customerId: string },
    actorId: string,
    openStatuses: QuotationStatus[],
  ): Promise<CheckoutResult> {
    if (q.status === QuotationStatus.CANCELLED) {
      throw new ConflictException('This quotation was cancelled');
    }
    if (q.status !== QuotationStatus.CONFIRMED && q.validUntil < todayUtc()) {
      throw new ConflictException(
        'This quotation has expired; ask the studio for a new date',
      );
    }
    return this.checkout.placeQuotation(
      {
        id: q.id,
        number: q.number,
        updatedAt: q.updatedAt,
        customerId: q.customerId,
        customerName: q.customerName,
        phone: q.phone,
        paymentMethod: q.paymentMethod,
        delivery: q.delivery,
        city: q.city,
        addressLine: q.addressLine,
        lines: q.lines.map((l) => ({
          id: l.id,
          productId: l.productId,
          description: withSize(l),
          quantity: l.quantity,
          unitPrice: discountedUnit({
            unitPrice: l.unitPrice.toFixed(2),
            discountPercent: l.discountPercent.toString(),
          }),
          isCustom: l.isCustom,
          printFile: l.printFile as PrintFile | null,
        })),
      },
      actorId,
      openStatuses,
    );
  }

  /** Checks the address, products, sizes and lead, and computes the total. */
  private async prepare(dto: SaveQuotationDto): Promise<QuotationData> {
    // Delivered only to an area on the studio's list (as the list writes it).
    if (dto.delivery) dto.city = await this.store.requireDeliveryArea(dto.city);
    const customer = await this.quotations.customerByEmail(dto.customerEmail);
    if (customer && customer.role !== Role.CUSTOMER) {
      throw new BadRequestException(
        'This address belongs to a team account, not a customer',
      );
    }
    if (customer?.disabledAt) {
      throw new BadRequestException('This customer account is switched off');
    }
    const productIds = [
      ...new Set(dto.lines.flatMap((l) => (l.productId ? [l.productId] : []))),
    ];
    if (
      (await this.quotations.productsForSale(productIds)) !== productIds.length
    ) {
      throw new BadRequestException(
        'One of the products does not exist or is studio only (never sold)',
      );
    }
    const halfSized = dto.lines.findIndex(
      (l) => [l.sizeXcm, l.sizeYcm, l.sizeZcm].filter(Boolean).length % 3 !== 0,
    );
    if (halfSized >= 0) {
      throw new BadRequestException(
        `Line ${halfSized + 1}: give all three sizes (width, depth, height) or none`,
      );
    }
    const links = await this.linksOf(dto, dto.customerEmail);
    // A variant chosen on a line must be its product's; one with its own sliced file gives the
    // line that file (as the catalog keeps it), unless the line has a file of its own.
    const variants = await this.quotations.sizesOf(
      dto.lines.flatMap((l) => (l.productSizeId ? [l.productSizeId] : [])),
    );
    const wrong = dto.lines.findIndex(
      (l) =>
        l.productSizeId !== undefined &&
        variants.get(l.productSizeId)?.productId !== l.productId,
    );
    if (wrong >= 0)
      throw new BadRequestException(
        `Line ${wrong + 1}: choose one of its product's variants`,
      );
    // A line made from a 3MF keeps what the file itself says, read again here.
    const printFiles = await Promise.all(
      dto.lines.map((l) =>
        l.printFileKey && l.printMaterialId
          ? this.printFiles.forLine(
              l.printFileKey,
              l.printMaterialId,
              links.customRequestId,
              l.clientColours,
            )
          : l.productSizeId
            ? ((variants.get(l.productSizeId)?.printFile ??
                null) as PrintFile | null)
            : null,
      ),
    );
    const total = dto.lines.reduce(
      (sum, l) => sum.plus(lineTotal(l)),
      new Prisma.Decimal(0),
    );
    return {
      customerId: customer?.id ?? null,
      customerEmail: dto.customerEmail,
      ...links,
      validUntil: new Date(dto.validUntil),
      note: dto.note ?? null,
      customerName: dto.customerName,
      phone: dto.phone,
      paymentMethod: dto.paymentMethod,
      delivery: dto.delivery,
      city: dto.delivery ? (dto.city ?? null) : null,
      addressLine: dto.delivery ? (dto.addressLine ?? null) : null,
      total: total.toFixed(2),
      lines: dto.lines.map((l, i) => ({
        productId: l.productId ?? null,
        productSizeId: l.productSizeId ?? null,
        description: l.description,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        discountPercent: l.discountPercent,
        isCustom: l.isCustom,
        sizeXcm: l.sizeXcm ?? null,
        sizeYcm: l.sizeYcm ?? null,
        sizeZcm: l.sizeZcm ?? null,
        printFile: printFiles[i]
          ? (printFiles[i] as unknown as Prisma.InputJsonValue)
          : Prisma.DbNull,
      })),
    };
  }

  /** The quotation as shown, with what the client sends us (by the owner's margin). */
  private async shown(q: QuotationRow, team = false): Promise<QuotationDetail> {
    return toDetail(q, (await this.store.get()).requests, team);
  }

  private async require(id: string): Promise<QuotationRow> {
    const q = await this.quotations.findById(id);
    if (!q) throw new NotFoundException(NOT_FOUND);
    return q;
  }
}

type LineRow = QuotationRow['lines'][number];

const sizeOf = (l: LineRow) =>
  l.sizeXcm && l.sizeYcm && l.sizeZcm
    ? {
        x: l.sizeXcm.toString(),
        y: l.sizeYcm.toString(),
        z: l.sizeZcm.toString(),
      }
    : null;

/** The order line keeps the size the customer agreed to, in its description. */
function withSize(l: LineRow): string {
  const size = sizeOf(l);
  return size
    ? `${l.description} (${size.x} × ${size.y} × ${size.z} cm)`
    : l.description;
}

function toListItem(q: QuotationRow): QuotationListItem {
  return {
    id: q.id,
    number: q.number,
    status: q.status,
    customer: {
      id: q.customer?.id ?? null,
      email: q.customerEmail,
      name: q.customer?.name ?? q.customerName,
    },
    total: q.total.toFixed(2),
    validUntil: q.validUntil.toISOString().slice(0, 10),
    expired:
      (q.status === QuotationStatus.DRAFT ||
        q.status === QuotationStatus.SENT) &&
      q.validUntil < todayUtc(),
    orderId: q.orderId,
    orderNumber: q.order?.orderNumber ?? null,
    createdAt: q.createdAt.toISOString(),
  };
}

/** The studio changed the quotation after the customer opened it: they must see it first. */
function refuseIfChanged(q: { updatedAt: Date }, seen: string | undefined) {
  if (seen && new Date(seen).getTime() !== q.updatedAt.getTime())
    throw new ConflictException(
      'The studio changed this quotation since you opened it. Check the new version, then accept it.',
    );
}

/**
 * `team`: the studio's view, with each line's 3MF; customers never get the file, only what of
 * it they send us (`margin`: how much more they are asked for).
 */
function toDetail(
  q: QuotationRow,
  margin: ClientFilamentMargin,
  team = false,
): QuotationDetail {
  return {
    ...toListItem(q),
    version: q.updatedAt.toISOString(),
    leadId: q.leadId,
    customRequestId: q.customRequestId,
    note: q.note,
    customerName: q.customerName,
    phone: q.phone,
    paymentMethod: q.paymentMethod,
    delivery: q.delivery,
    city: q.city,
    addressLine: q.addressLine,
    lines: q.lines.map((l) => ({
      id: l.id,
      productId: l.productId,
      productSizeId: l.productSizeId,
      variant: l.productSize?.label ?? null,
      description: l.description,
      quantity: l.quantity,
      unitPrice: l.unitPrice.toFixed(2),
      discountPercent: l.discountPercent.toString(),
      lineTotal: lineTotal({
        quantity: l.quantity,
        unitPrice: l.unitPrice.toFixed(2),
        discountPercent: l.discountPercent.toString(),
      }).toFixed(2),
      isCustom: l.isCustom,
      size: sizeOf(l),
      printFile: team ? (l.printFile as PrintFile | null) : null,
      clientFilament: filamentToSend(
        l.printFile as PrintFile | null,
        l.quantity,
        margin,
      ),
      // The line's own file, else its product's model: customers see its compressed copy.
      model:
        (l.printFile as PrintFile | null)?.fileKey ??
        l.product?.modelFileKey ??
        null,
    })),
    history: q.statusHistory.map((h) => ({
      status: h.status,
      changedAt: h.changedAt.toISOString(),
      note: h.note,
    })),
  };
}
