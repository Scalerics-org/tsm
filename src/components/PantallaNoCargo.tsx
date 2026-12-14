import { Component, type ReactNode } from "react";

/**
 * Último recurso (SCAL-286): si una pantalla no se pudo cargar ni después de la recarga automática,
 * en vez de dejar la pantalla en blanco se avisa que hay una versión nueva y se ofrece recargar a mano.
 */
export class PantallaNoCargo extends Component<{ children: ReactNode }, { fallo: boolean }> {
  state = { fallo: false };

  static getDerivedStateFromError() {
    return { fallo: true };
  }

  render() {
    if (!this.state.fallo) return this.props.children;
    return (
      <div role="alert" className="p-6 text-center text-ink">
        <p className="mb-3">Hay una versión nueva.</p>
        <button
          type="button"
          onClick={() => location.reload()}
          className="bg-brand px-4 py-3 font-cond text-sm font-semibold uppercase tracking-[0.08em] text-bg"
        >
          Tocá para recargar
        </button>
      </div>
    );
  }
}
