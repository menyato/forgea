import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  type Page,
  PRINT_JOB_FLOW,
  type PrintJobCounts,
  type PrintJobListItem,
  type DateRange,
  type ProductionResults,
  type PrintFile,
  type ProductRealCost,
} from '@forgea/types';
import type {
  CreatePrintJobDto,
  PrintJobListQuery,
  UpdatePrintJobDto,
} from '@forgea/validation';
import { toPage } from '../common/pagination/keyset.js';
import { studioShare } from '../orders/order-filaments.service.js';
import { PiecesRepository } from '../pieces/pieces.repository.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrintJobStatus } from '../generated/prisma/enums.js';
import { GoogleCalendar } from '../google/google-calendar.js';
import { ProductionEstimator } from '../stock/production-estimator.js';
import { between } from '../stock/stock.repository.js';
import { PrintRunEvents } from './print-run-events.js';
import {
  type NewPrintJob,
  type PrintJobChange,
  PrintJobsRepository,
  type PrintJobRow,
} from './print-jobs.repository.js';

const HOUR_MS = 3_600_000;
/**
 * Steps that put a job on a printer: it needs a printer and a reel first (no reel when all its
 * filament is the client's own).
 */
const ON_A_PRINTER: readonly PrintJobStatus[] = [
  PrintJobStatus.SCHEDULED,
  PrintJobStatus.PRINTING,
  PrintJobStatus.DONE,
];

/**
 * The production planner: one job per order line, made by itself when the order goes into
 * production, each on a chosen printer from a chosen reel. Finishing a job records what it
 * really took (grams, hours) and what that cost (filament, electricity, printer wear), and
 * moves the stock by the difference from the estimate. Scheduled jobs are mirrored on the
 * studio's Google Calendar; a calendar failure is logged and never undoes the change.
 */
@Injectable()
export class PrintJobsService {
  private readonly logger = new Logger(PrintJobsService.name);

  constructor(
    private readonly jobs: PrintJobsRepository,
    private readonly calendar: GoogleCalendar,
    private readonly estimator: ProductionEstimator,
    private readonly prisma: PrismaService,
    private readonly board: PiecesRepository,
    private readonly events: PrintRunEvents,
  ) {}

  async list(query: PrintJobListQuery): Promise<Page<PrintJobListItem>> {
    return toPage(await this.jobs.list(query), toItem);
  }

  async one(id: string): Promise<PrintJobListItem> {
    const job = await this.jobs.findById(id);
    if (!job) throw new NotFoundException('Print job not found');
    return toItem(job);
  }

  counts(): Promise<PrintJobCounts> {
    return this.jobs.counts();
  }

  async create(dto: CreatePrintJobDto): Promise<PrintJobListItem> {
    if (!(await this.jobs.orderExists(dto.orderId)))
      throw new NotFoundException('Order not found');
    if (
      dto.orderItemId &&
      !(await this.jobs.itemOfOrder(dto.orderId, dto.orderItemId))
    )
      throw new BadRequestException('That line is not in this order');
    // Only prints planned by themselves may start without an estimate.
    if (Number(dto.grams) <= 0)
      throw new BadRequestException('Grams it should take, more than 0');
    await this.checkChoices(dto.printerId, dto.stockItemId);
    const scheduled = dto.scheduledDate ? new Date(dto.scheduledDate) : null;
    if (scheduled && (!dto.printerId || !dto.stockItemId))
      throw new BadRequestException(
        'Choose the printer and the reel before scheduling it',
      );
    const job = await this.jobs.create(dto.requestKey, {
      orderId: dto.orderId,
      orderItemId: dto.orderItemId ?? null,
      printerId: dto.printerId ?? null,
      stockItemId: dto.stockItemId ?? null,
      quantity: dto.quantity,
      grams: dto.grams,
      hours: dto.hours,
      scheduledDate: scheduled,
      status: scheduled ? PrintJobStatus.SCHEDULED : PrintJobStatus.QUEUED,
    });
    return toItem(await this.syncCalendar(job));
  }

  async update(
    id: string,
    dto: UpdatePrintJobDto,
    actorId: string,
  ): Promise<PrintJobListItem> {
    const job = await this.jobs.findById(id);
    if (!job) throw new NotFoundException('Print job not found');
    const finished =
      job.status === PrintJobStatus.DONE ||
      job.status === PrintJobStatus.FAILED ||
      job.status === PrintJobStatus.CANCELLED;
    const planning =
      dto.printerId !== undefined ||
      dto.stockItemId !== undefined ||
      dto.quantity !== undefined ||
      dto.grams !== undefined ||
      dto.hours !== undefined;
    const actuals =
      dto.actualGrams !== undefined ||
      dto.actualHours !== undefined ||
      dto.goodPieces !== undefined ||
      dto.sparePieces !== undefined ||
      dto.actualKwh !== undefined ||
      dto.note !== undefined;
    if (finished && (planning || actuals || dto.scheduledDate !== undefined))
      throw new ConflictException('A finished job can no longer change');
    await this.checkChoices(dto.printerId, dto.stockItemId);

    const data: PrintJobChange = {};
    if (dto.printerId !== undefined) data.printerId = dto.printerId;
    if (dto.stockItemId !== undefined) data.stockItemId = dto.stockItemId;
    if (dto.quantity !== undefined) data.quantity = dto.quantity;
    if (dto.grams !== undefined) data.grams = dto.grams;
    if (dto.hours !== undefined) data.hours = dto.hours;
    if (dto.scheduledDate !== undefined) {
      data.scheduledDate =
        dto.scheduledDate === null ? null : new Date(dto.scheduledDate);
      // Putting a waiting job on the calendar schedules it; taking it off puts it back.
      if (job.status === PrintJobStatus.QUEUED && data.scheduledDate)
        data.status = PrintJobStatus.SCHEDULED;
      else if (
        job.status === PrintJobStatus.SCHEDULED &&
        data.scheduledDate === null
      )
        data.status = PrintJobStatus.QUEUED;
    }
    if (dto.status !== undefined && dto.status !== job.status) {
      if (!PRINT_JOB_FLOW[job.status].includes(dto.status))
        throw new BadRequestException(
          `A job that is ${job.status.toLowerCase()} can't become ${dto.status.toLowerCase()}`,
        );
      data.status = dto.status;
    }
    if (data.status && ON_A_PRINTER.includes(data.status)) {
      const printer = data.printerId ?? job.printerId;
      const reel = data.stockItemId ?? job.stockItemId;
      // The client's own filament (every colour of the line) comes off none of our reels.
      const theirs = clientsOwn(job);
      if (!printer || (!reel && !theirs))
        throw new BadRequestException(
          theirs
            ? 'Choose the printer first'
            : 'Choose the printer and the reel first',
        );
    }
    if (
      actuals &&
      data.status !== PrintJobStatus.DONE &&
      data.status !== PrintJobStatus.FAILED
    )
      throw new BadRequestException(
        'What it really took is entered when it finishes or fails',
      );
    if (
      data.status !== PrintJobStatus.DONE &&
      (dto.goodPieces !== undefined ||
        dto.sparePieces !== undefined ||
        dto.actualKwh !== undefined)
    )
      throw new BadRequestException(
        'Pieces and energy are entered when it is done',
      );
    if (data.status === PrintJobStatus.DONE) {
      if (dto.actualGrams === undefined || dto.actualHours === undefined)
        throw new BadRequestException(
          'Enter the grams and hours it really took to finish it',
        );
      const quantity = data.quantity ?? job.quantity;
      if (dto.goodPieces !== undefined && dto.goodPieces > quantity)
        throw new BadRequestException(
          `At most ${quantity} came out right; count extra ones as spare pieces`,
        );
      Object.assign(
        data,
        await this.costs(
          job,
          data,
          dto.actualGrams,
          dto.actualHours,
          dto.actualKwh,
        ),
      );
      data.goodPieces = dto.goodPieces ?? quantity;
      data.sparePieces = dto.sparePieces ?? 0;
    }
    if (data.status === PrintJobStatus.FAILED) {
      // What it used before failing is a real cost too: the grams entered, or the estimate.
      const printer = data.printerId ?? job.printerId;
      const reel = data.stockItemId ?? job.stockItemId;
      if (printer && (reel || clientsOwn(job))) {
        Object.assign(
          data,
          await this.costs(
            job,
            data,
            dto.actualGrams ?? job.grams.toString(),
            dto.actualHours ?? '0',
          ),
        );
        if (dto.actualHours === undefined) delete data.actualHours;
      } else if (dto.actualGrams !== undefined) {
        data.actualGrams = dto.actualGrams;
        data.finishedAt = new Date();
      }
    }
    if (dto.note !== undefined) data.note = dto.note;
    const updated = await this.jobs.update(
      id,
      job.status,
      data,
      actorId,
      // Missing pieces are printed again unless the team says not to.
      dto.reprint !== false &&
        (data.status === PrintJobStatus.DONE ||
          data.status === PrintJobStatus.FAILED),
    );
    if (!updated)
      throw new ConflictException(
        'Someone else just changed this job. Reload and try again.',
      );
    // An order line off the printer goes on the "Where it is" board (once per line).
    if (data.status === PrintJobStatus.DONE && job.orderItemId)
      await this.board.forOrderLine(job.orderItemId);
    const item = toItem(await this.syncCalendar(updated));
    // Its order follows (in production, ready); never blocks the run's own step.
    if (data.status)
      await this.events.changed({ orderId: job.orderId, actorId });
    return item;
  }

  /**
   * An order went into production: a job for each of its lines that has none, with the grams
   * and hours its product takes × its pieces, from the reel of its material and colour, on the
   * studio's printer when it has only one. Lines without a product (custom work) get a job
   * too, waiting for its reel and estimate. Never throws: a line that can't be planned is
   * logged and left for the team to add by hand.
   */
  /** Cancelled runs of an order taken off the studio's calendar (never throws). */
  async unscheduleCancelled(orderId: string): Promise<void> {
    try {
      for (const job of await this.jobs.cancelledOnCalendar(orderId))
        await this.syncCalendar(job);
    } catch (error) {
      this.logger.warn(`Unscheduling order ${orderId}: ${String(error)}`);
    }
  }

  async createForOrder(orderId: string): Promise<void> {
    try {
      const items = await this.jobs.itemsWithoutJobs(orderId);
      if (items.length === 0) return;
      const { estimate, parts } = await this.estimator.for(items);
      const printerId = await this.jobs.onlyPrinter();
      const jobs: NewPrintJob[] = [];
      for (const item of items) {
        const e = estimate(item);
        // Nothing printed in it (bought, put together): no run.
        if (e && Number(e.gramsPerUnit) === 0) continue;
        // A 3MF line prints from the reel picked for its biggest colour of ours; all of it
        // from the client's own filament, from none of our reels.
        const file = item.printFile as PrintFile | null;
        const ours = file?.colours.filter((c) => !c.client);
        const biggest = ours?.reduce<PrintFile['colours'][number] | null>(
          (a, c) => (a && Number(a.grams) >= Number(c.grams) ? a : c),
          null,
        );
        const picked = biggest
          ? item.filaments.find((f) => f.colour === biggest.colour)
          : undefined;
        const reel = picked
          ? picked.stockItemId
          : ours?.length === 0
            ? null
            : e
              ? await this.jobs.reelFor(
                  this.prisma,
                  e.materialId,
                  (e.colours?.[0]?.colour ?? e.colour).trim(),
                )
              : null;
        const line = {
          orderId,
          orderItemId: item.id,
          printerId,
          stockItemId: reel,
          quantity: item.quantity,
          grams: e
            ? new Prisma.Decimal(e.gramsPerUnit).times(item.quantity).toFixed(2)
            : '0',
          hours: e
            ? new Prisma.Decimal(e.hoursPerUnit).times(item.quantity).toFixed(2)
            : '0',
          scheduledDate: null,
          status: PrintJobStatus.QUEUED,
        };
        // Made in several prints (its base, its shade): a run for each, with its own grams,
        // hours and reel (its biggest colour's).
        const prints = e ? parts(item) : [];
        if (prints.length < 2) {
          jobs.push(line);
          continue;
        }
        const total = prints.reduce((n, p) => n + Number(p.grams), 0) || 1;
        for (const p of prints) {
          const main = p.takes.reduce((a, b) =>
            Number(b.grams) > Number(a.grams) ? b : a,
          );
          jobs.push({
            ...line,
            part: p.name.slice(0, 80),
            // Shares of what the line takes: together, exactly what the order took.
            grams: new Prisma.Decimal(line.grams)
              .times(Number(p.grams) / total)
              .toFixed(2),
            hours: new Prisma.Decimal(p.hours).times(item.quantity).toFixed(2),
            stockItemId:
              (await this.jobs.reelFor(
                this.prisma,
                main.materialId,
                main.colour,
              )) ?? reel,
          });
        }
      }
      await this.jobs.createForOrder(orderId, jobs);
    } catch (error) {
      this.logger.warn(`Print jobs for order ${orderId}: ${String(error)}`);
    }
  }

  /** The printer and reel chosen must exist and be in use. */
  private async checkChoices(
    printerId?: string,
    stockItemId?: string,
  ): Promise<void> {
    if (printerId && !(await this.jobs.activePrinter(printerId)))
      throw new BadRequestException('Choose a printer that is in use');
    if (stockItemId && !(await this.jobs.activeReel(stockItemId)))
      throw new BadRequestException('Choose a reel that is in stock');
  }

  /** What production made and lost over a period, and what waits on the shelf now. */
  async results(range: DateRange): Promise<ProductionResults> {
    const { start, end } = between(range);
    const r = await this.jobs.results(start, end);
    const d = (v: Prisma.Decimal | number, places = 2) =>
      new Prisma.Decimal(v).toFixed(places);
    return {
      range,
      runs: {
        done: r.totals.done,
        failed: r.totals.failed,
        cancelled: r.cancelled,
      },
      pieces: {
        good: r.totals.good,
        spare: r.totals.spare,
        lost: r.totals.lostPieces,
      },
      grams: { used: d(r.totals.gramsUsed, 0), lost: d(r.totals.gramsLost, 0) },
      hours: { printing: d(r.totals.hours, 1), lost: d(r.totals.hoursLost, 1) },
      electricityKwh: d(r.totals.kwh, 1),
      cost: {
        good: d(r.totals.costGood),
        lost: d(new Prisma.Decimal(r.totals.costLost).plus(r.studio.cost)),
      },
      studioFailures: { grams: r.studio.grams, cost: d(r.studio.cost) },
      printers: r.printers.map((p) => ({
        id: p.id,
        name: p.name,
        runs: p.runs,
        failed: p.failed,
        hours: d(p.hours, 1),
        kwh: d(p.kwh, 1),
        lostCost: d(p.lostCost),
      })),
      shelf: {
        pieces: r.shelf.pieces,
        value: d(r.shelf.value),
        added: r.moved.added,
        sold: r.moved.sold,
        usedOrScrapped: r.moved.usedOrScrapped,
        scrappedCost: d(r.moved.scrappedCost),
      },
    };
  }

  /** What a product's pieces really cost to print, from its finished runs. */
  async productCost(productId: string): Promise<ProductRealCost> {
    const [totals, taxRate] = await Promise.all([
      this.jobs.productTotals(productId),
      this.jobs.salesTaxRate(),
    ]);
    return realCostPerPiece(totals, taxRate);
  }

  /**
   * What a finished job cost, with today's prices: its filament (grams × the material's price
   * per gram), its electricity (hours × the printer's watts, at the shop's rate per kWh) and
   * the printer's wear (hours × its price over its life hours).
   */
  private async costs(
    job: PrintJobRow,
    data: PrintJobChange,
    actualGrams: string,
    actualHours: string,
    /** What the printer or a plug meter reported, instead of watts × hours. */
    measuredKwh?: string,
  ): Promise<PrintJobChange> {
    const reelId = data.stockItemId ?? job.stockItemId;
    const printerId = data.printerId ?? job.printerId!;
    const [pricePerGram, printer, rate] = await Promise.all([
      this.pricePerGram(reelId, job.orderItemId),
      this.prisma.printer.findUniqueOrThrow({ where: { id: printerId } }),
      this.jobs.electricityPerKwh(),
    ]);
    const grams = new Prisma.Decimal(actualGrams);
    const hours = new Prisma.Decimal(actualHours);
    const kwh =
      measuredKwh !== undefined
        ? new Prisma.Decimal(measuredKwh)
        : hours.times(printer.watts).div(1000);
    const wearPerHour =
      printer.priceUsd && printer.lifeHours
        ? printer.priceUsd.div(printer.lifeHours)
        : new Prisma.Decimal(0);
    return {
      actualGrams,
      actualHours,
      finishedAt: new Date(),
      materialCost: grams.times(pricePerGram).toFixed(2),
      electricityKwh: kwh.toFixed(3),
      electricityCost: kwh.times(rate ?? 0).toFixed(2),
      wearCost: hours.times(wearPerHour).toFixed(2),
    };
  }

  /**
   * What a gram of this run costs: a 3MF line's colours each at its picked reel's price,
   * averaged by the file's grams; otherwise the reel's own price (its spools), else its
   * material's.
   */
  private async pricePerGram(
    reelId: string | null,
    orderItemId: string | null,
  ): Promise<Prisma.Decimal> {
    const own = (r: {
      pricePerGram: Prisma.Decimal | null;
      material: { pricePerGram: Prisma.Decimal };
    }) => r.pricePerGram ?? r.material.pricePerGram;
    const price = {
      pricePerGram: true,
      material: { select: { pricePerGram: true } },
    } as const;
    const line = orderItemId
      ? await this.prisma.orderItem.findUnique({
          where: { id: orderItemId },
          select: {
            printFile: true,
            filaments: {
              select: { colour: true, stockItem: { select: price } },
            },
          },
        })
      : null;
    const file = line?.printFile as PrintFile | null | undefined;
    // All of it the client's own filament: none of it is ours to pay for.
    if (studioShare(file) === 0) return new Prisma.Decimal(0);
    if (file && line && line.filaments.length > 0) {
      let grams = new Prisma.Decimal(0);
      let cost = new Prisma.Decimal(0);
      for (const c of file.colours) {
        // The client's own filament weighs on the printer but costs us nothing.
        if (c.client) {
          grams = grams.plus(c.grams);
          continue;
        }
        const reel = line.filaments.find((f) => f.colour === c.colour);
        if (!reel) continue;
        grams = grams.plus(c.grams);
        cost = cost.plus(
          new Prisma.Decimal(c.grams).times(own(reel.stockItem)),
        );
      }
      if (grams.gt(0)) return cost.div(grams);
    }
    if (!reelId) throw new BadRequestException('Choose the reel first');
    return own(
      await this.prisma.stockItem.findUniqueOrThrow({
        where: { id: reelId },
        select: price,
      }),
    );
  }

  /** On the calendar while scheduled or printing with a date; off once finished or cancelled. */
  /** Calendar syncs in progress, one queue per job (this API runs as one process). */
  private readonly syncing = new Map<string, Promise<unknown>>();

  /**
   * Mirrors a job on the calendar, one sync at a time per job, each from the job as it is
   * then: two quick changes can't both create an event, nor leave a finished job on it.
   */
  private syncCalendar(job: PrintJobRow): Promise<PrintJobRow> {
    const before = this.syncing.get(job.id) ?? Promise.resolve();
    const run = before
      .catch(() => undefined)
      .then(async () =>
        this.syncNow((await this.jobs.findById(job.id)) ?? job),
      );
    this.syncing.set(job.id, run);
    void run
      .finally(() => {
        if (this.syncing.get(job.id) === run) this.syncing.delete(job.id);
      })
      .catch(() => undefined);
    return run;
  }

  private async syncNow(job: PrintJobRow): Promise<PrintJobRow> {
    const onCalendar =
      job.scheduledDate !== null &&
      (job.status === PrintJobStatus.SCHEDULED ||
        job.status === PrintJobStatus.PRINTING);
    try {
      if (onCalendar) {
        const start = job.scheduledDate!;
        const what = job.orderItem?.name ?? 'print';
        const eventId = await this.calendar.upsert(job.calendarEventId, {
          summary: `Print ${job.order.orderNumber} · ${what} · ${job.printer?.name ?? ''}`,
          description: `${job.quantity} × ${what}: about ${job.grams.toString()} g of ${
            job.stockItem
              ? `${job.stockItem.material.code} ${job.stockItem.colour}`
              : 'filament'
          }, ${job.hours.toString()} h.`,
          start,
          end: new Date(start.getTime() + Number(job.hours) * HOUR_MS),
        });
        if (eventId !== job.calendarEventId) {
          await this.jobs.setCalendarEvent(job.id, eventId);
          return { ...job, calendarEventId: eventId };
        }
      } else if (job.calendarEventId) {
        await this.calendar.remove(job.calendarEventId);
        await this.jobs.setCalendarEvent(job.id, null);
        return { ...job, calendarEventId: null };
      }
    } catch (error) {
      this.logger.warn(
        `Calendar sync failed for job ${job.id}: ${String(error)}`,
      );
    }
    return job;
  }
}

type Amount = string | number | Prisma.Decimal;

/** Totals over a product's finished runs, per piece printed. */
export function realCostPerPiece(
  t: {
    done: number;
    failed: number;
    pieces: number;
    grams: Amount;
    hours: Amount;
    material: Amount;
    electricity: Amount;
    wear: Amount;
    /** What customers paid for the pieces: after discounts, tax included. */
    sold: Amount;
  },
  taxRatePercent: Amount | null = null,
): ProductRealCost {
  const per = (v: Amount, places = 2) =>
    new Prisma.Decimal(v).div(t.pieces).toFixed(places);
  if (t.pieces === 0)
    return { done: t.done, failed: t.failed, pieces: 0, perPiece: null };
  const total = new Prisma.Decimal(t.material)
    .plus(t.electricity)
    .plus(t.wear)
    .div(t.pieces);
  // Prices include the sales tax, which isn't the studio's money.
  const sold = new Prisma.Decimal(t.sold);
  const net =
    taxRatePercent === null || new Prisma.Decimal(taxRatePercent).isZero()
      ? sold
      : sold.times(100).div(new Prisma.Decimal(100).plus(taxRatePercent));
  const soldAt = net.div(t.pieces);
  return {
    done: t.done,
    failed: t.failed,
    pieces: t.pieces,
    perPiece: {
      grams: per(t.grams, 1),
      hours: per(t.hours),
      material: per(t.material),
      electricity: per(t.electricity),
      wear: per(t.wear),
      total: total.toFixed(2),
      soldAt: soldAt.toFixed(2),
      margin: soldAt.minus(total).toFixed(2),
    },
  };
}

/** Every colour of its 3MF line is the client's own filament: it prints from none of our reels. */
function clientsOwn(j: Pick<PrintJobRow, 'orderItem'>): boolean {
  const colours =
    (j.orderItem?.printFile as PrintFile | null | undefined)?.colours ?? [];
  return colours.length > 0 && colours.every((c) => c.client === true);
}

function toItem(j: PrintJobRow): PrintJobListItem {
  const parts = [j.materialCost, j.electricityCost, j.wearCost];
  return {
    id: j.id,
    orderId: j.orderId,
    orderNumber: j.order.orderNumber,
    orderStatus: j.order.status,
    item: j.orderItem ? { id: j.orderItem.id, name: j.orderItem.name } : null,
    part: j.part,
    printer: j.printer ? { id: j.printer.id, name: j.printer.name } : null,
    reel: j.stockItem
      ? {
          id: j.stockItem.id,
          material: j.stockItem.material.code,
          colour: j.stockItem.colour,
        }
      : null,
    picked: [
      ...new Map(
        (j.orderItem?.filaments ?? []).map((f) => [
          f.stockItem.id,
          { material: f.stockItem.material.code, colour: f.stockItem.colour },
        ]),
      ).values(),
    ],
    clientsOwn: clientsOwn(j),
    quantity: j.quantity,
    grams: j.grams.toString(),
    hours: j.hours.toString(),
    actualGrams: j.actualGrams?.toString() ?? null,
    actualHours: j.actualHours?.toString() ?? null,
    cost: parts.every((p) => p !== null)
      ? {
          material: j.materialCost!.toFixed(2),
          electricityKwh: j.electricityKwh?.toString() ?? '0',
          electricity: j.electricityCost!.toFixed(2),
          wear: j.wearCost!.toFixed(2),
          total: j
            .materialCost!.plus(j.electricityCost!)
            .plus(j.wearCost!)
            .toFixed(2),
        }
      : null,
    scheduledDate: j.scheduledDate?.toISOString() ?? null,
    status: j.status,
    createdAt: j.createdAt.toISOString(),
    finishedAt: j.finishedAt?.toISOString() ?? null,
    goodPieces: j.goodPieces,
    sparePieces: j.sparePieces,
    note: j.note,
    replaces: j.replacesJobId,
    reprints: j.reprints.map((r) => r.id),
  };
}
