/**
 * A drawing for each production step, so a step can be recognised without
 * reading: scissors, a pencil, an embroidery hoop, a sewing machine, an iron,
 * fringes for kuchet, a van for off-site, a hanger for the showroom.
 * [line, tinted shape]
 */
const SCISSORS = ["M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM8.500 7.700 20.500 18.500M8.500 16.300 20.500 5.500", "M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z"];
const HANGER = ["M12 8.500v-.9a2.100 2.100 0 1 0-2.100-2.100M12 8.500 3.200 15.200c-.9.7-.4 2.300.8 2.300h16c1.200 0 1.700-1.600.8-2.300L12 8.500Z", "M12 8.500 3 16v1.500h18V16Z"];
const SHAPES: Record<string, string[]> = {
  SEWING_CUTTING: SCISSORS,
  CUTTING: SCISSORS,
  SEWING: SCISSORS,
  DESIGN: ["M4 20l1-4.200L15.800 5a2.200 2.200 0 0 1 3.200 3.200L8.200 19 4 20ZM13.800 7l3.200 3.200M12.500 20H20", "M4 20l1-4.200L15.800 5 19 8.200 8.200 19Z"],
  EMBROIDERY: ["M10.500 20.500a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM10.500 10.500v6M7.500 13.500h6M21 3l-6.500 6.500M21 3l-1.500 4", "M10.500 20.500a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z"],
  FINAL_SEWING: ["M3 20h18M5 20v-3h14v3M17.500 17V7H7a2 2 0 0 0-2 2v2h4V9.500M7 11v3.500M17.500 9.500h2.700M20.200 8v3M11 7V4.500h3V7", "M5 7h12.500v10h-5V11H5z"],
  FINISHING: ["M3 18c0-4.500 3.400-7 7.800-7H19l2 7H3ZM9.500 11V9a2.500 2.500 0 0 1 2.500-2.500h4.500A2.500 2.500 0 0 1 19 9v2M12 14.500h.01M15.500 14.500h.01", "M3 18c0-4.500 3.400-7 7.800-7H19l2 7Z"],
  FRINGE_TWISTING: ["M4 4h16v7H4zM6 11v5l-1 4M10 11v9M14 11v9M18 11v5l1 4M7.500 7.500h9", "M4 4h16v7H4z"],
  OFF_SITE: ["M2.500 6.500h11V16h-11zM13.500 10h4l4 3.500V16h-8M6.800 18.800a1.900 1.900 0 1 0 0-3.800 1.900 1.900 0 0 0 0 3.800ZM17.300 18.800a1.900 1.900 0 1 0 0-3.800 1.900 1.900 0 0 0 0 3.800Z", "M2.500 6.500h11V16h-11z"],
  RECEIVED: ["M4 13.500 6.500 5h11L20 13.500V19H4v-5.500ZM4 13.500h4.500l1.200 2.500h4.600l1.200-2.500H20", "M4 13.500h4.500l1.200 2.500h4.600l1.200-2.500H20V19H4Z"],
  SHOWROOM: HANGER,
  done: HANGER
};

export function StageIcon({ stage, className = "h-5 w-5" }: { stage: string; className?: string }) {
  const [line, tint] = SHAPES[stage] || ["M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z", "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z"];
  return (
    <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={tint} fill="currentColor" fillOpacity={0.16} stroke="none" />
      <path d={line} />
    </svg>
  );
}
