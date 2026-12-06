import { useEffect } from "react";

const GROUPS: { title: string; items: [string, string][] }[] = [
  {
    title: "Navigation",
    items: [
      ["Ctrl K", "Rechercher une fiche"],
      ["Ctrl P", "Palette de commandes"],
      ["Ctrl K puis @", "Aller à un titre de la fiche"],
      ["Alt ← / Alt →", "Fiche précédente / suivante"],
      ["Ctrl Tab", "Onglet suivant (Maj : précédent)"],
      ["Ctrl G", "Basculer 3D View / Fiches (onglet Notes)"],
    ],
  },
  {
    title: "Fiches",
    items: [
      ["Ctrl N", "Nouvelle fiche"],
      ["Ctrl S", "Enregistrer"],
      ["Ctrl W", "Fermer l'onglet"],
      ["Ctrl \\", "Éditeur côte à côte"],
      ["Clic molette", "Fermer un onglet"],
      ["Glisser une fiche → éditeur", "Insérer un [[lien]]"],
    ],
  },
  {
    title: "Écriture",
    items: [
      ["/", "Insérer un bloc (titre, liste, tableau…)"],
      ["[[", "Lier une fiche"],
      ["Ctrl B / I / U", "Gras / italique / souligné"],
      ["Ctrl E", "Code en ligne"],
      ["Ctrl Maj H", "Surligner"],
      ["Ctrl F", "Rechercher dans la fiche"],
    ],
  },
  {
    title: "Affichage",
    items: [
      ["Ctrl Maj E", "Afficher / masquer la barre des fichiers"],
      ["Ctrl Maj T", "Rouvrir le dernier onglet fermé"],
      ["Ctrl Alt D", "Note du jour"],
      ["Ctrl Alt B", "Vue tableau / Kanban du dossier"],
      ["Ctrl Alt M", "Mails (boîtes Gmail réunies)"],
      ["Ctrl Alt S", "Bibliothèque de snippets"],
      ["Ctrl Maj H", "Rechercher / remplacer dans tout le vault"],
      ["Ctrl E", "Mode Lecture ⇄ Aperçu"],
      ["Ctrl clic (lien)", "Ouvrir dans le volet de droite · + Maj : en arrière-plan"],
      ["Ctrl Alt N", "Capture rapide (partout, même app en arrière-plan)"],
      ["Ctrl Maj F", "Mode focus (zen)"],
      ["Échap", "Quitter le mode focus"],
      ["Ctrl Maj O", "Plan de la fiche"],
      ["Ctrl Maj L", "Panneau des liens"],
      ["Ctrl Maj M", "Aperçu / Markdown brut"],
      ["F1", "Cette aide"],
    ],
  },
];

export function ShortcutsModal({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === "F1") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fx-overlay anim-fade-in" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="fx-sheet anim-pop-soft">
        <header className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold text-zinc-100">Raccourcis clavier</h2>
          <button onClick={onClose} className="fx-icon-btn" title="Fermer (Échap)">
            ✕
          </button>
        </header>
        <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
          {GROUPS.map((g) => (
            <section key={g.title}>
              <h3 className="mb-2 text-[10px] font-semibold tracking-[0.16em] text-zinc-500 uppercase">{g.title}</h3>
              <ul className="space-y-1.5">
                {g.items.map(([k, label]) => (
                  <li key={label} className="flex items-center justify-between gap-3 text-[13px] text-zinc-300">
                    <span>{label}</span>
                    <kbd className="fx-kbd shrink-0">{k}</kbd>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
