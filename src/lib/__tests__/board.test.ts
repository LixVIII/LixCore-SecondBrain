import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/plugin-fs", () => ({}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const { simplify, strokePath } = await import("../board");

describe("tableau blanc : traits", () => {
  it("allège un trait sans perdre son début ni sa fin", () => {
    const pts = [0, 0, 0.2, 0.1, 0.4, 0.2, 10, 10, 10.3, 10.1, 20, 20];
    const out = simplify(pts);
    expect(out.slice(0, 2)).toEqual([0, 0]);
    expect(out.slice(-2)).toEqual([20, 20]);
    expect(out.length).toBeLessThan(pts.length);
  });
  it("produit un tracé lissé valide (et un point pour un simple clic)", () => {
    expect(strokePath([5, 5])).toMatch(/^M5,5/);
    const d = strokePath([0, 0, 10, 5, 20, 0, 30, 5]);
    expect(d.startsWith("M0,0")).toBe(true);
    expect(d).toContain("Q");
    expect(d.endsWith("L30,5")).toBe(true);
  });
});
