import { useMemo, useState } from "react";
import { mensajeDe } from "../../lib/api";
import { useFlota } from "./FlotaReal";
import { comparable } from "./patentes";
import { asignarCamionesAlModelo, useServices } from "./services-api";
import { nombreDeInsumo, type Insumo } from "@shared/taller/insumos";

/** Las matrículas que usan un modelo, en una línea: «GTP 4325, GTP 4326 y 3 más». */
export function resumenDeMatriculas(patentes: readonly string[], tope = 6): string {
  if (patentes.length <= tope) return patentes.join(", ");
  return `${patentes.slice(0, tope).join(", ")} y ${patentes.length - tope} más`;
}

/** Las patentes de los camiones que usan este modelo, según lo que dice la base (la misma tabla que la ficha de cada camión). */
export function usePatentesDelModelo(insumoId: number): string[] {
  const { asignaciones } = useServices();
  const { flota } = useFlota();
  const ids = new Set(asignaciones.filter((a) => a.insumo_id === insumoId).map((a) => a.truck_id));
  return flota.filter((v) => v.id != null && ids.has(v.id)).map((v) => v.patente);
}

/**
 * «Matrículas que lo usan»: se tildan y destildan las matrículas de este modelo de filtro o aceite. Una matrícula lleva UN modelo
 * por tipo: si la que se tilda ya usaba otro, se avisa antes de guardar («La GTP 4325 usaba el X; pasa a este») y se confirma.
 * Destildar deja la matrícula sin asignar para ese tipo.
 */
export function MatriculasDelModelo({ insumo, onListo }: { insumo: Insumo; onListo: () => void }) {
  const { flota } = useFlota();
  const { asignaciones, insumos } = useServices();
  const vehiculos = useMemo(() => flota.filter((v) => v.id != null) as (typeof flota[number] & { id: number })[], [flota]);
  const inicial = useMemo(() => new Set(asignaciones.filter((a) => a.insumo_id === insumo.id).map((a) => a.truck_id)), [asignaciones, insumo.id]);
  const [elegidas, setElegidas] = useState<Set<number>>(() => new Set(inicial));
  const [busqueda, setBusqueda] = useState("");
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);

  const usaOtro = (truckId: number) => {
    const a = asignaciones.find((x) => x.truck_id === truckId && x.insumo_id !== insumo.id && insumos.find((i) => i.id === x.insumo_id)?.tipo === insumo.tipo);
    return a ? insumos.find((i) => i.id === a.insumo_id) : undefined;
  };
  const pasan = vehiculos.filter((v) => elegidas.has(v.id) && usaOtro(v.id));
  const buscado = comparable(busqueda);
  const filas = buscado ? vehiculos.filter((v) => comparable(v.patente).includes(buscado)) : vehiculos;
  const hayCambios = elegidas.size !== inicial.size || [...elegidas].some((id) => !inicial.has(id));

  const alternar = (id: number) =>
    setElegidas((antes) => {
      const sig = new Set(antes);
      if (!sig.delete(id)) sig.add(id);
      return sig;
    });

  async function guardar() {
    setGuardando(true);
    setError("");
    try {
      await asignarCamionesAlModelo(insumo.id, [...elegidas]);
      onListo();
    } catch (e) {
      setError(mensajeDe(e, "No se pudo guardar."));
      setGuardando(false);
    }
  }

  return (
    <div data-matriculas-del-modelo={insumo.id} className="space-y-3 border-t border-ink/10 bg-surface/40 px-4 py-3">
      <div className="font-cond text-lg font-semibold">Matrículas que usan {nombreDeInsumo(insumo)}</div>
      <label className="block">
        <span className="label">Buscar matrícula</span>
        <input type="search" data-buscar-matricula className="input min-h-[48px]" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="4325, GTP 4325, gtp-4325…" />
      </label>
      <ul className="max-h-[320px] divide-y divide-ink/10 overflow-y-auto border border-ink/15 bg-white">
        {filas.map((v) => {
          const otro = usaOtro(v.id);
          return (
            <li key={v.id}>
              <label className="flex min-h-[48px] cursor-pointer items-center gap-3 px-3 py-2">
                <input type="checkbox" data-matricula={v.patente} className="h-5 w-5 flex-none" checked={elegidas.has(v.id)} onChange={() => alternar(v.id)} />
                <span className="min-w-0 text-[15px]">
                  <b>{v.patente}</b>
                  {otro && <span className="block text-xs text-ink/55">Hoy usa {nombreDeInsumo(otro)}</span>}
                </span>
              </label>
            </li>
          );
        })}
        {filas.length === 0 && <li className="px-3 py-3 text-sm text-ink/55">Ninguna matrícula coincide.</li>}
      </ul>
      <p className="text-sm text-ink/60">{elegidas.size === 0 ? "Ninguna matrícula lo usa." : `${elegidas.size} ${elegidas.size === 1 ? "matrícula lo usa" : "matrículas lo usan"}.`}</p>
      {pasan.length > 0 && (
        <div data-aviso-cambio-de-modelo role="alert" className="border border-st-amberBd bg-st-amberBg px-3 py-2 text-sm text-st-amberTx">
          <b className="block">Estas matrículas cambian de modelo:</b>
          <ul className="mt-1 list-disc pl-5">
            {pasan.map((v) => (
              <li key={v.id}>
                La {v.patente} usaba el {nombreDeInsumo(usaOtro(v.id)!)}; pasa a este.
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" data-guardar-matriculas disabled={!hayCambios || guardando} onClick={() => void guardar()} className="btn btn-primary min-h-[48px]">
          {guardando ? "Guardando…" : pasan.length > 0 ? "Confirmar y guardar" : "Guardar matrículas"}
        </button>
        <button type="button" onClick={onListo} className="btn btn-secondary min-h-[48px]">
          Cancelar
        </button>
        {error && <span role="alert" className="text-sm text-st-redTx">{error}</span>}
      </div>
    </div>
  );
}
