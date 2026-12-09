import { describe, expect, it } from "vitest";
import { lastMonthKeys, monthKeys, stockSeries, sumSeries } from "@/lib/stock-months";

describe("month-wise stock", () => {
  it("lists months", () => {
    expect(monthKeys("2026-11", "2027-02")).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
    expect(lastMonthKeys(3, "2026-12")).toEqual(["2026-10", "2026-11", "2026-12"]);
  });
  it("rebuilds month-end stock backwards from today's stock", () => {
    const months = ["2026-10", "2026-11", "2026-12"];
    const s = stockSeries(
      [{ id: "a", stock: 30 }],
      [
        { product_id: "a", month: "2026-10-01", received: 50, sold: 5, adjusted: 0 },
        { product_id: "a", month: "2026-11-01", received: 0, sold: 10, adjusted: 0 },
        { product_id: "a", month: "2026-12-01", received: 0, sold: 3, adjusted: -2 },
      ],
      months,
    ).get("a")!;
    expect(s.end).toEqual([45, 35, 30]);
    expect(s.received).toEqual([50, 0, 0]);
    // value = units × weight
    expect(sumSeries([{ s, w: 2 }], 3).end).toEqual([90, 70, 60]);
  });
  it("counts movements before the window into the opening", () => {
    const s = stockSeries(
      [{ id: "a", stock: 8 }],
      [
        { product_id: "a", month: "2026-01-01", received: 10, sold: 0, adjusted: 0 },
        { product_id: "a", month: "2026-12-01", received: 0, sold: 2, adjusted: 0 },
      ],
      ["2026-11", "2026-12"],
    ).get("a")!;
    expect(s.end).toEqual([10, 8]);
  });
});
