import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { mensajeDe } from "../../lib/api";
import { CorregirCantidad } from "./CorregirCantidad";
import { EditarNombreDeInsumo } from "./EditarNombreDeInsumo";
import { useFlota } from "./FlotaReal";
import { TambienSirvePara, otrosTiposPosibles, textoDeTiposExtra } from "./TambienSirvePara";
import { comparable } from "./patentes";
import { camionBuscado, loQueLleva, modeloCoincide, modelosVisibles, type AsignacionBuscable } from "./buscar-insumos";
import { usePuedeCargarTaller, usePuedeEditarPrecios, usePuedeVerPrecios } from "../../lib/auth";
import { fmtPrecioUsd, precioEscrito } from "@shared/taller/costo-por-km";
import { fmtDate } from "../../lib/format";
import { hoyEnUruguay } from "@shared/vencimientos";
import { MatriculasDelModelo, resumenDeMatriculas, usePatentesDelModelo } from "./MatriculasDelModelo";
import { crearInsumo, editarInsumo, moverStockDeInsumo, movimientosDelInsumo, useServices } from "./services-api";
import { fmtCantidad, nombreDeInsumo, tipoDeInsumo, tiposDeLaClase, tiposParaElegir, type ClaseDeInsumo, type Insumo } from "@shared/taller/insumos";

const MENSAJE_PRECIO = "El precio tiene que ser un número de dólares (por ejemplo 18,40).";

/**
 * El stock de aceites y líquidos o de filtros, de la base: cada tipo con sus modelos, lo que hay de cada uno (rojo si quedó en
 * negativo), y las compras y ajustes. Los usos los escribe cada service. Un modelo se puede dar de baja (no se elige más).
 */
export function StockConsumibles({ clase }: { clase: ClaseDeInsumo }) {
  const { insumos, listo } = useServices();
  const tipos = tiposDeLaClase(clase);
  const puede = usePuedeCargarTaller();
  const [agregando, setAgregando] = useState(false);
  const [recienCreado, setRecienCreado] = useState<Insumo | null>(null);
  const [params, setParams] = useSearchParams();
  const { flota } = useFlota();
  const { asignaciones } = useServices();
  const busqueda = params.get("q") ?? "";
  const camion = camionBuscado(busqueda, flota);
  const buscando = comparable(busqueda) !== "";
  const buscar = (texto: string) =>
    setParams(
      (antes) => {
        const sig = new URLSearchParams(antes);
        if (texto) sig.set("q", texto);
        else sig.delete("q");
        return sig;
      },
      { replace: true },
    );
  if (!listo) return <p className="text-sm text-ink/60">Cargando el stock…</p>;
  const sinCoincidencias = buscando && camion == null && !insumos.some((i) => i.clase === clase && modeloCoincide(i, busqueda));
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-prose text-sm text-ink/60">
          {clase === "filtro"
            ? "Cada modelo de filtro, agrupado por para qué es. Se le asigna a cada camión el que usa (en su ficha) y el service lo descuenta solo."
            : "Cada aceite tiene su tipo: el de motor, el de caja, el de diferencial y el líquido refrigerante. Se cargan en litros."}
        </p>
        {puede && (
          <button type="button" data-agregar-insumo onClick={() => setAgregando(true)} className="btn btn-navy min-h-[44px]">
            + Agregar {clase === "filtro" ? "un modelo de filtro" : "un aceite"}
          </button>
        )}
      </div>
      {agregando && (
        <FormularioDeInsumo
          clase={clase}
          onListo={(nuevo) => {
            setAgregando(false);
            setRecienCreado(nuevo ?? null);
          }}
        />
      )}
      {recienCreado && (
        <div className="panel">
          <p className="px-4 pt-3 text-sm text-ink/70">Listo, se agregó {nombreDeInsumo(recienCreado)}. Si ya sabés qué matrículas lo usan, elegilas ahora (se puede hacer después).</p>
          <MatriculasDelModelo insumo={recienCreado} onListo={() => setRecienCreado(null)} />
        </div>
      )}
      <label className="block max-w-sm">
        <span className="label">Buscar por código o por matrícula</span>
        <input
          type="search"
          data-buscador-de-insumos
          value={busqueda}
          onChange={(e) => buscar(e.target.value)}
          placeholder={clase === "filtro" ? "B9532, w 962, 4413, GTP 4413…" : "15W40, 4413, GTP 4413…"}
          className="input min-h-[44px] text-base"
          autoComplete="off"
        />
      </label>
      {camion && <LoQueLleva camion={camion} clase={clase} insumos={insumos} asignaciones={asignaciones} />}
      {sinCoincidencias && <p data-sin-coincidencias className="text-sm text-ink/60">No hay ningún {clase === "filtro" ? "filtro" : "aceite"} que coincida con «{busqueda.trim()}», ni una matrícula de la flota.</p>}
      {tipos.map((t) => {
        const lista = modelosVisibles(
          insumos.filter((i) => i.clase === clase && i.tipo === t.id),
          busqueda,
          camion != null,
        );
        // Los modelos de OTRO tipo que también sirven para éste (el W9023/1 de caja, en Diferencial): se ven acá con un enlace al original.
        const compartidos = modelosVisibles(
          insumos.filter((i) => i.clase === clase && i.tipo !== t.id && (i.tipos_extra ?? []).includes(t.id)),
          busqueda,
          camion != null,
        );
        // Buscando (un código o una matrícula) los grupos sin modelos no se ven: sólo estiran la pantalla.
        if (buscando && lista.length === 0 && compartidos.length === 0) return null;
        // El tipo viejo (un solo filtro de aire) sólo aparece mientras queden modelos sin clasificar.
        if (t.legado && insumos.every((i) => !(i.clase === clase && i.tipo === t.id))) return null;
        return (
          <section key={t.id} className="panel">
            <h3 className="border-b border-ink/10 px-4 py-2.5 font-cond text-lg">{t.tituloEnStock ?? t.nombre}</h3>
            {lista.length === 0 && compartidos.length === 0 ? (
              <p className="px-4 py-3 text-sm text-ink/50">Todavía no hay modelos cargados.</p>
            ) : (
              <ul className="divide-y divide-ink/10">
                {lista.map((i) => (
                  <FilaDeInsumo key={i.id} insumo={i} puede={puede} />
                ))}
                {compartidos.map((i) => (
                  <FilaCompartida key={`c${i.id}`} insumo={i} />
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** «Lo que lleva el GTP 4413»: los filtros o aceites asignados a ese camión, por tipo, con su existencia (sin precios). */
function LoQueLleva({ camion, clase, insumos, asignaciones }: { camion: { id?: number; patente: string }; clase: ClaseDeInsumo; insumos: Insumo[]; asignaciones: AsignacionBuscable[] }) {
  const lineas = camion.id == null ? [] : loQueLleva(camion.id, clase, insumos, asignaciones);
  const plural = clase === "filtro" ? "filtros" : "aceites";
  return (
    <section data-lo-que-lleva={camion.patente} className="panel border-2 border-navy/30">
      <h3 className="border-b border-ink/10 px-4 py-2.5 font-cond text-lg">Lo que lleva el {camion.patente}</h3>
      {lineas.length === 0 ? (
        <p className="px-4 py-3 text-sm text-ink/70">
          Este camión todavía no tiene {plural} asignados. Se asignan desde su ficha en Flota, o con el botón «Matrículas» de cada modelo de abajo.
        </p>
      ) : (
        <ul className="divide-y divide-ink/10">
          {lineas.map((l) => (
            <li key={l.tipo} data-linea-de-tipo={l.tipo} className="flex flex-wrap items-baseline justify-between gap-x-4 px-4 py-2.5">
              <div className="min-w-0">
                <div className="text-xs text-ink/60">{l.nombreDelTipo}</div>
                <div className="text-[15px] font-semibold text-ink">
                  {nombreDeInsumo(l.insumo)}
                  {!l.insumo.activo && <span className="ml-2 text-xs font-normal text-ink/50">(de baja)</span>}
                </div>
              </div>
              <div className="text-right">
                <div className={`font-cond text-xl font-semibold tabular-nums ${l.aviso === "negativo" ? "text-st-redTx" : ""}`}>{fmtCantidad(l.insumo.existencia, l.insumo.unidad)}</div>
                {l.aviso === "sin_stock" && <div data-aviso="sin_stock" className="text-xs font-semibold text-st-redTx">No hay en stock</div>}
                {l.aviso === "negativo" && <div data-aviso="negativo" className="text-xs font-semibold text-st-redTx">En negativo: se usó más de lo cargado</div>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function FormularioDeInsumo({ clase, onListo }: { clase: ClaseDeInsumo; onListo: (nuevo?: Insumo) => void }) {
  const tipos = tiposParaElegir(clase);
  const [tipo, setTipo] = useState(tipos[0]?.id ?? "");
  const [marca, setMarca] = useState("");
  const [modelo, setModelo] = useState("");
  const [precio, setPrecio] = useState("");
  const editaPrecios = usePuedeEditarPrecios();
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);
  async function guardar() {
    const p = editaPrecios ? precioEscrito(precio) : null;
    if (p === undefined) return setError(MENSAJE_PRECIO);
    setGuardando(true);
    setError("");
    try {
      const nuevo = await crearInsumo({ tipo, marca: marca.trim(), modelo: modelo.trim(), ...(p != null ? { precio_usd: p } : {}) });
      onListo(nuevo);
    } catch (e) {
      setError(mensajeDe(e, "No se pudo guardar."));
      setGuardando(false);
    }
  }
  return (
    <div className="panel grid gap-3 p-4 sm:grid-cols-3">
      <label className="block">
        <span className="label">Para qué es</span>
        <select className="input min-h-[44px]" value={tipo} onChange={(e) => setTipo(e.target.value)}>
          {tipos.map((t) => (
            <option key={t.id} value={t.id}>
              {t.nombre}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="label">Marca (opcional)</span>
        <input className="input min-h-[44px]" value={marca} onChange={(e) => setMarca(e.target.value)} />
      </label>
      <label className="block">
        <span className="label">Modelo</span>
        <input className="input min-h-[44px]" value={modelo} onChange={(e) => setModelo(e.target.value)} />
      </label>
      {editaPrecios && (
        <label className="block">
          <span className="label">Precio US$ {clase === "aceite" ? "por litro" : "por unidad"} (opcional)</span>
          <input data-precio-del-insumo-nuevo inputMode="decimal" className="input min-h-[44px] tabular-nums" value={precio} onChange={(e) => setPrecio(e.target.value.replace(/[^\d.,]/g, ""))} />
        </label>
      )}
      <div className="flex flex-wrap items-center gap-3 sm:col-span-3">
        <button type="button" data-guardar-insumo disabled={!modelo.trim() || guardando} onClick={() => void guardar()} className="btn btn-primary min-h-[44px]">
          Guardar
        </button>
        <button type="button" onClick={() => onListo()} className="btn btn-secondary min-h-[44px]">
          Cancelar
        </button>
        {error && <span role="alert" className="text-sm text-st-redTx">{error}</span>}
      </div>
    </div>
  );
}

type Accion = "compra" | "corregir" | "historial" | "matriculas" | "precio" | "nombre" | "tipos" | null;

const ROTULO_DE_ACCION: Record<"compra" | "corregir" | "historial", string> = { compra: "Compra", corregir: "Corregir cantidad", historial: "Historial" };

function FilaDeInsumo({ insumo, puede }: { insumo: Insumo; puede: boolean }) {
  const [accion, setAccion] = useState<Accion>(null);
  const negativo = insumo.existencia < 0;
  const patentes = usePatentesDelModelo(insumo.id);
  const veLosPrecios = usePuedeVerPrecios();
  const editaPrecios = usePuedeEditarPrecios();
  return (
    <li data-insumo={insumo.id} className={insumo.activo ? "" : "opacity-60"}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5">
        <div className="min-w-0">
          <div className="text-[15px] font-semibold text-ink">
            {nombreDeInsumo(insumo)}
            {!insumo.activo && <span className="ml-2 text-xs font-normal text-ink/50">(de baja)</span>}
          </div>
          <div data-existencia className={`font-cond text-xl font-semibold tabular-nums ${negativo ? "text-st-redTx" : ""}`}>
            {fmtCantidad(insumo.existencia, insumo.unidad)}
          </div>
          {textoDeTiposExtra(insumo) && (
            <div data-tipos-extra className="text-xs font-semibold text-navy">
              {textoDeTiposExtra(insumo)}
            </div>
          )}
          <div data-matriculas-que-lo-usan className="text-xs text-ink/60">
            {patentes.length === 0 ? "Ninguna matrícula lo usa todavía." : `Lo ${patentes.length === 1 ? "usa" : "usan"} ${patentes.length}: ${resumenDeMatriculas(patentes)}`}
          </div>
          {veLosPrecios && (
            <div data-precio-del-insumo={insumo.id} className="text-xs text-ink/70">
              {insumo.precio_usd == null ? (
                "Sin precio"
              ) : (
                <>
                  Último precio: <b className="font-cond text-sm tabular-nums">{fmtPrecioUsd(insumo.precio_usd)}</b> {insumo.unidad === "L" ? "por litro" : "por unidad"}
                </>
              )}
            </div>
          )}
          {negativo && <div className="text-xs text-st-redTx">En negativo: se usó más de lo cargado.{puede ? " Se corrige con una compra o con «Corregir cantidad»." : ""}</div>}
        </div>
        <div className="flex flex-wrap gap-2">
          {(puede ? (["compra", "corregir", "historial"] as const) : (["historial"] as const)).map((a) => (
            <button key={a} type="button" data-accion={a} onClick={() => setAccion(accion === a ? null : a)} className="btn btn-secondary min-h-[44px]">
              {ROTULO_DE_ACCION[a]}
            </button>
          ))}
          {editaPrecios && (
            <button type="button" data-accion="precio" onClick={() => setAccion(accion === "precio" ? null : "precio")} className="btn btn-secondary min-h-[44px]">
              Precio
            </button>
          )}
          {puede && insumo.activo && (
            <button type="button" data-accion="matriculas" onClick={() => setAccion(accion === "matriculas" ? null : "matriculas")} className="btn btn-secondary min-h-[44px]">
              Matrículas
            </button>
          )}
          {puede && otrosTiposPosibles(insumo).length > 0 && (
            <button type="button" data-accion="tipos" onClick={() => setAccion(accion === "tipos" ? null : "tipos")} className="btn btn-secondary min-h-[44px]">
              También sirve para…
            </button>
          )}
          {puede && (
            <button type="button" data-accion="nombre" onClick={() => setAccion(accion === "nombre" ? null : "nombre")} className="btn btn-secondary min-h-[44px]">
              Editar nombre
            </button>
          )}
          {puede && (
            <button type="button" onClick={() => void editarInsumo(insumo.id, { activo: !insumo.activo })} className="btn btn-secondary min-h-[44px]">
              {insumo.activo ? "Dar de baja" : "Reactivar"}
            </button>
          )}
        </div>
      </div>
      {accion === "compra" && <FormularioDeCompra insumo={insumo} onListo={() => setAccion(null)} />}
      {accion === "corregir" && <CorregirCantidad insumo={insumo} onListo={() => setAccion(null)} />}
      {accion === "nombre" && <EditarNombreDeInsumo insumo={insumo} onListo={() => setAccion(null)} />}
      {accion === "tipos" && <TambienSirvePara insumo={insumo} onListo={() => setAccion(null)} />}
      {accion === "precio" && <FormularioDePrecio insumo={insumo} onListo={() => setAccion(null)} />}
      {accion === "historial" && <Historial insumo={insumo} />}
      {accion === "matriculas" && <MatriculasDelModelo insumo={insumo} onListo={() => setAccion(null)} />}
    </li>
  );
}

/**
 * Un modelo que es de OTRO tipo y también sirve para éste (el W9023/1 de caja, visto en Diferencial). Es el MISMO insumo, con un solo
 * stock: acá se ve lo que hay y quién lo usa, y un botón lleva a la tarjeta original, donde están las acciones (así no hay dos
 * lugares para corregir la misma cantidad).
 */
function FilaCompartida({ insumo }: { insumo: Insumo }) {
  const patentes = usePatentesDelModelo(insumo.id);
  const principal = tipoDeInsumo(insumo.tipo)?.nombre ?? insumo.tipo;
  const irAlOriginal = () => {
    const el = document.querySelector(`[data-insumo="${insumo.id}"]`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  };
  return (
    <li data-insumo-compartido={insumo.id} className={`px-4 py-2.5 ${insumo.activo ? "" : "opacity-60"}`}>
      <div className="text-[15px] font-semibold text-ink">
        {nombreDeInsumo(insumo)}
        {!insumo.activo && <span className="ml-2 text-xs font-normal text-ink/50">(de baja)</span>}
      </div>
      <div className={`font-cond text-xl font-semibold tabular-nums ${insumo.existencia < 0 ? "text-st-redTx" : ""}`}>{fmtCantidad(insumo.existencia, insumo.unidad)}</div>
      <div data-es-el-mismo className="text-xs font-semibold text-navy">
        Es el mismo de {principal}: mismo stock
      </div>
      <div className="text-xs text-ink/60">{patentes.length === 0 ? "Ninguna matrícula lo usa todavía." : `Lo ${patentes.length === 1 ? "usa" : "usan"} ${patentes.length}: ${resumenDeMatriculas(patentes)}`}</div>
      <button type="button" data-ir-al-original onClick={irAlOriginal} className="btn btn-secondary mt-2 min-h-[44px]">
        Ver en {principal}
      </button>
    </li>
  );
}

function FormularioDeCompra({ insumo, onListo }: { insumo: Insumo; onListo: () => void }) {
  const [cantidad, setCantidad] = useState("");
  const [fecha, setFecha] = useState(hoyEnUruguay());
  const [obs, setObs] = useState("");
  const [precio, setPrecio] = useState("");
  const editaPrecios = usePuedeEditarPrecios();
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);
  async function guardar() {
    const p = editaPrecios ? precioEscrito(precio) : null;
    if (p === undefined) return setError(MENSAJE_PRECIO);
    setGuardando(true);
    setError("");
    try {
      await moverStockDeInsumo(insumo.id, { tipo: "compra", cantidad: Number(cantidad.replace(",", ".")), fecha, obs: obs.trim(), ...(p != null ? { precio_usd: p } : {}) });
      onListo();
    } catch (e) {
      setError(mensajeDe(e, "No se pudo guardar."));
      setGuardando(false);
    }
  }
  return (
    <div className="grid gap-3 border-t border-ink/10 bg-surface/40 px-4 py-3 sm:grid-cols-3">
      <label className="block">
        <span className="label">Cuántos {insumo.unidad === "L" ? "litros" : ""} se compraron</span>
        <input inputMode="decimal" className="input min-h-[44px] tabular-nums" value={cantidad} onChange={(e) => setCantidad(e.target.value.replace(/[^\d.,]/g, ""))} />
      </label>
      <label className="block">
        <span className="label">Fecha</span>
        <input type="date" className="input min-h-[44px]" value={fecha} onChange={(e) => setFecha(e.target.value)} />
      </label>
      <label className="block">
        <span className="label">Proveedor o nota (opcional)</span>
        <input className="input min-h-[44px]" value={obs} onChange={(e) => setObs(e.target.value)} />
      </label>
      {editaPrecios && (
        <label className="block">
          <span className="label">Precio US$ {insumo.unidad === "L" ? "por litro" : "por unidad"} (opcional)</span>
          <input data-precio-de-la-compra inputMode="decimal" className="input min-h-[44px] tabular-nums" value={precio} onChange={(e) => setPrecio(e.target.value.replace(/[^\d.,]/g, ""))} />
          <span className="mt-0.5 block text-xs text-ink/55">Si lo ponés, pasa a ser el último precio de este modelo.</span>
        </label>
      )}
      <div className="flex flex-wrap items-center gap-3 sm:col-span-3">
        <button type="button" data-guardar-movimiento disabled={!cantidad.trim() || guardando} onClick={() => void guardar()} className="btn btn-primary min-h-[44px]">
          Guardar compra
        </button>
        {error && <span role="alert" className="text-sm text-st-redTx">{error}</span>}
      </div>
    </div>
  );
}

/** Corregir el último precio de un modelo (por unidad o por litro). Vacío lo deja sin precio. No cambia el costo de los services ya cargados. */
function FormularioDePrecio({ insumo, onListo }: { insumo: Insumo; onListo: () => void }) {
  const [precio, setPrecio] = useState(insumo.precio_usd == null ? "" : String(insumo.precio_usd).replace(".", ","));
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);
  async function guardar() {
    const p = precioEscrito(precio);
    if (p === undefined) return setError(MENSAJE_PRECIO);
    setGuardando(true);
    setError("");
    try {
      await editarInsumo(insumo.id, { precio_usd: p });
      onListo();
    } catch (e) {
      setError(mensajeDe(e, "No se pudo guardar."));
      setGuardando(false);
    }
  }
  return (
    <div className="grid gap-3 border-t border-ink/10 bg-surface/40 px-4 py-3 sm:grid-cols-3">
      <label className="block">
        <span className="label">Último precio US$ {insumo.unidad === "L" ? "por litro" : "por unidad"}</span>
        <input data-precio-del-modelo inputMode="decimal" className="input min-h-[44px] tabular-nums" value={precio} onChange={(e) => setPrecio(e.target.value.replace(/[^\d.,]/g, ""))} />
        <span className="mt-0.5 block text-xs text-ink/55">Los services ya cargados conservan el precio que tenían. Vacío = sin precio.</span>
      </label>
      <div className="flex flex-wrap items-center gap-3 sm:col-span-3">
        <button type="button" data-guardar-precio disabled={guardando} onClick={() => void guardar()} className="btn btn-primary min-h-[44px]">
          Guardar precio
        </button>
        {error && <span role="alert" className="text-sm text-st-redTx">{error}</span>}
      </div>
    </div>
  );
}

function Historial({ insumo }: { insumo: Insumo }) {
  const veLosPrecios = usePuedeVerPrecios();
  const [movs, setMovs] = useState<Awaited<ReturnType<typeof movimientosDelInsumo>> | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let vigente = true;
    movimientosDelInsumo(insumo.id)
      .then((m) => vigente && setMovs(m))
      .catch((e) => vigente && setError(mensajeDe(e, "No se pudo cargar.")));
    return () => {
      vigente = false;
    };
  }, [insumo.id, insumo.existencia]);
  return (
    <div className="border-t border-ink/10 bg-surface/40 px-4 py-3 text-sm">
      {error && <span className="text-st-redTx">{error}</span>}
      {movs && movs.length === 0 && <span className="text-ink/60">Sin movimientos.</span>}
      {movs && (
        <ul className="space-y-0.5">
          {movs.map((m) => (
            <li key={m.id} className="tabular-nums">
              {fmtDate(m.fecha)} ·{" "}
              <b className={m.cantidad < 0 ? "text-st-redTx" : "text-st-greenTx"}>
                {m.cantidad > 0 ? "+" : ""}
                {fmtCantidad(m.cantidad, insumo.unidad)}
              </b>
              {m.obs ? ` · ${m.obs}` : ""}
              {m.service_id != null ? " · service" : ""}
              {veLosPrecios && m.precio_usd != null ? ` · ${fmtPrecioUsd(m.precio_usd)} ${insumo.unidad === "L" ? "por litro" : "por unidad"}` : ""}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
