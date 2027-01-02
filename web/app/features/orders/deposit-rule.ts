import type { OrderSettings } from '@forgea/pricing';
import type { Translator } from '~/features/language/translator';

/**
 * The shop's deposit rule in the customer's words ("A 50% deposit starts orders above $30."),
 * or null when no order pays one.
 */
export function depositRule(s: OrderSettings, t: Translator): string | null {
  const percent = Number(s.depositPercent);
  if (!s.depositEnabled || !(percent > 0)) return null;
  const above =
    s.depositAboveTotal === null
      ? null
      : t('orders above ${0}', Number(s.depositAboveTotal));
  const on = [s.depositOnCustom ? t('made-to-order pieces') : null, above]
    .filter((x): x is string => x !== null)
    .join(t(' and '));
  return on ? t('A {0}% deposit starts {1}.', percent, on) : null;
}
