/** How a model is looked at: how far, how high up, and how much to its side (radians). */
export interface Framing {
  distance: number;
  tilt: number;
  turn: number;
}

/** What a piece is, for the camera: its size (any unit, y up), and whether it has a face. */
interface Subject {
  size: { x: number; y: number; z: number };
  eyeLevel?: boolean | undefined;
}

const FLAT_TILT = 0.95;
const TALL_TILT = 0.24;
const FACE_TILT = 0.13;
/** The share of the picture the piece fills. */
const FILLS = 0.9;

/**
 * Where a product photographer would stand: a tall piece is seen nearly straight on, a flat one
 * (a keychain) from above, so what is on it can be read; close enough to fill the picture,
 * however it is turned.
 */
export function framing(
  { size, eyeLevel = false }: Subject,
  fovDegrees: number,
  aspect: number,
): Framing {
  const radius = Math.max(Math.hypot(size.x, size.z) / 2, 1e-6);
  const tall = Math.min(size.y / (radius * 1.6), 1);
  const tilt = eyeLevel
    ? FACE_TILT
    : FLAT_TILT + (TALL_TILT - FLAT_TILT) * tall;
  const turn = eyeLevel ? 0.32 : 0.18 + 0.3 * tall;
  const half = Math.tan((fovDegrees * Math.PI) / 360) * FILLS;
  const up = (size.y / 2) * Math.cos(tilt) + radius * Math.sin(tilt);
  const near = radius * Math.cos(tilt) + (size.y / 2) * Math.sin(tilt);
  const distance = Math.max(up / half, radius / (half * aspect)) + near * 0.5;
  return { distance, tilt, turn };
}

/** Where that puts the camera, from the middle of the piece. */
export const cameraAt = (
  { distance, tilt, turn }: Framing,
  turned = 0,
): [number, number, number] => [
  Math.sin(turn + turned) * Math.cos(tilt) * distance,
  Math.sin(tilt) * distance,
  Math.cos(turn + turned) * Math.cos(tilt) * distance,
];
