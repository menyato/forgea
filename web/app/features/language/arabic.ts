import { catalogue } from './arabic-catalogue';
import { designers } from './arabic-designers';
import { messages } from './arabic-messages';
import { pages } from './arabic-pages';
import type { Dictionary } from './translator';

/** The shop in Arabic, by its English texts. */
export const arabic: Dictionary = {
  ...catalogue,
  ...messages,
  ...designers,
  ...pages,
};
