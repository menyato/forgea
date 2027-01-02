import { useT } from '~/features/language/use-t';
import { useState } from 'react';
import { Button } from '~/components/ui/button';

/** Sends a design to somebody: the phone's own share sheet, or its link copied. */
export function ShareDesign({ name, path }: { name: string; path: string }) {
  const t = useT();
  const [said, setSaid] = useState('');
  const share = async () => {
    const url = new URL(path, window.location.origin).href;
    try {
      if (window.matchMedia('(pointer: coarse)').matches && navigator.share)
        await navigator.share({ title: name, url });
      else {
        await navigator.clipboard.writeText(url);
        setSaid(t('Link copied'));
      }
    } catch (e) {
      // Closed without sharing: nothing to say.
      if (!(e instanceof DOMException && e.name === 'AbortError'))
        setSaid(t('The link could not be copied'));
    }
  };
  return (
    <>
      <Button variant="quiet" onClick={() => void share()}>
        {t('Share this design')}
      </Button>
      <span role="status" className="self-center text-sm text-text-muted">
        {said}
      </span>
    </>
  );
}
