export type MeasurementCategory = "male" | "female" | "child" | "baby";

export type MeasurementField = {
  key: string;
  label: string;
  unit: string;
  /** maps onto the customer Measurement columns vs JSON `fields` */
  store: "column" | "fields";
  column?: "chest" | "waist" | "hip" | "shoulder" | "sleeveLength" | "inseam" | "neck";
};

export type MeasurementGroup = {
  id: string;
  label: string;
  fields: MeasurementField[];
};

export const MEASUREMENT_SCHEMAS: Record<MeasurementCategory, MeasurementGroup[]> = {
  male: [
    {
      id: "upper",
      label: "Shirt",
      fields: [
        { key: "shirtLength", label: "Length", unit: "cm", store: "fields" },
        { key: "chest", label: "Chest", unit: "cm", store: "column", column: "chest" },
        { key: "waist", label: "Waist", unit: "cm", store: "column", column: "waist" },
        { key: "shoulder", label: "Shoulder", unit: "cm", store: "column", column: "shoulder" },
        { key: "neck", label: "Neck (collar)", unit: "cm", store: "column", column: "neck" },
        { key: "wrist", label: "Wrist", unit: "cm", store: "fields" },
        { key: "bicep", label: "Upper arm (muscle width)", unit: "cm", store: "fields" }
      ]
    },
    {
      id: "sleeves",
      label: "Sleeve",
      fields: [{ key: "sleeveLength", label: "Arm length", unit: "cm", store: "column", column: "sleeveLength" }]
    },
    {
      id: "lower",
      label: "Trousers",
      fields: [
        { key: "inseam", label: "Height (trouser length)", unit: "cm", store: "column", column: "inseam" },
        { key: "waist", label: "Waist", unit: "cm", store: "column", column: "waist" },
        { key: "hip", label: "Hip", unit: "cm", store: "column", column: "hip" },
        { key: "thigh", label: "Thigh", unit: "cm", store: "fields" },
        { key: "rise", label: "Patlet (waist to crotch)", unit: "cm", store: "fields" },
        { key: "hem", label: "Veil (bottom opening)", unit: "cm", store: "fields" }
      ]
    }
  ],
  female: [
    {
      id: "upper",
      label: "Upper body",
      fields: [
        { key: "bodiceLength", label: "Length (shoulder to waist)", unit: "cm", store: "fields" },
        { key: "bust", label: "Breast", unit: "cm", store: "column", column: "chest" },
        { key: "shoulder", label: "Shoulder", unit: "cm", store: "column", column: "shoulder" },
        { key: "armhole", label: "Armhole", unit: "cm", store: "fields" }
      ]
    },
    {
      id: "sleeves",
      label: "Sleeve",
      fields: [{ key: "sleeveLength", label: "Sleeve length", unit: "cm", store: "column", column: "sleeveLength" }]
    },
    {
      id: "lower",
      label: "Lower body",
      fields: [
        { key: "waist", label: "Waist", unit: "cm", store: "column", column: "waist" },
        { key: "skirtLength", label: "Length (waist to foot)", unit: "cm", store: "fields" }
      ]
    }
  ],
  child: [
    {
      id: "body",
      label: "Body",
      fields: [
        { key: "height", label: "Height", unit: "cm", store: "fields" },
        { key: "chest", label: "Chest", unit: "cm", store: "column", column: "chest" },
        { key: "waist", label: "Waist", unit: "cm", store: "column", column: "waist" },
        { key: "shoulder", label: "Shoulder", unit: "cm", store: "column", column: "shoulder" },
        { key: "sleeveLength", label: "Sleeve", unit: "cm", store: "column", column: "sleeveLength" }
      ]
    }
  ],
  baby: [
    {
      id: "body",
      label: "Body",
      fields: [
        { key: "height", label: "Length / height", unit: "cm", store: "fields" },
        { key: "chest", label: "Chest", unit: "cm", store: "column", column: "chest" },
        { key: "waist", label: "Waist", unit: "cm", store: "column", column: "waist" }
      ]
    }
  ]
};

/** Keep digits and one decimal point only (measurements are plain numbers). */
export function cleanNumber(raw: string) {
  const s = raw.replace(",", ".").replace(/[^0-9.]/g, "");
  const i = s.indexOf(".");
  return i === -1 ? s : s.slice(0, i + 1) + s.slice(i + 1).replace(/\./g, "");
}

export type MeasureScope = "upper" | "lower" | "all" | "none";

export function groupsForScope(category: MeasurementCategory, scope: MeasureScope = "all") {
  const groups = MEASUREMENT_SCHEMAS[category] || [];
  if (scope === "all") {
    // The same measurement (e.g. waist) is asked once, in the first group that has it.
    const seen = new Set<string>();
    return groups.map((g) => ({
      ...g,
      fields: g.fields.filter((f) => (seen.has(f.key) ? false : (seen.add(f.key), true)))
    }));
  }
  if (scope === "none") return [];
  if (scope === "upper") return groups.filter((g) => g.id === "upper" || g.id === "sleeves");
  if (scope === "lower") return groups.filter((g) => g.id === "lower");
  return groups;
}

export function categoryToItemGender(category: MeasurementCategory): "male" | "female" | "kids" {
  if (category === "male") return "male";
  if (category === "female") return "female";
  return "kids";
}

export function itemGenderToCategory(gender?: string, size?: string): MeasurementCategory {
  if (size === "baby") return "baby";
  if (gender === "kids" || size === "kids") return "child";
  if (gender === "male") return "male";
  return "female";
}

export function valuesToItemMeasurements(
  category: MeasurementCategory,
  values: Record<string, string>
) {
  return {
    gender: categoryToItemGender(category),
    chest: values.chest || values.bust || "",
    breast: values.bust || "",
    waist: values.waist || "",
    shoulder: values.shoulder || "",
    arm: values.sleeveLength || "",
    height: values.height || values.shirtLength || "",
    vest: values.hip || "",
    inseam: values.inseam || "",
    neck: values.neck || "",
    armhole: values.armhole || "",
    wrist: values.wrist || "",
    bicep: values.bicep || "",
    thigh: values.thigh || "",
    rise: values.rise || "",
    hem: values.hem || "",
    bodiceLength: values.bodiceLength || "",
    skirtLength: values.skirtLength || ""
  };
}

export function valuesToCustomerMeasurementBody(
  category: MeasurementCategory,
  values: Record<string, string>,
  notes = ""
) {
  const body: Record<string, unknown> = { category, notes, fields: {} as Record<string, number> };
  for (const group of MEASUREMENT_SCHEMAS[category]) {
    for (const field of group.fields) {
      const raw = values[field.key];
      if (!raw) continue;
      const num = Number(raw);
      if (Number.isNaN(num)) continue;
      if (field.store === "column" && field.column) body[field.column] = num;
      else (body.fields as Record<string, number>)[field.key] = num;
    }
  }
  return body;
}

type PastItem = { createdAt: string; size?: string; measurements?: Record<string, unknown> | null };
type Profile = { category?: string; recordedAt: string; fields?: Record<string, unknown> } & Record<string, unknown>;

/** A saved garment's measurements under the form's field keys. */
export function itemMeasureValues(m: Record<string, unknown>): Record<string, string> {
  const v = (k: string) => (m[k] == null ? "" : String(m[k]));
  return {
    chest: v("chest"),
    bust: v("breast") || v("chest"),
    waist: v("waist"),
    hip: v("vest"),
    shoulder: v("shoulder"),
    sleeveLength: v("arm"),
    height: v("height"),
    shirtLength: v("height"),
    inseam: v("inseam"),
    neck: v("neck"),
    armhole: v("armhole"),
    wrist: v("wrist"),
    bicep: v("bicep"),
    thigh: v("thigh"),
    rise: v("rise"),
    hem: v("hem"),
    bodiceLength: v("bodiceLength"),
    skirtLength: v("skirtLength")
  };
}

/**
 * What we already know about this person for this kind of form: each field
 * from the newest garment or saved profile that has it.
 */
export function knownMeasurements(
  category: MeasurementCategory,
  items: PastItem[],
  profiles: Profile[] = []
): { values: Record<string, string>; from: string } | null {
  const gender = categoryToItemGender(category);
  const fields = MEASUREMENT_SCHEMAS[category].flatMap((g) => g.fields);
  const sources = [
    ...items
      .filter((it) => it.measurements && it.measurements.gender === gender && (it.size === "baby") === (category === "baby"))
      .map((it) => ({ at: it.createdAt, values: itemMeasureValues(it.measurements!) })),
    ...profiles
      .filter((p) => p.category === category)
      .map((p) => ({
        at: p.recordedAt,
        values: Object.fromEntries(
          fields.map((f) => {
            const raw = f.store === "column" && f.column ? p[f.column] : p.fields?.[f.key];
            return [f.key, raw == null ? "" : String(raw)];
          })
        ) as Record<string, string>
      }))
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

  const values: Record<string, string> = {};
  let from = "";
  for (const source of sources) {
    for (const f of fields) {
      if (values[f.key] || !source.values[f.key]) continue;
      values[f.key] = source.values[f.key];
      from = from || source.at;
    }
  }
  return from ? { values, from } : null;
}
