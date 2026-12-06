import { useEffect, useRef } from "react";
import { watch } from "@tauri-apps/plugin-fs";
import { isHiddenPath, normalize } from "../lib/vault";

export interface VaultChange {
  paths: string[];
  /** true si seul le contenu d'un fichier a changé (l'arborescence n'a pas bougé). */
  contentOnly: boolean;
}

export function useVaultWatcher(vault: string, onChange: (change: VaultChange) => void) {
  const callback = useRef(onChange);
  useEffect(() => {
    callback.current = onChange;
  });

  useEffect(() => {
    let cancelled = false;
    let unwatch: (() => void) | undefined;

    watch(
      vault,
      (event) => {
        const t = event.type as unknown;

        // Ignorer les événements de simple lecture (sinon boucle : lire -> access -> relire...)
        if (typeof t === "object" && t !== null && "access" in t) return;

        const paths = event.paths
          .map(normalize)
          .filter((p) => !isHiddenPath(p, vault));
        if (paths.length === 0) return;

        const contentOnly =
          typeof t === "object" &&
          t !== null &&
          "modify" in t &&
          (t as { modify?: { kind?: string } }).modify?.kind === "data";

        callback.current({ paths, contentOnly });
      },
      { recursive: true, delayMs: 400 },
    )
      .then((u) => {
        if (cancelled) u();
        else unwatch = u;
      })
      .catch((e) => console.error("Surveillance du vault impossible :", e));

    return () => {
      cancelled = true;
      unwatch?.();
    };
  }, [vault]);
}