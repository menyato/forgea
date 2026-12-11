import { PieceStage } from './generated/prisma/enums.js';
import type { Money } from './lists.js';

/** The board's columns, in the order a piece goes through them. */
export const PIECE_STAGES = [
  PieceStage.PRINTING,
  PieceStage.IN_LAB,
  PieceStage.IN_SHOP,
  PieceStage.WITH_SOMEONE,
  PieceStage.GIVEN,
  PieceStage.SOLD,
  PieceStage.TEST,
  PieceStage.FAILED,
] as const;

export const PIECE_STAGE_LABELS: Record<PieceStage, string> = {
  PRINTING: 'Printing',
  IN_LAB: 'In the lab',
  IN_SHOP: 'On the shelf',
  WITH_SOMEONE: 'With someone',
  GIVEN: 'Given',
  SOLD: 'Sold',
  TEST: 'Tests',
  FAILED: 'Failed',
};

/** Stages that say who has the piece. */
export const PIECE_HELD_STAGES: readonly PieceStage[] = [
  PieceStage.WITH_SOMEONE,
  PieceStage.GIVEN,
  PieceStage.SOLD,
];

/** Someone's account a piece is linked to (a customer, or someone of the team). */
export interface PieceHolderAccount {
  id: string;
  name: string | null;
  email: string;
}

export type PartStatus = 'TODO' | 'PRINTING' | 'DONE' | 'FAILED';

/** Where a part is on the line, in words. */
export const PART_STATUS_LABELS: Record<PartStatus, string> = {
  TODO: 'To print',
  PRINTING: 'Printing',
  DONE: 'Done',
  FAILED: 'Failed',
};

/** One of the several prints a piece is made of (its print file, or a product in it). */
export interface PiecePart {
  name: string;
  hours: string;
  grams: string;
  status: Exclude<PartStatus, 'FAILED'>;
  /** The day it came off the printer. */
  doneOn: string | null;
  /** Its filament came off the shelf when it was done (false: recorded elsewhere). */
  taken: boolean;
  /** What it takes, per filament, and what it costs. */
  takes: { materialId: string; colour: string; grams: string }[];
  cost: string;
}

/** GET /pieces/making: a piece being made (an order's line, or for the studio), whole, with each part. */
export interface MakingView {
  key: string;
  /** Its order's or its piece's page. */
  href: string;
  /** "FG-2026-0010"; null: for the studio. */
  orderNumber: string | null;
  customer: string | null;
  name: string;
  quantity: number;
  productId: string | null;
  modelKey: string | null;
  parts: {
    name: string;
    status: PartStatus;
    hours: string;
    grams: string;
    /** Its print run's page (an order's). */
    href: string | null;
    /** For the studio: which part of the piece, to move it along. */
    index: number | null;
  }[];
  /** For the studio: the piece. */
  pieceId: string | null;
  done: number;
  /** Print time left, hours. */
  hoursLeft: string;
}

/** GET /pieces: one print on the "Where it is" board. */
export interface PieceView {
  id: string;
  name: string;
  productId: string | null;
  /** Its product's 3D model (the board's cards show it). */
  modelKey: string | null;
  orderNumber: string | null;
  quantity: number;
  stage: PieceStage;
  holder: string | null;
  holderAccount: PieceHolderAccount | null;
  note: string | null;
  /** When it was printed (ISO); the dashboard shows the studio's day. */
  printedAt: string;
  grams: number | null;
  cost: Money | null;
  /** Printing in several prints: each one (empty: one print). */
  parts: PiecePart[];
}

export interface PieceMoveView {
  stage: PieceStage;
  holder: string | null;
  holderAccount: PieceHolderAccount | null;
  note: string | null;
  by: string | null;
  at: string;
}

/** GET /pieces/:id: a piece and every move it made. */
export interface PieceDetail extends PieceView {
  moves: PieceMoveView[];
  /** Printing: what was started (shown, and recorded when it is done). */
  plan: { productId: string; quantity: number; parts: string } | null;
}

/** Pieces per stage, and the period's totals (the board's filters and its summary). */
export interface PieceCounts {
  stages: Partial<Record<PieceStage, number>>;
  pieces: number;
  grams: number;
  cost: Money;
}
