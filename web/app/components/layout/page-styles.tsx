import css from '~/app.css?inline';

const ID = 'page-styles';

/**
 * The site's styles, written into the page itself: as a file of their own they shared a slow
 * line with every script, and nothing shows before they are there. The browser's copy of the
 * code doesn't carry them: it keeps what the page came with.
 */
const styles = import.meta.env.SSR
  ? css
  : (document.getElementById(ID)?.textContent ?? '');

// While developing, a change to the styles shows at once.
if (import.meta.env.DEV && !import.meta.env.SSR) void import('~/app.css');

export const PageStyles = () => (
  <style id={ID} dangerouslySetInnerHTML={{ __html: styles }} />
);
