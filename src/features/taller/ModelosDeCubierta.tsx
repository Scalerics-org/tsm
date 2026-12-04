import { usePuedeEditarPrecios, usePuedeVerPrecios } from "../../lib/auth";
import { useState, type FormEvent } from "react";
import { Corners } from "../../components/ui";
import { mensajeDe } from "../../lib/api";
import { costoPorModelo, fmtCostoPorKm, fmtPrecioUsd, precioEscrito } from "@shared/taller/costo-por-km";
import { Campo, Errores } from "./CamposDeStock";
import { crearModelo, editarModelo, precioDeReferencia, useCubiertas, type ModeloDeLaBase } from "./cubiertas-api";

/**
 * Los modelos de cubierta (marca y medida): se agregan y se corrigen desde Stock. Un modelo que ya no se usa se da de baja
 * para que no aparezca al elegir, pero las cubiertas que lo tienen siguen mostrando su nombre.
 */
export function ModelosDeCubierta({ soloMirar }: { soloMirar: boolean }) {
  const { modelos, cubiertas } = useCubiertas();
  const veLosPrecios = usePuedeVerPrecios();
  const costos = costoPorModelo(cubiertas);
  const [editando, setEditando] = useState<ModeloDeLaBase | "nuevo" | null>(null);
  const [error, setError] = useState("");

  async function cambiarActivo(m: ModeloDeLaBase) {
    setError("");
    try {
      await editarModelo(m.id, { activo: m.activo !== 1 });
    } catch (e) {
      setError(mensajeDe(e, "No se pudo guardar el modelo."));
    }
  }

  return (
    <section className="panel" aria-label="Modelos de cubierta">
      <Corners />
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/10 px-4 py-3">
        <h2 className="font-cond text-xl">
          Modelos <span className="text-base text-ink/50">({modelos.length})</span>
        </h2>
        {!soloMirar && !editando && (
          <button type="button" onClick={() => setEditando("nuevo")} className="btn btn-navy min-h-[44px]">
            + Agregar modelo
          </button>
        )}
      </div>
      {editando && (
        <div className="border-b border-ink/10 p-4">
          <FormularioDeModelo
            modelo={editando === "nuevo" ? null : editando}
            onCancelar={() => setEditando(null)}
            onGuardado={() => setEditando(null)}
          />
        </div>
      )}
      {error && <p role="alert" className="border-b border-ink/10 bg-st-redBg px-4 py-2 text-sm text-st-redTx">{error}</p>}
      <ul className="divide-y divide-ink/10">
        {modelos.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3">
            <div className={`min-w-0 ${m.activo === 1 ? "" : "text-ink/45"}`}>
              <div className="text-[15px] font-semibold">
                {m.nombre} {m.activo !== 1 && <span className="font-normal">· dado de baja</span>}
              </div>
              <div className="text-xs text-ink/55">{m.medida || "Sin medida"}</div>
              {veLosPrecios && (
                <>
                  <div data-precio-del-modelo={m.id} className="mt-0.5 text-xs text-ink/70">
                    {m.precio_usd == null ? "Sin precio de referencia" : <>Último precio: <b className="font-cond text-sm tabular-nums">{fmtPrecioUsd(m.precio_usd)}</b></>}
                  </div>
                  <div data-costo-del-modelo={m.id} className="mt-0.5 text-xs text-ink/70">
                    {costos.get(m.id) ? (
                      <>
                        Costo por km: <b className="font-cond text-sm tabular-nums">{fmtCostoPorKm(costos.get(m.id)!.promedio)}</b> · promedio de{" "}
                        {costos.get(m.id)!.cubiertas} {costos.get(m.id)!.cubiertas === 1 ? "cubierta terminada" : "cubiertas terminadas"}
                      </>
                    ) : (
                      "Costo por km: todavía sin cubiertas terminadas"
                    )}
                  </div>
                </>
              )}
            </div>
            {!soloMirar && (
              <span className="flex gap-1">
                <button type="button" onClick={() => setEditando(m)} className="min-h-[44px] px-2 font-cond text-sm font-semibold text-brand-700 hover:underline">
                  Editar
                </button>
                <button type="button" onClick={() => void cambiarActivo(m)} className="min-h-[44px] px-2 font-cond text-sm font-semibold text-ink/60 hover:underline">
                  {m.activo === 1 ? "Dar de baja" : "Volver a usar"}
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function FormularioDeModelo({ modelo, onCancelar, onGuardado }: { modelo: ModeloDeLaBase | null; onCancelar: () => void; onGuardado: () => void }) {
  const [nombre, setNombre] = useState(modelo?.nombre ?? "");
  const [medida, setMedida] = useState(modelo?.medida ?? "");
  const conPrecio = usePuedeEditarPrecios();
  const [precio, setPrecio] = useState(modelo ? precioDeReferencia(modelo.id, [modelo]) : "");
  const [errores, setErrores] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);

  async function guardar(e: FormEvent) {
    e.preventDefault();
    if (!nombre.trim()) return setErrores(["Falta el nombre del modelo."]);
    const precioUsd = precioEscrito(precio);
    if (precioUsd === undefined) return setErrores(["El precio tiene que ser un monto en dólares (por ejemplo 300 o 300,50)."]);
    setEnviando(true);
    try {
      if (modelo) await editarModelo(modelo.id, { nombre: nombre.trim(), medida: medida.trim(), ...(conPrecio ? { precio_usd: precioUsd } : {}) });
      else await crearModelo(nombre.trim(), medida.trim(), conPrecio ? precioUsd : null);
      onGuardado();
    } catch (err) {
      setErrores([mensajeDe(err, "No se pudo guardar el modelo.")]);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={guardar} className="space-y-4" aria-label={modelo ? "Editar modelo" : "Agregar modelo"}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo titulo="Marca y modelo">
          <input className="input min-h-[44px]" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Ej.: Michelin X Multi Z" />
        </Campo>
        <Campo titulo="Medida">
          <input className="input min-h-[44px]" value={medida} onChange={(e) => setMedida(e.target.value)} placeholder="Ej.: 295/80 R22.5" />
        </Campo>
        {conPrecio && (
          <Campo titulo="Último precio de compra (US$, opcional)">
            <input inputMode="decimal" className="input min-h-[44px] tabular-nums" value={precio} onChange={(e) => setPrecio(e.target.value.replace(/[^\d.,]/g, ""))} placeholder="300" />
          </Campo>
        )}
      </div>
      <Errores errores={errores} />
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={enviando} className="btn btn-primary min-h-[44px]">
          {enviando ? "Guardando…" : "Guardar"}
        </button>
        <button type="button" onClick={onCancelar} className="btn btn-secondary min-h-[44px]">
          Cancelar
        </button>
      </div>
    </form>
  );
}