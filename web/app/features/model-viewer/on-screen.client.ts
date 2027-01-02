import { useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';

/** Whether this canvas is on the screen: a scene scrolled away asks for no more frames. */
export function useOnScreen() {
  const { gl, invalidate } = useThree();
  const seen = useRef(true);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      seen.current = entry?.isIntersecting ?? true;
      if (seen.current) invalidate();
    });
    observer.observe(gl.domElement);
    return () => observer.disconnect();
  }, [gl, invalidate]);
  return seen;
}
