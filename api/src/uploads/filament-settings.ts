import {
  filamentPreset,
  X2D_FILAMENT_PRESETS,
} from '../text-studio/bambu-filaments.js';
import { type Recolour, sameHex } from './print-ready.js';

/** Nozzle °C (then the first layer's) by preset: silk shines printed hotter. */
const TEMPERATURES: Readonly<Record<string, readonly [string, string]>> = {
  [filamentPreset('silk')]: ['225', '225'],
  [filamentPreset('')]: ['210', '215'],
};
const NOZZLE = 'nozzle_temperature';
const FIRST_LAYER = 'nozzle_temperature_initial_layer';

/**
 * The project's settings (JSON) with each recoloured filament printing as its new reel does:
 * plain PLA turned into silk takes the silk preset and its temperatures, and back. Only a
 * filament on one of the studio's own presets changes; any other keeps what its file says.
 */
export function withReels(
  json: string,
  recolours: readonly Recolour[],
): string {
  let settings: Record<string, unknown>;
  try {
    settings = JSON.parse(json) as Record<string, unknown>;
  } catch {
    return json;
  }
  const colours = settings['filament_colour'];
  const presets = settings['filament_settings_id'];
  if (!Array.isArray(colours) || !Array.isArray(presets)) return json;
  let changed = false;
  colours.forEach((colour, i) => {
    const reel = recolours.find((r) => sameHex(r.from, String(colour)))?.reel;
    const preset = reel === undefined ? undefined : filamentPreset(reel);
    const values = preset && X2D_FILAMENT_PRESETS[preset];
    if (
      !values ||
      preset === presets[i] ||
      !X2D_FILAMENT_PRESETS[String(presets[i])]
    )
      return;
    presets[i] = preset;
    const [nozzle, first] = TEMPERATURES[preset]!;
    for (const [key, own] of Object.entries({
      ...values,
      [NOZZLE]: [nozzle],
      [FIRST_LAYER]: [first],
    }))
      setOf(settings[key], i, colours.length, own);
    // Listed as changed from the preset, or Bambu Studio's window drops them.
    const listed = settings['different_settings_to_system'];
    if (Array.isArray(listed) && typeof listed[i + 1] === 'string')
      listed[i + 1] = [
        ...new Set([
          ...(listed[i + 1] as string).split(';').filter(Boolean),
          NOZZLE,
          FIRST_LAYER,
        ]),
      ]
        .sort()
        .join(';');
    changed = true;
  });
  return changed ? JSON.stringify(settings, null, 4) : json;
}

/** Filament `i`'s values in a list that holds the same number for each of the `n` filaments. */
function setOf(
  list: unknown,
  i: number,
  n: number,
  own: readonly string[],
): void {
  if (!Array.isArray(list) || list.length % n !== 0) return;
  const each = list.length / n;
  for (let k = 0; k < each; k++)
    list[i * each + k] = own[Math.min(k, own.length - 1)];
}
