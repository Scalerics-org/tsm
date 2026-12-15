import { useState, type FormEvent } from "react";
import { nombreYMedida } from "./datos-extra";
import { usePuedeEditarPrecios } from "../../lib/auth";
import { fmtDate } from "../../lib/format";
import { mensajeDe } from "../../lib/api";
import { precioEscrito } from "@shared/taller/costo-por-km";
import { planearDeshacerCarga } from "@shared/taller/correcciones";
import { ErrorDePlan } from "@shared/taller/cubiertas-plan";
import type { CubiertaConRecorrido, FilaDeTramo } from "@shared/taller/cubiertas-db";
import { Dialogo } from "./Dialogo";
import { Campo, ConfirmarBorrado, Errores } from "./CamposDeStock";
import { corregirTramo, deshacerCarga, editarCubierta, useCubiertas, useModelosActivos } from "./cubiertas-api";

/**
 * Corregir lo que se cargó mal (pedido de Raúl del 5/12): el código, el modelo y las observaciones de una cubierta (esté puesta o
 * en el stock), la fecha y el km de cada tramo de su recorrido, y deshacer la carga si nunca tuvo más historia que su puesta.
 * Lo escriben el administrador, el encargado y el mecánico; el servidor valida de nuevo (fechas que se cruzan, versión vista).
 */
export function CorregirCubierta({ cubiertaId, patentes, onCerrar }: { cubiertaId: number; patentes?: ReadonlyMap<number, string>; onCerrar: () => void }) {
  const estado = useCubiertas();
  const c = estado.cubiertas.find((x) => x.id === cubiertaId);
  const patente = (id: number | null) => (id == null ? "" : (patentes ?? estado.patentes).get(id) ?? `vehículo ${id}`);

  return (
    <Dialogo titulo="Corregir esta cubierta" onCerrar={onCerrar}>
      {!c ? (
        <p className="text-sm text-ink/60">Esta cubierta ya no está: cerrá esta ventana y recargá la pantalla.</p>
      ) : (
        <div className="space-y-6">
          <DatosDeLaCubierta key={c.id} c={c} />
          <section aria-label="Tramos del recorrido">
            <h3 className="kicker mb-1">Fechas y km del recorrido</h3>
            <p className="mb-3 text-sm text-ink/60">El km es el del tacógrafo del vehículo en ese momento. Si lo cambiás, usá el km real, no uno aproximado.</p>
            <ul className="space-y-3">
              {c.tramos.map((t) => (
                <li key={t.id}>
                  <TramoEditable c={c} t={t} donde={t.truck_id == null ? "En el stock" : `${patente(t.truck_id)} · posición ${t.posicion}`} />
                </li>
              ))}
            </ul>
          </section>
          <DeshacerLaCarga c={c} onListo={onCerrar} />
        </div>
      )}
    </Dialogo>
  );
}

function DatosDeLaCubierta({ c }: { c: CubiertaConRecorrido }) {
  const modelos = useModelosActivos();
  const conPrecio = usePuedeEditarPrecios();
  const [codigo, setCodigo] = useState(c.codigo ?? "");
  const [modeloId, setModeloId] = useState(String(c.modelo_id));
  const [obs, setObs] = useState(c.obs ?? "");
  const [kmPrevios, setKmPrevios] = useState(c.km_previos ? String(c.km_previos) : "");
  const [precio, setPrecio] = useState(c.precio_usd == null ? "" : String(c.precio_usd).replace(".", ","));
  const [errores, setErrores] = useState<string[]>([]);
  const [listo, setListo] = useState(false);
  const [enviando, setEnviando] = useState(false);

  async function guardar(e: FormEvent) {
    e.preventDefault();
    const precioUsd = precioEscrito(precio);
    if (conPrecio && precioUsd === undefined) {
      setErrores(["El precio tiene que ser un monto en dólares (por ejemplo 300 o 300,50)."]);
      return;
    }
    if (kmPrevios !== "" && !/^\d+$/.test(kmPrevios.trim())) {
      setErrores(["Los km que ya traía tienen que ser un número entero, cero o más."]);
      return;
    }
    setErrores([]);
    setListo(false);
    setEnviando(true);
    try {
      await editarCubierta(c.id, {
        version: c.version,
        codigo,
        modelo_id: Number(modeloId),
        obs,
        km_previos: Number(kmPrevios || 0),
        ...(conPrecio ? { precio_usd: precioUsd ?? null } : {}),
      });
      setListo(true);
    } catch (err) {
      setErrores([mensajeDe(err, "No se pudo guardar.")]);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={guardar} className="space-y-3" aria-label="Datos de la cubierta">
      <h3 className="kicker">Datos de la cubierta</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo titulo="Código (opcional)">
          <input data-corregir-codigo className="input min-h-[44px]" value={codigo} onChange={(e) => setCodigo(e.target.value)} />
        </Campo>
        <Campo titulo="Modelo">
          <select className="input min-h-[44px]" value={modeloId} onChange={(e) => setModeloId(e.target.value)}>
            {modelos.map((m) => (
              <option key={m.id} value={String(m.id)}>
                {nombreYMedida(m.nombre, m.medida)}
              </option>
            ))}
            {!modelos.some((m) => m.id === c.modelo_id) && <option value={String(c.modelo_id)}>{`Modelo ${c.modelo_id}`}</option>}
          </select>
        </Campo>
        {conPrecio && (
          <Campo titulo="Precio (US$, opcional)">
            <input inputMode="decimal" className="input min-h-[44px] tabular-nums" value={precio} onChange={(e) => setPrecio(e.target.value.replace(/[^\d.,]/g, ""))} />
          </Campo>
        )}
        <Campo titulo="Km que ya traía (opcional)">
          <input inputMode="numeric" data-km-previos className="input min-h-[44px] tabular-nums" value={kmPrevios} onChange={(e) => setKmPrevios(e.target.value.replace(/[^\d]/g, ""))} placeholder="0" />
        </Campo>
        <Campo titulo="Observaciones">
          <input className="input min-h-[44px]" value={obs} onChange={(e) => setObs(e.target.value)} />
        </Campo>
      </div>
      <Errores errores={errores} />
      {listo && (
        <p role="status" className="border-l-4 border-l-st-greenDot bg-st-greenBg px-3 py-2 text-sm text-st-greenTx">
          Guardado.
        </p>
      )}
      <button type="submit" disabled={enviando} data-guardar-datos className="btn btn-primary min-h-[44px] w-full sm:w-auto">
        {enviando ? "Guardando…" : "Guardar los datos"}
      </button>
    </form>
  );
}

const aNumero = (s: string): number | undefined => {
  const t = s.trim().replace(/\./g, "").replace(",", ".");
  if (t === "") return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
};

function TramoEditable({ c, t, donde }: { c: CubiertaConRecorrido; t: FilaDeTramo; donde: string }) {
  const abierto = t.hasta == null;
  const enCamion = t.truck_id != null;
  const [desde, setDesde] = useState(t.desde);
  const [kmDesde, setKmDesde] = useState(t.km_desde == null ? "" : String(t.km_desde));
  const [hasta, setHasta] = useState(t.hasta ?? "");
  const [kmHasta, setKmHasta] = useState(t.km_hasta == null ? "" : String(t.km_hasta));
  const [errores, setErrores] = useState<string[]>([]);
  const [avisos, setAvisos] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);

  async function guardar(e: FormEvent) {
    e.preventDefault();
    setErrores([]);
    setAvisos([]);
    setEnviando(true);
    try {
      const avisosDelServidor = await corregirTramo(c.id, t.id, {
        version: c.version,
        desde,
        ...(enCamion ? { km_desde: aNumero(kmDesde) } : {}),
        ...(abierto ? {} : { hasta, ...(enCamion ? { km_hasta: aNumero(kmHasta) } : {}) }),
      });
      setAvisos(avisosDelServidor);
    } catch (err) {
      setErrores([mensajeDe(err, "No se pudo guardar.")]);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={guardar} data-tramo={t.id} className="space-y-2 border border-ink/15 bg-white p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-[15px] font-semibold">{donde}</span>
        <span className="text-xs text-ink/55">{abierto ? `Desde el ${fmtDate(t.desde)} · es el de hoy` : `${fmtDate(t.desde)} → ${fmtDate(t.hasta as string)}`}</span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Campo titulo={abierto ? "Fecha en que se colocó" : "Fecha de entrada"}>
          <input type="date" data-tramo-desde className="input min-h-[44px]" value={desde} onChange={(e) => setDesde(e.target.value)} />
        </Campo>
        {enCamion && (
          <Campo titulo="Km al entrar">
            <input inputMode="numeric" data-tramo-km-desde className="input min-h-[44px] tabular-nums" value={kmDesde} onChange={(e) => setKmDesde(e.target.value.replace(/[^\d]/g, ""))} />
          </Campo>
        )}
        {!abierto && (
          <Campo titulo="Fecha de salida">
            <input type="date" data-tramo-hasta className="input min-h-[44px]" value={hasta} onChange={(e) => setHasta(e.target.value)} />
          </Campo>
        )}
        {!abierto && enCamion && (
          <Campo titulo="Km al salir">
            <input inputMode="numeric" data-tramo-km-hasta className="input min-h-[44px] tabular-nums" value={kmHasta} onChange={(e) => setKmHasta(e.target.value.replace(/[^\d]/g, ""))} />
          </Campo>
        )}
      </div>
      <Errores errores={errores} />
      {avisos.map((a) => (
        <p key={a} role="status" className="border-l-4 border-l-st-amberDot bg-st-amberBg px-3 py-2 text-sm text-st-amberTx">
          {a}
        </p>
      ))}
      <button type="submit" disabled={enviando} data-guardar-tramo className="btn btn-secondary min-h-[44px]">
        {enviando ? "Guardando…" : "Corregir este tramo"}
      </button>
    </form>
  );
}

function DeshacerLaCarga({ c, onListo }: { c: CubiertaConRecorrido; onListo: () => void }) {
  const [confirmando, setConfirmando] = useState(false);
  const [error, setError] = useState("");
  let que: "borrar" | "devolver" | null = null;
  let motivo = "";
  try {
    que = planearDeshacerCarga(c, c.tramos, c.balanceos).que;
  } catch (e) {
    motivo = e instanceof ErrorDePlan ? e.message : "";
  }
  if (!que) {
    return c.estado === "en_uso" && motivo ? (
      <p data-no-se-borra className="text-sm text-ink/55">
        {motivo}
      </p>
    ) : null;
  }
  const texto =
    que === "borrar"
      ? `¿Borrar esta carga? La cubierta ${c.codigo ?? "sin código"} se elimina, con su recorrido, y la posición queda vacía.`
      : `¿Deshacer la puesta? La cubierta ${c.codigo ?? "sin código"} vuelve al stock y la posición queda vacía.`;
  return (
    <section aria-label="Deshacer la carga" className="space-y-2 border-t border-ink/10 pt-4">
      <h3 className="kicker">Me equivoqué al cargarla</h3>
      {confirmando ? (
        <ConfirmarBorrado
          texto={texto}
          onConfirmar={() => {
            setError("");
            deshacerCarga({ id: c.id, version: c.version }).then(onListo, (e) => {
              setConfirmando(false);
              setError(mensajeDe(e, "No se pudo deshacer."));
            });
          }}
          onCancelar={() => setConfirmando(false)}
        />
      ) : (
        <button type="button" data-borrar-carga onClick={() => setConfirmando(true)} className="btn btn-secondary min-h-[44px] w-full border-st-redBd text-st-redTx sm:w-auto">
          {que === "borrar" ? "Borrar esta carga" : "Deshacer la puesta (vuelve al stock)"}
        </button>
      )}
      {error && (
        <p role="alert" className="border-l-4 border-l-st-redDot bg-st-redBg px-3 py-2 text-sm text-st-redTx">
          {error}
        </p>
      )}
    </section>
  );
}
