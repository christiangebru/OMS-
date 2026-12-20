/** One simple line drawing per section, shared by the menus and page headings. */
const PATHS = {
  dashboard: "M4 11.5 12 5l8 6.5M6.5 10v9h11v-9",
  orders: "M8 4h8l3 3v13H5V4h3M9 11h6M9 15h6",
  customers: "M9.5 11a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4ZM3.5 19c0-3 2.6-5 6-5s6 2 6 5M16 5.2a3 3 0 0 1 0 5.6M18 14.5c1.6.8 2.5 2.4 2.5 4.5",
  owed: "M4 7h16v11H4zM4 10.5h16M15 14.5h2",
  production: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  scan: "M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M7 12h10",
  distribution: "M10 11a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4ZM4 19c0-3 2.6-5 6-5 1.3 0 2.500.3 3.500.9M14.5 17.5l2 2 4-4.5",
  labels: "M4 12V4h8l8 8-8 8-8-8ZM8.500 8.500h.01",
  offsite: "M3 6h11v10H3zM14 9h4l3 3.500V16h-7M7 19a1.800 1.800 0 1 0 0-3.600 1.800 1.800 0 0 0 0 3.600ZM17 19a1.800 1.800 0 1 0 0-3.600 1.800 1.800 0 0 0 0 3.600Z",
  staff: "M5 7h14v13H5zM9 7V4h6v3M12 13.500a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM8.500 17c.6-1.600 1.900-2.300 3.500-2.300s2.900.7 3.500 2.300",
  payroll: "M3 6h18v12H3zM12 14.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5ZM6 9.500h.01M18 14.500h.01",
  settings: "M4 7h9M17 7h3M4 17h3M11 17h9M15 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM9 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
  reports: "M4 4v16h16M8 16v-4M12 16V8M16 16v-6",
  prices: "M12 3v18M16.500 7c-.8-1.300-2.300-2-4.500-2-2.600 0-4.200 1.300-4.200 3.200 0 4.600 9 2.400 9 7.100 0 2.200-1.900 3.700-4.800 3.700-2.300 0-4-.9-4.800-2.500",
  logins: "M8 15.500a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM12 11.500h9M18 11.500V15M21 11.500v2.500",
  system: "M4 5h16v11H4zM9 20h6M12 16v4M7 11h2.500l1.500-3 2 5 1.500-2H17",
  general: "M5 6h14M5 12h14M5 18h14",
  menu: "M4 7h16M4 12h16M4 17h16",
  filter: "M4 5h16l-6 7.500V19l-4-2v-4.500L4 5Z",
  close: "M6 6l12 12M18 6 6 18"
} as const;

export type IconName = keyof typeof PATHS;

export function NavIcon({ name, className = "h-5 w-5" }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  );
}
