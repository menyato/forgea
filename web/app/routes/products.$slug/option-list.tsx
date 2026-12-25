import { PRODUCT_SIZE_GROUP_ID, type ProductOption } from '@forgea/types';
import { type Choices, OptionPicker } from './option-picker';

/** More options than this fold into rows, so the model stays in view while choosing. */
const MOST_OPEN = 7;

/** Whether the choices are many: folded into rows, the model kept in view above them on phones. */
export const isLong = (options: readonly ProductOption[]) =>
  options.length > MOST_OPEN;

/**
 * Everything a product lets customers choose. A few options are all open; a piece made to one's
 * own taste (a figure: face, hair, outfit, then a colour for every part) has a row for each, with
 * what is chosen now, one open at a time.
 */
export function OptionList({
  options,
  choices,
  onChoose,
  full,
}: {
  options: readonly ProductOption[];
  choices: Choices;
  onChoose: (option: ProductOption, value: string) => void;
  /** Whether a choice can't be made now: the print already holds all the colours it takes. */
  full: (option: ProductOption, value: string) => boolean;
}) {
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
  if (!isLong(options)) return options.map((o) => picker(o));
  const size = options.filter((o) => o.groupId === PRODUCT_SIZE_GROUP_ID);
  const shapes = options.filter((o) => !o.recolours && !size.includes(o));
  const colours = options.filter((o) => o.recolours);
  return (
    <>
      {size.map((o) => picker(o))}
      <Rows title="Shape" options={shapes} choices={choices} picker={picker} />
      <Rows
        title="Colours"
        options={colours}
        choices={choices}
        picker={picker}
      />
    </>
  );
}

function Rows({
  title,
  options,
  choices,
  picker,
}: {
  title: string;
  options: readonly ProductOption[];
  choices: Choices;
  picker: (option: ProductOption, named: boolean) => React.ReactNode;
}) {
  if (options.length === 0) return null;
  return (
    <section aria-label={title}>
      <h2 className="mb-2 text-lg font-semibold">{title}</h2>
      <div className="divide-y divide-border rounded-md border border-border">
        {options.map((o, i) => {
          const chosen = o.choices.find((c) => c.id === choices[o.groupId]);
          return (
            // One name: opening a row closes the one before it, without any script.
            <details
              key={o.groupId}
              name={`options-${title}`}
              open={i === 0 || undefined}
              className="group px-3"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-3 text-sm [&::-webkit-details-marker]:hidden">
                <span className="font-semibold">{o.name}</span>
                <span className="flex items-center gap-2 text-text-muted">
                  {chosen?.swatchHex && (
                    <span
                      aria-hidden="true"
                      className="size-4 rounded-full border border-border"
                      style={{ backgroundColor: chosen.swatchHex }}
                    />
                  )}
                  {chosen?.label}
                  <span
                    aria-hidden="true"
                    className="transition-transform group-open:rotate-180"
                  >
                    ▾
                  </span>
                </span>
              </summary>
              <div className="pb-3">{picker(o, false)}</div>
            </details>
          );
        })}
      </div>
    </section>
  );
}
