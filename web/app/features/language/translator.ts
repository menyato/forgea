import { createElement, Fragment, type ReactNode } from 'react';

/** What a text says in another language, by its English text. */
export type Dictionary = Readonly<Record<string, string>>;

type Value = string | number | null | undefined | false;

export interface Translator {
  /**
   * A text in the visitor's language, given in English. `{0}`, `{1}`… stand for the values after
   * it, so each language puts them where its sentence needs them. A text without a translation
   * (a new product's name) is shown as it is.
   */
  (text: string, ...values: Value[]): string;
  /**
   * A message made elsewhere with its values already in it (a refusal from the server: "At most
   * 12 characters"): found by the text it was made from, `At most {0} characters`.
   */
  message(text: string): string;
  /** The same as the first, when a value is more than words: a link, a price. */
  rich(text: string, ...values: ReactNode[]): ReactNode;
}

const PLACE = /\{(\d+)\}/;
const PLACES = /\{\d+\}/g;

/** Matches what a text says once its values are in it. */
const madeFrom = (text: string) =>
  new RegExp(
    `^${text
      .split(PLACES)
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('(.+)')}$`,
  );

export function createTranslator(dictionary: Dictionary | null): Translator {
  // Object.hasOwn: a text like "constructor" must not find what every object carries.
  const find = (text: string) =>
    dictionary && Object.hasOwn(dictionary, text) ? dictionary[text]! : text;
  const translate = (text: string, ...values: Value[]) =>
    values.length === 0
      ? find(text)
      : find(text)
          .split(PLACE)
          .map((part, i) => (i % 2 ? shown(values[Number(part)]) : part))
          .join('');
  const message = (text: string) => {
    if (!dictionary || Object.hasOwn(dictionary, text)) return find(text);
    for (const from of Object.keys(dictionary)) {
      if (!PLACE.test(from) || from.replace(PLACES, '').length < 8) continue;
      const values = madeFrom(from).exec(text);
      if (values) return translate(from, ...values.slice(1).map(find));
    }
    return text;
  };
  return Object.assign(translate, {
    message,
    rich: (text: string, ...values: ReactNode[]) =>
      createElement(
        Fragment,
        null,
        // Every second part is a place's number.
        ...find(text)
          .split(PLACE)
          .map((part, i) => (i % 2 ? values[Number(part)] : part)),
      ),
  });
}

const shown = (value: Value) =>
  value === null || value === undefined || value === false ? '' : value;
