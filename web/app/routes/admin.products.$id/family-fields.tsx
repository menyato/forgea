import type { ProductFamily } from '@forgea/types';
import { PRODUCT_FAMILY_NAME_MAX_LENGTH } from '@forgea/validation/constants';
import { useState } from 'react';
import { Field } from '~/components/ui/field';

/** What the form sends of a family: none without its name. */
const familyValue = (f: { name: string; group: string; label: string }) =>
  f.name.trim()
    ? {
        name: f.name,
        ...(f.group.trim() ? { group: f.group } : {}),
        label: f.label,
      }
    : null;

/**
 * The family a product is a style of ("Figure": "Woman", "Classic"). The shop shows a family's
 * group once, its styles chosen on its page, the colours kept.
 */
export function FamilyFields({
  family,
  errors,
}: {
  family: ProductFamily | null;
  errors: Partial<Record<string, string>>;
}) {
  const [value, setValue] = useState({
    name: family?.name ?? '',
    group: family?.group ?? '',
    label: family?.label ?? '',
  });
  const field = (key: keyof typeof value, label: string, hint: string) => (
    <Field
      label={label}
      name={`family-${key}`}
      autoComplete="off"
      maxLength={PRODUCT_FAMILY_NAME_MAX_LENGTH}
      value={value[key]}
      onChange={(e) => setValue({ ...value, [key]: e.currentTarget.value })}
      hint={hint}
    />
  );
  const error = Object.entries(errors).find(([k]) =>
    k.startsWith('family'),
  )?.[1];
  return (
    <>
      <input
        type="hidden"
        name="family"
        value={JSON.stringify(familyValue(value))}
      />
      {field(
        'name',
        'Family (optional)',
        'The same word on every style of it, e.g. Figure: the shop shows them as one product',
      )}
      {value.name.trim() !== '' &&
        field(
          'group',
          'Group (optional)',
          'When a family has more than one piece, e.g. Woman: the shop shows each once, as “Woman figure”',
        )}
      {value.name.trim() !== '' &&
        field('label', 'This style', 'What customers pick, e.g. Classic')}
      {error && <p className="text-sm text-danger">{error}</p>}
    </>
  );
}
