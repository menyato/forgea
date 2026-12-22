import {
  flatInlayLayers,
  LIGHT_PRINT,
  type LightMode,
  type LightRole,
} from '@forgea/text3d/light';
import type { PrintSetup } from '../text-studio/print-project.js';
import { purgeTable } from '../uploads/purge-volumes.js';

/**
 * Nozzle temperatures by role (°C): Elegoo and eSUN PLA string at Bambu's 220, so 210, and
 * the magenta 205 (RFACIAL panel prints, December 2026).
 */
const TEMPERATURE: Readonly<Record<LightRole, number>> = {
  WHITE: 210,
  MAGENTA: 205,
  GOLD: 210,
  BLACK: 210,
};

/**
 * Purge from one role to another (mm³, flush multiplier 1): dark into light takes the most;
 * black never goes straight to white in the layer order below. Measured on the RFACIAL panels.
 */
const PURGE: readonly (readonly [LightRole, LightRole, number])[] = [
  ['BLACK', 'WHITE', 1000],
  ['MAGENTA', 'WHITE', 750],
  ['GOLD', 'WHITE', 600],
  ['BLACK', 'MAGENTA', 600],
  ['BLACK', 'GOLD', 650],
  ['MAGENTA', 'GOLD', 450],
  ['GOLD', 'MAGENTA', 300],
  ['WHITE', 'MAGENTA', 250],
  ['WHITE', 'GOLD', 250],
  ['WHITE', 'BLACK', 200],
  ['MAGENTA', 'BLACK', 200],
  ['GOLD', 'BLACK', 200],
];

/** The white face shows a trace of what came before: a light panel purges this much more. */
const PANEL_PURGE = 1.5;

/** A colour of a panel: its role, how its reel looks, and whether the customer chose it. */
export interface PanelFilament {
  role: LightRole;
  hex: string;
  chosen?: boolean;
}

/** PLA of any colour: the customer's (the studio's own reels were tuned one by one). */
const CHOSEN_TEMPERATURE = 210;

/** The purges between a panel's filaments (numbers from 1): measured, else by their look. */
function purges(
  filaments: readonly PanelFilament[],
): [number, number, number][] {
  const table = purgeTable(filaments.map((f) => f.hex));
  return filaments.flatMap((from, i) =>
    filaments.flatMap((to, j): [number, number, number][] => {
      if (i === j) return [];
      const measured =
        from.chosen || to.chosen
          ? undefined
          : PURGE.find(([a, b]) => a === from.role && b === to.role)?.[2];
      return [
        [i + 1, j + 1, measured ?? Math.round(table[i]![j]! * PANEL_PURGE)],
      ];
    }),
  );
}

/** The layers (1-based, as Bambu Studio counts them) that hold more than white. */
function colourLayers(mode: LightMode): {
  first: number;
  last: number;
  facing: boolean;
} {
  if (mode === 'FLAT')
    // The inlays fill the face's layers: every colour on the first layer.
    return { first: 2, last: flatInlayLayers(), facing: true };
  // A photo panel's colours sit behind its white face: magenta layers, then gold.
  const layers = Math.round(
    (LIGHT_PRINT.colourMm - LIGHT_PRINT.firstLayerMm) /
      LIGHT_PRINT.photoLayerMm,
  );
  return {
    first: 2,
    last: 1 + 2 * Math.max(layers, LIGHT_PRINT.colourLayers),
    facing: false,
  };
}

/**
 * How a light panel prints on the X2D, face down: every filament from the AMS on the left
 * nozzle, white first on the first layer (no specks in the face), then each layer in the
 * reverse order of the one before, so no layer starts with a change and black never goes
 * straight to white; 100 % infill and one wall (the light shows the thickness, not the
 * pattern); 0.08 mm layers for photo panels, 0.12 for logo panels; a lift on every travel and
 * travel kept inside printed areas (no strings over the face). `filaments`: the project's, in
 * order (white first).
 */
export function panelPrintSetup(
  mode: LightMode,
  filaments: readonly PanelFilament[],
  name: string,
): PrintSetup {
  const photo = mode !== 'FLAT';
  const n = filaments.length;
  const temperatures = filaments.map((f) =>
    String(f.chosen ? CHOSEN_TEMPERATURE : TEMPERATURE[f.role]),
  );
  const forward = filaments.map((_, i) => i + 1);
  const backward = [...forward].reverse();
  const { first, last, facing } = colourLayers(mode);
  const otherLayers: [number, number, number[]][] = [];
  if (n > 1)
    for (let layer = first; layer <= last; layer++) {
      // The face's layer ran forward (FLAT) or held white alone (photo: ends on white).
      const reverse = facing ? layer % 2 === 0 : layer % 2 === 1;
      otherLayers.push([layer, layer, reverse ? backward : forward]);
    }
  return {
    plate: name,
    process: {
      layer_height: photo
        ? String(LIGHT_PRINT.photoLayerMm)
        : String(LIGHT_PRINT.flatLayerMm),
      initial_layer_print_height: String(LIGHT_PRINT.firstLayerMm),
      sparse_infill_density: '100%',
      // Bambu Studio takes 100 % only in a line pattern (grid is refused: "invalid values").
      sparse_infill_pattern: 'zig-zag',
      wall_loops: '1',
      top_surface_pattern: 'monotonic',
      bottom_surface_pattern: 'monotonic',
      reduce_crossing_wall: '1',
      brim_type: 'no_brim',
      enable_support: '0',
      enable_prime_tower: n > 1 ? '1' : '0',
      prime_tower_width: '35',
      ...(photo
        ? {
            outer_wall_speed: '60',
            inner_wall_speed: '80',
            sparse_infill_speed: '100',
            internal_solid_infill_speed: '100',
            top_surface_speed: '60',
          }
        : {}),
    },
    printer: { z_hop_types: 'Spiral Lift', retraction_length: '1' },
    filament: {
      nozzle_temperature: temperatures,
      nozzle_temperature_initial_layer: temperatures,
      filament_retraction_length: filaments.map(() => '1'),
      filament_prime_volume: filaments.map(() => '45'),
    },
    purge: purges(filaments),
    firstLayer: forward,
    otherLayers,
    leftNozzle: true,
  };
}
