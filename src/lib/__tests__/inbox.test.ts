import { describe, expect, it, vi } from "vitest";

// Le composant importe Tauri : on ne teste que la lecture du fichier Inbox
vi.mock("@tauri-apps/plugin-fs", () => ({}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: vi.fn() }));
vi.mock("../../capture/CaptureApp", () => ({ INBOX: "Inbox.md" }));

const { parseInbox } = await import("../../components/InboxTriage");

describe("tri de l'Inbox : lecture des idées", () => {
  const md = [
    "# Inbox",
    "",
    "Idées capturées au vol (Ctrl+Alt+N).",
    "- Acheter du café _(24/11, 09:12)_",
    "- [ ] Appeler Léa _(24/11, 10:00)_",
    "- Idée longue _(24/11, 11:30)_",
    "  deuxième ligne",
    "  troisième ligne",
    "- Sans horodatage",
  ].join("\n");

  it("trouve chaque idée, tâche et continuation de ligne", () => {
    const e = parseInbox(md);
    expect(e.map((x) => x.text)).toEqual(["Acheter du café", "Appeler Léa", "Idée longue\ndeuxième ligne\ntroisième ligne", "Sans horodatage"]);
    expect(e.map((x) => x.task)).toEqual([false, true, false, false]);
    expect(e[0].stamp).toBe("24/11, 09:12");
  });

  it("garde le texte exact pour retirer l'idée du fichier sans rien abîmer", () => {
    const e = parseInbox(md);
    expect(md.includes(e[2].raw)).toBe(true);
    expect(e[2].raw.split("\n")).toHaveLength(3);
  });
});
