import { memo, useCallback, useMemo, useRef, type ReactNode } from "react";

/**
 * Fige un écran masqué : tant que `active` reste faux, React ne le re-rend pas
 * (frappe dans l'éditeur → la 3D cachée ne bouge pas, et inversement).
 * Le passage actif → masqué est rendu une fois (la boucle 3D apprend qu'elle doit s'arrêter),
 * et au retour l'écran reçoit d'un coup les dernières données.
 */
export const Freeze = memo(
  function Freeze({ children }: { active: boolean; children: ReactNode }) {
    return <>{children}</>;
  },
  (prev, next) => !prev.active && !next.active,
);

/** Fonction à identité stable qui appelle toujours la dernière version (évite de casser les memo). */
export function useStableCallback<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  const ref = useRef(fn);
  // mis à jour pendant le rendu : même les effets des enfants voient la dernière version
  ref.current = fn;
  return useCallback((...args: A) => ref.current(...args), []);
}

/** Même chose pour un objet de fonctions (clés fixes). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function useStableHandlers<T extends Record<string, (...args: any[]) => any>>(handlers: T): T {
  const ref = useRef(handlers);
  ref.current = handlers;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => {
    const out = {} as T;
    for (const k of Object.keys(handlers) as (keyof T)[]) {
      out[k] = ((...args: unknown[]) => ref.current[k](...args)) as T[keyof T];
    }
    return out;
  }, []);
}
