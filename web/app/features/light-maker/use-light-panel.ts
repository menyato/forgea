import type {
  FlatPlace,
  LightRole,
  PanelColours,
  PanelMeasure,
} from '@forgea/text3d/light';
import type { CustomerLogoView, ProductLightView } from '@forgea/types';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ModelExtra } from '~/features/model-viewer/model-viewer';
import type { LightResult, Task } from '~/features/text3d-worker/tasks';
import { text3d } from '~/features/text3d-worker/text3d.client';
import { OWN_PANEL_PART, panelShapeOf, roleColoursOf } from './light-parts';
import type { PanelPicture, PicturePlace } from './panel-picture.client';

/** What the customer made their panel from, as they set it now. */
export type PanelInput =
  | {
      mode: 'WHITE' | 'BLENDED';
      picture: PanelPicture;
      place: PicturePlace;
      /** Blended: the two colours it is mixed from. */
      colours?: PanelColours;
    }
  | {
      mode: 'FLAT';
      logo: CustomerLogoView;
      roles: LightRole[];
      /** The colour each role prints in, as the customer chose. */
      colours: PanelColours;
      place: FlatPlace;
    };

/** How long after the last change the full pass (printable, finer relief) is made. */
const SETTLED_MS = 350;

export interface LightPanelState {
  /** The panel on the product's model (light off and on). */
  extra: ModelExtra | null;
  /** What it takes to print (the live price). */
  measure: PanelMeasure | null;
  problem: string | null;
  /** Still being made from what is set now: what shows is a moment old, or not there yet. */
  working: boolean;
  /** Changes with every panel made in full: which one was put in the cart. */
  version: number;
  /** The panel to send with the order: a picture panel's map, gzipped, once it is made. */
  mapNow: () => Promise<Uint8Array | null>;
}

/**
 * A customer's own light panel, made in the text studio's worker as they change it (only in
 * the browser, never on the server): while they move or zoom, a quick pass at once; a moment
 * after they stop, the full one (the panel as it prints). One pass at a time, only the latest
 * waits: the page never queues work it will throw away.
 */
export function useLightPanel(
  light: ProductLightView | null,
  input: PanelInput | null,
): LightPanelState {
  const [made, setMade] = useState<{
    serial: number;
    result: LightResult;
    extra: ModelExtra;
  } | null>(null);
  // The input whose full pass has ended (made, or failed), as the `at`th change.
  const [done, setDone] = useState<{ input: PanelInput; at: number } | null>(
    null,
  );
  const serial = useRef(0);
  const running = useRef(false);
  const waiting = useRef<{
    task: Task;
    serial: number;
    of: PanelInput | null;
  } | null>(null);
  // The full pass of the current input, and who waits for it.
  const full = useRef<{ serial: number; map: Uint8Array | null } | null>(null);
  const waiters = useRef<((map: Uint8Array | null) => void)[]>([]);

  const panel = light?.panel ?? null;
  const shape = useMemo(() => (panel ? panelShapeOf(panel) : null), [panel]);
  const colours = useMemo(() => (light ? roleColoursOf(light) : {}), [light]);

  const run = useCallback(
    // `fullOf`: the input this is the full pass of; null for a quick one.
    (task: Task, at: number, fullOf: PanelInput | null) => {
      if (running.current) {
        waiting.current = { task, serial: at, of: fullOf };
        return;
      }
      running.current = true;
      void text3d(task as Extract<Task, { kind: 'light' }>)
        .then(async (result) => {
          if (at !== serial.current) return;
          const extra = await panelExtra(result, colours.WHITE ?? '#f2f2ee');
          if (at !== serial.current) {
            extra.geometry.dispose();
            return;
          }
          setMade((old) => {
            old?.extra.geometry.dispose();
            return { serial: at, result, extra };
          });
          if (fullOf) {
            setDone({ input: fullOf, at });
            full.current = { serial: at, map: result.map };
            for (const w of waiters.current.splice(0)) w(result.map);
          }
        })
        .catch((error: unknown) => {
          if (at === serial.current) {
            setMade((old) => {
              old?.extra.geometry.dispose();
              return null;
            });
            if (fullOf) {
              setDone({ input: fullOf, at });
              for (const w of waiters.current.splice(0)) w(null);
            }
          }
          console.warn('Light panel preview failed', error);
        })
        .finally(() => {
          running.current = false;
          const next = waiting.current;
          waiting.current = null;
          if (next) run(next.task, next.serial, next.of);
        });
    },
    [colours],
  );

  useEffect(() => {
    const at = ++serial.current;
    full.current = null;
    if (!panel || !shape || !input) {
      setMade((old) => {
        old?.extra.geometry.dispose();
        return null;
      });
      for (const w of waiters.current.splice(0)) w(null);
      return;
    }
    const base = {
      kind: 'light' as const,
      shape,
      colours,
      placement: panel.placement,
    };
    if (input.mode === 'FLAT') {
      const timer = setTimeout(
        () =>
          run(
            {
              ...base,
              make: {
                mode: 'FLAT',
                logo: { outline: input.logo.outline, inks: input.logo.inks },
                roles: input.roles,
                colours: input.colours,
                place: input.place,
              },
            },
            at,
            input,
          ),
        60,
      );
      return () => clearTimeout(timer);
    }
    const make = async (quick: boolean) => {
      const { pictureCells } = await import('./panel-picture.client');
      return {
        ...base,
        make: {
          mode: input.mode,
          rgba: pictureCells(input.picture.bitmap, input.place, shape),
          quick,
          ...(input.colours ? { colours: input.colours } : {}),
        },
      };
    };
    void make(true).then((task) => {
      if (at === serial.current) run(task, at, null);
    });
    const timer = setTimeout(
      () =>
        void make(false).then((task) => {
          if (at === serial.current) run(task, at, input);
        }),
      SETTLED_MS,
    );
    return () => clearTimeout(timer);
  }, [panel, shape, colours, input, run]);

  // Nothing left drawn once the page is left.
  useEffect(
    () => () => {
      serial.current++;
      setMade((old) => {
        old?.extra.geometry.dispose();
        return null;
      });
    },
    [],
  );

  const mapNow = useCallback(async (): Promise<Uint8Array | null> => {
    if (input?.mode === 'FLAT' || !input) return null;
    if (full.current?.serial === serial.current) return full.current.map;
    return new Promise((resolve) => waiters.current.push(resolve));
  }, [input]);

  const current = made && input ? made : null;
  return {
    extra: current?.extra ?? null,
    measure: current?.result.measure ?? null,
    problem: current?.result.problem ?? null,
    working: input !== null && done?.input !== input,
    version: input ? (done?.at ?? 0) : 0,
    mapNow,
  };
}

/** The worker's panel as an extra of the model: its face first (shown as its look), then the rest. */
async function panelExtra(
  result: LightResult,
  white: string,
): Promise<ModelExtra> {
  const { BufferGeometry, Float32BufferAttribute, Uint32BufferAttribute } =
    await import('three');
  const g = new BufferGeometry();
  const { mesh } = result;
  g.setAttribute('position', new Float32BufferAttribute(mesh.positions, 3));
  g.setAttribute('uv', new Float32BufferAttribute(mesh.uvs, 2));
  g.setIndex(new Uint32BufferAttribute(mesh.indices, 1));
  const face = mesh.faceTriangles * 3;
  g.addGroup(0, face, 0);
  g.addGroup(face, mesh.indices.length - face, 1);
  return {
    geometry: g,
    color: white,
    part: OWN_PANEL_PART,
    look: result.look,
  };
}
