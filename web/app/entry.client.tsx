import { startTransition, StrictMode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { HydratedRouter } from 'react-router/dom';
import { loadArabic } from '~/features/language/dictionary';

// The page arrived in its language; the browser needs the same texts before it takes over.
if (document.documentElement.lang === 'ar') await loadArabic();

startTransition(() => {
  hydrateRoot(
    document,
    <StrictMode>
      <HydratedRouter />
    </StrictMode>,
  );
});
