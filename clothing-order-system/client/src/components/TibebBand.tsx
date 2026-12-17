/**
 * A woven border in the manner of the tibeb on habesha dresses and netelas:
 * rows of thread around a repeating diamond. Decorative only.
 */
export function TibebBand({ vertical = false, className }: { vertical?: boolean; className?: string }) {
  const id = vertical ? "tibeb-v" : "tibeb-h";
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
