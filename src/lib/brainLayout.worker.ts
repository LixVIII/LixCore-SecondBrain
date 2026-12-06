/**
 * Calcul des positions 3D (computeBrainLayout) hors du fil principal : ~1–2 s sur un gros vault,
 * qui figeaient toute l'interface à chaque fiche modifiée. Résultat identique, juste en arrière-plan.
 */
import type { BrainData } from "./brainGraph";
import { computeBrainLayout, type BrainLayout, type LayoutOptions } from "./brainLayout";

interface Request {
  id: number;
  data: BrainData;
  opts: LayoutOptions;
}

/** Tous les tableaux typés du résultat, transférés sans copie. */
function transferables(value: unknown, out: Set<ArrayBuffer>, seen = new Set<unknown>()): Set<ArrayBuffer> {
  if (!value || typeof value !== "object" || seen.has(value)) return out;
  seen.add(value);
  if (ArrayBuffer.isView(value)) {
    if (value.buffer instanceof ArrayBuffer) out.add(value.buffer);
    return out;
  }
  for (const v of Object.values(value as Record<string, unknown>)) transferables(v, out, seen);
  return out;
}

self.onmessage = (e: MessageEvent<Request>) => {
  const { id, data, opts } = e.data;
  try {
    const layout: BrainLayout = computeBrainLayout(data, opts);
    (self as unknown as Worker).postMessage({ id, layout }, [...transferables(layout, new Set())]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String(err) });
  }
};
