import { useState } from "react";
import { usePuedeCargarTaller } from "../../lib/auth";
import { fmtDate } from "../../lib/format";
import { hoyEnUruguay } from "@shared/vencimientos";
import type { Vehiculo } from "@shared/taller/tipos";
import { COLOR_ESTADO } from "./VistaSuperior";
import { useBaterias } from "./baterias-api";
import { bateriasDelVehiculo, nombreDelModelo, textoDeGarantia, type PosicionDeBateria, type PuestaDeLaBase } from "./baterias-vista";
import { CantidadDeBaterias, PonerBateria, SacarBateria } from "./BateriasDialogos";

/**
 * La solapa «Baterías» de la ficha de un vehículo (SCAL-235): cuántas lleva, cuál hay puesta en cada posición con su garantía
 * (verde; ámbar a 2 meses de vencer; rojo vencida) y todo lo que pasó antes. Poner, sacar y dar de baja las hace quien escribe en el Taller.
 */
export function TabBaterias({ vehiculo }: { vehiculo: Vehiculo }) {
  const datos = useBaterias();
  const puede = usePuedeCargarTaller();
  const [dialogo, setDialogo] = useState<null | { tipo: "poner"; posicion: number } | { tipo: "sacar"; posicion: PosicionDeBateria } | { tipo: "cantidad" }>(null);
  if (vehiculo.id == null) return <p className="text-sm text-ink/60">Este vehículo no está en la base: no lleva baterías cargadas.</p>;
  if (!datos.listo) return <p className="text-sm text-ink/60">Cargando las baterías…</p>;
  const hoy = hoyEnUruguay();
  const b = bateriasDelVehiculo(datos, vehiculo.id, hoy);
  const cerrar = () => setDialogo(null);

  return (
    <div data-baterias className="space-y-5">
      <section className="panel flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div>
          <span className="kicker block">Baterías</span>
          <p className="text-sm">
            {b.cantidad === 0 ? <b data-sin-baterias>Este vehículo no lleva baterías.</b> : <>Lleva <b>{b.cantidad}</b> {b.cantidad === 1 ? "batería" : "baterías"}.</>}
          </p>
        </div>
        {puede && (
          <button type="button" data-cambiar-cantidad onClick={() => setDialogo({ tipo: "cantidad" })} className="btn btn-secondary min-h-[44px]">
            {b.cantidad === 0 ? "Cambiar: sí lleva" : "Cambiar cuántas lleva"}
          </button>
        )}
      </section>

      {b.posiciones.map((p) => (
        <Posicion key={p.posicion} p={p} datos={datos} puede={puede} hoy={hoy} onPoner={() => setDialogo({ tipo: "poner", posicion: p.posicion })} onSacar={() => setDialogo({ tipo: "sacar", posicion: p })} />
      ))}

      {b.historia.length > 0 && (
        <section data-historia-de-baterias className="panel">
          <h3 className="border-b border-ink/10 px-4 py-2.5 font-cond text-lg">Historia</h3>
          <ul className="divide-y divide-ink/10">
            {b.historia.map((h) => (
              <li key={h.id} className="px-4 py-2.5 text-sm">
                <span className="font-semibold">Posición {h.posicion}</span> · {nombreDeLaPuesta(datos, h)}
                <span className="block text-ink/65">
                  {fmtDate(h.desde)} → {h.hasta ? fmtDate(h.hasta) : "hoy"} · {h.destino_salida === "baja" ? "dada de baja" : "volvió a stock"}
                  {h.motivo ? ` · ${h.motivo}` : ""}
                </span>
                <span className="block text-xs text-ink/55">{quienYDonde(h)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {dialogo?.tipo === "poner" && <PonerBateria datos={datos} truckId={vehiculo.id} posicion={dialogo.posicion} patente={vehiculo.patente} onCerrar={cerrar} />}
      {dialogo?.tipo === "sacar" && dialogo.posicion.bateria && <SacarBateria datos={datos} bateria={dialogo.posicion.bateria} soloBaja={false} onCerrar={cerrar} />}
      {dialogo?.tipo === "cantidad" && <CantidadDeBaterias truckId={vehiculo.id} patente={vehiculo.patente} actual={b.cantidad} onCerrar={cerrar} />}
    </div>
  );
}

const nombreDeLaPuesta = (datos: ReturnType<typeof useBaterias>, p: PuestaDeLaBase) => {
  const bat = datos.baterias.find((x) => x.id === p.bateria_id);
  return `${nombreDelModelo(datos.modelos.find((m) => m.id === bat?.modelo_id))}${bat?.codigo ? ` · ${bat.codigo}` : ""}`;
};

/** «Puso Miguel · en el taller · chofer Carlos» con lo que se sepa. */
export function quienYDonde(p: Pick<PuestaDeLaBase, "donde" | "mecanico_nombre" | "mecanico_texto" | "chofer_nombre" | "chofer_texto">): string {
  const quien = p.mecanico_nombre ?? p.mecanico_texto;
  const chofer = p.chofer_nombre ?? p.chofer_texto;
  return [quien && `Puso ${quien}`, p.donde && `en ${p.donde}`, chofer && `chofer ${chofer}`].filter(Boolean).join(" · ") || "Sin datos de quién ni dónde.";
}

function Posicion({ p, datos, puede, hoy, onPoner, onSacar }: { p: PosicionDeBateria; datos: ReturnType<typeof useBaterias>; puede: boolean; hoy: string; onPoner: () => void; onSacar: () => void }) {
  const { puesta, bateria, garantia } = p;
  return (
    <section data-posicion-de-bateria={p.posicion} className="panel px-4 py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <span className="kicker block">Posición {p.posicion}</span>
          {puesta && bateria ? (
            <>
              <p className="font-cond text-xl font-semibold">{nombreDelModelo(p.modelo)}</p>
              <p className="text-sm text-ink/70">
                {bateria.codigo ? `Código ${bateria.codigo} · ` : ""}
                {bateria.fecha_compra ? `comprada el ${fmtDate(bateria.fecha_compra)}` : "sin fecha de compra"} · colocada el {fmtDate(puesta.desde)}
              </p>
              <p className="text-xs text-ink/55">{quienYDonde(puesta)}</p>
              {garantia && (
                <p data-garantia={garantia.estado} className="mt-1.5 flex items-center gap-1.5 text-sm font-semibold" style={{ color: COLOR_ESTADO[garantia.estado] }}>
                  <i className="block h-2.5 w-2.5 flex-none" style={{ background: COLOR_ESTADO[garantia.estado] }} />
                  {textoDeGarantia(garantia, hoy, fmtDate)}
                </p>
              )}
              {garantia && !bateria.fecha_compra && <p className="text-xs text-ink/50">La garantía cuenta desde la colocación porque no hay fecha de compra.</p>}
            </>
          ) : (
            <p data-vacia className="text-sm text-ink/60">Vacía: no hay ninguna batería puesta.</p>
          )}
        </div>
        {puede && (
          <div className="flex flex-wrap gap-2">
            {puesta ? (
              <button type="button" data-sacar-bateria onClick={onSacar} className="btn btn-secondary min-h-[44px]">
                Sacar / dar de baja
              </button>
            ) : (
              <button type="button" data-poner-bateria onClick={onPoner} className="btn btn-navy min-h-[44px]">
                Poner una batería
              </button>
            )}
          </div>
        )}
      </div>
      {!puesta && datos.baterias.filter((b) => b.estado === "stock").length === 0 && puede && <p className="mt-1 text-xs text-ink/50">Sin baterías en stock: podés cargar la que ya está puesta o darlas de alta en Stock → Baterías.</p>}
    </section>
  );
}
