import { useState, type ReactNode } from "react";
import { hoyEnUruguay } from "@shared/vencimientos";
import { Corners } from "../../components/ui";
import { fmtDate } from "../../lib/format";
import { MODELOS } from "./datos";
import { piezasDeRueda } from "./datos-extra";
import { FrenosYRodaje } from "./FrenosYRodaje";
import { usePuedeCargarTaller } from "../../lib/auth";
import { MoverCubierta, PonerCubierta } from "./MoverCubierta";
import { CorregirCubierta } from "./CorregirCubierta";
import { mensajeDe } from "../../lib/api";
import { registrarBalanceo } from "./cubiertas-api";
import { ListaDeRecorrido, recorridoEnVehiculo } from "./RecorridoDeCubierta";
import { COLOR_ESTADO } from "./VistaSuperior";
import { ESTADO_TEXTO, fmtKm, kmEnTramos, pctDeUso, type PosicionConCubierta, type Vehiculo } from "@shared/taller/tipos";
import { LIMITES_DE_VIDA_KM, NOMBRE_DE_CLASE } from "@shared/taller/vida-util";
import { useCubiertas } from "./cubiertas-api";

/** La ficha de una cubierta: en el escritorio queda al lado del dibujo; en el celular sube desde abajo. */
export type VistaDeRueda = "cubierta" | "frenos";

export function PanelCubierta({
  vehiculo,
  item,
  vista,
  onVista,
  onCerrar,
}: {
  vehiculo: Vehiculo;
  item: PosicionConCubierta;
  vista: VistaDeRueda;
  onVista: (v: VistaDeRueda) => void;
  onCerrar: () => void;
}) {
  const { posicion, cubierta, km, estado, kmSinDato: sinDato } = item;
  const modelo = cubierta ? MODELOS[cubierta.modeloId] : undefined;
  const limites = LIMITES_DE_VIDA_KM[posicion.clase];
  const pct = km / limites.rojoDesde;
  const puede = usePuedeCargarTaller();
  const [dialogo, setDialogo] = useState<null | "mover" | "poner" | "corregir">(null);
  const [balanceando, setBalanceando] = useState(false);
  const [errorDeBalanceo, setErrorDeBalanceo] = useState("");

  /** Anota un balanceo de hoy, al km del camión (lo pone el servidor). */
  async function balancear() {
    if (cubierta?.id == null) return;
    setBalanceando(true);
    setErrorDeBalanceo("");
    try {
      await registrarBalanceo(cubierta.id, hoyEnUruguay());
    } catch (e) {
      setErrorDeBalanceo(mensajeDe(e, "No se pudo anotar el balanceo."));
    } finally {
      setBalanceando(false);
    }
  }
  return (
    <section
      aria-label={`Ficha de la cubierta ${posicion.numero}`}
      className={`fixed inset-x-0 bottom-0 z-[600] ${vista === "frenos" ? "max-h-[82vh]" : "max-h-[46vh]"} overflow-y-auto border-t-[3px] border-navy bg-white shadow-elev-lg md:static md:max-h-none md:overflow-visible md:border md:border-t md:border-ink/[.16] md:shadow-none`}
    >
      <div className="md:relative">
        <span className="hidden md:block">
          <Corners />
        </span>
        <header className="flex items-start gap-3 border-b border-ink/10 px-4 py-3">
          <span
            className="grid h-11 w-11 flex-none place-items-center font-cond text-xl font-bold text-white"
            style={{ background: estado ? COLOR_ESTADO[estado] : "#8d9296" }}
            aria-hidden
          >
            {posicion.numero}
          </span>
          <div className="min-w-0 flex-1">
            <div className="kicker">Cubierta {posicion.numero}</div>
            <h2 className="font-cond text-[19px] leading-tight text-ink">{posicion.nombre}</h2>
          </div>
          <button
            type="button"
            onClick={onCerrar}
            className="-mr-2 -mt-1 grid h-11 w-11 flex-none place-items-center font-cond text-2xl leading-none text-ink/55 hover:text-ink md:hidden"
            aria-label="Cerrar la ficha"
          >
            ×
          </button>
        </header>

        <div role="tablist" aria-label="Qué mirar de esta rueda" className="flex border-b border-ink/10">
          {(["cubierta", "frenos"] as const).map((v) => (
            <button
              key={v}
              role="tab"
              type="button"
              aria-selected={vista === v}
              onClick={() => onVista(v)}
              className={`min-h-[44px] flex-1 border-b-[3px] px-3 font-cond text-[14px] font-semibold uppercase tracking-[0.08em] ${
                vista === v ? "border-brand text-ink" : "border-transparent text-ink/50 hover:text-ink"
              }`}
            >
              {v === "cubierta" ? "Cubierta" : "Frenos y rodaje"}
            </button>
          ))}
        </div>

        {vista === "frenos" ? (
          <FrenosYRodaje vehiculo={vehiculo} piezas={piezasDeRueda(vehiculo, posicion.numero, hoyEnUruguay())} />
        ) : !cubierta || !modelo ? (
          <div className="space-y-4 px-4 py-4">
            <div className="border border-dashed border-ink/30 bg-surface/60 px-4 py-3">
              <div className="font-cond text-lg font-semibold text-ink/60">Posición vacía</div>
              <p className="text-sm text-ink/60">No hay ninguna cubierta en esta posición.</p>
            </div>
            {puede && (
              <button type="button" data-poner-cubierta onClick={() => setDialogo("poner")} className="btn btn-navy min-h-[44px] w-full">
                Poner una cubierta
              </button>
            )}
            {(vehiculo.vacias?.[posicion.numero]?.length ?? 0) > 0 && (
              <div>
                <h3 className="kicker mb-2">Historial de esta posición</h3>
                <ol className="relative space-y-0 border-l-2 border-ink/15 pl-4">
                  {vehiculo.vacias?.[posicion.numero]?.map((a, i) => (
                    <Historia
                      key={i}
                      codigo={a.codigo}
                      modelo={MODELOS[a.modeloId]?.nombre ?? a.modeloId}
                      fechas={`${fmtDate(a.desde)} → ${fmtDate(a.hasta)}`}
                      km={a.kmRecorridos}
                      detalle={`Salió por: ${minuscula(a.motivo)}`}
                    />
                  ))}
                </ol>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-5 px-4 py-4">
            <div>
              <div className="flex items-baseline justify-between gap-3">
                <span
                  className="pill"
                  style={{
                    borderColor: estado ? COLOR_ESTADO[estado] : undefined,
                    color: estado ? COLOR_ESTADO[estado] : undefined,
                  }}
                >
                  <i className="pill-dot" style={{ background: estado ? COLOR_ESTADO[estado] : undefined }} />
                  {estado ? ESTADO_TEXTO[estado] : ""}
                </span>
                <span className="font-cond text-sm font-semibold tabular-nums text-ink/70">
                  {sinDato ? "Sin dato" : `${pctDeUso(km, posicion.clase)}% de ${fmtKm(limites.rojoDesde)}`}
                </span>
              </div>
              <BarraDeVida pct={sinDato ? 0 : pct} color={estado ? COLOR_ESTADO[estado] : "#8d9296"} marcas={[limites.verdeHasta / limites.rojoDesde, 1]} />
              <p data-clase-del-eje={posicion.clase} className="mt-1 text-xs text-ink/55">
                {NOMBRE_DE_CLASE[posicion.clase]}: verde hasta {fmtKm(limites.verdeHasta)}, rojo pasados {fmtKm(limites.rojoDesde)}.
              </p>
            </div>

            {puede && (
              <>
                <button type="button" data-mover-cubierta onClick={() => setDialogo("mover")} className="btn btn-secondary min-h-[44px] w-full">
                  Sacar o mover esta cubierta
                </button>
                <button type="button" data-balancear-cubierta onClick={() => void balancear()} disabled={balanceando} className="btn btn-secondary min-h-[44px] w-full">
                  {balanceando ? "Anotando…" : "Anotar un balanceo (hoy)"}
                </button>
                {cubierta.id != null && (
                  <button type="button" data-corregir-cubierta onClick={() => setDialogo("corregir")} className="btn btn-secondary min-h-[44px] w-full">
                    Corregir esta cubierta
                  </button>
                )}
              </>
            )}
            {errorDeBalanceo && (
              <p role="alert" className="border-l-4 border-l-st-redDot bg-st-redBg px-3 py-2 text-sm text-st-redTx">
                {errorDeBalanceo}
              </p>
            )}

            <AvisoRevisarKm cubiertaId={cubierta.id} />
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
              <Dato titulo="Código" valor={cubierta.codigo || "Sin código"} grande={!!cubierta.codigo} suave={!cubierta.codigo} sub={cubierta.codigo ? undefined : "Es opcional: se carga igual"} />
              <Dato titulo="Modelo" valor={modelo.nombre} sub={modelo.medida} />
              <Dato titulo="Colocada el" valor={fmtDate(cubierta.fecha)} />
              <Dato titulo="Km al colocarla" valor={cubierta.kmInicialSinDato ? "Sin dato" : fmtKm(cubierta.kmInicial)} />
              <Dato
                titulo="Km recorridos"
                valor={sinDato ? "Sin dato" : fmtKm(km)}
                sub={sinDato ? "No se puede calcular: falta la lectura del vehículo o los km al colocarla." : `km del tacógrafo ${vehiculo.km.toLocaleString("es-UY")} − ${cubierta.kmInicial.toLocaleString("es-UY")} al colocarla${
                  kmEnTramos(cubierta.historial) > 0 ? ` + ${kmEnTramos(cubierta.historial).toLocaleString("es-UY")} km de antes, en otros lugares` : ""
                }${(cubierta.kmPrevios ?? 0) > 0 ? ` + ${(cubierta.kmPrevios ?? 0).toLocaleString("es-UY")} km que ya traía` : ""}`}
                grande
                ancho
              />
              <Dato titulo="Observaciones" valor={cubierta.obs || "Sin observaciones."} ancho suave={!cubierta.obs} />
            </dl>

            <div>
              <h3 className="kicker mb-2">Recorrido de esta cubierta</h3>
              <ListaDeRecorrido recorrido={recorridoEnVehiculo(vehiculo, cubierta)} precioUsd={cubierta.precioUsd} />
            </div>

            <div>
              <h3 className="kicker mb-2">Historial de esta posición</h3>
              <ol className="relative space-y-0 border-l-2 border-ink/15 pl-4">
                <Historia
                  actual
                  codigo={cubierta.codigo || `Sin código · colocada el ${fmtDate(cubierta.fecha)}`}
                  modelo={`${modelo.nombre}`}
                  fechas={`Desde el ${fmtDate(cubierta.fecha)}`}
                  km={km}
                  detalle="Puesta actual"
                />
                {cubierta.anteriores.map((a, i) => (
                  <Historia
                    key={i}
                    codigo={a.codigo}
                    modelo={MODELOS[a.modeloId]?.nombre ?? a.modeloId}
                    fechas={`${fmtDate(a.desde)} → ${fmtDate(a.hasta)}`}
                    km={a.kmRecorridos}
                    detalle={`Salió por: ${minuscula(a.motivo)}`}
                  />
                ))}
                {cubierta.anteriores.length === 0 && (
                  <li className="pb-1 pt-3 text-sm text-ink/55">Antes de ésta no hubo otra cargada.</li>
                )}
              </ol>
            </div>
          </div>
        )}
      </div>
      {dialogo === "mover" && <MoverCubierta vehiculo={vehiculo} item={item} onCerrar={() => setDialogo(null)} />}
      {dialogo === "corregir" && cubierta?.id != null && <CorregirCubierta cubiertaId={cubierta.id} onCerrar={() => setDialogo(null)} />}
      {dialogo === "poner" && <PonerCubierta vehiculo={vehiculo} numero={posicion.numero} nombre={posicion.nombre} onCerrar={() => setDialogo(null)} />}
    </section>
  );
}

/** Sólo la primera letra en minúscula: el resto puede llevar una patente ("GTP 4321") que no se toca. */
const minuscula = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

function BarraDeVida({ pct, color, marcas }: { pct: number; color: string; marcas: number[] }) {
  const lleno = Math.min(1, pct) * 100;
  return (
    <div className="relative mt-2 h-3 bg-surface" role="img" aria-label={`${Math.round(pct * 100)}% de la vida útil`}>
      <div className="h-full" style={{ width: `${lleno}%`, background: color }} />
      {marcas.map((u) => (
        <i key={u} className="absolute top-[-3px] h-[18px] w-px bg-ink/55" style={{ left: `${Math.min(u, 0.995) * 100}%` }} />
      ))}
    </div>
  );
}

function Dato({
  titulo,
  valor,
  sub,
  grande,
  ancho,
  suave,
}: {
  titulo: string;
  valor: ReactNode;
  sub?: string;
  grande?: boolean;
  ancho?: boolean;
  suave?: boolean;
}) {
  return (
    <div className={ancho ? "col-span-2" : undefined}>
      <dt className="font-cond text-[11px] font-semibold uppercase tracking-[0.12em] text-ink/50">{titulo}</dt>
      <dd
        className={`mt-0.5 ${grande ? "font-cond text-2xl font-semibold tabular-nums" : "text-[15px]"} ${
          suave ? "text-ink/45" : "text-ink"
        }`}
      >
        {valor}
      </dd>
      {sub && <dd className="text-xs tabular-nums text-ink/50">{sub}</dd>}
    </div>
  );
}

function Historia({
  codigo,
  modelo,
  fechas,
  km,
  detalle,
  actual,
}: {
  codigo: string;
  modelo: string;
  fechas: string;
  km: number | null;
  detalle: string;
  actual?: boolean;
}) {
  return (
    <li className="relative pb-4 pt-3 first:pt-0 last:pb-0">
      <i
        className={`absolute -left-[22px] block h-3 w-3 border-2 ${actual ? "border-navy bg-navy" : "border-ink/35 bg-white"}`}
        style={{ top: actual ? 4 : 16 }}
      />
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="font-cond text-[15px] font-semibold text-ink">{codigo}</span>
        <span className="font-cond text-sm font-semibold tabular-nums text-ink/70">{km == null ? "Sin dato" : fmtKm(km)}</span>
      </div>
      <div className="text-sm text-ink/70">{modelo}</div>
      <div className="text-xs text-ink/50">
        {fechas} · {detalle}
      </div>
    </li>
  );
}

/** "Revisar km": la carga inicial de equipos dejó el km de entrada de esta cubierta para que Raúl lo confirme (se corrige con «Corregir esta cubierta»). */
function AvisoRevisarKm({ cubiertaId }: { cubiertaId?: number }) {
  const { cubiertas } = useCubiertas();
  const marca = cubiertaId == null ? null : (cubiertas.find((c) => c.id === cubiertaId)?.revisar_km ?? null);
  if (!marca) return null;
  return (
    <p data-revisar-km role="status" className="border-l-4 border-l-st-amberDot bg-st-amberBg px-3 py-2 text-sm text-st-amberTx">
      <b>Revisar km:</b> {marca.motivo}.{marca.km_sugerido != null ? ` El tacógrafo del tractor ese día marcaba ${marca.km_sugerido.toLocaleString("es-UY")}.` : ""} Corregilo con «Corregir esta cubierta».
    </p>
  );
}
