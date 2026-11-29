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
});
