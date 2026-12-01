import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  MakingView,
  Page,
  PartStatus,
  PiecePart,
  PieceCounts,
  PieceDetail,
  PieceHolderAccount,
  PieceView,
  PrintFile,
} from '@forgea/types';
import type {
  FinishPieceDto,
  PieceListQuery,
  PiecePartDto,
  StudioPrintDto,
  UpdatePieceDto,
} from '@forgea/validation';
import { toPage } from '../common/pagination/keyset.js';
import { studioDay, studioDayStart } from '../common/studio-day.js';
import { Prisma } from '../generated/prisma/client.js';
import { PieceStage, PrintJobStatus } from '../generated/prisma/enums.js';
import { StockService } from '../stock/stock.service.js';
import { isModelKey } from '../uploads/model-variants.js';
import {
  type PieceChange,
  type PieceDetailRow,
  type PieceRow,
  PiecesRepository,
} from './pieces.repository.js';

const accountOf = (
  u: { id: string; name: string | null; email: string } | null,
): PieceHolderAccount | null =>
  u ? { id: u.id, name: u.name, email: u.email } : null;

/**
 * The 3D model a piece shows: its product's, else what its order line sold (the line's product,
 * the 3MF it was printed from, its request's design or the customer's file). Null for pieces
 * made from free text with no file.
 */
function modelOf(p: Pick<PieceRow, 'product' | 'orderItem'>): string | null {
  const line = p.orderItem;
  const request = line?.order.customRequest;
  const file = line?.printFile as PrintFile | null | undefined;
  return (
    [
      p.product?.modelFileKey,
      line?.product?.modelFileKey,
      file?.fileKey,
      request?.designPreviewKey,
      request?.fileKey,
    ].find((k): k is string => !!k && isModelKey(k)) ?? null
  );
}

/** A run's place on the line. */
const RUN_STATUS: Record<PrintJobStatus, PartStatus> = {
  QUEUED: 'TODO',
  SCHEDULED: 'TODO',
  PRINTING: 'PRINTING',
  DONE: 'DONE',
  FAILED: 'FAILED',
  CANCELLED: 'TODO',
};

/** The prints a piece is made of (empty: one). */
const partsOf = (p: { parts: unknown }): PiecePart[] =>
  Array.isArray(p.parts)
    ? (p.parts as PiecePart[]).filter((x) => Array.isArray(x.takes))
    : [];

function toView(p: PieceRow): PieceView {
  return {
    id: p.id,
    name: p.name,
    productId: p.productId,
    modelKey: modelOf(p),
    orderNumber: p.orderItem?.order.orderNumber ?? null,
    quantity: p.quantity,
    stage: p.stage,
    holder: p.holder,
    holderAccount: accountOf(p.holderUser),
    note: p.note,
    printedAt: p.printedAt.toISOString(),
    grams: p.grams,
    cost: p.cost?.toFixed(2) ?? null,
    parts: partsOf(p),
  };
}

/** What a print still on the printer was started as (the studio print to record). */
function planOf(p: PieceDetailRow): StudioPrintDto | null {
  if (!p.plan || typeof p.plan !== 'object' || Array.isArray(p.plan))
    return null;
  return p.plan as unknown as StudioPrintDto;
}

/**
 * The "Where it is" board: every print (studio prints, failed prints, order lines' runs), when
 * it was printed and where it is now, moved by the team; each move is kept.
 */
@Injectable()
export class PiecesService {
  constructor(
    private readonly pieces: PiecesRepository,
    private readonly stock: StockService,
  ) {}

  async list(query: PieceListQuery): Promise<Page<PieceView>> {
    return toPage(await this.pieces.list(query), toView);
  }

  /** Who a piece can be linked to: everyone with an account (team and customers). */
  async accounts(): Promise<(PieceHolderAccount & { team: boolean })[]> {
    return (await this.pieces.accounts()).map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      team: u.role !== 'CUSTOMER',
    }));
  }

  async counts(query: PieceListQuery): Promise<PieceCounts> {
    const { stages: _stages, ...rest } = query;
    const c = await this.pieces.counts(rest);
    return { ...c, cost: c.cost.toFixed(2) };
  }

  async one(id: string): Promise<PieceDetail> {
    const p = await this.pieces.find(id);
    if (!p) throw new NotFoundException('Piece not found');
    const plan = planOf(p);
    return {
      ...toView(p),
      plan: plan
        ? {
            productId: plan.productId,
            quantity: plan.quantity,
            parts: (plan.parts ?? [])
              .map((x) => `${x.part}: ${x.colour}`)
              .concat(plan.colour ? [plan.colour] : [])
              .concat(plan.size ? [plan.size] : [])
              .join(' · '),
          }
        : null,
      moves: p.moves.map((m) => ({
        stage: m.stage,
        holder: m.holder,
        holderAccount: accountOf(m.holderUser),
        note: m.note,
        by: m.by ? (m.by.name ?? m.by.email) : null,
        at: m.at.toISOString(),
      })),
    };
  }

  /** Everything being made, whole, with each part it takes and how far it is. */
  async making(productId?: string): Promise<MakingView[]> {
    const { lines, pieces } = await this.pieces.making(productId);
    const view = (m: Omit<MakingView, 'done' | 'hoursLeft'>): MakingView => {
      const left = m.parts.filter((p) => p.status !== 'DONE');
      return {
        ...m,
        done: m.parts.length - left.length,
        hoursLeft: left.reduce((n, p) => n + Number(p.hours), 0).toFixed(2),
      };
    };
    return [
      ...lines.map((l) =>
        view({
          key: l.id,
          href: `/admin/orders/${l.order.id}`,
          orderNumber: l.order.orderNumber,
          customer: l.order.customerName,
          name: l.name,
          quantity: l.quantity,
          productId: l.productId,
          modelKey: modelOf({ product: null, orderItem: l }),
          pieceId: null,
          // A failed run printed again is its reprint's.
          parts: l.printJobs
            .filter(
              (j) =>
                !(j.status === PrintJobStatus.FAILED && j.reprints.length > 0),
            )
            .map((j) => ({
              name: j.part ?? 'All of it',
              status: RUN_STATUS[j.status],
              hours: j.hours.toString(),
              grams: j.grams.toString(),
              href: `/admin/production/${j.id}`,
              index: null,
            })),
        }),
      ),
      ...pieces
        .filter((p) => partsOf(p).length > 1)
        .map((p) =>
          view({
            key: p.id,
            href: `/admin/pieces/${p.id}`,
            orderNumber: null,
            customer: null,
            name: p.name,
            quantity: p.quantity,
            productId: p.productId,
            modelKey: modelOf(p),
            pieceId: p.id,
            parts: partsOf(p).map((x, index) => ({
              name: x.name,
              status: x.status,
              hours: x.hours,
              grams: x.grams,
              href: null,
              index,
            })),
          }),
        ),
    ];
  }

  /**
   * One of the prints a piece is made of moves along: done, its filament comes off the shelf
   * (unless it was recorded already); failed, what it used is lost and it is printed again. The
   * last one done, the piece is whole, in the lab.
   */
  async part(
    id: string,
    dto: PiecePartDto,
    actorId: string,
  ): Promise<PieceDetail> {
    await this.moveParts(id, actorId, (parts) => {
      if (!parts[dto.part])
        throw new ConflictException('This piece has no such part');
      return [{ ...dto, index: dto.part }];
    });
    return this.one(id);
  }

  private async moveParts(
    id: string,
    actorId: string,
    moves: (
      parts: PiecePart[],
    ) => (Omit<PiecePartDto, 'part'> & { index: number })[],
  ): Promise<void> {
    const p = await this.pieces.find(id);
    if (!p) throw new NotFoundException('Piece not found');
    const parts = partsOf(p);
    if (p.stage !== PieceStage.PRINTING || parts.length < 2)
      throw new ConflictException('This piece is not printing in parts');
    const asked = moves(parts);
    const next = [...parts];
    await this.pieces.transaction(async (tx) => {
      for (const m of asked) {
        const part = next[m.index]!;
        if (m.status === 'FAILED') {
          if (part.status === 'DONE')
            throw new ConflictException(`${part.name} is done already`);
          await this.stock.takePart(
            tx,
            p,
            part,
            'FAILED',
            (m.progressPercent ?? 100) / 100,
            actorId,
          );
          next[m.index] = { ...part, status: 'TODO' };
          continue;
        }
        if (m.status === part.status) continue;
        if (part.status === 'DONE' && part.taken)
          await this.stock.takePart(tx, p, part, 'UNDONE', 1, actorId);
        const taken = m.status === 'DONE' && m.recorded !== true;
        if (taken) await this.stock.takePart(tx, p, part, 'DONE', 1, actorId);
        next[m.index] = {
          ...part,
          status: m.status,
          taken,
          doneOn:
            m.status === 'DONE' ? (m.doneOn ?? studioDay(new Date())) : null,
        };
      }
      const whole = next.every((x) => x.status === 'DONE');
      const sum = (pick: (x: PiecePart) => string) =>
        next.reduce((n, x) => n + Number(pick(x)), 0);
      const saved = await this.pieces.change(
        id,
        p.updatedAt,
        {
          parts: next as unknown as Prisma.InputJsonValue,
          ...(whole
            ? {
                stage: PieceStage.IN_LAB,
                plan: Prisma.DbNull,
                grams: Math.round(sum((x) => x.grams)),
                cost: sum((x) => x.cost).toFixed(2),
                printedAt: studioDayStart(
                  next
                    .map((x) => x.doneOn ?? '')
                    .sort()
                    .at(-1)!,
                ),
              }
            : {}),
        },
        actorId,
        tx,
      );
      if (!saved)
        throw new ConflictException(
          'Someone else just changed this piece. Reload and try again.',
        );
    });
  }

  /** Moves a piece (where it is, who has it) or corrects it (name, how many, printed on). */
  async update(
    id: string,
    dto: UpdatePieceDto,
    actorId: string,
  ): Promise<PieceDetail> {
    const p = await this.pieces.find(id);
    if (!p) throw new NotFoundException('Piece not found');
    if (p.stage === PieceStage.PRINTING && dto.stage !== undefined)
      throw new BadRequestException(
        'It is still printing: record it as done or failed first',
      );
    if (dto.holderId && !(await this.pieces.accountExists(dto.holderId)))
      throw new BadRequestException('Choose someone from the list');
    const change: PieceChange = {};
    if (dto.name !== undefined) change.name = dto.name;
    if (dto.quantity !== undefined) change.quantity = dto.quantity;
    if (dto.stage !== undefined) change.stage = dto.stage;
    if (dto.holder !== undefined) change.holder = dto.holder || null;
    if (dto.holderId !== undefined) change.holderId = dto.holderId;
    if (dto.note !== undefined) change.note = dto.note || null;
    if (dto.grams !== undefined) change.grams = dto.grams;
    if (dto.cost !== undefined) change.cost = dto.cost;
    if (dto.printedOn !== undefined)
      change.printedAt = studioDayStart(dto.printedOn);
    // Back in the lab or the shop: nobody holds it any more.
    const stage = change.stage ?? p.stage;
    if (
      change.stage !== undefined &&
      (stage === PieceStage.IN_LAB || stage === PieceStage.IN_SHOP) &&
      dto.holder === undefined &&
      dto.holderId === undefined
    ) {
      change.holder = null;
      change.holderId = null;
    }
    if (!(await this.pieces.change(id, p.updatedAt, change, actorId)))
      throw new ConflictException(
        'Someone else just changed this piece. Reload and try again.',
      );
    return this.one(id);
  }

  /** A print on the printer is done (its filament comes off the shelf now) or failed. */
  async finish(
    id: string,
    dto: FinishPieceDto,
    actorId: string,
  ): Promise<PieceDetail> {
    const p = await this.pieces.find(id);
    if (!p) throw new NotFoundException('Piece not found');
    // Made in parts: what is left of it is done now; a failure is one part's.
    if (p.stage === PieceStage.PRINTING && partsOf(p).length > 1) {
      if (dto.failed)
        throw new ConflictException(
          'Say which part failed: each has its own Failed button',
        );
      await this.moveParts(id, actorId, (parts) =>
        parts.flatMap((x, index) =>
          x.status === 'DONE' ? [] : [{ index, status: 'DONE' as const }],
        ),
      );
      return this.one(id);
    }
    const plan = planOf(p);
    if (p.stage !== PieceStage.PRINTING || !plan)
      throw new ConflictException('This piece is not printing');
    await this.stock.studioPrint(
      {
        ...plan,
        printing: false,
        ...(dto.failed && dto.progressPercent !== undefined
          ? { progressPercent: dto.progressPercent }
          : {}),
        ...(dto.note ? { note: dto.note } : {}),
      },
      dto.failed === true,
      actorId,
      { id, expected: p.updatedAt },
    );
    return this.one(id);
  }
}
