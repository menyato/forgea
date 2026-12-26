/**
 * How a figure's head is turned and its face shaped, without a piece of its own for it: every
 * point moves by a rule that depends only on its height, so hair, hijab, glasses and hat follow
 * and the shoulders stay. The studio's Figurine Maker does the same sum (figtool/pose.py) for the
 * figures it slices: change both or neither. Millimetres, Z up, the face to −Y.
 */
export interface ModelForms {
  /** x, y of the neck: the axis the head turns about. */
  axis: [number, number];
  /** The height it turns about. */
  pivot: number;
  /** Nothing turns below the first height, everything above the second. */
  bend: [number, number];
  /** Choice → value → what it does to the head. */
  choices: Record<string, Record<string, Form>>;
}

interface Form {
  /** Degrees: to the viewer's right; over to the viewer's right; up. */
  turn?: number;
  tilt?: number;
  nod?: number;
  /** [height, how many times as wide], straight lines in between. */
  wide?: [number, number][];
}

/** Moves points (x, y, z one after another) in place. */
export type Move = (points: Float32Array | Float64Array) => void;

const TURNS = ['turn', 'tilt', 'nod'] as const;

/** What the picked values do to the model; null when they leave it as it is. */
export function poseOf(
  forms: ModelForms | undefined,
  worn: Readonly<Record<string, string>>,
): Move | null {
  if (!forms) return null;
  const picked = Object.entries(forms.choices).flatMap(
    ([choice, values]) => values[worn[choice] ?? ''] ?? [],
  );
  const [turn, tilt, nod] = TURNS.map(
    (k) => (picked.reduce((sum, f) => sum + (f[k] ?? 0), 0) * Math.PI) / 180,
  ) as [number, number, number];
  const wide = picked.find((f) => f.wide)?.wide;
  if (!turn && !tilt && !nod && !wide) return null;
  const [ax, ay] = forms.axis;
  const [from, to] = forms.bend;
  return (points) => {
    for (let i = 0; i < points.length; i += 3) {
      const height = points[i + 2]!;
      let x = points[i]! - ax;
      let y = points[i + 1]! - ay;
      let z = height - forms.pivot;
      if (wide) x *= widthAt(wide, height);
      const share = Math.min(Math.max((height - from) / (to - from), 0), 1);
      const t = share * share * (3 - 2 * share);
      [y, z] = rotated(y, z, nod * t);
      [x, z] = rotated(x, z, tilt * t);
      [x, y] = rotated(x, y, -turn * t);
      points[i] = x + ax;
      points[i + 1] = y + ay;
      points[i + 2] = z + forms.pivot;
    }
  };
}

const rotated = (a: number, b: number, angle: number): [number, number] => {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [a * c + b * s, b * c - a * s];
};

function widthAt(table: readonly [number, number][], height: number): number {
  const next = table.findIndex(([h]) => h >= height);
  if (next === 0) return table[0]![1];
  if (next < 0) return table.at(-1)![1];
  const [h0, w0] = table[next - 1]!;
  const [h1, w1] = table[next]!;
  return w0 + ((w1 - w0) * (height - h0)) / (h1 - h0);
}

/** The same forms on a model moved by (x, y, z). */
export const formsMoved = (
  forms: ModelForms,
  [x, y, z]: readonly [number, number, number],
): ModelForms => ({
  axis: [forms.axis[0] + x, forms.axis[1] + y],
  pivot: forms.pivot + z,
  bend: [forms.bend[0] + z, forms.bend[1] + z],
  choices: Object.fromEntries(
    Object.entries(forms.choices).map(([choice, values]) => [
      choice,
      Object.fromEntries(
        Object.entries(values).map(([value, f]) => [
          value,
          f.wide ? { ...f, wide: f.wide.map(([h, w]) => [h + z, w]) } : f,
        ]),
      ),
    ]),
  ) as ModelForms['choices'],
});

/** Whether a file's own words are forms (it is read from an uploaded file). */
export function isModelForms(v: unknown): v is ModelForms {
  if (!isRecord(v) || !isRecord(v['choices'])) return false;
  return (
    isPair(v['axis']) &&
    Number.isFinite(v['pivot']) &&
    isPair(v['bend']) &&
    v['bend'][0] < v['bend'][1] &&
    Object.values(v['choices']).every(
      (values) => isRecord(values) && Object.values(values).every(isForm),
    )
  );
}

const isForm = (v: unknown): boolean =>
  isRecord(v) &&
  TURNS.every((k) => v[k] === undefined || Number.isFinite(v[k])) &&
  (v['wide'] === undefined ||
    (Array.isArray(v['wide']) &&
      v['wide'].length > 1 &&
      v['wide'].every(
        (p, i, all) =>
          isPair(p) && (i === 0 || p[0] > (all[i - 1] as number[])[0]!),
      )));

const isPair = (v: unknown): v is [number, number] =>
  Array.isArray(v) && v.length === 2 && v.every((n) => Number.isFinite(n));

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
