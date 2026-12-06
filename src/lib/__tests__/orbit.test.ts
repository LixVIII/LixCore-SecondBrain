import { describe, expect, it } from "vitest";
import { apply, axisAngle, hitsCore, mul, orbitSize, overlap, resolveOverlaps, type Box, type Mat3 } from "../orbitLayout";

/** Boîtes des apps pour une rotation donnée (même calcul que l'orbite). */
function project(n: number, W: number, H: number, m: Mat3, spin: number): { boxes: Box[]; core: number } {
  const { R, s, core } = orbitSize(n, W, H);
  const boxes = Array.from({ length: n }, (_, i) => {
    const th = spin + (i * Math.PI * 2) / n;
    const [x, y, z] = apply(m, [Math.cos(th) * R, 0, Math.sin(th) * R]);
    const persp = 1 / (1 - z / (R * 4));
    const sc = s * persp * (0.8 + 0.2 * (z / R + 1) / 2);
    return { x: x * persp, y: -y * persp, w: 92 * sc, h: 92 * sc };
  });
  return { boxes, core };
}

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

describe("orbite 3D de l'accueil", () => {
  it("rotation libre : aucune app ne se chevauche ni ne touche le trou noir, même vue de profil", () => {
    for (const [W, H] of [
      [1400, 700],
      [1000, 560],
      [760, 480],
    ])
      for (let n = 1; n <= 14; n++)
        for (let t = 0; t < 40; t++) {
          const m = mul(axisAngle(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5, rnd() * Math.PI * 2), axisAngle(1, 0, 0, Math.PI / 2 - 0.02 * t));
          const { boxes, core } = project(n, W, H, m, rnd() * 6.3);
          resolveOverlaps(boxes, core, W, H);
          for (let i = 0; i < n; i++) {
            expect(hitsCore(boxes[i], core), `logo · ${n} apps ${W}×${H}`).toBe(false);
            for (let j = i + 1; j < n; j++) expect(overlap(boxes[i], boxes[j]), `apps ${i}/${j} · ${n} apps ${W}×${H}`).toBe(0);
          }
        }
  });
  it("vue de biais ordinaire : les apps restent exactement sur l'anneau (rien à écarter)", () => {
    const m = axisAngle(1, 0, 0, (25 * Math.PI) / 180);
    const { boxes, core } = project(4, 1400, 700, m, 0.3);
    const before = boxes.map((b) => ({ ...b }));
    resolveOverlaps(boxes, core, 1400, 700);
    boxes.forEach((b, i) => expect(Math.hypot(b.x - before[i].x, b.y - before[i].y)).toBeLessThan(0.01));
  });
});
