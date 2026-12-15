import { usePuedeEditarPrecios } from "../../lib/auth";
import { nombreYMedida } from "./datos-extra";
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { comparable } from "./patentes";
import { fmtDate } from "../../lib/format";
import { MODELOS } from "./base";
import { enLaDireccion } from "./datos";
import { precioEscrito } from "@shared/taller/costo-por-km";
import { hoyEnUruguay } from "@shared/vencimientos";
import { useFlota } from "./FlotaReal";
import { Dialogo } from "./Dialogo";
import { TEXTO_DE_BAJA, type MotivoDeBaja } from "@shared/taller/movimientos";
import { useFlotaConLoCargado } from "./servicio";
import { mensajeDe } from "../../lib/api";
import { moverCubierta, ponerCubierta, precioDeReferencia, primerModeloActivo, useModelosActivos, useStock, vistoDe, type DestinoDelMovimiento, type Reemplazo } from "./cubiertas-api";
import { VistaSuperior } from "./VistaSuperior";
import { cubiertasPorPosicion, fmtKm, type PosicionConCubierta, type Vehiculo } from "@shared/taller/tipos";
import { posiciones } from "@shared/taller/disposicion";
import type { CubiertaEnStock } from "@shared/taller/tipos";
import { SinTractor, useKmDeCarga } from "./EquipoDelVehiculo";

/** Todo lo de "Sacar o mover esta cubierta": una sola pantalla que va mostrando lo que falta decidir. */

/** Qué pasa con la cubierta. "otro_vehiculo" no es "otro": ése es un motivo de baja. */
type Op = MotivoDeBaja | "stock" | "mismo" | "otro_vehiculo";

const OPCIONES: { op: Op; titulo: string; detalle: string }[] = [
  { op: "fin_de_vida", titulo: "Fin de la vida útil", detalle: "Se da de baja: sale de servicio." },
  { op: "mala_maniobra", titulo: "Se rompió por mala maniobra", detalle: "Se da de baja con ese motivo." },
  { op: "objeto", titulo: "Se rompió por agarrar un objeto", detalle: "Se da de baja con ese motivo." },
  { op: "otro", titulo: "Otro motivo", detalle: "Se da de baja: escribí el motivo en las observaciones." },
  { op: "stock", titulo: "Cambio para guardarla en el stock de usadas", detalle: "Sale del vehículo y queda en el stock." },
  { op: "mismo", titulo: "Cambio para colocarla en otra posición de este mismo vehículo", detalle: "Por ejemplo, en lugar de la 10." },
  { op: "otro_vehiculo", titulo: "Cambio para colocarla en otro vehículo", detalle: "Se elige la matrícula y la posición de la rueda." },
];

const MOTIVOS: MotivoDeBaja[] = ["fin_de_vida", "mala_maniobra", "objeto", "otro"];

function Opcion({
  activa,
  onClick,
  titulo,
  detalle,
  ...datos
}: {
  activa: boolean;
  onClick: () => void;
  titulo: string;
  detalle?: string;
  [dato: `data-${string}`]: string | undefined;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={activa}
      onClick={onClick}
      {...datos}
      className={`flex min-h-[48px] w-full items-start gap-3 border px-3 py-2.5 text-left ${
        activa ? "border-navy bg-brand-100" : "border-ink/[.2] bg-white hover:bg-ink/[.04]"
      }`}
    >
      <span className={`mt-1 grid h-4 w-4 flex-none place-items-center rounded-full border-2 ${activa ? "border-navy" : "border-ink/40"}`}>
        {activa && <span className="h-2 w-2 rounded-full bg-navy" />}
      </span>
      <span className="min-w-0">
        <span className="block text-[15px] font-semibold text-ink">{titulo}</span>
        {detalle && <span className="block text-xs text-ink/55">{detalle}</span>}
      </span>
    </button>
  );
}

function Paso({ n, titulo, children }: { n: number; titulo: string; children: ReactNode }) {
  return (
    <section className="space-y-2 border-t border-ink/10 pt-4 first:border-t-0 first:pt-0">
      <h3 className="flex items-center gap-2 font-cond text-lg">
        <span className="grid h-6 w-6 place-items-center bg-navy text-sm text-bg">{n}</span>
        {titulo}
      </h3>
      {children}
    </section>
  );
}

/** La lista de cubiertas del stock entre las que elegir (nuevas primero), y la carga a mano. */
function ElegirReemplazo({
  stock,
  rem,
  setRem,
  remUid,
  setRemUid,
  modelo,
  setModelo,
  codigo,
  setCodigo,
  conVacia,
}: {
  stock: CubiertaEnStock[];
  rem: "vacia" | "stock" | "manual";
  setRem: (r: "vacia" | "stock" | "manual") => void;
  remUid: string | null;
  setRemUid: (u: string | null) => void;
  modelo: string;
  setModelo: (m: string) => void;
  codigo: string;
  setCodigo: (c: string) => void;
  conVacia: boolean;
}) {
  const modelosActivos = useModelosActivos();
  const ordenadas = [...stock].sort((a, b) => (a.estado === b.estado ? 0 : a.estado === "nueva" ? -1 : 1));
  return (
    <div role="radiogroup" className="space-y-2">
      {conVacia && (
        <Opcion data-reemplazo="vacia" activa={rem === "vacia"} onClick={() => setRem("vacia")} titulo="Dejar la posición vacía" detalle="Queda gris, con guiones, en el dibujo. Después se le puede poner una." />
      )}
      <Opcion data-reemplazo="stock" activa={rem === "stock"} onClick={() => setRem("stock")} titulo="Una del stock (nuevas o usadas)" />
      {rem === "stock" && (
        <ul className="max-h-56 space-y-1 overflow-y-auto border border-ink/10 bg-white p-1">
          {ordenadas.length === 0 && <li className="px-2 py-2 text-sm text-ink/55">No hay cubiertas en el stock.</li>}
          {ordenadas.map((s) => {
            const uid = s.uid ?? s.codigo;
            return (
              <li key={uid}>
                <button
                  type="button"
                  data-reemplazo-uid={uid}
                  onClick={() => setRemUid(uid)}
                  aria-pressed={remUid === uid}
                  className={`flex min-h-[44px] w-full items-center justify-between gap-3 px-2 py-1.5 text-left ${remUid === uid ? "bg-brand-100" : "hover:bg-ink/[.04]"}`}
                >
                  <span className="text-sm">
                    <b className="font-cond text-base">{s.codigo || "Sin código"}</b> · {MODELOS[s.modeloId]?.nombre}
                  </span>
                  <span className={`border px-1.5 py-0.5 font-cond text-[11px] font-semibold uppercase tracking-[0.1em] ${s.estado === "nueva" ? "border-st-greenBd bg-st-greenBg text-st-greenTx" : "border-ink/25 text-ink/65"}`}>
                    {s.estado === "nueva" ? "Nueva" : "Usada"}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <Opcion data-reemplazo="manual" activa={rem === "manual"} onClick={() => setRem("manual")} titulo="Una cargada a mano" detalle="Modelo y código (el código es opcional)." />
      {rem === "manual" && (
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="block">
            <span className="label">Modelo</span>
            <select className="input min-h-[44px]" value={modelo} onChange={(e) => setModelo(e.target.value)}>
              {modelosActivos.map((m) => (
                <option key={m.id} value={String(m.id)}>
                  {nombreYMedida(m.nombre, m.medida)}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label">Código (opcional)</span>
            <input className="input min-h-[44px]" value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="Se puede dejar vacío" />
          </label>
        </div>
      )}
    </div>
  );
}

/** Lo que se pone en el lugar libre, como lo entiende el servidor. `null`: lo que eligió no se puede mandar (falta la versión). */
function aReemplazo(rem: "vacia" | "stock" | "manual", uid: string | null, stock: CubiertaEnStock[], modelo: string, codigo: string): Reemplazo | null {
  if (rem === "stock") {
    const visto = vistoDe(stock.find((s) => (s.uid ?? s.codigo) === uid) ?? {});
    return visto ? { tipo: "stock", cubierta: visto } : null;
  }
  if (rem === "manual") return { tipo: "manual", modelo_id: Number(modelo), codigo: codigo.trim() || undefined };
  return { tipo: "vacia" };
}
const reemplazoValido = (rem: "vacia" | "stock" | "manual", uid: string | null) => rem !== "stock" || uid != null;

// ───────────────────────────────────────────────────────────────────────────────────────────────

export function MoverCubierta({ vehiculo, item: itemActual, onCerrar }: { vehiculo: Vehiculo; item: PosicionConCubierta; onCerrar: () => void }) {
  const kmDeCarga = useKmDeCarga(vehiculo);
  // La cubierta como estaba al abrir: después de confirmar la posición puede cambiar, y el aviso tiene que seguir hablando de ésta.
  const [item] = useState(itemActual);
  const flota = useFlotaConLoCargado(useFlota().flota);
  const stock = useStock();
  const cubierta = item.cubierta;
  const numero = item.posicion.numero;

  const [op, setOp] = useState<Op | null>(null);
  const [fecha, setFecha] = useState(hoyEnUruguay());
  const [km, setKm] = useState(String(kmDeCarga.sugerido));
  const [obs, setObs] = useState("");
  const [busca, setBusca] = useState("");
  const [destPat, setDestPat] = useState<string | null>(null);
  const [destPos, setDestPos] = useState<number | null>(null);
  const [ocupada, setOcupada] = useState<"intercambio" | "stock" | "baja">("intercambio");
  const [ocupadaMotivo, setOcupadaMotivo] = useState<MotivoDeBaja>("fin_de_vida");
  const [rem, setRem] = useState<"vacia" | "stock" | "manual">("vacia");
  const [remUid, setRemUid] = useState<string | null>(null);
  const [modelo, setModelo] = useState(cubierta?.modeloId ?? primerModeloActivo());
  const [codigo, setCodigo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");
  const [resultado, setResultado] = useState<{ texto: string; ver?: string; avisos: string[] } | null>(null);

  if (!cubierta) return null;
  const kmNumero = Number(km.replace(",", "."));
  const muevo = op === "mismo" || op === "otro_vehiculo";
  const patenteDestino = op === "mismo" ? vehiculo.patente : destPat;
  const vDest = patenteDestino ? flota.find((v) => v.patente === patenteDestino) : undefined;
  const nombreDePos = (v: Vehiculo, n: number) => (v.disposicion ? posiciones(v.disposicion).find((p) => p.numero === n)?.nombre : undefined) ?? `posición ${n}`;
  const quienEsta = vDest && destPos != null ? vDest.cubiertas.find((c) => c.numero === destPos) : undefined;
  const destinoValido = !muevo || (!!vDest && vDest.id != null && destPos != null && !(vDest.patente === vehiculo.patente && destPos === numero));
  const quedaLibre = !(muevo && quienEsta && ocupada === "intercambio");
  // "Otro motivo" sólo se explica con las observaciones: sin ellas la baja no dice nada.
  const motivoExplicado = op !== "otro" || obs.trim() !== "";
  const valido = op != null && kmNumero >= 0 && km.trim() !== "" && !!fecha && destinoValido && motivoExplicado && reemplazoValido(rem, remUid) && !enviando;

  const vehiculosParaElegir = flota.filter(
    (v) => v.disposicion && v.id != null && v.patente !== vehiculo.patente && (!busca.trim() || comparable(v.patente).includes(comparable(busca))),
  );

  async function confirmar() {
    if (!op || !valido || !cubierta) return;
    const visto = vistoDe(cubierta);
    if (!visto) return setError("Esta cubierta no está cargada en la base: recargá la pantalla.");
    const ocupante = quienEsta ? vistoDe(quienEsta) : null;
    if (quienEsta && !ocupante) return setError("No se pudo leer la cubierta que está en el destino: recargá la pantalla.");
    const destino: DestinoDelMovimiento =
      op === "stock"
        ? { tipo: "stock" }
        : muevo
          ? {
              tipo: "mover",
              truck_id: vDest?.id as number,
              posicion: destPos as number,
              ocupante,
              ocupada: quienEsta ? (ocupada === "baja" ? { baja: ocupadaMotivo } : ocupada) : undefined,
            }
          : { tipo: "baja", motivo: op as MotivoDeBaja };
    const reemplazo = quedaLibre ? aReemplazo(rem, remUid, stock, modelo, codigo) : null;
    if (quedaLibre && !reemplazo) return setError("La cubierta del stock que elegiste ya no se puede leer: recargá la pantalla.");
    setEnviando(true);
    setError("");
    try {
      const avisos = await moverCubierta({ cubierta: visto, fecha, km: kmNumero, obs, destino, reemplazo: reemplazo ?? undefined });
      const quien = cubierta?.codigo ? `La cubierta ${cubierta.codigo}` : "La cubierta (sin código)";
      const donde =
        op === "stock"
          ? "quedó en el stock de usadas"
          : muevo
            ? `pasó a la posición ${destPos} de ${patenteDestino}`
            : `se dio de baja: ${TEXTO_DE_BAJA[op as MotivoDeBaja].toLowerCase()}`;
      setResultado({
        texto: `${quien} ${donde}.${quienEsta ? " La que estaba ahí " + (ocupada === "intercambio" ? "pasó a su lugar." : ocupada === "stock" ? "quedó en el stock de usadas." : "se dio de baja.") : ""}`,
        ver: op === "otro_vehiculo" && patenteDestino ? patenteDestino : undefined,
        avisos,
      });
    } catch (e) {
      setError(mensajeDe(e, "No se pudo guardar. Probá de nuevo."));
    } finally {
      setEnviando(false);
    }
  }
  if (resultado) {
    return (
      <Dialogo titulo="Listo" onCerrar={onCerrar}>
        <p data-resultado className="border border-st-greenBd bg-st-greenBg px-4 py-3 text-[15px] text-st-greenTx">
          {resultado.texto}
        </p>
        {resultado.avisos.map((a) => (
          <p key={a} data-aviso className="mt-2 border border-st-amberBd bg-st-amberBg px-4 py-2 text-sm text-st-amberTx">
            {a}
          </p>
        ))}
        <p className="mt-3 text-sm text-ink/60">El recorrido de la cubierta se puede ver desde su ficha y desde Stock.</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <button type="button" onClick={onCerrar} className="btn btn-primary min-h-[44px]">
            Cerrar
          </button>
          {resultado.ver && (
            <Link to={`/panel/taller/${enLaDireccion(resultado.ver)}`} onClick={onCerrar} className="btn btn-secondary min-h-[44px]">
              Ver {resultado.ver}
            </Link>
          )}
        </div>
      </Dialogo>
    );
  }

  let paso = 1;
  return (
    <Dialogo titulo={`Sacar o mover la cubierta ${numero}`} onCerrar={onCerrar}>
      <div className="space-y-5">
        <p className="text-sm text-ink/60">
          {vehiculo.patente} · {item.posicion.nombre} · {cubierta.codigo ?? "sin código"} · {MODELOS[cubierta.modeloId]?.nombre} · {fmtKm(item.km)}
        </p>

        <Paso n={paso++} titulo="¿Qué pasa con esta cubierta?">
          <div role="radiogroup" className="space-y-2">
            {OPCIONES.map((o) => (
              <Opcion key={o.op} data-op={o.op} activa={op === o.op} onClick={() => setOp(o.op)} titulo={o.titulo} detalle={o.detalle} />
            ))}
          </div>
        </Paso>

        {op && (
          <Paso n={paso++} titulo="Cuándo y a cuántos km">
            <SinTractor vehiculo={vehiculo} />
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="label">Fecha</span>
                <input type="date" className="input min-h-[44px]" value={fecha} onChange={(e) => setFecha(e.target.value)} />
              </label>
              <label className="block">
                <span className="label">{kmDeCarga.titulo}</span>
                <input inputMode="decimal" className="input min-h-[44px] tabular-nums" value={km} onChange={(e) => setKm(e.target.value.replace(/[^\d.,]/g, ""))} />
                <span className="mt-1 block text-xs text-ink/55">
                  Poné el km real del trabajo; el sugerido es el último que tiene el sistema ({kmDeCarga.sugerido.toLocaleString("es-UY")}, lectura del {fmtDate(vehiculo.lectura)}). El tacógrafo puede estar corrido hasta 1.000 km.
                </span>
              </label>
              <label className="block sm:col-span-2">
                <span className="label">Observaciones</span>
                <input className="input min-h-[44px]" value={obs} onChange={(e) => setObs(e.target.value)} />
              </label>
            </div>
          </Paso>
        )}

        {op === "otro_vehiculo" && (
          <Paso n={paso++} titulo="¿A qué vehículo?">
            <input
              type="search"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar por matrícula: 4325, GTP 4325…"
              className="input min-h-[44px] text-base"
              autoComplete="off"
            />
            <ul className="grid max-h-56 gap-1 overflow-y-auto sm:grid-cols-2">
              {vehiculosParaElegir.map((v) => (
                <li key={v.patente}>
                  <button
                    type="button"
                    data-destino-vehiculo={v.patente}
                    onClick={() => {
                      setDestPat(v.patente);
                      setDestPos(null);
                    }}
                    aria-pressed={destPat === v.patente}
                    className={`flex min-h-[48px] w-full flex-col justify-center border px-3 py-1 text-left ${destPat === v.patente ? "border-navy bg-brand-100" : "border-ink/[.2] bg-white hover:bg-ink/[.04]"}`}
                  >
                    <span className="font-cond text-lg font-semibold leading-tight">{v.patente}</span>
                    <span className="text-xs text-ink/55">{v.disposicion?.nombre}</span>
                  </button>
                </li>
              ))}
              {vehiculosParaElegir.length === 0 && <li className="px-1 py-2 text-sm text-ink/60">Ninguna matrícula coincide.</li>}
            </ul>
          </Paso>
        )}

        {muevo && vDest?.disposicion && (
          <Paso n={paso++} titulo={`¿A qué posición${op === "otro_vehiculo" ? ` de ${vDest.patente}` : ""}?`}>
            <p className="text-sm text-ink/60">Tocá la rueda en el dibujo.</p>
            <div className="papel-de-plano panel -mx-4 border-x-0 px-0 py-3 sm:mx-0 sm:border-x">
              <VistaSuperior
                disposicion={vDest.disposicion}
                posiciones={cubiertasPorPosicion(vDest)}
                seleccionada={destPos}
                onSeleccionar={(n) => {
                  if (vDest.patente === vehiculo.patente && n === numero) return;
                  setDestPos(n);
                }}
                modeloResaltado={null}
              />
            </div>
            {destPos != null && (
              <p data-destino-elegido className="text-sm font-semibold text-ink">
                {vDest.patente} · posición {destPos} · {nombreDePos(vDest, destPos)}:{" "}
                {quienEsta ? <span className="text-st-amberTx">ocupada por {quienEsta.codigo ?? "una cubierta sin código"} ({MODELOS[quienEsta.modeloId]?.nombre})</span> : <span className="text-st-greenTx">libre</span>}
              </p>
            )}
          </Paso>
        )}

        {muevo && quienEsta && (
          <Paso n={paso++} titulo="Ya hay una cubierta ahí: ¿qué pasa con ella?">
            <div role="radiogroup" className="space-y-2">
              <Opcion
                data-ocupada="intercambio"
                activa={ocupada === "intercambio"}
                onClick={() => setOcupada("intercambio")}
                titulo={`Intercambio: pasa a la posición ${numero} de ${vehiculo.patente}`}
                detalle="Las dos cubiertas cambian de lugar."
              />
              <Opcion data-ocupada="stock" activa={ocupada === "stock"} onClick={() => setOcupada("stock")} titulo="Va al stock de usadas" />
              <Opcion data-ocupada="baja" activa={ocupada === "baja"} onClick={() => setOcupada("baja")} titulo="Se da de baja, con un motivo" />
              {ocupada === "baja" && (
                <div role="radiogroup" className="flex flex-wrap gap-2 pl-7">
                  {MOTIVOS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      role="radio"
                      aria-checked={ocupadaMotivo === m}
                      onClick={() => setOcupadaMotivo(m)}
                      className={`min-h-[44px] border px-3 text-sm font-semibold ${ocupadaMotivo === m ? "border-navy bg-navy text-bg" : "border-ink/[.25] bg-white text-ink/75"}`}
                    >
                      {TEXTO_DE_BAJA[m]}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </Paso>
        )}

        {op && quedaLibre && (
          <Paso n={paso++} titulo={`¿Qué cubierta ponés en el lugar de la ${numero}?`}>
            <ElegirReemplazo stock={stock} rem={rem} setRem={setRem} remUid={remUid} setRemUid={setRemUid} modelo={modelo} setModelo={setModelo} codigo={codigo} setCodigo={setCodigo} conVacia />
          </Paso>
        )}

        <div className="flex flex-wrap items-center gap-3 border-t border-ink/10 pt-4">
          <button type="button" data-confirmar-movimiento onClick={() => void confirmar()} disabled={!valido} className="btn btn-primary min-h-[44px]">
            {enviando ? "Guardando…" : "Confirmar"}
          </button>
          <button type="button" onClick={onCerrar} className="btn btn-secondary min-h-[44px]">
            Cancelar
          </button>
          {!valido && op && !enviando && (
            <span className="text-sm text-ink/55">
              {muevo && destPos == null ? "Falta elegir la posición." : !motivoExplicado ? "Contá el motivo en las observaciones." : "Falta completar los datos."}
            </span>
          )}
        </div>
        {error && (
          <p role="alert" data-error className="border-l-4 border-l-st-redDot bg-st-redBg px-3 py-2 text-sm text-st-redTx">
            {error}
          </p>
        )}
      </div>
    </Dialogo>
  );
}

/**
 * Poner una cubierta en una posición que quedó vacía: una del stock, o una que no está cargada (la CARGA INICIAL de lo que el
 * camión ya tiene puesto: con o sin código, el modelo, la fecha y los km aproximados de cuando se la colocó).
 */
export function PonerCubierta({ vehiculo, numero, nombre, onCerrar }: { vehiculo: Vehiculo; numero: number; nombre: string; onCerrar: () => void }) {
  const kmDeCarga = useKmDeCarga(vehiculo);
  const stock = useStock();
  const [fecha, setFecha] = useState(hoyEnUruguay());
  const [km, setKm] = useState(String(kmDeCarga.sugerido));
  // Con el stock vacío (la carga inicial) se arranca por la que se carga a mano.
  const [rem, setRem] = useState<"vacia" | "stock" | "manual">(stock.length > 0 ? "stock" : "manual");
  const [remUid, setRemUid] = useState<string | null>(null);
  const [modelo, setModelo] = useState(primerModeloActivo());
  const [codigo, setCodigo] = useState("");
  const [obs, setObs] = useState("");
  const [kmPrevios, setKmPrevios] = useState("");
  const conPrecio = usePuedeEditarPrecios();
  const [precio, setPrecio] = useState(() => precioDeReferencia(primerModeloActivo()));
  // Precarga el último precio del modelo elegido (se puede cambiar).
  useEffect(() => setPrecio(precioDeReferencia(modelo)), [modelo]);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");
  const kmNumero = Number(km.replace(",", "."));
  const valido = km.trim() !== "" && kmNumero >= 0 && !!fecha && rem !== "vacia" && reemplazoValido(rem, remUid) && !enviando;

  async function poner() {
    if (vehiculo.id == null) return setError("Este vehículo no está en la base.");
    const precioUsd = precioEscrito(precio);
    if (rem === "manual" && precioUsd === undefined) return setError("El precio tiene que ser un monto en dólares (por ejemplo 300 o 300,50).");
    if (rem === "manual" && kmPrevios !== "" && !/^\d+$/.test(kmPrevios.trim())) return setError("Los km que ya traía tienen que ser un número entero, cero o más.");
    const que = aReemplazo(rem, remUid, stock, modelo, codigo);
    if (!que || que.tipo === "vacia") return setError("Elegí qué cubierta se pone.");
    setEnviando(true);
    setError("");
    try {
      await ponerCubierta({
        truck_id: vehiculo.id,
        posicion: numero,
        fecha,
        km: kmNumero,
        ...(que.tipo === "stock" ? { cubierta: que.cubierta } : { nueva: { modelo_id: que.modelo_id, codigo: que.codigo, obs: obs.trim() || undefined, precio_usd: precioUsd ?? null, km_previos: Number(kmPrevios || 0) } }),
      });
      onCerrar();
    } catch (e) {
      setError(mensajeDe(e, "No se pudo guardar. Probá de nuevo."));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Dialogo titulo={`Poner una cubierta en la ${numero}`} onCerrar={onCerrar}>
      <div className="space-y-5">
        <p className="text-sm text-ink/60">
          {vehiculo.patente} · {nombre}
        </p>
        <SinTractor vehiculo={vehiculo} />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="label">{rem === "manual" ? "Fecha en que se la colocó" : "Fecha"}</span>
            <input type="date" className="input min-h-[44px]" value={fecha} onChange={(e) => setFecha(e.target.value)} />
          </label>
          <label className="block">
            <span className="label">{rem === "manual" ? `${kmDeCarga.titulo} cuando se la colocó` : kmDeCarga.titulo}</span>
            <input inputMode="decimal" className="input min-h-[44px] tabular-nums" value={km} onChange={(e) => setKm(e.target.value.replace(/[^\d.,]/g, ""))} />
            {rem === "manual" && (
              <span className="mt-1 block text-xs text-ink/55">
                Si ya estaba puesta, poné la fecha y los km aproximados de cuando se la colocó: de ahí salen los km que lleva. Tacógrafo de hoy:{" "}
                {kmDeCarga.sugerido.toLocaleString("es-UY")}.
              </span>
            )}
          </label>
        </div>
        <ElegirReemplazo stock={stock} rem={rem} setRem={setRem} remUid={remUid} setRemUid={setRemUid} modelo={modelo} setModelo={setModelo} codigo={codigo} setCodigo={setCodigo} conVacia={false} />
        {rem === "manual" && (
          <div className="grid gap-3 sm:grid-cols-2">
            {conPrecio && (
              <label className="block">
                <span className="label">Precio de compra (US$, opcional)</span>
                <input inputMode="decimal" className="input min-h-[44px] tabular-nums" value={precio} onChange={(e) => setPrecio(e.target.value.replace(/[^\d.,]/g, ""))} placeholder="300" />
              </label>
            )}
            <label className="block">
              <span className="label">Km que ya traía (opcional)</span>
              <input inputMode="numeric" data-km-previos className="input min-h-[44px] tabular-nums" value={kmPrevios} onChange={(e) => setKmPrevios(e.target.value.replace(/[^\d]/g, ""))} placeholder="0" />
              <span className="mt-1 block text-xs text-ink/55">Si es usada y ya había rodado antes de entrar al sistema.</span>
            </label>
            <label className="block">
              <span className="label">Observaciones (opcional)</span>
              <input className="input min-h-[44px]" value={obs} onChange={(e) => setObs(e.target.value)} />
            </label>
          </div>
        )}
        {error && (
          <p role="alert" data-error className="border-l-4 border-l-st-redDot bg-st-redBg px-3 py-2 text-sm text-st-redTx">
            {error}
          </p>
        )}
        <div className="flex gap-3 border-t border-ink/10 pt-4">
          <button type="button" data-confirmar-poner disabled={!valido} onClick={() => void poner()} className="btn btn-primary min-h-[44px]">
            {enviando ? "Guardando…" : "Poner la cubierta"}
          </button>
          <button type="button" onClick={onCerrar} className="btn btn-secondary min-h-[44px]">
            Cancelar
          </button>
        </div>
      </div>
    </Dialogo>
  );
}