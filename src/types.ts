/** edit = Markdown brut · preview = aperçu modifiable · read = lecture seule (rendu, sans curseur). */
export type ViewMode = "edit" | "preview" | "read";

export type Conflict =
  | { kind: "changed"; disk: string }
  | { kind: "deleted" }
  | null;

export interface Tab {
  path: string;
  content: string;
  /** Dernière version connue sur le disque (sert à détecter les modifs locales). */
  saved: string;
  mode: ViewMode;
  conflict: Conflict;
}

export const isDirty = (tab: Tab) => tab.content !== tab.saved;