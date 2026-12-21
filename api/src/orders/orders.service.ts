import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { staffOrderedSummary } from '../light-panels/product-light.js';
import {
  type ChosenOption,
  ORDER_STATUS_FLOW,
  printProgress,
  type OrderListItem,
  type Page,
  type StaffOrder,
} from '@forgea/types';
import type { OrderCourierDto, OrderListQuery } from '@forgea/validation';
import { Prisma } from '../generated/prisma/client.js';
import { OrderCollect, type OrderStatus } from '../generated/prisma/enums.js';
import { toPage } from '../common/pagination/keyset.js';
import { Invoicing } from '../accounting/invoicing.service.js';
import { courierMoney, paidOn } from '../accounting/courier.js';
import { StoreSettingsService } from '../store-settings/store-settings.service.js';
import type { Measurement } from '../text-studio/text-studio.service.js';
import {
  OrdersRepository,
  runsOf,
  type StaffOrderRow,
} from './orders.repository.js';
import type { OrderedSlot } from '../text-studio/design-slots.js';

/** How many of an order's lines its row in the staff's list names. */
const LIST_ITEMS_SHOWN = 3;

@Injectable()
export class OrdersService {
  constructor(
    private readonly orders: OrdersRepository,
    private readonly invoicing: Invoicing,
    private readonly store: StoreSettingsService,
  ) {}

  counts(): Promise<Partial<Record<OrderStatus, number>>> {
    return this.orders.countByStatus();
  }

  async list(query: OrderListQuery): Promise<Page<OrderListItem>> {
    return toPage(await this.orders.list(query), (o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      status: o.status,
      customerEmail: o.user.email,
      customerName: o.customerName,
      // "2 × Twist vase, Keychain and 3 more"
      items: o.items
        .slice(0, LIST_ITEMS_SHOWN)
        .map((i) => ({ name: i.name, quantity: i.quantity })),
      moreItems: Math.max(0, o.items.length - LIST_ITEMS_SHOWN),
      total: o.total.toFixed(2),
      currencyCode: o.currencyCode,
      totalInCurrency: o.totalInCurrency.toString(),
      depositRequired: o.depositRequired.toFixed(2),
      depositPaid: o.depositPaid,
      prints: printProgress(o.items, runsOf(o)),
      createdAt: o.createdAt.toISOString(),
    }));
  }

  /** `withInvoices`: the caller may see invoices; otherwise they are left out, not just hidden. */
  async detail(id: string, withInvoices: boolean): Promise<StaffOrder> {
    const o = await this.orders.findForStaff(id);
    if (!o) throw new NotFoundException('Order not found');
    const [invoices, rules] = await Promise.all([
      this.invoicing.forOrder(id),
      this.store.orderRules(),
    ]);
    return {
      ...toStaffOrder(o),
      courier: courierMoney(o, paidOn(invoices), rules.courierKeepsFee),
      invoices: withInvoices ? invoices : null,
    };
  }

  /** What the courier collects and keeps, decided by the studio until the order is closed. */
  async saveCourier(id: string, dto: OrderCourierDto): Promise<void> {
    const order = await this.orders.findForStaff(id);
    if (!order) throw new NotFoundException('Order not found');
    const amount =
      dto.collect === OrderCollect.AMOUNT && dto.amount
        ? new Prisma.Decimal(dto.amount)
        : null;
    if (amount) {
      const unpaid = Prisma.Decimal.max(
        0,
        order.total.minus(paidOn(await this.invoicing.forOrder(id))),
      );
      if (amount.lte(0))
        throw new BadRequestException('Enter what the courier collects');
      if (amount.gt(unpaid))
        throw new BadRequestException(
          `Only $${unpaid.toFixed(2)} is still to be paid`,
        );
    }
    const saved = await this.orders.saveCourier(id, {
      collect: dto.collect,
      collectAmount: amount,
      courierKeepsFee: dto.keepsFee ?? null,
      selfDelivery: dto.selfDelivery ?? false,
    });
    if (!saved)
      throw new ConflictException(
        'This order is closed: it can no longer change',
      );
  }
}

function toStaffOrder(
  o: StaffOrderRow,
): Omit<StaffOrder, 'invoices' | 'courier'> {
  return {
    id: o.id,
    orderNumber: o.orderNumber,
    status: o.status,
    nextStatuses: [...ORDER_STATUS_FLOW[o.status]],
    paymentMethod: o.paymentMethod,
    customer: { name: o.customerName, email: o.user.email, phone: o.phone },
    delivery: o.delivery,
    rush: o.rush,
    city: o.city,
    addressLine: o.addressLine,
    deliveryNotes: o.deliveryNotes,
    items: o.items.map((i) => ({
      id: i.id,
      name: i.name,
      quantity: i.quantity,
      unitPrice: i.unitPrice.toFixed(2),
      lineTotal: i.lineTotal.toFixed(2),
      isCustom: i.isCustom,
      // A snapshot written at checkout: [{ group, value }].
      options: i.options as unknown as ChosenOption[],
      productSlug: i.product?.slug ?? null,
      design: staffDesign(i.id, i.design),
      // The 3MF it is made from (a quotation line, a request), or its product's.
      printProject:
        !i.design &&
        (i.printFile !== null || !!i.product?.modelFileKey?.endsWith('.3mf')),
      // Its product's sliced print files (a line with its own file prints from that one).
      printFiles:
        i.design || i.printFile !== null ? [] : (i.product?.printFiles ?? []),
      slots: ((i.slots as OrderedSlot[] | null) ?? []).map((s) => s.summary),
      light: staffOrderedSummary(i.light),
    })),
    priceBreakdown: (
      o.priceBreakdown as unknown as { label: string; amount: string }[]
    ).map((l) => ({ label: l.label, amount: l.amount })),
    total: o.total.toFixed(2),
    depositRequired: o.depositRequired.toFixed(2),
    depositPaid: o.depositPaid,
    currencyCode: o.currencyCode,
    exchangeRate: o.exchangeRate.toString(),
    totalInCurrency: o.totalInCurrency.toString(),
    depositInCurrency: o.depositInCurrency.toString(),
    history: o.statusHistory.map((h) => ({
      status: h.status,
      changedAt: h.changedAt.toISOString(),
      note: h.note,
      changedBy: h.changedBy?.email ?? null,
    })),
    prints: printProgress(o.items, runsOf(o)),
    customRequestNumber: o.customRequest?.requestNumber ?? null,
    createdAt: o.createdAt.toISOString(),
  };
}

/** A personalised piece as the studio prints it: how it reads, and one print file per colour. */
function staffDesign(
  itemId: string,
  snapshot: unknown,
): StaffOrder['items'][number]['design'] {
  const m = snapshot as Measurement | null;
  if (!m) return null;
  return {
    ...m.summary,
    itemId,
    files: m.colours.map((c) => ({ colour: c.label })),
  };
}
