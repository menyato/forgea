import { useT } from '~/features/language/use-t';
import type { DesignSummary } from '@forgea/types';

/**
 * How a personalised piece reads, in the cart, an order and the dashboard: the text, its
 * font and colours (each letter's, for initials and single letters) and its size. Spans only:
 * it sits inside an item's line.
 */
export function DesignLines({ design: d }: { design: DesignSummary }) {
  const t = useT();
  return (
    <span className="grid gap-0.5 text-sm">
      <span className="block min-w-0 break-words">
        {d.text ? (
          <>
            <span dir="auto" className="font-semibold">
              “{d.text}”
            </span>{' '}
            {t('in')} {d.font}, {t(d.textColour)}
          </>
        ) : (
          <>
            {t('Plaque in')} {t(d.textColour)}
          </>
        )}
        {d.accentColour
          ? `, ${d.style === 'COUPLE' ? t('heart') : t('initial')} ${t(d.accentColour)}`
          : ''}
        {d.accentFont ? t(' (initial in {0})', d.accentFont) : ''}
        {d.decor ? `, ${t(d.decor).toLowerCase()}` : ''}
        {d.decorColour ? t(' in {0}', t(d.decorColour)) : ''}
        {d.baseColour ? t(' on {0}', t(d.baseColour)) : ''}
        {d.shape ? `, ${t(d.shape).toLowerCase()}` : ''}
        {d.logo
          ? d.logo === 'Your logo'
            ? t(', with your logo')
            : t(', with the {0} logo', d.logo)
          : ''}
        {/* Orders made before logos printed in colour have no logoColours. */}
        {d.logo && d.logoColours?.length
          ? t(' in {0}', d.logoColours.map((c) => t(c)).join(', '))
          : ''}
      </span>
      {d.subtitle && (
        <span dir="auto" className="block">
          {t('Under the name: “{0}”', d.subtitle)}
        </span>
      )}
      {d.items && d.items.length > 0 && (
        <span dir="auto" className="block min-w-0 break-words">
          {t('On it:')}{' '}
          {d.items
            .map((i) => t('{0} in {1}', t(i.label), t(i.colour)))
            .join(' · ')}
        </span>
      )}
      {d.letters && d.letters.length > 0 && (
        <span className="block text-text-muted">
          {d.letters
            .map((l) => `${l.char}: ${l.font}, ${t(l.colour)}`)
            .join(' · ')}
        </span>
      )}
      <span className="block text-text-muted">
        {round(d.sizeMm.x)} × {round(d.sizeMm.y)} {t('mm')}
      </span>
    </span>
  );
}

const round = (mm: number) => Math.round(mm);
