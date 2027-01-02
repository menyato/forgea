import { useT } from '~/features/language/use-t';
import {
  BOARD_MOTIF_LABELS,
  BOARD_MOTIFS,
  DRAWING,
} from '@forgea/text3d/design';
import type { ProductSlotsOffer } from '@forgea/types';
import { Button } from '~/components/ui/button';
import type { Brush, Tool } from './drawing';
import { MotifIcon } from './motif-icon';

const TOOLS: readonly {
  tool: Tool;
  label: string;
  how: string;
  /** Said instead where only the faces with writing take a drawing. */
  onFaces?: string;
}[] = [
  {
    tool: 'line',
    label: 'Line',
    how: 'Draw on the model. Start beside it to turn it.',
    onFaces:
      'Draw on the flat faces with the writing. Start beside it to turn it.',
  },
  {
    tool: 'sticker',
    label: 'Stickers',
    how: 'Press where the sticker goes, and drag to move it.',
    onFaces: 'Press on a flat face with the writing, and drag to move it.',
  },
  {
    tool: 'erase',
    label: 'Erase',
    how: 'Press a line or a sticker to remove it.',
  },
  {
    tool: 'turn',
    label: 'Turn',
    how: 'Drag to turn the model, pinch or scroll to zoom.',
  },
];

/** The drawing's tools: what the pointer does, in which colour and how thick. */
export function DrawTools({
  tool,
  onTool,
  brush,
  onBrush,
  colours,
  used,
  onFaces,
  missed,
  onUndo,
  onClear,
}: {
  tool: Tool;
  onTool: (tool: Tool) => void;
  brush: Brush;
  onBrush: (patch: Partial<Brush>) => void;
  /** The colours the print has now. */
  colours: ProductSlotsOffer['colours'];
  /** How much of the drawing's room is used, 0 to 1. */
  used: number;
  /** Only the faces with writing take a drawing. */
  onFaces: boolean;
  /** The last press was on a part that takes none. */
  missed: boolean;
  onUndo: () => void;
  onClear: () => void;
}) {
  const t = useT();
  const sticker = tool === 'sticker';
  const paints = sticker || tool === 'line';
  const now = TOOLS.find((t) => t.tool === tool)!;
  return (
    <section aria-label={t('Draw on it')} className="grid gap-5">
      <div className="grid gap-2">
        <div
          role="radiogroup"
          aria-label={t('Tool')}
          className="grid grid-cols-4 gap-2"
        >
          {TOOLS.map((one) => (
            <button
              key={one.tool}
              type="button"
              role="radio"
              aria-checked={tool === one.tool}
              onClick={() => onTool(one.tool)}
              className="min-h-11 rounded-md border border-border px-2 text-sm hover:border-text-muted aria-checked:border-accent aria-checked:bg-accent/10 aria-checked:font-semibold"
            >
              {t(one.label)}
            </button>
          ))}
        </div>
        <p className="text-sm text-text-muted">
          {t((onFaces && now.onFaces) || now.how)}
        </p>
        {missed && paints && (
          <p role="status" className="text-sm text-danger">
            {t('This part can’t be drawn on. Draw where the writing goes.')}
          </p>
        )}
      </div>
      {sticker && (
        <div
          role="radiogroup"
          aria-label={t('Sticker')}
          className="grid grid-cols-6 gap-2"
        >
          {BOARD_MOTIFS.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={brush.motif === m}
              aria-label={t(BOARD_MOTIF_LABELS[m])}
              title={t(BOARD_MOTIF_LABELS[m])}
              onClick={() => onBrush({ motif: m })}
              className="grid aspect-square place-items-center rounded-md border border-border p-1.5 hover:border-text-muted aria-checked:border-accent aria-checked:bg-accent/10"
            >
              <MotifIcon motif={m} />
            </button>
          ))}
        </div>
      )}
      {paints && (
        <>
          <div
            role="radiogroup"
            aria-label={t('Colour')}
            className="flex flex-wrap gap-3"
          >
            {colours.map((c) => (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={brush.colour === c.id}
                aria-label={t(c.label)}
                title={t(c.label)}
                onClick={() => onBrush({ colour: c.id })}
                className="size-11 rounded-full border border-border outline-offset-2 aria-checked:outline-2 aria-checked:outline-accent"
                style={{ backgroundColor: c.swatchHex ?? undefined }}
              />
            ))}
          </div>
          {sticker ? (
            <>
              <Slider
                label={t('Size')}
                unit="mm"
                min={DRAWING.minStickerMm}
                max={DRAWING.maxStickerMm}
                step={1}
                value={brush.size}
                onChange={(size) => onBrush({ size })}
              />
              <Slider
                label={t('Turned')}
                unit="°"
                min={-180}
                max={180}
                step={5}
                value={brush.turn}
                onChange={(turn) => onBrush({ turn })}
              />
            </>
          ) : (
            <Slider
              label={t('Thickness')}
              unit="mm"
              min={DRAWING.minLineMm}
              max={DRAWING.maxLineMm}
              step={0.2}
              value={brush.width}
              onChange={(width) => onBrush({ width })}
            />
          )}
        </>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" disabled={used === 0} onClick={onUndo}>
          {t('Undo')}
        </Button>
        <Button variant="quiet" disabled={used === 0} onClick={onClear}>
          {t('Clear the drawing')}
        </Button>
      </div>
      {used >= 1 && (
        <p role="status" className="text-sm text-danger">
          {t('The drawing is full: erase something to draw more.')}
        </p>
      )}
      <p className="text-sm text-text-muted">
        {onFaces
          ? t(
              'Your drawing is printed with the writing, in the colours of the piece. It stops at the edge of the face.',
            )
          : t(
              'Your drawing is printed on the model, a little raised. What you draw on the hair or a hat goes with it when you pick another.',
            )}
      </p>
    </section>
  );
}

function Slider({
  label,
  unit,
  value,
  onChange,
  ...range
}: {
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="grid gap-1 text-sm">
      <span>
        {label}:{' '}
        <strong className="tabular-nums">
          {value} {unit}
        </strong>
      </span>
      <input
        type="range"
        {...range}
        value={value}
        onChange={(e) => onChange(Number(e.currentTarget.value))}
        className="h-8 w-full accent-accent"
      />
    </label>
  );
}
