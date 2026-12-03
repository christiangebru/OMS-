import { describe, it, expect } from "@jest/globals";
import { buildMakerMessage } from "../src/utils/offSite.js";

describe("buildMakerMessage", () => {
  it("asks the maker to write the code only when the garment has no label", () => {
    const base = { code: "ORD-1-1", customerName: "Almaz", clothingType: "Netela", work: ["FRINGE_TWISTING"] };
    expect(buildMakerMessage(base)).toContain("Please write ORD-1-1 on the garment.");
    const labelled = buildMakerMessage({ ...base, hasLabel: true });
    expect(labelled).not.toContain("Please write");
    expect(labelled).toContain("Work: Fringe twisting (kuchet)");
  });

  it("tells the maker how the garment should look and links the design pictures", () => {
    const msg = buildMakerMessage({
      code: "ORD-2-1",
      customerName: "Abebe",
      clothingType: "Shirt",
      work: ["SEWING_CUTTING"],
      hasLabel: true,
      design: { fabric: "Cotton", color: "White", neckType: "V-shape", handType: "wide" },
      pictures: ["https://api.example.com/uploads/a.jpg"]
    });
    expect(msg).toContain("Fabric: Cotton · Colour: White · Neck style: V-shape · Sleeve style: wide");
    expect(msg).toContain("Design pictures:\nhttps://api.example.com/uploads/a.jpg");
  });
});
