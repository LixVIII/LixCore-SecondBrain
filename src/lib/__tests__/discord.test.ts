import { describe, expect, it, vi } from "vitest";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("../uiPrefs", () => ({ useUiPrefs: vi.fn() }));

const { describeActivity } = await import("../discordPresence");

describe("statut Discord", () => {
  it("décrit chaque vue", () => {
    expect(describeActivity("apps", null, false)[0]).toBe("Sur l'accueil");
    expect(describeActivity("home", null, false)[0]).toBe("Parcourt son vault");
    expect(describeActivity("brain", null, false)[0]).toBe("Explore le 3D View");
    expect(describeActivity("canvas", null, false)[0]).toBe("Dessine sur un tableau");
    expect(describeActivity("mail", null, false)[0]).toBe("Lit ses mails");
    expect(describeActivity("editor", null, false)[0]).toBe("Parcourt ses fiches");
  });
  it("ne montre le titre de la fiche que si c'est autorisé", () => {
    expect(describeActivity("editor", "Journal intime", false)).toEqual(["Écrit une fiche", ""]);
    expect(describeActivity("editor", "Plan 2027", true)).toEqual(["Écrit une fiche", "« Plan 2027 »"]);
  });
});
