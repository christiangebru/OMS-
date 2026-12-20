import { useState } from "react";
import { ApiError, imageUrlFromPath, patchOrderItemImage, uploadImage, uploadOrderItemImages } from "@/lib/api";
import type { OrderItemImage } from "@/lib/types";

type Value = { tiletColor?: string; tiletPattern?: string; images?: OrderItemImage[] };

/** Trousers and the plain menen netela have no tilet. */
export function canHaveTilet(item: { clothingCode?: string; clothingType?: string }) {
  const code = String(item.clothingCode || "").toUpperCase();
  return code !== "NETELA" && code !== "PANTS" && !/trouser|pant/i.test(String(item.clothingType || ""));
}

/** The woven border: its colour, pattern and a photo of the piece to match. */
export function TiletFields({
  value,
  onChange,
  orderItemId,
  onError
}: {
  value: Value;
  onChange: (patch: Value) => void;
  /** Set for a saved garment: the photo is stored on it straight away. */
  orderItemId?: string;
  onError?: (msg: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const images = value.images || [];
  const photos = images.filter((im) => im.category === "tilet");

  async function add(file: File) {
    setBusy(true);
    try {
      if (orderItemId) {
        const [made] = (await uploadOrderItemImages(orderItemId, [file])) as OrderItemImage[];
        if (made._id) await patchOrderItemImage(orderItemId, made._id, { category: "tilet" });
        onChange({ images: [...images, { ...made, category: "tilet" }] });
      } else {
        const { path } = await uploadImage(file);
        onChange({ images: [...images, { imageUrl: path, caption: "", category: "tilet", sortOrder: images.length }] });
      }
    } catch (e) {
      onError?.(e instanceof ApiError ? e.message : "Photo upload failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className="space-y-3 rounded-lg border border-line p-3">
      <legend className="px-1 text-sm font-semibold text-ink">Tilet</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="ui-label">Tilet colour</span>
          <input className="ui-input" maxLength={60} placeholder="e.g. gold and green" value={value.tiletColor || ""} onChange={(e) => onChange({ tiletColor: e.target.value })} />
        </label>
        <label className="block">
          <span className="ui-label">Tilet pattern</span>
          <input className="ui-input" maxLength={60} placeholder="Name or number" value={value.tiletPattern || ""} onChange={(e) => onChange({ tiletPattern: e.target.value })} />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {photos.map((im) => (
          <img key={im.imageUrl} src={imageUrlFromPath(im.imageUrl)} alt="Tilet" className="h-14 w-14 rounded-control object-cover" />
        ))}
        <label className="inline-flex min-h-11 cursor-pointer items-center rounded-control border border-line px-3 text-sm font-semibold text-ink focus-within:ring-2 focus-within:ring-accent">
          {busy ? "Uploading…" : photos.length ? "Add another photo" : "Add tilet photo"}
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void add(file);
            }}
          />
        </label>
      </div>
    </fieldset>
  );
}
