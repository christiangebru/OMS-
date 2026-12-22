import { useId } from "react";

/**
 * A woven border in the manner of the tibeb on habesha dresses and netelas:
 * rows of thread around a repeating diamond. Decorative only.
 */
export function TibebBand({ vertical = false, thin = false, className }: { vertical?: boolean; /** A quiet trim: the same weave in one tone (the text colour), 20px high, no background. */ thin?: boolean; className?: string }) {
  // Its own id: a copy inside a hidden menu cannot lend its pattern to a visible one.
  const id = `tibeb${useId().replace(/:/g, "")}`;
  if (thin) {
    return (
      <svg className={className} aria-hidden="true" focusable="false">
        <defs>
          <pattern id={id} width="32" height="48" patternUnits="userSpaceOnUse" patternTransform="scale(0.41667)">
            <path d="M0 3h32M0 45h32" stroke="currentColor" strokeWidth="2.5" />
            <path fillRule="evenodd" d="M16 11 29 24 16 37 3 24ZM16 18 22 24 16 30 10 24Z" fill="currentColor" />
            <path d="M0 18 6 12H-6ZM32 18 38 12H26ZM0 30 6 36H-6ZM32 30 38 36H26Z" fill="currentColor" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#${id})`} />
      </svg>
    );
  }
  return (
    <svg className={className} aria-hidden="true" focusable="false">
      <defs>
        <pattern id={id} width="32" height="48" patternUnits="userSpaceOnUse" patternTransform={vertical ? "rotate(90)" : undefined}>
          <rect width="32" height="48" fill="#F4F0E8" />
          <path d="M0 2h32M0 46h32" stroke="#9E3B2F" strokeWidth="4" />
          <path d="M0 8h32M0 40h32" stroke="#C39A3F" strokeWidth="2" />
          <path d="M16 12 28 24 16 36 4 24Z" fill="#2F4738" />
          <path d="M16 17 23 24 16 31 9 24Z" fill="#C39A3F" />
          <path d="M16 21 19 24 16 27 13 24Z" fill="#9E3B2F" />
          <path d="M0 18 6 12H-6ZM32 18 38 12H26ZM0 30 6 36H-6ZM32 30 38 36H26Z" fill="#9E3B2F" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}
