/**
 * A small line drawing for each production step, so a step can be recognised
 * without reading: scissors for sewing & cutting, a pencil for design, a needle
 * and thread for embroidery, a stitched seam for final sewing, an iron for
 * finishing, fringes for kuchet, a van for off-site.
 */
export function StageIcon({ stage, className = "h-5 w-5" }: { stage: string; className?: string }) {
  const common = {
    className,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true
  };
  switch (stage) {
    case "SEWING_CUTTING":
    case "CUTTING":
    case "SEWING":
      // Scissors
      return (
        <svg {...common}>
          <circle cx="6" cy="6" r="3" />
          <circle cx="6" cy="18" r="3" />
          <path d="M8.6 7.6 20 18M8.6 16.4 20 6" />
        </svg>
      );
    case "DESIGN":
      // Pencil
      return (
        <svg {...common}>
          <path d="M4 20l4-1 11-11a2.1 2.1 0 0 0-3-3L5 16l-1 4z" />
          <path d="M14 7l3 3" />
        </svg>
      );
    case "EMBROIDERY":
      // Needle with a looping thread
      return (
        <svg {...common}>
          <path d="M19 3 9 13" />
          <path d="M17.5 4.5l2-2" />
          <path d="M9 13c-3 0-5 1.5-5 3.5S6 20 8 18.5s1-4-1.5-3.5" />
          <circle cx="15" cy="16" r="1.2" />
          <circle cx="19" cy="12" r="1.2" />
        </svg>
      );
    case "FINAL_SEWING":
      // Two pieces joined by a stitched seam
      return (
        <svg {...common}>
          <path d="M4 5h7v14H4zM13 5h7v14h-7z" />
          <path d="M12 6v2M12 11v2M12 16v2" />
        </svg>
      );
    case "FINISHING":
      // Iron
      return (
        <svg {...common}>
          <path d="M3 17h15a3 3 0 0 0 3-3v-1a5 5 0 0 0-5-5H9" />
          <path d="M3 17l2-6h11" />
          <path d="M9 8V6h5" />
        </svg>
      );
    case "FRINGE_TWISTING":
      // Fringed edge
      return (
        <svg {...common}>
          <path d="M3 6h18" />
          <path d="M5 6v10M9 6v12M13 6v10M17 6v12M21 6v8" />
        </svg>
      );
    case "OFF_SITE":
      // Van
      return (
        <svg {...common}>
          <path d="M2 7h11v9H2zM13 10h4l3 3v3h-7" />
          <circle cx="6" cy="17.5" r="1.8" />
          <circle cx="16.5" cy="17.5" r="1.8" />
        </svg>
      );
    case "SHOWROOM":
    case "done":
      // Hanger
      return (
        <svg {...common}>
          <path d="M12 7a2 2 0 1 1 2-2" />
          <path d="M12 7v1.5L3 15h18l-9-6.5" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="4" />
        </svg>
      );
  }
}
