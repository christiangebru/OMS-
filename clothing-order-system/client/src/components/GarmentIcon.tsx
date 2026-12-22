/** What a garment is, as a drawing: dress, shirt, trouser, belt or netela. */
export function garmentKind(type?: string | null) {
  const s = String(type || "").toLowerCase();
  if (/netela|ነጠላ/.test(s)) return "netela";
  if (/belt|ቀበቶ/.test(s)) return "belt";
  if (/pant|trouser|ሱሪ/.test(s)) return "trouser";
  if (/shirt|top|ሸሚዝ/.test(s)) return "shirt";
  if (/dress|kemis|ቀሚስ/.test(s)) return "dress";
  return "other";
}

const SHAPES: Record<string, { body: string; detail: string }> = {
  dress: { body: "M9 3.5 5.5 6l1.6 3.200L9 8.400l-.4 3.600L5 20.500h14L15.400 12 15 8.400l1.900.8L18.500 6 15 3.500c-.5 1.400-1.600 2.200-3 2.200s-2.500-.8-3-2.200Z", detail: "M8.600 12h6.800M12 5.700V12M5.900 18.400h12.200" },
  shirt: { body: "M9 4 4.500 6.200 6 10.500l2-.6V20h8V9.900l2 .6 1.500-4.300L15 4c-.5 1.300-1.600 2-3 2s-2.500-.7-3-2Z", detail: "M12 6v6M12 9h.01" },
  trouser: { body: "M7.500 4h9l1.500 16h-4.200L12 9.500 10.200 20H6L7.500 4Z", detail: "M7.200 7h9.600" },
  belt: { body: "M3 9.500h18v5H3z", detail: "M9.500 8h5v8h-5zM12 12h3.500M18 12h.01" },
  netela: { body: "M5 4h14v13H5z", detail: "M5 13.500h14M7 17v3M9.500 17v3M12 17v3M14.500 17v3M17 17v3M9 15.200h.01M12 15.200h.01M15 15.200h.01" },
  other: { body: "M12 8.500 3.200 15.200c-.9.7-.4 2.300.8 2.300h16c1.200 0 1.700-1.600.8-2.300L12 8.500Z", detail: "M12 8.500v-.9a2.100 2.100 0 1 0-2.100-2.100" }
};

export function GarmentIcon({ type, className = "h-7 w-7" }: { type?: string | null; className?: string }) {
  const { body, detail } = SHAPES[garmentKind(type)];
  return (
    <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={body} fill="currentColor" fillOpacity={0.14} />
      <path d={detail} />
    </svg>
  );
}

/** The square shown where a garment has no photo. */
export function GarmentTile({ type, className = "h-16 w-16" }: { type?: string | null; className?: string }) {
  return (
    <span className={`flex shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent ${className}`}>
      <GarmentIcon type={type} className="h-3/5 w-3/5" />
    </span>
  );
}
