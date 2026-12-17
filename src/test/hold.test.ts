import { describe, expect, it } from "vitest";
import { countedCosts, isSold } from "@/lib/data";

describe("held orders", () => {
  it("are not counted as sold", () => {
    expect(isSold("hold")).toBe(false);
    expect(isSold("void")).toBe(false);
    expect(isSold("sent")).toBe(true);
    expect(isSold(null)).toBe(true);
  });
  it("keep their costs out until confirmed", () => {
    const costs = [
      { source: "app", doc_kind: "invoice", doc_id: "SGN-S-1", amount: 100 },
      { source: "app", doc_kind: "invoice", doc_id: "SGN-S-2", amount: 50 },
    ];
    const sales = [
      { source: "app", doc_kind: "invoice", doc_id: "SGN-S-1", doc_status: "hold" },
      { source: "app", doc_kind: "invoice", doc_id: "SGN-S-2", doc_status: "sent" },
    ];
    expect(countedCosts(costs, sales).map((c) => c.doc_id)).toEqual(["SGN-S-2"]);
  });
});
