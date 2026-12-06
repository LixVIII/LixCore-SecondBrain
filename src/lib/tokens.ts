/** Estimation rapide (≈ 3,5 caractères par token pour du texte français en Markdown). */
export function estimateTokens(text: string): number {
  if (!text.trim()) return 0;
  return Math.ceil(text.length / 3.5);
}