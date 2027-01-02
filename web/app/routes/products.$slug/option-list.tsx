import { useT } from '~/features/language/use-t';
import {
  PRODUCT_SIZE_GROUP_ID,
  type ProductLook,
  type ProductOption,
} from '@forgea/types';
import { useState } from 'react';
import { Button } from '~/components/ui/button';
import { type Choices, OptionPicker } from './option-picker';

/** More options than this are chosen in the editor, beside the model. */
const MOST_OPEN = 7;

/** Whether the choices are many: made in the editor, the page itself only a start. */
export const isLong = (options: readonly ProductOption[]) =>
  options.length > MOST_OPEN;

/**
 * Everything a product lets customers choose. A few options are all open; a piece made to one's
 * own taste (a figure: face, hair, outfit, then a colour for every part) has its size and its
 * ready-made looks on the page, and the rest in the editor, a part at a time.
 */
export function OptionList({
  options,
  choices,
  onChoose,
  looks,
  wears,
  onLook,
  onSurprise,
  onStartAgain,
  share,
  full,
  page,
}: {
  options: readonly ProductOption[];
  choices: Choices;
  onChoose: (option: ProductOption, value: string) => void;
  /** Ready-made looks, each several choices at once, and whether one is chosen now. */
  looks: readonly ProductLook[];
  wears: (look: ProductLook) => boolean;
  onLook: (look: ProductLook) => void;
  /** With many choices: a design made up at random, as a start. */
  onSurprise: () => void;
  onStartAgain: () => void;
  /** Beside them: sends the design to somebody. */
  share: React.ReactNode;
  /** Whether a choice can't be made now: the print already holds all the colours it takes. */
  full: (option: ProductOption, value: string) => boolean;
  /** In the editor: only these, everything open. */
  page?: 'looks' | 'shape' | 'colours' | undefined;
}) {
  const t = useT();
  const picker = (o: ProductOption, named = true) => (
    <OptionPicker
      key={o.groupId}
      option={o}
      named={named}
      value={choices[o.groupId]}
      onChange={(v) => onChoose(o, v)}
      full={(v) => full(o, v)}
    />
  );
  const quick = <Looks looks={looks} wears={wears} onLook={onLook} />;
  if (!isLong(options) && !page)
    return (
      <>
        {quick}
        {options.map((o) => picker(o))}
      </>
    );
  const size = options.filter((o) => o.groupId === PRODUCT_SIZE_GROUP_ID);
  const shapes = options.filter((o) => !o.recolours && !size.includes(o));
  const colours = options.filter((o) => o.recolours);
  if (page === 'shape' || page === 'colours')
    return (
      <OneByOne
        key={page}
        options={page === 'shape' ? shapes : [...size, ...colours]}
        choices={choices}
        picker={picker}
      />
    );
  return (
    <>
      {!page && size.map((o) => picker(o))}
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" onClick={onSurprise}>
          {t('Surprise me')}
        </Button>
        <Button variant="quiet" onClick={onStartAgain}>
          {t('Start again')}
        </Button>
        {share}
      </div>
      {quick}
    </>
  );
}

/** The parts in a row of buttons, the choices of the one picked under it: the editor's way. */
function OneByOne({
  options,
  choices,
  picker,
}: {
  options: readonly ProductOption[];
  choices: Choices;
  picker: (option: ProductOption, named: boolean) => React.ReactNode;
}) {
  const t = useT();
  const [picked, setPicked] = useState<string | null>(null);
  const now = options.find((o) => o.groupId === picked) ?? options[0];
  if (!now) return null;
  return (
    <div className="grid gap-5">
      <div
        role="tablist"
        aria-label={t('Part')}
        className="flex flex-wrap gap-2"
      >
        {options.map((o) => {
          const hex = o.choices.find(
            (c) => c.id === choices[o.groupId],
          )?.swatchHex;
          return (
            <button
              key={o.groupId}
              type="button"
              role="tab"
              aria-selected={o === now}
              onClick={() => setPicked(o.groupId)}
              className="flex min-h-11 items-center gap-2 rounded-md bg-surface px-3 text-sm text-text-muted hover:text-text aria-selected:bg-text aria-selected:text-background"
            >
              {hex && (
                <span
                  aria-hidden="true"
                  className="size-4 rounded-full border border-border"
                  style={{ backgroundColor: hex }}
                />
              )}
              {t(o.name)}
            </button>
          );
        })}
      </div>
      {picker(now, true)}
    </div>
  );
}

/** Quick starts: one click makes several choices ("Sad": eyes, brows and mouth). */
function Looks({
  looks,
  wears,
  onLook,
}: {
  looks: readonly ProductLook[];
  wears: (look: ProductLook) => boolean;
  onLook: (look: ProductLook) => void;
}) {
  const t = useT();
  return [...new Set(looks.map((l) => l.group))].map((group) => (
    <fieldset key={group}>
      <legend className="mb-2 text-lg font-semibold">{t(group)}</legend>
      <div className="flex flex-wrap gap-2">
        {looks
          .filter((l) => l.group === group)
          .map((l) => (
            <button
              key={t(l.name)}
              type="button"
              aria-pressed={wears(l)}
              onClick={() => onLook(l)}
              className="min-h-11 rounded-md border border-border px-3 text-sm hover:border-primary aria-pressed:border-primary aria-pressed:bg-surface aria-pressed:font-semibold"
            >
              {t(l.name)}
            </button>
          ))}
      </div>
    </fieldset>
  ));
}
