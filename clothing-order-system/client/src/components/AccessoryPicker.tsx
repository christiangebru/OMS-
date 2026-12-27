import { GarmentIcon } from "@/components/GarmentIcon";
import { FEMALE_ACCESSORY_OPTIONS, NETELA_KEYS, type AccessoryKey } from "@/lib/clothingAudience";
import { typeName } from "@/lib/format";
import type { ClothingTypeConfig } from "@/lib/types";
import clsx from "clsx";

/** Belt and netela to go with a garment. One netela at most: picking a kind replaces the other. */
export function AccessoryPicker({
  types,
  value,
  onChange,
  netelaOnly = false
}: {
  types: ClothingTypeConfig[];
  value: AccessoryKey[];
  onChange: (keys: AccessoryKey[]) => void;
  /** Men and boys: no belt. */
  netelaOnly?: boolean;
}) {
  const options = FEMALE_ACCESSORY_OPTIONS.filter((o) => !netelaOnly || NETELA_KEYS.includes(o.id));
  function toggle(id: AccessoryKey) {
    if (value.includes(id)) return onChange(value.filter((k) => k !== id));
    onChange([...(NETELA_KEYS.includes(id) ? value.filter((k) => !NETELA_KEYS.includes(k)) : value), id]);
  }
  return (
    <>
      <p className="mt-4 text-xs font-semibold text-ink">{netelaOnly ? "Netela (optional)" : "Accessories (optional)"}</p>
      <div className={clsx("mt-2 grid gap-2", netelaOnly ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
        {options.map((opt) => {
          const on = value.includes(opt.id);
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={on}
              className={clsx(
                "flex min-h-14 items-center gap-3 rounded-control px-3 text-left text-sm font-medium transition active:scale-[0.98]",
                on ? "bg-accent text-white" : "bg-canvas text-ink-muted"
              )}
              onClick={() => toggle(opt.id)}
            >
              <GarmentIcon type={opt.id} />
              {typeName(types.find((t) => t.key === opt.id)?.label || opt.label)}
            </button>
          );
        })}
      </div>
    </>
  );
}
