import { useEffect, useRef, useState } from "react";

export const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A number that counts up to its value. */
export function useCountUp(value: number, ms = 700) {
  const [shown, setShown] = useState(() => (calm() || document.hidden ? value : 0));
  const from = useRef(shown);
  useEffect(() => {
    const start = from.current;
    from.current = value;
    if (start === value || calm() || document.hidden) return setShown(value);
    let frame = 0;
    const t0 = performance.now();
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / ms);
      setShown(Math.round(start + (value - start) * (1 - (1 - p) ** 3)));
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    // Frames stop in a hidden tab: the right number must still end up on screen.
    const end = window.setTimeout(() => setShown(value), ms + 100);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(end);
    };
  }, [value, ms]);
  return shown;
}
