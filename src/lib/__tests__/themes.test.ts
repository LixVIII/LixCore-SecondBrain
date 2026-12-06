import { describe, expect, it } from "vitest";
import { UI_THEMES } from "../uiTheme";

describe("thèmes d'interface", () => {
  it("chaque thème a un identifiant unique (sinon choisir l'un affiche l'autre)", () => {
    const ids = UI_THEMES.map((t) => t.id);
    const doublons = ids.filter((id, i) => ids.indexOf(id) !== i);
    expect(doublons).toEqual([]);
  });
  it("l'identifiant « custom » est réservé au thème personnalisé", () => {
    expect(UI_THEMES.some((t) => t.id === "custom")).toBe(false);
  });
});
