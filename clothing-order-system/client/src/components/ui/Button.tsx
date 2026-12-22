import clsx from "clsx";
import type { ButtonHTMLAttributes } from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "tertiary";
type Size = "sm" | "md" | "lg";

export function Button({
  variant = "primary",
  size = "md",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size }) {
  return (
    <button
      className={clsx(
        "inline-flex items-center justify-center gap-1.5 rounded-control font-medium transition duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" && "min-h-11 px-2.5 py-1.5 text-xs sm:min-h-9",
        size === "md" && "min-h-12 px-3.5 py-2 text-sm sm:min-h-11",
        size === "lg" && "min-h-12 px-4 py-3 text-base",
        variant === "primary" && "bg-accent text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.14),0_1px_2px_rgb(28_25_22/0.18)] hover:bg-accent-hover",
        variant === "secondary" && "border border-line bg-surface text-ink hover:bg-canvas",
        variant === "ghost" && "text-ink-muted hover:bg-canvas hover:text-ink",
        variant === "tertiary" && "text-accent hover:underline",
        variant === "danger" && "bg-red-700 text-white hover:bg-red-800",
        className
      )}
      {...props}
    />
  );
}
