import { useState } from "react";
import { mensajeDe } from "../../lib/api";
import type { Insumo } from "@shared/taller/insumos";
import { editarInsumo } from "./services-api";

/** El mismo tope que pone la API a la marca y al modelo (`PATCH /taller/insumos/:id`). */
export const LARGO_MAXIMO_DEL_NOMBRE = 80;

export const AYUDA_DEL_MODELO = "Si te llegó un equivalente, ponelo después de una barra: B9532 / 953250";

/** «Editar nombre»: cambia la marca y el modelo de un filtro o aceite. El historial y los services viejos muestran el nombre nuevo: es el mismo. */
export function EditarNombreDeInsumo({ insumo, onListo }: { insumo: Insumo; onListo: () => void }) {
  const [marca, setMarca] = useState(insumo.marca);
  const [modelo, setModelo] = useState(insumo.modelo);
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);
  const sinCambios = marca.trim() === insumo.marca.trim() && modelo.trim() === insumo.modelo.trim();

  async function guardar() {
    setGuardando(true);
    setError("");
    try {
      await editarInsumo(insumo.id, { marca: marca.trim(), modelo: modelo.trim() });
      onListo();
    } catch (e) {
      setError(mensajeDe(e, "No se pudo guardar."));
      setGuardando(false);
    }
  }

  return (
    <div data-editar-nombre className="grid gap-3 border-t border-ink/10 bg-surface/40 px-4 py-3 sm:grid-cols-2">
      <label className="block">
        <span className="label">Marca (opcional)</span>
        <input data-nombre-marca maxLength={LARGO_MAXIMO_DEL_NOMBRE} className="input min-h-[44px] text-base" value={marca} onChange={(e) => setMarca(e.target.value)} />
      </label>
      <label className="block">
        <span className="label">Modelo</span>
        <input data-nombre-modelo maxLength={LARGO_MAXIMO_DEL_NOMBRE} className="input min-h-[44px] text-base" value={modelo} onChange={(e) => setModelo(e.target.value)} />
        <span className="mt-0.5 block text-xs text-ink/55">{AYUDA_DEL_MODELO}</span>
      </label>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
        <button type="button" data-guardar-nombre disabled={!modelo.trim() || sinCambios || guardando} onClick={() => void guardar()} className="btn btn-primary min-h-[48px]">
          Guardar nombre
        </button>
        <button type="button" onClick={onListo} className="btn btn-secondary min-h-[48px]">
          Cancelar
        </button>
        {error && <span role="alert" className="text-sm text-st-redTx">{error}</span>}
      </div>
    </div>
  );
}
