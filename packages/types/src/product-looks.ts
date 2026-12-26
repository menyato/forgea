/**
 * A ready-made look of a product with many choices ("Sad", "Graduate"): several options picked at
 * once, by the names of the options and their values; the others stay as they are.
 */
export interface ProductLook {
  /** What it is a look of ("Expression"), shown over the looks of that group. */
  group: string;
  name: string;
  picks: Record<string, string>;
}

const MOST = 60;
const LONGEST = 60;

/** Whether these are looks: they come from a catalogue file. */
export const isProductLooks = (v: unknown): v is ProductLook[] =>
  Array.isArray(v) &&
  v.length <= MOST &&
  v.every((look: unknown) => {
    if (typeof look !== 'object' || look === null) return false;
    const { group, name, picks } = look as Record<string, unknown>;
    if (!isName(group) || !isName(name)) return false;
    if (typeof picks !== 'object' || picks === null || Array.isArray(picks))
      return false;
    const all = Object.entries(picks);
    return (
      all.length > 0 && all.length <= MOST && all.flat().every((x) => isName(x))
    );
  });

const isName = (v: unknown): boolean =>
  typeof v === 'string' && v.length > 0 && v.length <= LONGEST;
