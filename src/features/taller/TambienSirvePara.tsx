import { useState } from "react";
import { mensajeDe } from "../../lib/api";
import { TIPOS_QUE_SE_COMPARTEN, tipoDeInsumo, type Insumo } from "@shared/taller/insumos";
import { editarInsumo } from "./services-api";

/** Los otros tipos que este modelo puede servir (vacío si su tipo no se comparte con ninguno). */
export const otrosTiposPosibles = (insumo: Pick<Insumo, "tipo">): string[] => [...(TIPOS_QUE_SE_COMPARTEN[insumo.tipo] ?? [])];

/** «También sirve para el diferencial»: la línea que se ve en la tarjeta del modelo, o `null` si no sirve para otro tipo. */
export function textoDeTiposExtra(insumo: Pick<Insumo, "tipos_extra">): string | null {
  const nombres = (insumo.tipos_extra ?? []).map((t) => tipoDeInsumo(t)?.nombre ?? t);
  return nombres.length === 0 ? null : `También sirve para: ${nombres.join(", ")}`;
}

/**
 * «También sirve para…»: marca para qué otros tipos se puede elegir este modelo (un W9023/1 de caja que también va en el
 * diferencial). El stock es uno solo: caja y diferencial descuentan del mismo modelo.
 */
export function TambienSirvePara({ insumo, onListo }: { insumo: Insumo; onListo: () => void }) {
  const posibles = otrosTiposPosibles(insumo);
  const [elegidos, setElegidos] = useState<string[]>(insumo.tipos_extra ?? []);
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);
  const sinCambios = [...elegidos].sort().join() === [...(insumo.tipos_extra ?? [])].sort().join();

  async function guardar() {
    setGuardando(true);
    setError("");
    try {
      await editarInsumo(insumo.id, { tipos_extra: elegidos });
      onListo();
    } catch (e) {
      setError(mensajeDe(e, "No se pudo guardar."));
      setGuardando(false);
    }
  }

  return (
    <div data-tambien-sirve-para className="space-y-3 border-t border-ink/10 bg-ink/[0.03] px-4 py-3">
      <p className="max-w-prose text-sm text-ink/70">
        Si este mismo filtro también se usa en otra parte, marcala: se puede elegir en esos camiones y descuenta del mismo stock.
      </p>
      {posibles.map((t) => (
        <label key={t} className="flex min-h-[44px] items-center gap-3 text-[15px]">
          <input
            type="checkbox"
            data-tipo-extra={t}
            className="h-6 w-6"
            checked={elegidos.includes(t)}
            onChange={(e) => setElegidos((x) => (e.target.checked ? [...x, t] : x.filter((y) => y !== t)))}
          />
          También sirve para: {tipoDeInsumo(t)?.nombre ?? t}
        </label>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" data-guardar-tipos-extra disabled={sinCambios || guardando} onClick={() => void guardar()} className="btn btn-primary min-h-[44px]">
          Guardar
        </button>
        <button type="button" onClick={onListo} className="btn btn-secondary min-h-[44px]">
          Cancelar
        </button>
        {error && <span role="alert" className="text-sm text-st-redTx">{error}</span>}
      </div>
    </div>
  );
}
