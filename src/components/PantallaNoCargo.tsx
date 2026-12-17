import { Component, type ReactNode } from "react";

/**
 * Último recurso (SCAL-286, SCAL-298): si una pantalla no se pudo cargar —ni después de la recarga automática, o porque no hay señal y
 * recargar no arregla nada—, en vez de dejar la pantalla en blanco se avisa y se ofrece reintentar a mano.
 */
export class PantallaNoCargo extends Component<{ children: ReactNode }, { fallo: boolean }> {
  state = { fallo: false };

  static getDerivedStateFromError() {
    return { fallo: true };
  }

  render() {
    if (!this.state.fallo) return this.props.children;
    const sinSenal = typeof navigator !== "undefined" && navigator.onLine === false;
    return (
      <div role="alert" className="p-6 text-center text-ink">
        <p className="mb-3">{sinSenal ? "Sin señal: no se pudo abrir esta pantalla." : "Hay una versión nueva."}</p>
        <button
          type="button"
          onClick={() => location.reload()}
          className="bg-brand px-4 py-3 font-cond text-sm font-semibold uppercase tracking-[0.08em] text-bg"
        >
          {sinSenal ? "Reintentar" : "Tocá para recargar"}
        </button>
      </div>
    );
  }
}
