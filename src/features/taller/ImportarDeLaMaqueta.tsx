import { useState } from "react";
import { mensajeDe } from "../../lib/api";
import { usePuedeCargarTaller } from "../../lib/auth";
import { fmtDate } from "../../lib/format";
import { useFlota } from "./FlotaReal";
import { buscarVehiculo } from "./flota-real";
import { marcarPasado, useServicesDeLaMaqueta, volverALosDatosDeEjemplo } from "./servicio";
import { crearServiceEnLaBase } from "./services-api";
import { codigoCombinado } from "@shared/taller/tipos-de-service";
import type { Service } from "@shared/taller/tipos";

/**
 * Los services que se cargaron en la maqueta viven en el navegador de quien los cargó. La primera vez que se abre el Taller de
 * verdad, si hay alguno, se muestran acá y cada uno se puede pasar al sistema (no descuenta stock: el stock real arranca de
 * cero). Nunca se borra nada solo: sale cuando ya se pasaron todos, o cuando la persona elige descartarlos.
 */
export function ImportarDeLaMaqueta() {
  const puede = usePuedeCargarTaller();
  const { porPatente, pasados } = useServicesDeLaMaqueta();
  const { flota } = useFlota();
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [trabajando, setTrabajando] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState(false);

  const filas = Object.entries(porPatente).flatMap(([patente, lista]) => lista.map((s) => ({ patente, s })));
  // El lector sólo mira: pasar services al sistema escribe.
  if (filas.length === 0 || !puede) return null;

  async function pasar(patente: string, s: Service) {
    const camion = buscarVehiculo(flota, patente);
    if (camion?.id == null) {
      setErrores((e) => ({ ...e, [s.id]: `La patente ${patente} no está en Camiones: no se puede pasar.` }));
      return;
    }
    setTrabajando(s.id);
    try {
      await crearServiceEnLaBase({
        truck_id: camion.id,
        fecha: s.fecha,
        km: s.km,
        tipos: s.tipos,
        mecanico_texto: s.mecanico,
        chofer_texto: s.chofer,
        obs: s.obs,
        items: s.items.map((i) => ({ seccion: i.seccion, sujeto: i.sujeto, pieza: i.pieza, accion: i.accion, medida: i.medida, obs: i.obs })),
      });
      setErrores((e) => ({ ...e, [s.id]: "" }));
      marcarPasado(s.id);
    } catch (e) {
      setErrores((x) => ({ ...x, [s.id]: mensajeDe(e, "No se pudo pasar el service.") }));
    } finally {
      setTrabajando(null);
    }
  }

  return (
    <section data-importar-maqueta className="border border-st-amberBd bg-st-amberBg px-3 py-3">
      <p className="text-sm leading-snug text-st-amberTx">
        <b>Hay services cargados en la maqueta en este navegador.</b> Pasalos al sistema para que queden guardados y los vean todos. Al pasarlos no se descuenta nada del
        stock. No se borra nada solo.
      </p>
      <ul className="mt-2 divide-y divide-st-amberBd/60">
        {filas.map(({ patente, s }) => {
          const pasado = pasados.includes(s.id);
          return (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
              <span className="min-w-0 text-sm text-ink">
                <b>{patente}</b> · {fmtDate(s.fecha)} · {s.km.toLocaleString("es-UY")} km · {s.tipos.length ? codigoCombinado(s.tipos) : "suelto"} · {s.items.length} ítems
                {errores[s.id] && <span role="alert" className="block text-xs text-st-redTx">{errores[s.id]}</span>}
              </span>
              {pasado ? (
                <span className="font-cond text-xs font-semibold uppercase tracking-[0.08em] text-st-greenTx">Pasado ✓</span>
              ) : (
                <button type="button" data-pasar-service disabled={trabajando !== null} onClick={() => void pasar(patente, s)} className="btn btn-primary min-h-[44px]">
                  {trabajando === s.id ? "Pasando…" : "Pasar al sistema"}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-2">
        {confirmando ? (
          <span className="flex flex-wrap items-center gap-2" role="alert">
            <span className="text-xs font-semibold text-st-amberTx">¿Descartar lo de la maqueta? Lo que no pasaste se pierde.</span>
            <button type="button" data-confirmar-descarte onClick={() => volverALosDatosDeEjemplo()} className="min-h-[44px] border border-st-redDot bg-st-redDot px-3 font-cond text-[12px] font-semibold uppercase tracking-[0.06em] text-bg">
              Sí, descartar
            </button>
            <button type="button" onClick={() => setConfirmando(false)} className="min-h-[44px] border border-st-amberBd bg-white px-3 font-cond text-[12px] font-semibold uppercase tracking-[0.06em] text-st-amberTx">
              No
            </button>
          </span>
        ) : (
          <button type="button" data-descartar-maqueta onClick={() => setConfirmando(true)} className="min-h-[44px] border border-st-amberBd bg-white px-3 font-cond text-[12px] font-semibold uppercase tracking-[0.06em] text-st-amberTx">
            Descartar lo de la maqueta
          </button>
        )}
      </div>
    </section>
  );
}
