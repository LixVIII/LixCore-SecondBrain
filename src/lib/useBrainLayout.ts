import { useEffect, useRef, useState } from "react";
import type { BrainData } from "./brainGraph";
import { computeBrainLayout, type BrainLayout, type LayoutOptions } from "./brainLayout";

export interface LaidOutGraph {
  /** Les données ET le layout calculé pour elles (toujours cohérents entre eux). */
  data: BrainData;
  layout: BrainLayout;
}

interface Job {
  id: number;
  data: BrainData;
  opts: LayoutOptions;
}

/**
 * Layout 3D calculé dans un Web Worker : l'interface ne se fige plus (1–2 s sur un gros vault)
 * quand une fiche change ou qu'on règle la forme. Pendant le calcul, le graphe précédent reste affiché.
 * Une seule tâche à la fois : les demandes intermédiaires (curseur qu'on fait glisser) sont sautées.
 * Repli : calcul direct si le worker est indisponible.
 */
export function useBrainLayout(data: BrainData, opts: LayoutOptions): LaidOutGraph | null {
  const [graph, setGraph] = useState<LaidOutGraph | null>(null);
  const worker = useRef<Worker | null>(null);
  const broken = useRef(false);
  const busy = useRef<Job | null>(null);
  const pending = useRef<Job | null>(null);
  const seq = useRef(0);

  const runSync = (job: Job) => setGraph({ data: job.data, layout: computeBrainLayout(job.data, job.opts) });

  const start = (job: Job) => {
    const w = worker.current;
    if (!w || broken.current) {
      runSync(job);
      return;
    }
    busy.current = job;
    w.postMessage(job);
  };

  useEffect(() => {
    try {
      const w = new Worker(new URL("./brainLayout.worker.ts", import.meta.url), { type: "module" });
      const next = () => {
        busy.current = null;
        const p = pending.current;
        pending.current = null;
        if (p) start(p);
      };
      w.onmessage = (e: MessageEvent<{ id: number; layout?: BrainLayout; error?: string }>) => {
        const job = busy.current;
        if (job && e.data.id === job.id) {
          if (e.data.layout) {
            // une demande plus récente attend : inutile d'afficher ce résultat déjà périmé
            if (!pending.current) setGraph({ data: job.data, layout: e.data.layout });
          } else runSync(job);
        }
        next();
      };
      w.onerror = (e) => {
        e.preventDefault();
        broken.current = true;
        const job = pending.current ?? busy.current;
        busy.current = null;
        pending.current = null;
        if (job) runSync(job);
      };
      worker.current = w;
    } catch {
      broken.current = true;
    }
    return () => {
      worker.current?.terminate();
      worker.current = null;
      busy.current = null;
      pending.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { arms, turns, branch, orbit } = opts;
  useEffect(() => {
    const job: Job = { id: ++seq.current, data, opts: { arms, turns, branch, orbit } };
    if (busy.current) pending.current = job;
    else start(job);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, arms, turns, branch, orbit]);

  return graph;
}
