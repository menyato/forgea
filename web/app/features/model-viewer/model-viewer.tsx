import { useT } from '~/features/language/use-t';
import type { MovableSlot } from '@forgea/text3d';
import type { ModelPieces, Wear } from '@forgea/types';
import {
  Component,
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useState,
  useSyncExternalStore,
} from 'react';

export interface ModelMeasurement {
  volumeMm3: number;
  sizeMm: [number, number, number];
  /** Where it sits, in the model file's millimetres (Z up): text is placed on its faces. */
  box: { min: [number, number, number]; max: [number, number, number] };
}

/** A solid shown on the model (a slot's text or logo), in the model file's millimetres, Z up. */
export interface ModelExtra {
  geometry: import('three').BufferGeometry;
  color: string;
  /** The slot it belongs to. */
  slotId?: string;
  /** The named part it is shown as (`parts`): hidden and moved with it. */
  part?: string;
  /** Its face as a picture, with the light off and on (a light panel). */
  look?: ExtraLook;
}

/**
 * A picture over an extra's texture coordinates (RGBA rows, top row first): its geometry's
 * first group is the face it is shown on; the rest of it is plain `color`.
 */
export interface ExtraLook {
  width: number;
  height: number;
  day: Uint8ClampedArray;
  /** The light coming through it with the light on, exactly as shown (no scene light on it). */
  lit: Uint8ClampedArray;
}

/**
 * How a named part of a GLB shows: a node's name as the model file gives it (a part made of
 * several meshes is the node above them). Parts not named keep their file's look.
 */
export interface PartLook {
  hidden?: boolean;
  /** Its colour instead of the file's. */
  colour?: string;
  /** Moved out of its place (pulled apart), millimetres in the model file's frame (Z up). */
  offset?: readonly [number, number, number];
  /** The colour it gives off with the light on; without one it darkens with the room. */
  glow?: string;
}
export type PartLooks = Readonly<Record<string, PartLook>>;

/** The light inside a piece, in the model file's millimetres (Z up): what it shines on. */
export interface ModelLamp {
  /** Where it shines out (a panel's face centre), and which way. */
  origin: readonly [number, number, number];
  normal: readonly [number, number, number];
  /** About how far it reaches (the panel's size). */
  reachMm: number;
  colour: string;
}

/** Called when a logo dragged on the model is let go (its slot's flat frame, mm). */
export type MoveExtra = (
  slotId: string,
  place: { x: number; y: number; size: number },
) => void;

/** A spot clicked on the model: where, and out of which face, in the file's millimetres. */
export interface ModelPick {
  origin: [number, number, number];
  normal: [number, number, number];
  /**
   * The model's triangles in the same frame (x, y, z per corner), read only when asked: the
   * slots editor records the flat face under the click from them.
   */
  triangles: () => Float32Array;
  /**
   * The same spot as the file has it, whatever pose the model is shown in, and the choices the
   * piece under it belongs to (a figure's hair): drawings are kept so.
   */
  own: () => {
    origin: [number, number, number];
    normal: [number, number, number];
    wear: Wear | undefined;
  };
  /**
   * How the surface lies around it: how far out of the spot's plane it is (mm, null where there
   * is none) on `side`² spots of a square `width` mm wide, `turn`ed counter-clockwise from
   * upright; from its lower left, row by row.
   */
  relief: (width: number, turn: number, side: number) => (number | null)[];
}

import { PrintingLogo } from '~/components/brand/printing-logo';
import { useWants3D } from './device';
import { modelSource } from './model-source';
import { hasStill, ModelStill } from './model-still';

// three.js is large: it loads only when a page shows a model, and only in the browser.
const ModelScene = lazy(() => import('./model-scene.client'));

const subscribe = () => () => {};
/** False during server rendering and hydration, true afterwards. */
export const useHydrated = () =>
  useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
export const prefersReducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * An interactive 3D view of a product model (STL or GLB): drag to turn, scroll or pinch to
 * zoom. Pass the object key; the file is loaded through the storefront's /media route.
 */
export function ModelViewer({
  modelKey,
  label,
  color,
  recolour,
  picked,
  onMeasured,
  extras,
  movable,
  onMove,
  onPick,
  onDrag,
  onPieces,
  held = false,
  still = false,
  eyeLevel,
  parts,
  lit = false,
  lamp,
  controls,
  className = '',
}: {
  modelKey: string;
  /** What the model shows, for screen readers. */
  label: string;
  /**
   * The colour chosen for it. An STL (it carries none) shows copper without one; a 3MF keeps its
   * own colours unless a colour is chosen for a one-colour print.
   */
  color?: string | undefined;
  /** A multi-colour (3MF) model's parts in other colours: file colour → chosen colour. */
  recolour?: Readonly<Record<string, string>> | undefined;
  /** Of a model in swappable pieces, the ones to show: choice -> value, by name. */
  picked?: Readonly<Record<string, string>> | undefined;
  onMeasured?: ((m: ModelMeasurement) => void) | undefined;
  /** Text and logos to show on it, placed in the model file's frame. */
  extras?: readonly ModelExtra[] | undefined;
  /** The extras that can be dragged on the model, and what hears where they were let go. */
  movable?: readonly MovableSlot[] | undefined;
  onMove?: MoveExtra | undefined;
  /** Called with the spot clicked on the model (the dashboard places text there). */
  onPick?: ((pick: ModelPick) => void) | undefined;
  /** Press on the model and drag: the spot under the pointer as it moves, then where it was let go. */
  onDrag?: ((pick: ModelPick, done: boolean) => void) | undefined;
  /** Hears how a model in swappable pieces is made up, once it is loaded (null: any other). */
  onPieces?: ((pieces: ModelPieces | null) => void) | undefined;
  /** A finger on it never scrolls the page: it fills the screen, to be drawn on. */
  held?: boolean;
  /** Never turns on its own (an editor, where things are placed on it). */
  still?: boolean;
  /** A figure of a person: seen straight on, as a face is, instead of from above. */
  eyeLevel?: boolean | undefined;
  /** Its named parts' looks (a GLB's nodes): shown, hidden, recoloured, pulled apart, glowing. */
  parts?: PartLooks | undefined;
  /** The light inside it is on: the room darkens and the glowing parts give off their light. */
  lit?: boolean;
  lamp?: ModelLamp | undefined;
  /** Buttons for the view (a light switch): in a row under it, never over the model. */
  controls?: ReactNode;
  className?: string;
}) {
  const t = useT();
  const hydrated = useHydrated();
  const wants3D = useWants3D();
  // Its picture stands there from the first moment until the 3D is drawn over it. Not where the
  // file itself is measured: it was only just chosen, and has no picture yet.
  const [noPicture, setNoPicture] = useState<string | null>(null);
  const pictured = !onMeasured && hasStill(modelKey) && noPicture !== modelKey;
  const [shown, setShown] = useState<string | null>(null);
  const onShown = useCallback(() => setShown(modelKey), [modelKey]);
  const drawn = shown === modelKey;
  const [failed, setFailed] = useState<string | null>(null);
  const caption =
    failed === modelKey
      ? t(NO_3D)
      : wants3D
        ? t('Loading 3D view…')
        : hydrated && t('Tap to turn it in 3D');
  const loading = (
    <div className="grid h-full place-content-center justify-items-center gap-3 text-sm text-text-muted">
      <PrintingLogo mode="loop" className="w-14" />
      {t('Loading 3D view…')}
    </div>
  );
  const view = (
    <div
      role="img"
      aria-label={t(
        '3D view of {0}{1}. Drag sideways to turn it, scroll or pinch to zoom.',
        label,
        lit ? t(', its light on') : '',
      )}
      className={`relative aspect-square w-full overflow-hidden transition-colors ${lit ? 'bg-night' : 'forgea-stage'} ${className}`}
    >
      {pictured && !drawn && (
        <div className="absolute inset-0">
          <ModelStill
            modelKey={modelKey}
            eager
            onMissing={() => setNoPicture(modelKey)}
          />
          <p className="absolute inset-x-0 bottom-3 text-center text-sm text-text-muted">
            {caption}
          </p>
        </div>
      )}
      {wants3D ? (
        <SceneBoundary
          key={modelKey}
          // Its picture stays, saying so.
          fallback={pictured ? null : undefined}
          onFailed={() => setFailed(modelKey)}
        >
          <Suspense fallback={pictured ? null : loading}>
            <ModelScene
              // The compressed copy, except where the dashboard measures the model: that
              // needs the uploaded file itself.
              {...modelSource(modelKey, onMeasured ? undefined : 'view')}
              color={color}
              recolour={recolour}
              picked={picked}
              // Turning on its own would move what someone is about to click.
              spin={!prefersReducedMotion() && !onPick && !still}
              eyeLevel={eyeLevel}
              onMeasured={onMeasured}
              extras={extras}
              movable={movable}
              onMove={onMove}
              onPick={onPick}
              onDrag={onDrag}
              onPieces={onPieces}
              held={held}
              parts={parts}
              lit={lit}
              lamp={lamp}
              onShown={onShown}
            />
          </Suspense>
        </SceneBoundary>
      ) : (
        !pictured && loading
      )}
    </div>
  );
  if (!controls) return view;
  return (
    <div className="grid grid-cols-1 gap-2">
      {view}
      <div className="flex flex-wrap justify-center gap-2">{controls}</div>
    </div>
  );
}

const NO_3D = "The 3D view isn't available on this device.";

/**
 * A model that can't be loaded (or a browser without WebGL) must never break the page.
 * A class because React has no hook for catching render errors.
 */
export class SceneBoundary extends Component<
  {
    children: ReactNode;
    /** Shown in its place; without one, a line saying so. */
    fallback?: ReactNode;
    onFailed?: () => void;
  },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch() {
    this.props.onFailed?.();
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.fallback !== undefined) return this.props.fallback;
    return (
      <div className="grid h-full place-items-center p-6 text-center text-sm text-text-muted">
        {NO_3D}
      </div>
    );
  }
}
