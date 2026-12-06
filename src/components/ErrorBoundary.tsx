import { Component, type ErrorInfo, type ReactNode } from "react";

/**
 * Filet de sécurité d'affichage : si un écran plante (bug d'affichage), on montre un message
 * et un bouton « Réessayer » au lieu d'un écran vide. Les fiches, elles, restent intactes
 * (le contenu vit dans l'état de l'app et sur le disque, pas dans ce composant).
 */
interface Props {
  /** Nom de la zone, affiché dans le message (« l'éditeur », « la 3D View »…). */
  label: string;
  children: ReactNode;
  /** Change de valeur → le filet se réarme (ex. : chemin de la fiche affichée). */
  resetKey?: unknown;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[${this.props.label}]`, error, info.componentStack);
  }

  componentDidUpdate(prev: Props) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="grid h-full place-items-center p-8">
        <div className="max-w-md rounded-xl border border-red-500/30 bg-red-950/30 p-5 text-sm text-zinc-300">
          <p className="mb-1 font-semibold text-red-200">Un souci d'affichage est survenu dans {this.props.label}.</p>
          <p className="mb-3 text-xs text-zinc-400">
            Tes fiches ne sont pas touchées. Tu peux réessayer ; si ça revient, copie ce message pour le corriger.
          </p>
          <pre className="mb-3 max-h-32 overflow-auto rounded bg-black/40 p-2 text-[11px] whitespace-pre-wrap text-red-300">
            {error.message}
          </pre>
          <button onClick={() => this.setState({ error: null })} className="ui-accent-btn rounded-lg px-3 py-1.5 text-xs font-medium">
            Réessayer
          </button>
        </div>
      </div>
    );
  }
}
