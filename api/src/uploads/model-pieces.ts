import {
  isModelForms,
  isWorn,
  type ModelPieces,
  type Move,
  poseOf,
  type Wear,
  wornChoices,
} from '@forgea/types';
import type { ZipEntry } from './zip-reader.js';

/** Which choice every swappable piece belongs to, written by the studio's Figurine Maker. */
const PIECES_FILE = 'Metadata/forgea_pieces.json';
const MAX_BYTES = 1024 * 1024;

/** A 3MF's swappable pieces: its choices, and the choices of each piece by its part id. */
export interface ProjectPieces extends ModelPieces {
  wears: Map<string, Wear>;
}

/** The swappable pieces a 3MF says it has; null when it has none (or they don't read). */
export function piecesOf(
  entries: ReadonlyMap<string, ZipEntry>,
): ProjectPieces | null {
  const entry = entries.get(PIECES_FILE);
  if (!entry || entry.size > MAX_BYTES) return null;
  try {
    const json = JSON.parse(entry.read(MAX_BYTES).toString('utf8')) as Record<
      string,
      unknown
    >;
    if (
      json['version'] !== 1 ||
      !isRecord(json['start']) ||
      !Object.values(json['start']).every((v) => typeof v === 'string') ||
      !isWear(json['choices']) ||
      !isRecord(json['pieces']) ||
      !Object.values(json['pieces']).every(isWear)
    )
      return null;
    return {
      start: json['start'] as Record<string, string>,
      choices: json['choices'],
      ...(isModelForms(json['forms']) ? { forms: json['forms'] } : {}),
      wears: new Map(Object.entries(json['pieces'] as Record<string, Wear>)),
    };
  } catch {
    return null;
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isWear = (v: unknown): v is Wear =>
  isRecord(v) &&
  Object.values(v).every(
    (list) => Array.isArray(list) && list.every((x) => typeof x === 'string'),
  );

/**
 * A project's text files with only the pieces picked (by the names of the choices): the others
 * leave the meshes, the object they belong to and the slicer's settings, so what opens in the
 * slicer is what the customer saw, the head turned as they chose (a piece's mesh is in the frame
 * the file's forms are in). Unchanged for a project without swappable pieces.
 */
export function withPicked(
  files: readonly { name: string; text: string }[],
  pieces: ProjectPieces | null,
  picked: Readonly<Record<string, string>>,
): { name: string; text: string }[] {
  if (!pieces) return [...files];
  const worn = wornChoices(pieces, picked);
  const pose = poseOf(pieces.forms, worn);
  const out = new Set(
    [...pieces.wears].filter(([, w]) => !isWorn(w, worn)).map(([id]) => id),
  );
  return files
    .filter((f) => f.name !== PIECES_FILE)
    .map(({ name, text }) => {
      if (name.endsWith('.model')) {
        const kept = withoutMeshes(text, out);
        return { name, text: pose ? posed(kept, pose) : kept };
      }
      if (name !== 'Metadata/model_settings.config') return { name, text };
      return {
        name,
        text: text.replace(
          /[ \t]*<part id="(\d+)"[^>]*>[\s\S]*?<\/part>\r?\n?/g,
          (all, id: string) => (out.has(id) ? '' : all),
        ),
      };
    });
}

/** A model file with every corner of its meshes moved. */
function posed(xml: string, pose: Move): string {
  const p = new Float64Array(3);
  return xml.replace(
    /<vertex x="([^"]+)" y="([^"]+)" z="([^"]+)"/g,
    (_, x: string, y: string, z: string) => {
      p[0] = Number(x);
      p[1] = Number(y);
      p[2] = Number(z);
      pose(p);
      return `<vertex x="${p[0].toFixed(4)}" y="${p[1].toFixed(4)}" z="${p[2].toFixed(4)}"`;
    },
  );
}

/** A model file without these mesh objects and the components that place them. */
function withoutMeshes(xml: string, ids: ReadonlySet<string>): string {
  const kept: string[] = [];
  let from = 0;
  // Meshes run to many megabytes: found by position, never by a pattern across them.
  for (let at = xml.indexOf('<object '); at >= 0;) {
    const tagEnd = xml.indexOf('>', at);
    const end = xml.indexOf('</object>', tagEnd);
    if (tagEnd < 0 || end < 0) break;
    const tag = xml.slice(at, tagEnd);
    const id = / id="(\d+)"/.exec(tag)?.[1];
    const mesh = xml.startsWith('<mesh>', tagEnd + 1);
    if (id && mesh && ids.has(id)) {
      kept.push(xml.slice(from, at));
      from = end + '</object>'.length;
    }
    at = xml.indexOf('<object ', end);
  }
  kept.push(xml.slice(from));
  return kept
    .join('')
    .replace(
      /<component [^>]*\bobjectid="(\d+)"[^>]*\/>/g,
      (all, id: string) => (ids.has(id) ? '' : all),
    );
}
