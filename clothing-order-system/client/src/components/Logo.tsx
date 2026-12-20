import clsx from "clsx";
import wordmark from "@/assets/loom.png";

/**
 * The LOOM logo: the button, then the original lettering.
 * `onDark` is cream on the green panel; otherwise green on a light surface.
 * Size it with a width on the element.
 */
export function Logo({ onDark, className }: { onDark?: boolean; className?: string }) {
  const disc = onDark ? "#F7EBD8" : "#3B4D40";
  const ink = onDark ? "#3B4D40" : "#F7EBD8";
  // The lettering file is cream; on light surfaces its shape is filled green.
  const mask = { maskImage: `url(${wordmark})`, WebkitMaskImage: `url(${wordmark})`, maskSize: "contain", WebkitMaskSize: "contain" };
  return (
    <span role="img" aria-label="LOOM" className={clsx("flex items-center gap-[6%]", className)}>
      <svg viewBox="0 0 310 310" aria-hidden className="h-auto w-[25%] shrink-0">
        <circle cx="155" cy="155" r="155" fill={disc} />
        <circle cx="155" cy="155" r="115" fill="none" stroke={ink} strokeWidth="8" />
        <path d="M120 120 190 190M190 120 120 190" stroke="#C49A3B" strokeWidth="10" />
        <g fill={ink}>
          <circle cx="120" cy="120" r="16" />
          <circle cx="190" cy="120" r="16" />
          <circle cx="120" cy="190" r="16" />
          <circle cx="190" cy="190" r="16" />
        </g>
      </svg>
      {onDark ? (
        <img src={wordmark} alt="" width={570} height={144} className="h-auto min-w-0 flex-1" />
      ) : (
        <span aria-hidden className="aspect-[570/144] min-w-0 flex-1 bg-[#3B4D40]" style={mask} />
      )}
    </span>
  );
}
