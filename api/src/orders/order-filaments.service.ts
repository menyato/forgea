import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { colourDistance } from '@forgea/text3d/light';
import {
  type OrderedLight,
  type OrderFilaments,
  type PrintFile,
  sameFilament,
  clientColourNames,
} from '@forgea/types';
import type { SaveOrderFilamentsDto } from '@forgea/validation';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import {
  OrderStatus,
  PrintJobStatus,
  StockMovementKind,
} from '../generated/prisma/enums.js';
import {
  type ReelMovement,
  StockRepository,
} from '../stock/stock.repository.js';
import { clientColoursOn } from '../stock/client-colours.js';
import { orderedLightOf, wantedName } from '../light-panels/product-light.js';

/** Reels may be picked or changed until the order is printed (it goes to Ready). */
const EDITABLE: readonly OrderStatus[] = [
  OrderStatus.PENDING,
  OrderStatus.AWAITING_DEPOSIT,
  OrderStatus.CONFIRMED,
  OrderStatus.IN_PRODUCTION,
];

/** Comparable names: "PLA Matte" → "PLAMATTE". */
const plain = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** A reel this near a panel's colour (Lab distance) is offered for it; farther, none is. */
const NEAR_LOOK = 25;

/** A reel on the shelf as picking one needs it. */
const REEL = {
  id: true,
  colour: true,
  hex: true,
  materialId: true,
  material: { select: { code: true, name: true } },
} as const;
type Reel = Prisma.StockItemGetPayload<{ select: typeof REEL }>;

/** The plastic a panel prints in (its white's): all its colours must be of it. */
const plasticOf = (material: Reel['material'] | undefined): string | null =>
  /PLA|PETG|ABS|ASA/.exec(
    plain(`${material?.code ?? ''} ${material?.name ?? ''}`),
  )?.[0] ?? null;

/** Shared with the product editor and 3MF prices (`@forgea/types`). */
export { sameFilament };

/**
 * The share of a 3MF line's grams that is the shop's own filament (0 to 1): all of it, less the
 * colours the client sends themselves, as the file splits them. A run weighed on the printer
 * weighs theirs too; only this share of it is ours to take.
 */
export function studioShare(file: PrintFile | null | undefined): number {
  const all = (file?.colours ?? []).reduce((n, c) => n + Number(c.grams), 0);
  if (!file || all <= 0) return 1;
  const ours = file.colours.reduce(
    (n, c) => (c.client ? n : n + Number(c.grams)),
    0,
  );
  return ours / all;
}

/**
 * Grams of a whole 3MF line (a run that printed all its colours) shared over the reels picked
 * for its colours, as the file splits them; whole grams that add up to `grams` (largest
 * remainders), one entry per reel. Empty when the line has no file or no picks. The colours the
 * client sends have no reel: pass only the shop's grams (`studioShare`).
 */
export function overPicks<R>(
  file: PrintFile | null | undefined,
  picks: readonly { colour: string; reel: R; id: string }[],
  grams: number,
): { reel: R; grams: number }[] {
  if (!file || picks.length === 0 || grams === 0) return [];
  const byReel = new Map<string, { reel: R; weight: number }>();
  for (const c of file.colours) {
    const pick = c.client
      ? undefined
      : picks.find((p) => p.colour === c.colour);
    if (!pick) continue;
    const entry = byReel.get(pick.id) ?? { reel: pick.reel, weight: 0 };
    entry.weight += Number(c.grams);
    byReel.set(pick.id, entry);
  }
  const all = [...byReel.values()];
  const total = all.reduce((n, e) => n + e.weight, 0);
  if (total <= 0) return [];
  const sign = Math.sign(grams);
  const whole = Math.abs(grams);
  const shares = all.map((e) => {
    const exact = (whole * e.weight) / total;
    return { reel: e.reel, grams: Math.floor(exact), rest: exact % 1 };
  });
  let left = whole - shares.reduce((n, s) => n + s.grams, 0);
  for (const s of [...shares].sort((a, b) => b.rest - a.rest)) {
    if (left <= 0) break;
    s.grams += 1;
    left -= 1;
  }
  return shares
    .filter((s) => s.grams > 0)
    .map((s) => ({ reel: s.reel, grams: sign * s.grams }));
}

/**
 * The reels an order's 3MF lines print from: each colour of the file, picked by the team from
 * the shelf before the order goes into production (it can't without one per colour), but the
 * colours the client sends themselves (`client` on the line's file: none of ours). Picked
 * after the stock was taken, the difference moves to the new reels as stock movements (what
 * the line took from each reel then matches the picks), and the line's unfinished print runs
 * follow. A line with its own light panel lists the colours its customer chose the same way;
 * their reels are kept on the panel as ordered (`OrderItem.light`), and change only until
 * its filament is taken.
 */
@Injectable()
export class OrderFilamentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stock: StockRepository,
  ) {}

  async get(orderId: string): Promise<OrderFilaments> {
    const order = await this.load(this.prisma, orderId);
    const reels = await this.prisma.stockItem.findMany({
      where: { active: true },
      select: REEL,
    });
    const lines = order.items.flatMap((item): OrderFilaments['lines'] => {
      if (!item.printFile) {
        const light = orderedLightOf(item.light);
        const line = light && this.panelLine(item, light, reels);
        return line ? [line] : [];
      }
      const file = item.printFile as unknown as PrintFile;
      return [
        {
          orderItemId: item.id,
          name: item.name,
          quantity: item.quantity,
          colours: file.colours.map((c) => {
            const type = c.type ?? null;
            // Their own filament: printed from what they send, nothing to pick.
            if (c.client)
              return {
                colour: c.colour,
                hex: c.hex,
                grams: new Prisma.Decimal(c.grams)
                  .times(item.quantity)
                  .toFixed(2),
                type,
                client: true as const,
                stockItemId: null,
                suggestedId: null,
              };
            const fits = reels.filter((r) => sameFilament(type, r.material));
            const same = (r: (typeof reels)[number]) =>
              plain(r.colour) === plain(c.colour);
            const suggested =
              fits.find((r) => same(r) && r.materialId === file.materialId) ??
              (type ? fits.find(same) : undefined) ??
              null;
            return {
              colour: c.colour,
              hex: c.hex,
              grams: new Prisma.Decimal(c.grams)
                .times(item.quantity)
                .toFixed(2),
              type,
              stockItemId:
                item.filaments.find((f) => f.colour === c.colour)
                  ?.stockItemId ?? null,
              suggestedId: suggested?.id ?? null,
            };
          }),
        },
      ];
    });
    return {
      editable: EDITABLE.includes(order.status),
      complete: lines.every((l) =>
        l.colours.every((c) => c.client || c.stockItemId),
      ),
      lines,
    };
  }

  /** A line's own light panel: the colours its customer chose, null when they chose none. */
  private panelLine(
    item: { id: string; name: string; quantity: number },
    light: OrderedLight,
    reels: readonly Reel[],
  ): OrderFilaments['lines'][number] | null {
    // A colour chosen for two of its places is one row, one reel.
    const chosen = light.filaments.filter(
      (f, i, all) =>
        f.wanted && all.findIndex((o) => o.wanted === f.wanted) === i,
    );
    if (chosen.length === 0) return null;
    const gramsOf = (wanted: string) =>
      light.filaments
        .filter((f) => f.wanted === wanted)
        .reduce((sum, f) => sum.plus(f.grams), new Prisma.Decimal(0));
    const white = light.filaments.find((f) => f.role === 'WHITE');
    const type = plasticOf(
      reels.find((r) => r.id === white?.stockItemId)?.material,
    );
    const fits = reels.filter(
      (r) => r.id !== white?.stockItemId && sameFilament(type, r.material),
    );
    return {
      orderItemId: item.id,
      name: item.name,
      quantity: item.quantity,
      panel: true,
      colours: chosen.map((f) => {
        const near = fits
          .flatMap((r) =>
            r.hex ? [{ r, d: colourDistance(r.hex, f.wanted!) }] : [],
          )
          .sort((a, b) => a.d - b.d)[0];
        return {
          colour: wantedName(f.wanted!),
          hex: f.wanted!,
          grams: gramsOf(f.wanted!).times(item.quantity).toFixed(2),
          type,
          // A reel no longer in use is picked again.
          stockItemId: reels.some((r) => r.id === f.stockItemId)
            ? f.stockItemId
            : null,
          suggestedId: near && near.d <= NEAR_LOOK ? near.r.id : null,
        };
      }),
    };
  }

  /** Refuses going into production while a 3MF line's or a panel's colour has no reel. */
  async requireComplete(orderId: string): Promise<void> {
    const { lines } = await this.get(orderId);
    for (const line of lines) {
      const missing = line.colours.filter((c) => !c.client && !c.stockItemId);
      if (missing.length)
        throw new BadRequestException(
          `Pick the reel for ${missing.map((c) => c.colour).join(', ')} of "${line.name}" first (Filaments, on the order)`,
        );
    }
  }

  async save(
    orderId: string,
    dto: SaveOrderFilamentsDto,
    actorId: string,
  ): Promise<OrderFilaments> {
    await this.prisma.$transaction(async (tx) => {
      // One change to an order's reels at a time (each moves stock).
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`filaments:${orderId}`}))`;
      const order = await this.load(tx, orderId);
      if (!EDITABLE.includes(order.status))
        throw new ConflictException(
          'This order is printed: its reels can no longer change',
        );
      for (const line of dto.lines) {
        const item = order.items.find((i) => i.id === line.orderItemId);
        if (!item)
          throw new BadRequestException(
            'That line is not one of this order’s 3MF lines',
          );
        if (!item.printFile) {
          await this.savePanel(tx, item, line);
          continue;
        }
        let file = item.printFile as unknown as PrintFile;
        // The colours the client sends themselves, when the form says: marked on the line's
        // file (what costs and production read), and their reels let go.
        if (line.clientColours) {
          const marked = clientColoursOn(file, line.clientColours);
          if (
            clientColourNames(marked).join('\n') !==
            clientColourNames(file).join('\n')
          ) {
            await tx.orderItem.update({
              where: { id: item.id },
              data: { printFile: marked as unknown as Prisma.InputJsonValue },
            });
            file = marked;
          }
          const theirs = clientColourNames(file);
          if (theirs.length > 0)
            await tx.orderItemFilament.deleteMany({
              where: { orderItemId: item.id, colour: { in: theirs } },
            });
        }
        for (const picked of line.colours) {
          const colour = file.colours.find((c) => c.colour === picked.colour);
          if (!colour)
            throw new BadRequestException(
              `"${item.name}" has no colour ${picked.colour}`,
            );
          if (colour.client)
            throw new BadRequestException(
              `The client sends the ${picked.colour} of "${item.name}": it prints from their filament`,
            );
          const reel = await tx.stockItem.findFirst({
            where: { id: picked.stockItemId, active: true },
            select: {
              colour: true,
              material: { select: { code: true, name: true } },
            },
          });
          if (!reel)
            throw new BadRequestException('Pick a reel that is in use');
          if (!sameFilament(colour.type, reel.material))
            throw new BadRequestException(
              `${picked.colour} is sliced for ${colour.type}: pick a ${colour.type} reel, not ${reel.material.name}`,
            );
          await tx.orderItemFilament.upsert({
            where: {
              orderItemId_colour: {
                orderItemId: item.id,
                colour: picked.colour,
              },
            },
            create: {
              orderItemId: item.id,
              colour: picked.colour,
              stockItemId: picked.stockItemId,
            },
            update: { stockItemId: picked.stockItemId },
          });
        }
        await this.follow(tx, order.orderNumber, item.id, actorId);
      }
    });
    return this.get(orderId);
  }

  /** The reels picked for the colours of a line's own light panel, kept on it as ordered. */
  private async savePanel(
    tx: Prisma.TransactionClient,
    item: { id: string; name: string; light: unknown },
    line: SaveOrderFilamentsDto['lines'][number],
  ): Promise<void> {
    const light = orderedLightOf(item.light);
    if (!light)
      throw new BadRequestException('That line has no colours to pick');
    if (line.clientColours?.length)
      throw new BadRequestException(
        'A light panel prints from our own filaments',
      );
    const active = await tx.stockItem.findMany({
      where: { active: true },
      select: REEL,
    });
    const white = light.filaments.find((f) => f.role === 'WHITE');
    const type = plasticOf(
      active.find((r) => r.id === white?.stockItemId)?.material,
    );
    const filaments = light.filaments.map((f) => {
      const picked =
        f.wanted &&
        line.colours.find((c) => c.colour === wantedName(f.wanted!));
      if (!picked || picked.stockItemId === f.stockItemId) return f;
      const reel = active.find((r) => r.id === picked.stockItemId);
      if (!reel) throw new BadRequestException('Pick a reel that is in use');
      if (!sameFilament(type, reel.material))
        throw new BadRequestException(
          `The panel prints in ${type}: pick a ${type} reel, not ${reel.material.name}`,
        );
      return {
        ...f,
        stockItemId: reel.id,
        name: reel.colour || picked.colour,
        hex: reel.hex ?? f.wanted!,
      };
    });
    if (filaments.every((f, i) => f === light.filaments[i])) return;
    const taken = await tx.stockMovement.count({
      where: { orderItemId: item.id, kind: StockMovementKind.ORDER },
    });
    if (taken > 0)
      throw new ConflictException(
        `The filament of "${item.name}" is taken already: move it to the right reel from its line in Filament stock`,
      );
    await tx.orderItem.update({
      where: { id: item.id },
      data: {
        light: { ...light, filaments } as unknown as Prisma.InputJsonValue,
      },
    });
  }

  /**
   * A line whose every colour has a reel: its unfinished print runs print from its main reel,
   * and once its stock was taken (it went into production) its takes are made again from the
   * picks, so a filament the shop once took from by mistake is left with nothing and can be
   * deleted.
   */
  private async follow(
    tx: Prisma.TransactionClient,
    orderNumber: string,
    orderItemId: string,
    actorId: string,
  ): Promise<void> {
    const item = await tx.orderItem.findUniqueOrThrow({
      where: { id: orderItemId },
      select: {
        quantity: true,
        printFile: true,
        filaments: {
          select: {
            colour: true,
            stockItemId: true,
            stockItem: {
              select: {
                colour: true,
                pricePerGram: true,
                material: { select: { code: true, pricePerGram: true } },
              },
            },
          },
        },
        stockMovements: {
          where: { kind: StockMovementKind.ORDER },
          select: { id: true },
        },
      },
    });
    const file = item.printFile as unknown as PrintFile;
    const picks = new Map(item.filaments.map((f) => [f.colour, f]));
    // The client's colours print from what they send: only ours have reels.
    const ours = file.colours.filter((c) => !c.client);
    if (!ours.every((c) => picks.has(c.colour))) return;
    // What the picks take from each reel, in whole grams as production takes them.
    const wanted = new Map<string, number>();
    let main: { id: string; grams: number } | null = null;
    for (const c of ours) {
      const grams = new Prisma.Decimal(c.grams)
        .times(item.quantity)
        .ceil()
        .toNumber();
      const reel = picks.get(c.colour)!.stockItemId;
      wanted.set(reel, (wanted.get(reel) ?? 0) + grams);
      if (!main || grams > main.grams) main = { id: reel, grams };
    }
    // Print runs not finished print from the reel that gives most (none of ours when the
    // client sends every colour).
    if (main || ours.length === 0)
      await tx.printJob.updateMany({
        where: {
          orderItemId,
          status: {
            in: [
              PrintJobStatus.QUEUED,
              PrintJobStatus.SCHEDULED,
              PrintJobStatus.PRINTING,
            ],
          },
        },
        data: { stockItemId: main?.id ?? null },
      });
    if (item.stockMovements.length === 0) return; // not taken yet: production takes it
    // Taken already: the line's takes are made again from the picks (the database lets this
    // transaction remove that line's own takes, nothing else), one per reel as production takes.
    const reels = new Map(item.filaments.map((f) => [f.stockItemId, f]));
    await tx.$executeRaw`SELECT set_config('forgea.repointing', 'order-filaments', true)`;
    await tx.stockMovement.deleteMany({
      where: { orderItemId, kind: StockMovementKind.ORDER },
    });
    await this.stock.recordOnReels(
      tx,
      [...wanted].map(([reel, grams]): ReelMovement => {
        const f = reels.get(reel)!;
        return {
          stockItemId: reel,
          kind: StockMovementKind.ORDER,
          grams: -grams,
          orderItemId,
          costPerGram:
            f.stockItem.pricePerGram ?? f.stockItem.material.pricePerGram,
          note: `Order ${orderNumber}`,
          createdById: actorId,
        };
      }),
    );
  }

  private async load(
    db: Prisma.TransactionClient | PrismaService,
    orderId: string,
  ) {
    const order = await db.order.findUnique({
      where: { id: orderId },
      select: {
        orderNumber: true,
        status: true,
        items: {
          where: {
            OR: [
              { printFile: { not: Prisma.DbNull } },
              { light: { not: Prisma.DbNull } },
            ],
          },
          orderBy: { id: 'asc' },
          select: {
            id: true,
            name: true,
            quantity: true,
            printFile: true,
            light: true,
            filaments: { select: { colour: true, stockItemId: true } },
          },
        },
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }
}
