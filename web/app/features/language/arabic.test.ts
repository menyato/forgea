import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { arabic } from './arabic';
import { catalogue } from './arabic-catalogue';
import { designers } from './arabic-designers';
import { messages } from './arabic-messages';
import { pages } from './arabic-pages';

const APP = join(import.meta.dirname, '../..');

/** Every text the shop's code gives its translator, as written: `t('…')`, `t.rich('…')`. */
function textsOfShop(): string[] {
  const texts = new Set<string>();
  const add = (node: ts.Expression): void => {
    if (ts.isStringLiteralLike(node)) texts.add(node.text);
    else if (ts.isConditionalExpression(node)) {
      add(node.whenTrue);
      add(node.whenFalse);
    }
  };
  const visit = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      /^t(\.rich|\.message)?$/.test(node.expression.getText()) &&
      node.arguments[0]
    )
      add(node.arguments[0]);
    ts.forEachChild(node, visit);
  };
  for (const file of readdirSync(APP, { recursive: true, encoding: 'utf8' })) {
    if (!/\.tsx?$/.test(file) || /\.test\.|language/.test(file)) continue;
    const source = readFileSync(join(APP, file), 'utf8');
    if (source.includes('features/language/'))
      visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true));
  }
  return [...texts];
}

const places = (text: string) => (text.match(/\{\d+\}/g) ?? []).toSorted();

describe('the Arabic', () => {
  it('has every text of the shop', () => {
    const texts = textsOfShop();
    expect(texts.length).toBeGreaterThan(500);
    expect(texts.filter((text) => !Object.hasOwn(arabic, text))).toEqual([]);
  });

  it('keeps the values of every text', () => {
    const wrong = Object.entries(arabic).filter(
      ([from, to]) => places(from).join() !== places(to).join(),
    );
    expect(wrong).toEqual([]);
  });

  it('says each text in one place', () => {
    const all = [catalogue, designers, messages, pages].flatMap(Object.keys);
    expect(all.filter((text, i) => all.indexOf(text) !== i)).toEqual([]);
  });
});
