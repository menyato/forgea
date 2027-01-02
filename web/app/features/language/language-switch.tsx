import { Form, useLocation } from 'react-router';
import { LANGUAGE_NAMES, otherLanguage } from './language';
import { useLanguage } from './use-t';

/**
 * One button to the other language, named in it. It loads the page anew (with or without
 * JavaScript): the other language's texts come with it, and the page turns to its direction.
 */
export function LanguageSwitch({ className }: { className?: string }) {
  const other = otherLanguage(useLanguage());
  const { pathname, search } = useLocation();
  return (
    <Form method="post" action="/language" reloadDocument>
      <input type="hidden" name="language" value={other} />
      <input type="hidden" name="returnTo" value={pathname + search} />
      <button type="submit" lang={other} className={className}>
        {LANGUAGE_NAMES[other]}
      </button>
    </Form>
  );
}
