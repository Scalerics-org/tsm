import { useState } from "react";
import { mensajeDe } from "../../lib/api";
import { fmtCantidad, nombreDeInsumo, type Insumo } from "@shared/taller/insumos";
import { cantidadDeLaCorreccion, cantidadFirmada, destinosPosibles, MOTIVO_SUGERIDO, quedaran, soloDigitos, type ModoDeCorreccion } from "./corregir-cantidad";
import { moverStockDeInsumo, pasarStockDeInsumo, useServices } from "./services-api";

type Modo = ModoDeCorreccion | "pasar";

const BOTONES_DEL_MODO: { id: ModoDeCorreccion; texto: string }[] = [
  { id: "sumar", texto: "Sumar" },
  { id: "restar", texto: "Restar" },
];

const clasesDelBoton = (activo: boolean) =>
  `min-h-[52px] flex-1 border px-4 font-cond text-lg font-semibold ${activo ? "border-navy bg-navy text-bg" : "border-ink/[.22] bg-white text-ink/80 hover:bg-ink/[.05]"}`;

/**
 * «Corregir cantidad»: dos botones grandes, Sumar y Restar; la cantidad se escribe siempre en positivo (el teclado numérico del
 * celular no tiene el menos). El motivo es obligatorio, y antes de guardar se ve cómo queda. «Pasar a otro modelo» resta en este
 * y suma en el correcto, en un solo paso. Los ajustes no llevan precio: el costo del stock no se toca.
 */
export function CorregirCantidad({ insumo, onListo }: { insumo: Insumo; onListo: () => void }) {
  const { insumos } = useServices();
  const destinos = destinosPosibles(insumo, insumos);
  const [modo, setModo] = useState<Modo | null>(null);
  const [cantidad, setCantidad] = useState("");
  const [obs, setObs] = useState("");
  const [destinoId, setDestinoId] = useState("");
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);

  const n = cantidadDeLaCorreccion(cantidad);
  const destino = destinos.find((d) => String(d.id) === destinoId);
  const listoParaGuardar = modo != null && n !== undefined && obs.trim() !== "" && (modo !== "pasar" || destino != null);

  async function guardar() {
    if (!listoParaGuardar || n === undefined || modo == null) return;
    setGuardando(true);
    setError("");
    try {
      if (modo === "pasar" && destino) await pasarStockDeInsumo(insumo.id, { hacia: destino.id, cantidad: n, obs: obs.trim() });
      else if (modo !== "pasar") await moverStockDeInsumo(insumo.id, { tipo: "ajuste", cantidad: cantidadFirmada(modo, n), obs: obs.trim() });
      onListo();
    } catch (e) {
      setError(mensajeDe(e, "No se pudo guardar."));
      setGuardando(false);
    }
  }

  const elegir = (m: Modo) => {
    setModo(m);
    setError("");
  };

  return (
    <div data-corregir-cantidad className="space-y-3 border-t border-ink/10 bg-surface/40 px-4 py-3">
      <div role="group" aria-label="Qué corrección hacer" className="flex gap-2">
        {BOTONES_DEL_MODO.map((b) => (
          <button key={b.id} type="button" data-modo={b.id} aria-pressed={modo === b.id} onClick={() => elegir(b.id)} className={clasesDelBoton(modo === b.id)}>
            {b.texto}
          </button>
        ))}
      </div>
      <button type="button" data-modo="pasar" aria-pressed={modo === "pasar"} onClick={() => elegir("pasar")} className={`${clasesDelBoton(modo === "pasar")} w-full text-base`}>
        Pasar a otro modelo
      </button>

      {modo == null && <p className="text-sm text-ink/60">Elegí qué hacer: sumar o restar cantidad en este modelo, o pasar una carga al modelo correcto.</p>}

      {modo === "pasar" && destinos.length === 0 && <p data-sin-destinos className="text-sm text-ink/70">No hay otro modelo activo de este tipo al que pasar. Primero agregá el modelo correcto.</p>}

      {modo != null && !(modo === "pasar" && destinos.length === 0) && (
        <div className="grid gap-3 sm:grid-cols-2">
          {modo === "pasar" && (
            <label className="block sm:col-span-2">
              <span className="label">Pasar al modelo</span>
              <select data-destino-del-pase className="input min-h-[44px] text-base" value={destinoId} onChange={(e) => setDestinoId(e.target.value)}>
                <option value="">Elegí el modelo correcto</option>
                {destinos.map((d) => (
                  <option key={d.id} value={d.id}>
                    {nombreDeInsumo(d)} (hay {fmtCantidad(d.existencia, d.unidad)})
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="block">
            <span className="label">{modo === "sumar" ? "Cuánto se suma" : modo === "restar" ? "Cuánto se resta" : "Cuánto se pasa"}{insumo.unidad === "L" ? " (litros)" : ""}</span>
            <input
              data-cantidad-correccion
              inputMode="decimal"
              autoComplete="off"
              className="input min-h-[44px] text-base tabular-nums"
              value={cantidad}
              onChange={(e) => setCantidad(soloDigitos(e.target.value))}
            />
          </label>
          <label className="block">
            <span className="label">Por qué (obligatorio)</span>
            <input data-motivo-correccion className="input min-h-[44px] text-base" value={obs} onChange={(e) => setObs(e.target.value)} />
            <button type="button" data-motivo-sugerido onClick={() => setObs(MOTIVO_SUGERIDO)} className="mt-1 min-h-[44px] text-sm font-semibold text-navy underline">
              {MOTIVO_SUGERIDO}
            </button>
          </label>
        </div>
      )}

      {modo != null && n !== undefined && (modo !== "pasar" || destino) && (
        <p data-vista-previa className="text-sm font-semibold text-ink">
          {modo === "pasar" && destino ? (
            <>
              {nombreDeInsumo(insumo)}: quedan {fmtCantidad(quedaran(insumo.existencia, "restar", n), insumo.unidad)} (antes {fmtCantidad(insumo.existencia, insumo.unidad)}) · {nombreDeInsumo(destino)}: quedan{" "}
              {fmtCantidad(quedaran(destino.existencia, "sumar", n), destino.unidad)} (antes {fmtCantidad(destino.existencia, destino.unidad)})
            </>
          ) : modo !== "pasar" ? (
            <>
              Quedan {fmtCantidad(quedaran(insumo.existencia, modo, n), insumo.unidad)} (antes {fmtCantidad(insumo.existencia, insumo.unidad)})
            </>
          ) : null}
        </p>
      )}

      {modo != null && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" data-guardar-correccion disabled={!listoParaGuardar || guardando} onClick={() => void guardar()} className="btn btn-primary min-h-[48px]">
            {modo === "pasar" ? "Pasar" : "Guardar corrección"}
          </button>
          {error && <span role="alert" className="text-sm text-st-redTx">{error}</span>}
        </div>
      )}
    </div>
  );
}
