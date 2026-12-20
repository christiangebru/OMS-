import { Children, isValidElement } from "react";
import type { OrderItem } from "@/lib/types";
import { audienceShortLabel } from "@/lib/clothingAudience";
import { typeName } from "@/lib/format";
import { embroideryTypeLabel, widthRange } from "@/components/EmbroiderySpecs";

type SpecItem = Partial<OrderItem> & {
  clothingType?: string;
  clothingCode?: string;
  fabricType?: string;
  innerFabricColor?: string;
  wearerName?: string;
  ownFabric?: boolean;
  tiletColor?: string;
  tiletPattern?: string;
  color?: string;
  notes?: string;
  neckType?: string;
  handType?: string;
  size?: string;
  audience?: string;
  itemKind?: string;
  quantity?: number;
  measurements?: OrderItem["measurements"];
};

function val(v?: string | number | null) {
  if (v == null) return "";
  const s = String(v).trim();
  return s && s !== "unspecified" ? s : "";
}

function Row({ k, v, plain }: { k: string; v?: string; plain?: boolean }) {
  if (!v) return null;
  return (
    <div className="grid grid-cols-[7.5rem_1fr] gap-3 py-1.5 text-sm">
      <dt className="text-ink-muted">{k}</dt>
      <dd className={`font-medium text-ink ${plain ? "" : "capitalize"}`}>{v}</dd>
    </div>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  // A row with no value renders nothing, so a block of only empty rows has no heading either.
  const items = Children.toArray(children).filter(
    (c) => Boolean(c) && !(isValidElement<{ v?: string }>(c) && c.type === Row && !c.props.v)
  );
  if (!items.length) return null;
  return (
    <section>
      <h3 className="ui-label border-b border-line pb-1">{title}</h3>
      <dl className="mt-1">{items}</dl>
    </section>
  );
}

function isTrouser(type?: string) {
  return /pant|trouser/i.test(String(type || ""));
}

function isShirt(type?: string) {
  return /shirt|top/i.test(String(type || ""));
}

export function SpecSheet({ item }: { item: SpecItem }) {
  const m: Partial<NonNullable<OrderItem["measurements"]>> = item.measurements || {};
  const accessory = item.itemKind === "accessory";
  const trouser = !accessory && isTrouser(item.clothingType);
  const shirt = !accessory && isShirt(item.clothingType);

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Block title="Garment">
        <Row k="For" plain v={item.wearerName || ""} />
        <Row k="Type" v={typeName(item.clothingType)} />
        <Row k="Code" v={item.clothingCode} />
        <Row k="Category" v={audienceShortLabel(item.audience)} />
        <Row k="Quantity" v={item.quantity ? String(item.quantity) : ""} />
        {accessory ? null : <Row k="Size" v={val(item.size)} />}
        <Row k="Cut size" plain v={item.fabricSize === "custom" ? "Custom cut" : val(item.fabricSize)} />
        <Row k="Length" v={item.length === "full" ? "Full length" : item.length === "short" ? "Short" : ""} />
      </Block>
      <Block title="Fabric">
        <Row k="Fabric" v={val(item.fabricType)} />
        <Row k="Cloth from" plain v={item.ownFabric ? "Customer's own" : ""} />
        <Row k="Color" v={val(item.color)} />
        {accessory ? null : <Row k="Geber (inner)" v={val(item.innerFabricColor)} />}
        <Row k="Tilet colour" plain v={item.tiletColor || ""} />
        <Row k="Tilet pattern" plain v={item.tiletPattern || ""} />
      </Block>
      <Block title="Embroidery">
        <Row k="Type" v={embroideryTypeLabel(item.embroideryType || "")} />
        <Row k="Width" plain v={widthRange(item.embroideryWidthCm)?.label || ""} />
        <Row k="Length" plain v={item.embroideryLengthCm ? `${item.embroideryLengthCm} cm` : ""} />
        <Row k="Density" v={item.embroideryType ? val(item.embroideryDensity || "") : ""} />
      </Block>
      {accessory || trouser ? null : (
        <Block title={shirt ? "Shirt" : "Measurements"}>
          <Row k={m.breast ? "Breast" : "Chest"} v={val(m.breast || m.chest)} />
          <Row k="Waist" v={val(m.waist)} />
          <Row k="Neck (collar)" v={val(m.neck)} />
          <Row k="Shoulder" v={val(m.shoulder)} />
          <Row k="Armhole" v={val(m.armhole)} />
          <Row k="Arm length" v={val(m.arm)} />
          <Row k="Upper arm" v={val(m.bicep)} />
          <Row k="Wrist" v={val(m.wrist)} />
          <Row k="Length" v={val(m.height)} />
          <Row k="Shoulder to waist" v={val(m.bodiceLength)} />
          <Row k="Waist to foot" v={val(m.skirtLength)} />
          {shirt ? null : <Row k="Hip" v={val(m.vest)} />}
        </Block>
      )}
      {trouser ? (
        <Block title="Trouser">
          <Row k="Waist" v={val(m.waist)} />
          <Row k="Height" v={val(m.inseam || m.height)} />
          <Row k="Hip" v={val(m.vest)} />
          <Row k="Thigh" v={val(m.thigh)} />
          <Row k="Patlet" v={val(m.rise)} />
          <Row k="Veil" v={val(m.hem)} />
          <Row k="Fit / size" v={val(item.size)} />
        </Block>
      ) : accessory ? null : (
        <Block title="Style">
          <Row k="Neck style" v={val(item.neckType)} />
          <Row k="Sleeve style" v={val(item.handType)} />
        </Block>
      )}
      {val(item.notes) ? (
        <Block title="Special instructions">
          <p className="py-1.5 text-sm text-ink">{item.notes}</p>
        </Block>
      ) : null}
    </div>
  );
}
