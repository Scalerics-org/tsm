import { useEffect, useState } from "react";
import { Corners } from "../../components/ui";
import { mensajeDe } from "../../lib/api";
import { usePuedeCargarTaller } from "../../lib/auth";
import { asignacionDe, guardarInsumosDelCamion, useServices } from "./services-api";
import { TIPOS_DE_INSUMO, fmtCantidad, nombreDeInsumo, sirvePara } from "@shared/taller/insumos";
import type { Vehiculo } from "@shared/taller/tipos";

/**
 * "Insumos de este camión": qué modelo de filtro y qué aceite usa. Al cargar un service viene preelegido el de acá, y es el que
 * se descuenta del stock. Lo edita quien carga el Taller (admin, encargado y mecánico).
 */
export function InsumosDelCamion({ vehiculo }: { vehiculo: Vehiculo }) {
  const puede = usePuedeCargarTaller();
  const estado = useServices();
  const actual = asignacionDe(vehiculo.id, estado);
  const [elegidos, setElegidos] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [guardado, setGuardado] = useState(false);

  useEffect(() => {
    setElegidos(Object.fromEntries(Object.entries(actual).map(([t, id]) => [t, String(id)])));
    // Se vuelve a leer cuando llegan las asignaciones de la base.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estado.asignaciones, vehiculo.id]);

  if (vehiculo.id == null) return null;

  // El tipo viejo (un solo filtro de aire) sólo se muestra si este camión todavía lo tiene asignado.
  const tipos = TIPOS_DE_INSUMO.filter((t) => !t.legado || actual[t.id] != null);
  const cambios = tipos.filter((t) => (elegidos[t.id] ?? "") !== (actual[t.id] != null ? String(actual[t.id]) : "")).map((t) => ({
    tipo: t.id,
    insumo_id: elegidos[t.id] ? Number(elegidos[t.id]) : null,
  }));

  async function guardar() {
    setGuardando(true);
    setError("");
    setGuardado(false);
    try {
      await guardarInsumosDelCamion(vehiculo.id as number, cambios);
      setGuardado(true);
    } catch (e) {
      setError(mensajeDe(e, "No se pudo guardar."));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <section data-insumos-del-camion className="panel p-4">
      <Corners />
      <h3 className="font-cond text-xl">Insumos de este camión</h3>
      <p className="mb-3 max-w-prose text-sm text-ink/60">
        Qué filtro y qué aceite usa. Al cargar un service viene elegido este modelo y es el que se descuenta del stock.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        {tipos.map((t) => {
          const opciones = estado.insumos.filter((i) => i.clase === t.clase && sirvePara(i, t.id) && (i.activo || String(i.id) === elegidos[t.id]));
          return (
            <label key={t.id} className="block">
              <span className="label">{t.nombre}</span>
              <select
                className="input min-h-[44px]"
                disabled={!puede}
                value={elegidos[t.id] ?? ""}
                onChange={(e) => {
                  setGuardado(false);
                  setElegidos((x) => ({ ...x, [t.id]: e.target.value }));
                }}
              >
                <option value="">{opciones.length === 1 ? "Sin asignar (se usa el único cargado)" : "Sin asignar"}</option>
                {opciones.map((i) => (
                  <option key={i.id} value={i.id}>
                    {nombreDeInsumo(i)} · quedan {fmtCantidad(i.existencia, i.unidad)}
                  </option>
                ))}
              </select>
            </label>
          );
        })}
      </div>
      {puede && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" data-guardar-insumos disabled={cambios.length === 0 || guardando} onClick={() => void guardar()} className="btn btn-primary min-h-[44px]">
            {guardando ? "Guardando…" : "Guardar insumos"}
          </button>
          {guardado && cambios.length === 0 && <span className="text-sm text-st-greenTx">Guardado.</span>}
          {error && <span role="alert" className="text-sm text-st-redTx">{error}</span>}
        </div>
      )}
    </section>
  );
}
