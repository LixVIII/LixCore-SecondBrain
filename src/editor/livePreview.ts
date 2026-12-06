import { hideFrontmatter } from "./hideFrontmatter";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { Facet, StateField, type EditorState, type Extension, type Range } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import type { SyntaxNode } from "@lezer/common";
import { parseWikiLink } from "../lib/links";

/**
 * « Live preview » façon Obsidian / Typora : le texte Markdown reste la seule source
 * (le fichier n'est jamais reformaté), mais les symboles sont masqués et le rendu stylé
 * partout où le curseur n'est pas. Les tableaux s'affichent rendus et redeviennent
 * du texte dès qu'on clique dedans.
 */

/** Touches tenues au clic sur un lien : Ctrl = volet de droite, Ctrl+Maj = onglet en arrière-plan. */
export interface LinkMods {
  ctrl: boolean;
  shift: boolean;
}

export interface LiveHandlers {
  openWiki: (target: string, mods?: LinkMods) => void;
  openUrl: (url: string) => void;
  /** Vrai si la fiche visée par [[...]] existe. */
  exists: (target: string) => boolean;
  /** Image intégrée ![[image.png]] : URL affichable (blob), ou null si introuvable. */
  loadImage?: (target: string) => Promise<string | null>;
}

/* ---------- images intégrées ![[image.png]] ---------- */

const IMAGE_EMBED = /!\[\[([^[\]\n|]+?\.(?:png|jpe?g|gif|webp|svg|bmp|avif))(?:\|(\d+))?\]\]/gi;

class ImageWidget extends WidgetType {
  constructor(
    readonly target: string,
    readonly width: number | null,
  ) {
    super();
  }
  eq(other: ImageWidget) {
    return other.target === this.target && other.width === this.width;
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement("span");
    wrap.className = "cm-lp-img";
    const img = document.createElement("img");
    img.alt = this.target;
    if (this.width) img.style.width = `${this.width}px`;
    wrap.appendChild(img);
    const load = view.state.facet(liveHandlers).loadImage;
    if (load) {
      void load(this.target).then((url) => {
        if (url) img.src = url;
        else {
          wrap.classList.add("is-missing");
          wrap.textContent = `Image introuvable : ${this.target}`;
        }
      });
    }
    return wrap;
  }
  ignoreEvent() {
    return false;
  }
}

export const liveHandlers = Facet.define<LiveHandlers, LiveHandlers>({
  combine: (values) =>
    values[0] ?? { openWiki: () => undefined, openUrl: () => undefined, exists: () => true },
});

/* ---------- utilitaires ---------- */

/** Fin du frontmatter YAML (0 s'il n'y en a pas). */
export function frontmatterEnd(state: EditorState): number {
  const head = state.sliceDoc(0, Math.min(state.doc.length, 8000));
  const m = head.match(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/);
  return m ? m[0].length : 0;
}

const CODE_NODES = new Set(["FencedCode", "CodeBlock", "InlineCode", "CodeText"]);
const BLOCK_CODE_NODES = new Set(["FencedCode", "CodeBlock"]);

function hasAncestor(state: EditorState, pos: number, names: Set<string>): boolean {
  for (let n: SyntaxNode | null = syntaxTree(state).resolveInner(pos, 1); n; n = n.parent) {
    if (names.has(n.name)) return true;
  }
  return false;
}

const inCode = (state: EditorState, pos: number) => hasAncestor(state, pos, CODE_NODES);

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Rendu inline minimal pour les cellules de tableau. */
function inlineHtml(text: string): string {
  return escapeHtml(text)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>")
    .replace(/==([^=]+)==/g, "<mark>$1</mark>")
    .replace(/&lt;u&gt;(.+?)&lt;\/u&gt;/g, "<u>$1</u>")
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '<span class="cm-lp-wiki">$2</span>')
    .replace(/\[\[([^\]]+)\]\]/g, '<span class="cm-lp-wiki">$1</span>');
}

/* ---------- widgets ---------- */

class CheckboxWidget extends WidgetType {
  constructor(
    readonly checked: boolean,
    readonly pos: number,
  ) {
    super();
  }
  eq(other: CheckboxWidget) {
    return other.checked === this.checked && other.pos === this.pos;
  }
  toDOM(view: EditorView) {
    const box = document.createElement("span");
    box.className = `cm-lp-task${this.checked ? " is-checked" : ""}`;
    box.setAttribute("role", "checkbox");
    box.setAttribute("aria-checked", String(this.checked));
    box.addEventListener("mousedown", (e) => {
      e.preventDefault();
      const at = this.pos + 1; // le caractère entre [ et ]
      const current = view.state.sliceDoc(at, at + 1);
      view.dispatch({ changes: { from: at, to: at + 1, insert: current === " " ? "x" : " " } });
    });
    return box;
  }
  ignoreEvent() {
    return true;
  }
}

class BulletWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = "cm-lp-bullet";
    el.textContent = "•";
    return el;
  }
}

class HrWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = "cm-lp-hr";
    return el;
  }
}

/** Nom lisible du langage d'un bloc de code (```ps1 → PowerShell). */
const LANG_NAMES: Record<string, string> = {
  sh: "Bash",
  bash: "Bash",
  shell: "Shell",
  zsh: "Zsh",
  console: "Console",
  ps: "PowerShell",
  ps1: "PowerShell",
  powershell: "PowerShell",
  pwsh: "PowerShell",
  cmd: "CMD",
  bat: "Batch",
  py: "Python",
  python: "Python",
  js: "JavaScript",
  javascript: "JavaScript",
  jsx: "JSX",
  ts: "TypeScript",
  typescript: "TypeScript",
  tsx: "TSX",
  json: "JSON",
  jsonc: "JSON",
  yml: "YAML",
  yaml: "YAML",
  toml: "TOML",
  ini: "INI",
  xml: "XML",
  html: "HTML",
  css: "CSS",
  scss: "SCSS",
  md: "Markdown",
  markdown: "Markdown",
  sql: "SQL",
  rs: "Rust",
  rust: "Rust",
  go: "Go",
  java: "Java",
  kt: "Kotlin",
  cs: "C#",
  csharp: "C#",
  cpp: "C++",
  c: "C",
  lua: "Lua",
  luau: "Luau",
  rb: "Ruby",
  php: "PHP",
  swift: "Swift",
  dockerfile: "Dockerfile",
  docker: "Dockerfile",
  diff: "Diff",
  txt: "Texte",
  text: "Texte",
};

export function languageLabel(info: string): string {
  const id = info.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  if (!id) return "Code";
  return LANG_NAMES[id] ?? id.charAt(0).toUpperCase() + id.slice(1);
}

/** Barre d'un bloc de code : badge du langage + bouton Copier (en haut à droite). */
class CodeBarWidget extends WidgetType {
  constructor(
    readonly lang: string,
    readonly code: string,
  ) {
    super();
  }
  eq(other: CodeBarWidget) {
    return other.lang === this.lang && other.code === this.code;
  }
  toDOM() {
    const bar = document.createElement("span");
    bar.className = "cm-lp-codebar";
    const badge = document.createElement("span");
    badge.className = "cm-lp-codebadge";
    badge.textContent = this.lang;
    const btn = document.createElement("button");
    btn.className = "cm-lp-copy";
    btn.type = "button";
    btn.textContent = "Copier";
    btn.title = "Copier le contenu du bloc";
    btn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      void navigator.clipboard.writeText(this.code).then(
        () => {
          btn.textContent = "Copié ✓";
          btn.classList.add("is-done");
          window.setTimeout(() => {
            btn.textContent = "Copier";
            btn.classList.remove("is-done");
          }, 1400);
        },
        () => {
          btn.textContent = "Échec";
        },
      );
    });
    bar.append(badge, btn);
    return bar;
  }
  ignoreEvent() {
    return true;
  }
}

class TableWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly from: number,
  ) {
    super();
  }
  eq(other: TableWidget) {
    return other.source === this.source && other.from === this.from;
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement("div");
    wrap.className = "cm-lp-table";
    const rows = this.source
      .split("\n")
      .map((r) => r.trim())
      .filter(Boolean)
      .map((r) =>
        r
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split(/(?<!\\)\|/)
          .map((c) => c.trim()),
      );
    const [head, , ...body] = rows;
    const table = document.createElement("table");
    const thead = document.createElement("thead");
    thead.innerHTML = `<tr>${(head ?? []).map((c) => `<th>${inlineHtml(c)}</th>`).join("")}</tr>`;
    const tbody = document.createElement("tbody");
    tbody.innerHTML = body.map((r) => `<tr>${r.map((c) => `<td>${inlineHtml(c)}</td>`).join("")}</tr>`).join("");
    table.append(thead, tbody);
    wrap.append(table);
    wrap.title = "Cliquer pour modifier le tableau";
    wrap.addEventListener("mousedown", (e) => {
      e.preventDefault();
      view.dispatch({ selection: { anchor: this.from + 2 } });
      view.focus();
    });
    return wrap;
  }
  ignoreEvent() {
    return true;
  }
}

/* ---------- décorations inline ---------- */

function buildInline(view: EditorView): DecorationSet {
  const { state } = view;
  const doc = state.doc;
  const handlers = state.facet(liveHandlers);
  const fmEnd = frontmatterEnd(state);
  const ranges = state.selection.ranges;
  const out: Range<Decoration>[] = [];

  const touches = (from: number, to: number) => ranges.some((r) => r.from <= to && r.to >= from);
  const lineActive = (pos: number) => {
    const l = doc.lineAt(pos);
    return touches(l.from, l.to);
  };
  const hide = (from: number, to: number) => {
    if (to > from) out.push(Decoration.replace({}).range(from, to));
  };
  const mark = (cls: string, from: number, to: number, attributes?: Record<string, string>) => {
    if (to > from) out.push(Decoration.mark({ class: cls, attributes }).range(from, to));
  };
  const lineClass = (pos: number, cls: string) => out.push(Decoration.line({ class: cls }).range(doc.lineAt(pos).from));
  const withSpace = (to: number) => (state.sliceDoc(to, to + 1) === " " ? to + 1 : to);

  // Frontmatter : affiché tel quel, en discret
  if (fmEnd > 0) {
    for (let pos = 0; pos < fmEnd; ) {
      const line = doc.lineAt(pos);
      lineClass(line.from, "cm-lp-fm");
      pos = line.to + 1;
    }
  }

  for (const { from, to } of view.visibleRanges) {
    syntaxTree(state).iterate({
      from,
      to,
      enter: (ref) => {
        const { name } = ref;
        const nf = ref.from;
        const nt = ref.to;
        if (name !== "Document" && nf < fmEnd) return false;

        const heading = /^ATXHeading(\d)$/.exec(name);
        if (heading) {
          lineClass(nf, `cm-lp-h cm-lp-h${heading[1]}`);
          if (!lineActive(nf)) {
            const hm = ref.node.getChild("HeaderMark");
            if (hm && hm.from === nf) hide(hm.from, withSpace(hm.to));
          }
          return;
        }

        switch (name) {
          case "SetextHeading1":
          case "SetextHeading2":
            lineClass(nf, `cm-lp-h cm-lp-h${name.endsWith("1") ? 1 : 2}`);
            return;

          case "Emphasis":
          case "StrongEmphasis":
          case "Strikethrough":
          case "InlineCode": {
            const cls = {
              Emphasis: "cm-lp-em",
              StrongEmphasis: "cm-lp-strong",
              Strikethrough: "cm-lp-strike",
              InlineCode: "cm-lp-code",
            }[name];
            mark(cls, nf, nt);
            if (!touches(nf, nt)) {
              const markName =
                name === "InlineCode" ? "CodeMark" : name === "Strikethrough" ? "StrikethroughMark" : "EmphasisMark";
              for (const c of ref.node.getChildren(markName)) hide(c.from, c.to);
            }
            return;
          }

          case "Link": {
            const marks = ref.node.getChildren("LinkMark");
            const url = ref.node.getChild("URL");
            if (marks.length >= 2 && url) {
              const labelFrom = marks[0].to;
              const labelTo = marks[1].from;
              const active = touches(nf, nt);
              mark(
                "cm-lp-link",
                labelFrom,
                labelTo,
                active ? undefined : { "data-href": state.sliceDoc(url.from, url.to) },
              );
              if (!active) {
                hide(nf, labelFrom);
                hide(labelTo, nt);
              }
            }
            return false;
          }

          case "Blockquote":
            for (let pos = nf; pos <= nt; ) {
              const line = doc.lineAt(pos);
              lineClass(line.from, "cm-lp-quote");
              pos = line.to + 1;
            }
            return;

          case "QuoteMark":
            if (!lineActive(nf)) hide(nf, withSpace(nt));
            return;

          case "FencedCode": {
            const first = doc.lineAt(nf).number;
            const last = doc.lineAt(nt).number;
            for (let l = first; l <= last; l++) {
              const line = doc.line(l);
              let cls = "cm-lp-codeblock";
              if (l === first) cls += " cm-lp-codeblock-first";
              if (l === last) cls += " cm-lp-codeblock-last";
              if ((l === first || l === last) && !touches(nf, nt)) cls += " cm-lp-fence";
              lineClass(line.from, cls);
            }
            // Badge du langage + bouton Copier, accrochés à la ligne d'ouverture
            const info = ref.node.getChild("CodeInfo");
            const closed = last > first && /^\s*(```|~~~)/.test(doc.line(last).text);
            const codeFrom = first < last ? doc.line(first + 1).from : nt;
            const codeTo = closed ? (last - 1 > first ? doc.line(last - 1).to : codeFrom) : nt;
            const code = codeTo > codeFrom ? state.sliceDoc(codeFrom, codeTo) : "";
            const lang = languageLabel(info ? state.sliceDoc(info.from, info.to) : "");
            out.push(
              Decoration.widget({ widget: new CodeBarWidget(lang, code), side: 1 }).range(doc.line(first).to),
            );
            return false;
          }

          case "ListMark": {
            if (lineActive(nf)) return;
            const isTask = ref.node.parent?.getChild("Task") != null;
            const text = state.sliceDoc(nf, nt);
            if (isTask) hide(nf, withSpace(nt));
            else if (/^[-*+]$/.test(text)) out.push(Decoration.replace({ widget: new BulletWidget() }).range(nf, nt));
            else mark("cm-lp-olmark", nf, nt);
            return;
          }

          case "TaskMarker": {
            const checked = /x/i.test(state.sliceDoc(nf, nt));
            out.push(Decoration.replace({ widget: new CheckboxWidget(checked, nf) }).range(nf, nt));
            if (checked) mark("cm-lp-done", nt, doc.lineAt(nt).to);
            return;
          }

          case "HorizontalRule":
            if (!lineActive(nf)) out.push(Decoration.replace({ widget: new HrWidget() }).range(nf, nt));
            return;

          case "Table":
            return false;
        }
        return;
      },
    });

    // Syntaxes hors CommonMark : [[liens]], ==surligné==, <u>, <mark>
    for (let pos = from; pos <= to; ) {
      const line = doc.lineAt(pos);
      pos = line.to + 1;
      if (line.from < fmEnd || !line.text) continue;
      const text = line.text;
      const base = line.from;
      if (hasAncestor(state, base, BLOCK_CODE_NODES)) continue; // bloc de code : rien à décorer

      // Images ![[x.png]] : affichées, sauf quand le curseur est dessus (on voit le texte)
      const embeds = new Set<number>();
      for (const m of text.matchAll(IMAGE_EMBED)) {
        const start = base + m.index!;
        const end = start + m[0].length;
        if (inCode(state, start + 1)) continue;
        embeds.add(start + 1);
        if (!touches(start, end)) {
          out.push(Decoration.replace({ widget: new ImageWidget(m[1], m[2] ? Number(m[2]) : null) }).range(start, end));
        }
      }

      for (const m of text.matchAll(/\[\[([^[\]\n]+?)\]\]/g)) {
        const start = base + m.index!;
        const end = start + m[0].length;
        if (embeds.has(start)) continue; // déjà rendu comme image
        if (inCode(state, start + 2)) continue;
        const link = parseWikiLink(m[1]);
        if (!link) continue;
        const active = touches(start, end);
        const exists = handlers.exists(link.target);
        const cls = exists ? "cm-lp-wiki" : "cm-lp-wiki cm-lp-wiki-missing";
        const pipe = m[1].indexOf("|");
        const labelFrom = !active && pipe !== -1 ? start + 2 + pipe + 1 : start + 2;
        mark(cls, labelFrom, end - 2, active ? undefined : { "data-wiki": link.target });
        if (!active) {
          hide(start, labelFrom);
          hide(end - 2, end);
        }
      }

      const pairs: [RegExp, string, number, number][] = [
        [/==([^=\n]+?)==/g, "cm-lp-hl", 2, 2],
        [/<u>(.+?)<\/u>/g, "cm-lp-u", 3, 4],
        [/<mark>(.+?)<\/mark>/g, "cm-lp-hl", 6, 7],
      ];
      for (const [re, cls, open, close] of pairs) {
        for (const m of text.matchAll(re)) {
          const start = base + m.index!;
          const end = start + m[0].length;
          if (inCode(state, start + open)) continue;
          mark(cls, start + open, end - close);
          if (!touches(start, end)) {
            hide(start, start + open);
            hide(end - close, end);
          }
        }
      }
    }
  }

  return Decoration.set(out, true);
}

const inlinePlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildInline(view);
    }
    update(u: ViewUpdate) {
      if (
        u.docChanged ||
        u.viewportChanged ||
        u.selectionSet ||
        u.focusChanged ||
        syntaxTree(u.startState) !== syntaxTree(u.state)
      ) {
        this.decorations = buildInline(u.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);

/* ---------- tableaux (décorations de bloc) ---------- */

function buildTables(state: EditorState): DecorationSet {
  const out: Range<Decoration>[] = [];
  const ranges = state.selection.ranges;
  const tree = ensureSyntaxTree(state, state.doc.length, 200) ?? syntaxTree(state);
  tree.iterate({
    enter: (ref) => {
      if (ref.name === "FencedCode") return false;
      if (ref.name !== "Table") return;
      const from = state.doc.lineAt(ref.from).from;
      const to = state.doc.lineAt(ref.to).to;
      if (!ranges.some((r) => r.from <= to && r.to >= from)) {
        out.push(
          Decoration.replace({ widget: new TableWidget(state.sliceDoc(from, to), from), block: true }).range(from, to),
        );
      }
      return false;
    },
  });
  return Decoration.set(out);
}

const tableField = StateField.define<DecorationSet>({
  create: buildTables,
  update(value, tr) {
    return tr.docChanged || tr.selection ? buildTables(tr.state) : value;
  },
  provide: (f) => EditorView.decorations.from(f),
});

/* ---------- clics sur les liens ---------- */

const linkClicks = EditorView.domEventHandlers({
  mousedown(e, view) {
    if (e.button !== 0 || e.altKey) return false; // Alt+clic : placer le curseur pour modifier
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-wiki],[data-href]");
    if (!el) return false;
    e.preventDefault();
    const h = view.state.facet(liveHandlers);
    if (el.dataset.wiki) h.openWiki(el.dataset.wiki, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey });
    else if (el.dataset.href) h.openUrl(el.dataset.href);
    return true;
  },
});

export function livePreview(): Extension {
  return [hideFrontmatter, inlinePlugin, tableField, linkClicks, EditorView.editorAttributes.of({ class: "cm-live" })];
}
