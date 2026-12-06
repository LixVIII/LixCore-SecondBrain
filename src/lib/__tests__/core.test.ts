import { describe, expect, it } from "vitest";
import { rewriteLinks } from "../linkRewrite";
import { splitFrontmatter, toggleTaskAtLine } from "../markdown";
import { parseProperties, setProperties } from "../properties";
import { bucketOf, extractTasks } from "../tasks";
import { extractCodeBlocks } from "../codeBlocks";
import { replaceInContent, searchVault } from "../vaultSearch";
import { isProtectedPath } from "../protect";
import { validateName } from "../vault";

const V = "D:/Vault";

describe("protection de MAIN", () => {
  it("protège le vault, MAIN et le dossier racine du graphe", () => {
    expect(isProtectedPath(V, V, "")).toBe(true);
    expect(isProtectedPath(V, `${V}/MAIN`, "")).toBe(true);
    expect(isProtectedPath(V, `${V}/main`, "")).toBe(true);
    expect(isProtectedPath(V, `${V}/Racine`, "Racine")).toBe(true);
  });
  it("ne protège pas les autres dossiers", () => {
    expect(isProtectedPath(V, `${V}/Projets`, "")).toBe(false);
    expect(isProtectedPath(V, `${V}/Projets/MAIN`, "")).toBe(false);
  });
});

describe("réécriture des [[liens]] après déplacement", () => {
  const moved = [{ oldPath: `${V}/A/Note.md`, newRel: "B/Note", oldName: "Note", newName: "Note" }];
  const resolve = (t: string) => (t.toLowerCase().endsWith("note") ? `${V}/A/Note.md` : null);
  it("garde [[Note]] si le nom est unique", () => {
    expect(rewriteLinks([{ path: "x", content: "voir [[Note]]" }], moved, resolve, new Set())).toEqual([]);
  });
  it("réécrit un lien par chemin en gardant titre et alias", () => {
    const r = rewriteLinks([{ path: "x", content: "[[A/Note#Intro|texte]]" }], moved, resolve, new Set());
    expect(r[0].content).toBe("[[B/Note#Intro|texte]]");
  });
  it("ne touche jamais aux blocs de code", () => {
    const content = "```\n[[A/Note]]\n```";
    expect(rewriteLinks([{ path: "x", content }], moved, resolve, new Set())).toEqual([]);
  });
});

describe("markdown", () => {
  it("sépare le frontmatter", () => {
    const s = splitFrontmatter("---\na: 1\n---\nCorps");
    expect(s.frontmatter).toBe("a: 1");
    expect(s.body).toBe("Corps");
  });
  it("coche une tâche", () => {
    expect(toggleTaskAtLine("- [ ] a\n- [x] b", 1)).toBe("- [x] a\n- [x] b");
    expect(toggleTaskAtLine("texte", 1)).toBeNull();
  });
  it("refuse les noms invalides", () => {
    expect(validateName("ok")).toBeNull();
    expect(validateName("a/b")).not.toBeNull();
  });
});

describe("propriétés", () => {
  const doc = '---\ntitle: Ma fiche\ntags: [ui, "a: b"]\nstatus: en cours\nliste:\n  - un\n  - deux\nobj:\n  x: 1\n---\nCorps';
  it("lit valeurs, listes et listes en bloc", () => {
    const p = parseProperties(doc);
    expect(p.find((x) => x.key === "title")?.value).toBe("Ma fiche");
    expect(p.find((x) => x.key === "tags")?.value).toEqual(["ui", "a: b"]);
    expect(p.find((x) => x.key === "liste")?.value).toEqual(["un", "deux"]);
    expect(p.find((x) => x.key === "obj")?.raw).toBeDefined();
  });
  it("réécrit sans perdre le corps ni les blocs non reconnus", () => {
    const p = parseProperties(doc).map((x) => (x.key === "status" ? { ...x, value: "fini" } : x));
    const out = setProperties(doc, p);
    expect(out.endsWith("---\nCorps")).toBe(true);
    expect(out).toContain("status: fini");
    expect(out).toContain("obj:\n  x: 1");
    expect(parseProperties(out).find((x) => x.key === "tags")?.value).toEqual(["ui", "a: b"]);
  });
  it("crée et retire le frontmatter", () => {
    expect(setProperties("Corps", [{ key: "a", value: "1" }])).toBe("---\na: 1\n---\nCorps");
    expect(setProperties("---\na: 1\n---\nCorps", [])).toBe("Corps");
  });
});

describe("tâches", () => {
  it("lit état et échéance, ignore le code", () => {
    const t = extractTasks("p", "- [ ] Faire 📅 2026-11-25\n- [x] Fini\n```\n- [ ] pas une tâche\n```");
    expect(t).toHaveLength(2);
    expect(t[0]).toMatchObject({ text: "Faire", due: "2026-11-25", done: false, line: 1 });
    expect(bucketOf(t[0], "2026-11-26")).toBe("overdue");
    expect(bucketOf(t[0], "2026-11-25")).toBe("today");
  });
});

describe("blocs de code", () => {
  it("extrait langage, code et titre", () => {
    const b = extractCodeBlocks("p", "## Tir\n```luau\nlocal x = 1\n```");
    expect(b[0]).toMatchObject({ lang: "luau", code: "local x = 1", heading: "Tir", line: 2 });
  });
});

describe("recherche dans le vault", () => {
  const notes = [{ path: "a", content: "Bonjour monde\nbonjour" }, { path: "b", content: "rien" }];
  const opts = { caseSensitive: false, wholeWord: false, regex: false };
  it("trouve sans tenir compte de la casse", () => {
    const r = searchVault(notes, "bonjour", opts);
    expect(r).toHaveLength(1);
    expect(r[0].count).toBe(2);
  });
  it("remplace, avec groupes en mode regex", () => {
    expect(replaceInContent("a.b a.b", "a.b", "x", opts)).toEqual({ content: "x x", count: 2 });
    expect(replaceInContent("v1 v2", String.raw`v(\d)`, "w$1", { ...opts, regex: true }).content).toBe("w1 w2");
  });
  it("respecte le mot entier", () => {
    expect(replaceInContent("chat chaton", "chat", "X", { ...opts, wholeWord: true }).content).toBe("X chaton");
  });
});

describe("mise à jour d'une propriété", () => {
  it("change, ajoute et retire", async () => {
    const { updateProperty } = await import("../properties");
    expect(updateProperty("---\nstatus: a\n---\nX", "status", "b")).toBe("---\nstatus: b\n---\nX");
    expect(updateProperty("X", "status", "a")).toBe("---\nstatus: a\n---\nX");
    expect(updateProperty("---\nstatus: a\n---\nX", "status", null)).toBe("X");
  });
});

describe("modèles du vault", () => {
  it("remplit titre, date et heure", async () => {
    const { fillTemplate, isTemplatePath } = await import("../templates");
    const d = new Date(2026, 10, 21, 9, 5);
    expect(fillTemplate("# {{title}} — {{ date }} {{time}}", "Idée", d)).toBe("# Idée — 2026-11-21 09:05");
    expect(isTemplatePath("_templates/Projet.md")).toBe(true);
    expect(isTemplatePath("a/_templates/x.md")).toBe(true);
    expect(isTemplatePath("templates/x.md")).toBe(false);
  });
});

describe("blocs déplaçables", () => {
  it("trouve paragraphe, liste et code, puis déplace", async () => {
    const { EditorState } = await import("@codemirror/state");
    const { blockAt, moveBlock } = await import("../../editor/blockDrag");
    const doc = "# T\n\npara 1\nsuite\n\n- a\n  - a1\n- b\n\n```\ncode\n```";
    const s = EditorState.create({ doc });
    expect(blockAt(s.doc, 3, 0)).toEqual({ first: 3, last: 4 });
    expect(blockAt(s.doc, 6, 0)).toEqual({ first: 6, last: 7 });
    expect(blockAt(s.doc, 11, 0)).toEqual({ first: 10, last: 12 });
    expect(blockAt(s.doc, 2, 0)).toBeNull();
    // « - b » avant « - a »
    const tr = moveBlock(s, { first: 8, last: 8 }, 6)!;
    expect(tr.state.doc.toString()).toBe("# T\n\npara 1\nsuite\n\n- b\n- a\n  - a1\n\n```\ncode\n```");
    // paragraphe tout à la fin
    const tr2 = moveBlock(s, { first: 3, last: 4 }, s.doc.lines + 1)!;
    expect(tr2.state.doc.toString().endsWith("```\npara 1\nsuite")).toBe(true);
    expect(moveBlock(s, { first: 3, last: 4 }, 4)).toBeNull();
  });
});
