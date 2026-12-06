export function buildResumePrompt(windowsPath: string): string {
  return [
    "Reprise de session — Second Brain",
    "",
    "Avant toute chose, lis la fiche de référence de ce sujet :",
    windowsPath,
    "",
    "Résume-moi en quelques lignes où nous en sommes, puis attends mes instructions.",
    "À la fin de la session, mets à jour cette fiche avec ce qui a été décidé et les prochaines étapes.",
  ].join("\n");
}