export type TemplateId = "brief" | "blank";

export const TEMPLATES: { id: TemplateId; label: string; description: string }[] = [
  {
    id: "brief",
    label: "Context Brief Projet",
    description: "Frontmatter YAML + sections fixes",
  },
  { id: "blank", label: "Note vierge", description: "Juste un titre" },
];

export function renderTemplate(id: TemplateId, title: string): string {
  if (id === "blank") return `# ${title}\n\n`;

  const today = new Date().toLocaleDateString("sv-SE"); // YYYY-MM-DD

  return `---
type: context-brief
projet: ${JSON.stringify(title)}
statut: en cours
date_creation: ${today}
date_maj: ${today}
tags: []
---

# ${title}

## Objectif


## Contexte


## Décisions prises


## État actuel


## Prochaines étapes
- [ ] Première étape

## Questions ouvertes


## Ressources
`;
}
/** Préfixe des modèles venant du vault (fiches du dossier `_templates`). */
export const VAULT_TEMPLATE = "vault:";

/** Remplit un modèle du vault : {{title}}, {{date}}, {{time}} (syntaxe Obsidian, avec ou sans espaces). */
export function fillTemplate(content: string, title: string, now = new Date()): string {
  const date = now.toLocaleDateString("sv-SE");
  const time = now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  return content.replace(/\{\{\s*(title|date|time)\s*\}\}/gi, (_, k: string) => {
    const key = k.toLowerCase();
    return key === "title" ? title : key === "date" ? date : time;
  });
}

/** Fiches du dossier `_templates` (n'importe où dans le vault). */
export const isTemplatePath = (relPath: string) => /(^|\/)_templates\//i.test(relPath);
