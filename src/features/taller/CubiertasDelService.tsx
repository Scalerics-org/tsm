import { usePuedeEditarPrecios } from "../../lib/auth";
import { nombreYMedida } from "./datos-extra";
import { useState } from "react";
import { Corners } from "../../components/ui";
import { MODELOS } from "./base";
import { conLasCubiertasDeLaBase, precioDeReferencia, stockDePantalla, useCubiertas, useModelosActivos, vistoDe, type Visto } from "./cubiertas-api";
import { VistaSuperior } from "./VistaSuperior";
import { VariasALaVez } from "./VariasALaVez";
import { MOTIVOS_DE_BAJA, TEXTO_DE_BAJA, type MotivoDeBaja } from "@shared/taller/movimientos";
import { posiciones as posicionesDe } from "@shared/taller/disposicion";
import { conTodasRevisadas, posicionesDelanteras, type AccionDePosicion } from "@shared/taller/service-cubiertas";
import { cubiertasPorPosicion, type TipoService, type Vehiculo } from "@shared/taller/tipos";
import { flujoDeCubiertas } from "@shared/taller/tipos-de-service";

/** Lo que se marcó en el dibujo, por número de posición. Es lo mismo que se manda al servidor (una acción por posición). */
export type AccionesDeCubiertas = Record<number, AccionDePosicion>;

type Modo = "rotar" | "cambiar" | "agregar" | "baja" | null;
type Salida = "stock" | MotivoDeBaja;

const nombreDelModelo = (id: string | number) => MODELOS[String(id)]?.nombre ?? "modelo";

/** Lo que se le hizo a una posición, en una línea (para la lista de lo marcado y el resumen del paso Revisar). */
export function textoDeAccion(a: AccionDePosicion, codigoDe: (v: Visto | null | undefined) => string): string {
  const balanceo = a.balancear ? " · balanceada" : "";
  const sale = a.sale && typeof a.sale === "object" ? ` (la que estaba, de baja: ${TEXTO_DE_BAJA[a.sale.baja].toLowerCase()})` : a.actual ? " (la que estaba, a stock usada)" : "";
  switch (a.accion) {
    case "revisada":
      return `Revisada, sin cambios${balanceo}`;
    case "rotar":
      return `Rotada con la ${a.con}${balanceo}`;
    case "cambiar":
      return `Cambiada por ${codigoDe(a.cubierta)}${sale}${balanceo}`;
    case "agregar":
      return `Nueva${a.nueva?.codigo?.trim() ? ` ${a.nueva.codigo.trim()}` : ""} (${nombreDelModelo(a.nueva?.modelo_id ?? "")})${sale}${balanceo}`;
    case "sacar":
      return "Sacada a stock usada; la posición queda vacía";
    case "baja":
      return `Dada de baja (${a.motivo ? TEXTO_DE_BAJA[a.motivo].toLowerCase() : "sin motivo"}); la posición queda vacía`;
  }
}

/** Lo que cabe en la chapita de cada cubierta del dibujo. */
function chapita(a: AccionDePosicion | undefined): string | null {
  if (!a) return null;
  const base = { revisada: "✓", rotar: `⇄ ${a.con ?? ""}`, cambiar: "CAMB.", agregar: "NUEVA", sacar: "SACAR", baja: "BAJA" }[a.accion];
  return a.balancear ? `${base} +B` : base;
}

interface Props {
  vehiculo: Vehiculo;
  tipos: TipoService[];
  acciones: AccionesDeCubiertas;
  onCambio: (a: AccionesDeCubiertas) => void;
}

/**
 * Las cubiertas del service, desde el dibujo del camión: se toca una posición y se elige qué se hizo (revisada, rotar, cambiar por
 * una del stock, agregar una nueva, sacar, dar de baja o balancear). Lo marcado se guarda JUNTO con el service, en un solo paso.
 * Elegir R, N, RB o NB en el paso 1 sólo sugiere: lo que cuenta es lo que se marca acá.
 */
export function CubiertasDelService({ vehiculo, tipos, acciones, onCambio }: Props) {
  const e = useCubiertas();
  const v = conLasCubiertasDeLaBase(vehiculo, e);
  const disposicion = vehiculo.disposicion;
  const [elegida, setElegida] = useState<number | null>(null);
  const [variasAbierto, setVariasAbierto] = useState(false);
  if (!disposicion || vehiculo.id == null) return null;

  const delanteras = posicionesDelanteras(disposicion);
  const lista = cubiertasPorPosicion(v);
  const nombres = new Map(posicionesDe(disposicion).map((p) => [p.numero, p.nombre]));
  const ocupante = (n: number) => v.cubiertas.find((c) => c.numero === n);
  const vistoActual = (n: number): Visto | null => {
    const c = ocupante(n);
    return c ? vistoDe(c) : null;
  };
  const stock = stockDePantalla(e);
  const codigoDe = (x: Visto | null | undefined) => {
    const c = x ? stock.find((s) => s.id === x.id) : undefined;
    return c ? c.codigo || `sin código (${nombreDelModelo(c.modeloId)})` : "una del stock";
  };
  const flujo = flujoDeCubiertas(tipos);

  /** Lo que la persona vio en la posición se guarda la primera vez que la toca: si después cambia, el servidor lo avisa (409). */
  const vistoDe0 = (n: number): Visto | null => (acciones[n] ? acciones[n].actual : vistoActual(n));

  function poner(n: number, accion: Omit<AccionDePosicion, "posicion" | "actual">) {
    const siguiente: AccionesDeCubiertas = { ...acciones };
    // Si esta posición estaba rotada con otra, la otra deja de estarlo.
    const antes = siguiente[n];
    if (antes?.accion === "rotar" && antes.con != null && siguiente[antes.con]?.accion === "rotar" && siguiente[antes.con].con === n) delete siguiente[antes.con];
    siguiente[n] = { posicion: n, actual: vistoDe0(n), ...accion };
    if (accion.accion === "rotar" && accion.con != null) {
      const q = accion.con;
      const previa = siguiente[q];
      if (previa?.accion === "rotar" && previa.con != null && previa.con !== n) delete siguiente[previa.con];
      siguiente[q] = { posicion: q, actual: vistoDe0(q), accion: "rotar", con: n };
    }
    onCambio(siguiente);
  }
  function quitar(n: number) {
    const siguiente = { ...acciones };
    const a = siguiente[n];
    if (a?.accion === "rotar" && a.con != null && siguiente[a.con]?.con === n) delete siguiente[a.con];
    delete siguiente[n];
    onCambio(siguiente);
  }
  function balancear(n: number, on: boolean) {
    const actual = acciones[n];
    if (actual) onCambio({ ...acciones, [n]: { ...actual, balancear: on || undefined } });
    else if (on) onCambio({ ...acciones, [n]: { posicion: n, actual: vistoActual(n), accion: "revisada", balancear: true } });
  }
  function todasRevisadas() {
    const ocupadas = new Map(v.cubiertas.flatMap((c) => (vistoDe(c) ? [[c.numero, vistoDe(c) as Visto] as const] : [])));
    onCambio(Object.fromEntries(conTodasRevisadas(ocupadas, Object.values(acciones)).map((a) => [a.posicion, a])));
  }
  function balancearDelanteras() {
    const siguiente = { ...acciones };
    for (const n of delanteras) {
      if (!ocupante(n) || siguiente[n]?.accion === "sacar" || siguiente[n]?.accion === "baja") continue;
      siguiente[n] = siguiente[n] ? { ...siguiente[n], balancear: true } : { posicion: n, actual: vistoActual(n), accion: "revisada", balancear: true };
    }
    onCambio(siguiente);
  }

  const marcadas = Object.values(acciones).sort((a, b) => a.posicion - b.posicion);
  const sinMarcar = lista.filter((p) => p.cubierta && !acciones[p.posicion.numero]).length;

  return (
    <div data-cubiertas-del-service className="space-y-4 px-4 py-4">
      <p className="max-w-prose text-sm text-ink/70">
        Tocá una cubierta del dibujo y elegí qué se hizo. <b>Todo lo que marques se guarda junto con el service</b>: la rotación, el cambio, las nuevas y el balanceo quedan en
        el recorrido de cada cubierta.
      </p>

      {(flujo.rotacion || flujo.nueva || flujo.balanceo) && (
        <div data-sugerencias-cubiertas className="space-y-2 border border-ink/15 bg-surface/60 px-3 py-2 text-sm text-ink/75">
          <b className="block text-ink">Sugerido por el tipo de service</b>
          {flujo.rotacion && <p>Rotación: tocá una posición, elegí «Rotar con…» y la otra.</p>}
          {flujo.nueva && <p>Cubiertas nuevas: tocá la posición y elegí «Cambiar por una del stock» o «Agregar cubierta nueva».</p>}
          {flujo.balanceo && (
            <button type="button" data-balancear-delanteras onClick={balancearDelanteras} className="btn btn-secondary min-h-[44px]">
              Balancear las delanteras ({delanteras.join(" y ")})
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" data-todas-revisadas onClick={todasRevisadas} disabled={sinMarcar === 0} className="btn btn-secondary min-h-[48px]">
          Todas revisadas{sinMarcar > 0 ? ` (${sinMarcar})` : ""}
        </button>
        <button type="button" data-abrir-varias onClick={() => setVariasAbierto(true)} className="btn btn-secondary min-h-[48px]">
          Varias a la vez
        </button>
        <span className="text-sm text-ink/60">
          {marcadas.length === 0 ? "Todavía no marcaste ninguna." : `${marcadas.length} ${marcadas.length === 1 ? "posición marcada" : "posiciones marcadas"}.`}
        </span>
      </div>

      <VistaSuperior
        disposicion={disposicion}
        posiciones={lista}
        seleccionada={elegida}
        onSeleccionar={(n) => setElegida(elegida === n ? null : n)}
        modeloResaltado={null}
        marcaDe={(n) => chapita(acciones[n])}
      />

      {variasAbierto && <VariasALaVez vehiculo={vehiculo} modo={{ tipo: "service", acciones, onAplicar: onCambio }} onCerrar={() => setVariasAbierto(false)} />}

      {elegida != null && (
        <PanelDePosicion
          key={elegida}
          numero={elegida}
          nombre={nombres.get(elegida) ?? ""}
          cubierta={ocupante(elegida)}
          accion={acciones[elegida]}
          delanteras={delanteras}
          otras={lista.filter((p) => p.cubierta && p.posicion.numero !== elegida).map((p) => ({ numero: p.posicion.numero, nombre: p.posicion.nombre }))}
          stock={stock}
          onPoner={(a) => poner(elegida, a)}
          onQuitar={() => quitar(elegida)}
          onBalancear={(on) => balancear(elegida, on)}
          onCerrar={() => setElegida(null)}
        />
      )}

      {marcadas.length > 0 && (
        <ul data-lo-marcado className="panel divide-y divide-ink/10">
          {marcadas.map((a) => (
            <li key={a.posicion}>
              <button type="button" onClick={() => setElegida(a.posicion)} className="flex min-h-[48px] w-full items-center justify-between gap-3 px-4 py-2 text-left">
                <span className="text-[15px]">
                  <b>Posición {a.posicion}</b> <span className="text-ink/60">· {textoDeAccion(a, codigoDe)}</span>
                </span>
                <span aria-hidden className="font-cond text-lg text-ink/40">›</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PanelDePosicion({
  numero,
  nombre,
  cubierta,
  accion,
  delanteras,
  otras,
  stock,
  onPoner,
  onQuitar,
  onBalancear,
  onCerrar,
}: {
  numero: number;
  nombre: string;
  cubierta: Vehiculo["cubiertas"][number] | undefined;
  accion: AccionDePosicion | undefined;
  delanteras: number[];
  otras: { numero: number; nombre: string }[];
  stock: ReturnType<typeof stockDePantalla>;
  onPoner: (a: Omit<AccionDePosicion, "posicion" | "actual">) => void;
  onQuitar: () => void;
  onBalancear: (on: boolean) => void;
  onCerrar: () => void;
}) {
  const modelos = useModelosActivos();
  const [modo, setModo] = useState<Modo>(null);
  const [cualDelStock, setCualDelStock] = useState("");
  const [modelo, setModelo] = useState(String(modelos[0]?.id ?? ""));
  const [codigo, setCodigo] = useState("");
  const conPrecio = usePuedeEditarPrecios();
  const [precio, setPrecio] = useState(precioDeReferencia(modelos[0]?.id ?? ""));
  const [sale, setSale] = useState<Salida>("stock");
  const [motivo, setMotivo] = useState<MotivoDeBaja>("fin_de_vida");
  const ocupada = !!cubierta;
  const puedeBalancear = delanteras.includes(numero) && ocupada && accion?.accion !== "sacar" && accion?.accion !== "baja";
  const salida = (): AccionDePosicion["sale"] => (sale === "stock" ? undefined : { baja: sale });

  const aplicar = (a: Omit<AccionDePosicion, "posicion" | "actual">) => {
    onPoner({ ...a, ...(accion?.balancear && a.accion !== "sacar" && a.accion !== "baja" && delanteras.includes(numero) ? { balancear: true } : {}) });
    setModo(null);
  };
  const stockElegido = stock.find((s) => String(s.id) === cualDelStock);

  const boton = (m: Exclude<Modo, null>, texto: string) => (
    <button
      type="button"
      data-modo={m}
      aria-pressed={modo === m}
      onClick={() => setModo(modo === m ? null : m)}
      className={`min-h-[52px] border px-3 py-2 text-left font-cond text-sm font-semibold uppercase tracking-[0.06em] ${modo === m ? "border-navy bg-navy text-bg" : "border-ink/25 bg-white text-ink hover:bg-ink/[.05]"}`}
    >
      {texto}
    </button>
  );
  const accionDirecta = (id: string, texto: string, a: Omit<AccionDePosicion, "posicion" | "actual">) => (
    <button
      type="button"
      data-accion-posicion={id}
      aria-pressed={accion?.accion === a.accion}
      onClick={() => aplicar(a)}
      className={`min-h-[52px] border px-3 py-2 text-left font-cond text-sm font-semibold uppercase tracking-[0.06em] ${accion?.accion === a.accion ? "border-navy bg-navy text-bg" : "border-ink/25 bg-white text-ink hover:bg-ink/[.05]"}`}
    >
      {texto}
    </button>
  );

  const selectorDeSalida = ocupada && (
    <fieldset className="space-y-2">
      <legend className="label">La que estaba, ¿adónde va?</legend>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" aria-pressed={sale === "stock"} onClick={() => setSale("stock")} className={`min-h-[48px] border px-2 text-sm font-semibold ${sale === "stock" ? "border-navy bg-navy text-bg" : "border-ink/25 bg-white"}`}>
          A stock usada
        </button>
        <button type="button" aria-pressed={sale !== "stock"} onClick={() => setSale(motivo)} className={`min-h-[48px] border px-2 text-sm font-semibold ${sale !== "stock" ? "border-navy bg-navy text-bg" : "border-ink/25 bg-white"}`}>
          De baja
        </button>
      </div>
      {sale !== "stock" && (
        <select
          aria-label="Motivo de la baja"
          className="input min-h-[48px]"
          value={sale}
          onChange={(ev) => {
            setMotivo(ev.target.value as MotivoDeBaja);
            setSale(ev.target.value as MotivoDeBaja);
          }}
        >
          {MOTIVOS_DE_BAJA.map((m) => (
            <option key={m} value={m}>
              {TEXTO_DE_BAJA[m]}
            </option>
          ))}
        </select>
      )}
    </fieldset>
  );

  return (
    <section data-panel-posicion={numero} className="panel space-y-3 p-4">
      <Corners />
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="font-cond text-xl font-semibold">
            Posición {numero} <span className="text-base font-normal text-ink/55">· {nombre}</span>
          </div>
          <div className="text-sm text-ink/70">
            {cubierta ? `${cubierta.codigo ? cubierta.codigo : "Sin código"} · ${nombreDelModelo(cubierta.modeloId)}` : "Vacía: no hay cubierta puesta."}
          </div>
        </div>
        <button type="button" onClick={onCerrar} className="btn btn-secondary min-h-[44px]">
          Cerrar
        </button>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        {ocupada && accionDirecta("revisada", "Revisada (sin cambios)", { accion: "revisada" })}
        {ocupada && boton("rotar", "Rotar con otra posición…")}
        {boton("cambiar", ocupada ? "Cambiar por una del stock…" : "Poner una del stock…")}
        {boton("agregar", "Agregar cubierta nueva…")}
        {ocupada && accionDirecta("sacar", "Sacar a stock (queda vacía)", { accion: "sacar" })}
        {ocupada && boton("baja", "Dar de baja (queda vacía)…")}
      </div>

      {modo === "rotar" && (
        <div data-modo-rotar className="space-y-2">
          <div className="label">¿Con cuál?</div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {otras.map((o) => (
              <button
                key={o.numero}
                type="button"
                data-rotar-con={o.numero}
                onClick={() => aplicar({ accion: "rotar", con: o.numero })}
                className="min-h-[52px] border border-ink/25 bg-white px-2 text-left text-sm font-semibold hover:bg-ink/[.05]"
              >
                {o.numero} <span className="font-normal text-ink/60">· {o.nombre}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {modo === "cambiar" && (
        <div data-modo-cambiar className="space-y-3">
          <label className="block">
            <span className="label">Cubierta del stock</span>
            <select className="input min-h-[48px]" value={cualDelStock} onChange={(ev) => setCualDelStock(ev.target.value)}>
              <option value="">Elegí una…</option>
              {stock.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.codigo || "Sin código"} · {nombreDelModelo(s.modeloId)} · {s.estado}
                </option>
              ))}
            </select>
            {stock.length === 0 && <span className="mt-1 block text-xs text-st-redTx">No hay cubiertas en el stock. Se puede agregar una nueva.</span>}
          </label>
          {selectorDeSalida}
          <button
            type="button"
            data-confirmar-cambio
            disabled={!stockElegido}
            onClick={() => stockElegido?.id != null && aplicar({ accion: "cambiar", cubierta: { id: stockElegido.id, version: stockElegido.version ?? 1 }, sale: salida() })}
            className="btn btn-primary min-h-[48px]"
          >
            {ocupada ? "Cambiar por esta" : "Poner esta"}
          </button>
        </div>
      )}

      {modo === "agregar" && (
        <div data-modo-agregar className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block">
              <span className="label">Modelo</span>
              <select
                className="input min-h-[48px]"
                value={modelo}
                onChange={(ev) => {
                  setModelo(ev.target.value);
                  setPrecio(precioDeReferencia(ev.target.value));
                }}
              >
                {modelos.map((m) => (
                  <option key={m.id} value={m.id}>
                    {nombreYMedida(m.nombre, m.medida)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="label">Código (opcional)</span>
              <input className="input min-h-[48px]" value={codigo} onChange={(ev) => setCodigo(ev.target.value)} />
            </label>
            {conPrecio && (
              <label className="block">
                <span className="label">Precio US$ (opcional)</span>
                <input inputMode="decimal" className="input min-h-[48px] tabular-nums" value={precio} onChange={(ev) => setPrecio(ev.target.value.replace(/[^\d.,]/g, ""))} />
              </label>
            )}
          </div>
          {selectorDeSalida}
          <button
            type="button"
            data-confirmar-nueva
            disabled={!modelo}
            onClick={() =>
              aplicar({
                accion: "agregar",
                nueva: { modelo_id: Number(modelo), codigo: codigo.trim() || null, precio_usd: precio.trim() ? Number(precio.replace(",", ".")) : null },
                sale: salida(),
              })
            }
            className="btn btn-primary min-h-[48px]"
          >
            Agregar y poner acá
          </button>
        </div>
      )}

      {modo === "baja" && (
        <div data-modo-baja className="space-y-3">
          <label className="block">
            <span className="label">Motivo de la baja</span>
            <select className="input min-h-[48px]" value={motivo} onChange={(ev) => setMotivo(ev.target.value as MotivoDeBaja)}>
              {MOTIVOS_DE_BAJA.map((m) => (
                <option key={m} value={m}>
                  {TEXTO_DE_BAJA[m]}
                </option>
              ))}
            </select>
          </label>
          <button type="button" data-confirmar-baja onClick={() => aplicar({ accion: "baja", motivo })} className="btn btn-primary min-h-[48px]">
            Dar de baja
          </button>
        </div>
      )}

      {puedeBalancear && (
        <label className="flex min-h-[48px] items-center gap-3 border border-ink/20 bg-white px-3">
          <input type="checkbox" data-balancear className="h-5 w-5" checked={!!accion?.balancear} onChange={(ev) => onBalancear(ev.target.checked)} />
          <span className="text-sm">Balanceada (sólo las del eje delantero)</span>
        </label>
      )}

      {accion && (
        <button type="button" data-quitar-marca onClick={onQuitar} className="btn btn-secondary min-h-[44px]">
          Quitar lo marcado en esta posición
        </button>
      )}
    </section>
  );
}
