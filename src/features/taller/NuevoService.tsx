import { createContext, useContext, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Corners } from "../../components/ui";
import { fmtDate } from "../../lib/format";
import { enLaDireccion } from "./datos";
import { hoyEnUruguay } from "@shared/vencimientos";
import { useFlota } from "./FlotaReal";
import { posiciones } from "@shared/taller/disposicion";
import { TIPOS_DEL_EJEMPLO, marcasDeEjemplo } from "./servicio";
import { crearMecanico, crearServiceEnLaBase, insumoDeLaPieza, useServices } from "./services-api";
import { ApiError, mensajeDe } from "../../lib/api";
import { CubiertasDelService, textoDeAccion, type AccionesDeCubiertas } from "./CubiertasDelService";
import { recargarCubiertas, stockDePantalla, instantaneaDeCubiertas } from "./cubiertas-api";
import { claveDeItem, itemsDeMarcas, marcaNueva, marcadosEn, marcaDeCubierta, marcasSegunTipos, seccionesDeService, type ItemCatalogo, type Marcas, type SeccionDeService } from "@shared/taller/servicio";
import { Accion, TEXTO_ACCION } from "./TabHistorial";
import { CodigoPill } from "./TabServices";
import { DescuentoDeInsumo } from "./DescuentoDeInsumo";
import { numeroDeCantidad } from "@shared/taller/stock-consumibles";
import { fmtCantidad, nombreDeInsumo } from "@shared/taller/insumos";
import { esControl, type AccionHecha, type TipoService, type Vehiculo } from "@shared/taller/tipos";
import { TODO_EL_COMPONENTE } from "@shared/taller/componentes";
import { nombresDeMecanicos } from "@shared/taller/services-db";
import { CODIGO_DE_CONTROL } from "@shared/taller/tipos";
import { EXPLICACION_OTRO, NOMBRE_OTRO, SECCION, contenidoDeTipo, itemsDeLosTipos, descripcionDeTipo, flujoDeCubiertas, tiposDisponibles } from "@shared/taller/tipos-de-service";

const ACCIONES: AccionHecha[] = ["reparado", "nuevo", "revisado"];

/** Lo que el ítem de una cubierta necesita saber: qué posiciones tiene el vehículo. */
interface ContextoDeCubiertas {
  posiciones: { numero: number; nombre: string }[];
}
const CtxCubiertas = createContext<ContextoDeCubiertas>({ posiciones: [] });

interface Datos {
  fecha: string;
  km: string;
  /** Lo que se está escribiendo en el campo del mecánico (todavía no agregado a la lista). */
  mecanico: string;
  /** Los mecánicos que hicieron el trabajo, en orden: de la lista o escritos a mano. */
  mecanicos: string[];
  /** Observación del service; en un control es la constancia que se ve en el historial (opcional). */
  obs: string;
  chofer: string;
  /** Es el último service que el camión tenía antes del sistema: se guarda con su fecha y km viejos y no descuenta stock. */
  cargaInicial: boolean;
}

const esDeInsumo = (seccion: string) => seccion === SECCION.filtros || seccion === SECCION.liquidos;
const mismoNombre = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * "Nuevo service": Raúl marca lo que hizo, recorriendo las secciones, y en cada ítem carga lo que corresponde.
 * Al guardar, el service tiene SÓLO lo marcado. Son tres pasos: los datos, lo que se hizo y revisar.
 * En la maqueta no se guarda en ninguna base: el service queda mientras la página está abierta.
 */
export function NuevoService({ vehiculo }: { vehiculo: Vehiculo }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const paso = Math.min(3, Math.max(1, Number(params.get("paso")) || 1));
  const irA = (p: number) => {
    const sig = new URLSearchParams(params);
    sig.set("paso", String(p));
    setParams(sig, { replace: true });
    window.scrollTo({ top: 0 });
  };

  // Un vehículo de la base con ruedas elige las cubiertas desde el dibujo; el resto (la maqueta) sigue con la lista de ítems.
  const usaDibujo = vehiculo.id != null && !!vehiculo.disposicion;
  const secciones = useMemo(() => seccionesDeService(vehiculo).filter((s) => !(usaDibujo && s.nombre === SECCION.cubiertas)), [vehiculo, usaDibujo]);
  const [cubiertas, setCubiertas] = useState<AccionesDeCubiertas>({});
  const accionesDeCubiertas = Object.values(cubiertas).sort((a, b) => a.posicion - b.posicion);
  const contexto = useMemo<ContextoDeCubiertas>(
    () => ({
      posiciones: vehiculo.disposicion ? posiciones(vehiculo.disposicion).map((p) => ({ numero: p.numero, nombre: p.nombre })) : [],
    }),
    [vehiculo],
  );
  const [datos, setDatos] = useState<Datos>({
    fecha: hoyEnUruguay(),
    km: String(vehiculo.km),
    mecanico: "",
    mecanicos: [],
    obs: "",
    chofer: vehiculo.choferAsignado,
    cargaInicial: false,
  });
  /** Los componentes que se controlaron («revisado, todo bien»); sólo cuenta si el tipo es el control. */
  const [revisados, setRevisados] = useState<string[]>([]);
  const [sumarMecanico, setSumarMecanico] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [errorAlGuardar, setErrorAlGuardar] = useState("");
  const { mecanicos, insumos } = useServices();
  const { choferesConId } = useFlota();
  const esDemo = params.get("demo") === "1";
  // «Cargar reparación» de un componente llega con ?tipo=otro&sec=<componente>: «Otro / reparación suelta» y esa sección abierta.
  const secPedida = params.get("sec") ?? params.get("seccion");
  const [tipos, setTipos] = useState<TipoService[]>(() =>
    esDemo ? TIPOS_DEL_EJEMPLO.filter((t) => tiposDisponibles(vehiculo).some((d) => d.codigo === t)) : params.get("tipo") === "otro" ? ["otro"] : [],
  );
  const [marcas, setMarcas] = useState<Marcas>(() => (esDemo ? marcasDeEjemplo(vehiculo, secciones) : {}));
  const [abierta, setAbierta] = useState<string | null>(secPedida && secciones.some((s) => s.id === secPedida) ? secPedida : esDemo ? "filtros" : (secciones[0]?.id ?? null));

  /** Lo que se marca solo al elegir los tipos: sus ítems de filtros y líquidos. Los de cubiertas se marcan a mano, por posición. */
  /** A las marcas nuevas de filtros y líquidos les pone el insumo que tiene asignado el camión (se puede cambiar). */
  const preasignar = (nuevas: Marcas, antes: Marcas): Marcas => {
    const resultado = { ...nuevas };
    for (const sec of secciones) {
      if (!esDeInsumo(sec.nombre)) continue;
      for (const g of sec.grupos)
        for (const it of g.items) {
          const clave = claveDeItem(sec.nombre, it);
          if (!resultado[clave] || antes[clave] || resultado[clave].desdeStock) continue;
          const insumo = insumoDeLaPieza(it.pieza, vehiculo.id);
          if (insumo) resultado[clave] = { ...resultado[clave], desdeStock: String(insumo.id) };
        }
    }
    return resultado;
  };
  const cambiarTipos = (nuevos: TipoService[]) => {
    setMarcas((m) => preasignar(marcasSegunTipos(secciones, tipos, nuevos, m), m));
    setTipos(nuevos);
    const f = flujoDeCubiertas(nuevos);
    const antes = flujoDeCubiertas(tipos);
    const seccionDeCubiertas = usaDibujo ? { id: "cubiertas" } : secciones.find((s) => s.nombre === "Cubiertas");
    if (seccionDeCubiertas && (f.rotacion || f.nueva || (usaDibujo && f.balanceo)) && !antes.rotacion && !antes.nueva && !(usaDibujo && antes.balanceo)) setAbierta(seccionDeCubiertas.id);
  };
  const catalogo = useMemo(() => {
    const mapa = new Map<string, ItemCatalogo>();
    for (const s of secciones) for (const g of s.grupos) for (const it of g.items) mapa.set(claveDeItem(s.nombre, it), it);
    return mapa;
  }, [secciones]);

  const cambiarDato = (parcial: Partial<Datos>) => setDatos((d) => ({ ...d, ...parcial }));
  const kmNumero = Number(datos.km.replace(",", "."));
  const faltan = [!datos.fecha && "la fecha", !(kmNumero >= 0) || datos.km.trim() === "" ? (vehiculo.unidad === "h" ? "las horas" : "los km") : false].filter(Boolean) as string[];

  const esDeControl = esControl(tipos);
  const itemsMarcados = useMemo(() => itemsDeMarcas(secciones, marcas), [secciones, marcas]);
  // Un control («revisado, todo bien») deja constancia de los componentes revisados enteros: no hay piezas ni cubiertas ni insumos.
  const itemsDelControl = useMemo(
    () => vehiculo.componentes.filter((c) => revisados.includes(c.id)).map((c) => ({ seccion: c.nombre, sujeto: "", pieza: TODO_EL_COMPONENTE, accion: "revisado" as AccionHecha, obs: "" }) as ReturnType<typeof itemsDeMarcas>[number]),
    [vehiculo.componentes, revisados],
  );
  const items = esDeControl ? itemsDelControl : itemsMarcados;
  const marcadas = items.length + (esDeControl ? 0 : accionesDeCubiertas.length);
  // Lo que el service manda a la base: cada ítem marcado, con el insumo que se usó y cuánto (si es de filtros o líquidos).
  const paraLaBase = useMemo(() => {
    const salida: { item: ReturnType<typeof itemsDeMarcas>[number]; insumo_id: number | null; cantidad: number | null; fuera_del_tipo: boolean }[] = [];
    if (esDeControl) return itemsDelControl.map((item) => ({ item, insumo_id: null, cantidad: null, fuera_del_tipo: false }));
    const deLosTipos = itemsDeLosTipos(tipos);
    for (const sec of secciones)
      for (const g of sec.grupos)
        for (const it of g.items) {
          const m = marcas[claveDeItem(sec.nombre, it)];
          if (!m) continue;
          const hechos = itemsDeMarcas([{ ...sec, grupos: [{ ...g, items: [it] }] }], marcas);
          const insumo = esDeInsumo(sec.nombre) && m.desdeStock ? insumos.find((i) => String(i.id) === m.desdeStock) : undefined;
          const n = numeroDeCantidad(m.cantidadStock);
          hechos.forEach((h, k) =>
            salida.push({
              item: h,
              insumo_id: k === 0 && insumo ? insumo.id : null,
              cantidad: k === 0 && insumo ? (n > 0 ? n : insumo.unidad === "u" ? 1 : null) : null,
              fuera_del_tipo: k === 0 && esDeInsumo(sec.nombre) && !deLosTipos.some((d) => d.seccion === sec.nombre && d.pieza === it.pieza),
            }),
          );
        }
    return salida;
  }, [secciones, marcas, insumos, tipos, esDeControl, itemsDelControl]);
  const usos = paraLaBase.filter((x) => x.insumo_id != null);
  const litrosSinDecir = usos.filter((x) => x.cantidad == null);
  const sinStock = useMemo(() => {
    const pedido = new Map<number, number>();
    for (const u of usos) pedido.set(u.insumo_id as number, (pedido.get(u.insumo_id as number) ?? 0) + (u.cantidad ?? 0));
    return [...pedido]
      .map(([id, p]) => ({ insumo: insumos.find((i) => i.id === id), pedido: p }))
      .filter((x) => x.insumo && x.insumo.existencia - x.pedido < 0 && !datos.cargaInicial);
  }, [usos, insumos, datos.cargaInicial]);

  const marcar = (clave: string, on: boolean) =>
    setMarcas((m) => {
      const { [clave]: _quitada, ...resto } = m;
      if (!on) return resto;
      const it = catalogo.get(clave);
      if (it?.conCodigo) return { ...resto, [clave]: marcaDeCubierta(tipos) };
      return preasignar({ ...resto, [clave]: marcaNueva(it?.accionPorDefecto ? { accion: it.accionPorDefecto } : {}) }, m);
    });
  const cambiarMarca = (clave: string, parcial: Partial<Marcas[string]>) => setMarcas((m) => ({ ...m, [clave]: { ...m[clave], ...parcial } }));

  async function guardar() {
    if (vehiculo.id == null) return;
    setGuardando(true);
    setErrorAlGuardar("");
    try {
      // Los mecánicos: los ya agregados más lo que quedó escrito en el campo. Los de la lista van por id; los demás, por texto
      // (y se suman a la lista si se tildó).
      const nombres = [...datos.mecanicos, datos.mecanico.trim()].filter((n, i, todos) => n && todos.findIndex((x) => mismoNombre(x, n)) === i);
      const quienes: ({ id: number } | { texto: string })[] = [];
      for (const nombre of nombres) {
        let m = mecanicos.find((x) => mismoNombre(x.nombre, nombre));
        if (!m && sumarMecanico) m = await crearMecanico(nombre);
        quienes.push(m ? { id: m.id } : { texto: nombre });
      }
      const nombreChofer = datos.chofer.trim();
      const chofer = choferesConId.find((c) => mismoNombre(c.name, nombreChofer));
      const r = await crearServiceEnLaBase({
        truck_id: vehiculo.id,
        fecha: datos.fecha,
        km: kmNumero,
        tipos,
        mecanicos: quienes,
        driver_id: chofer?.id ?? null,
        chofer_texto: chofer ? "" : nombreChofer,
        obs: datos.obs.trim(),
        es_carga_inicial: datos.cargaInicial,
        cubiertas: esDeControl ? [] : accionesDeCubiertas,
        items: paraLaBase.map((x) => ({
          seccion: x.item.seccion,
          sujeto: x.item.sujeto,
          pieza: x.item.pieza,
          accion: x.item.accion,
          medida: x.item.medida,
          obs: x.item.obs,
          insumo_id: x.insumo_id,
          cantidad: x.cantidad,
          fuera_del_tipo: x.fuera_del_tipo,
        })),
      });
      void recargarCubiertas();
      navigate(`/panel/taller/${enLaDireccion(vehiculo.patente)}/service/db-${r.id}?guardado=1${r.avisos.length ? `&avisos=${encodeURIComponent(r.avisos.join(" | "))}` : ""}`);
    } catch (e) {
      setErrorAlGuardar(mensajeDe(e, "No se pudo guardar el service."));
      if (e instanceof ApiError && e.status === 409) void recargarCubiertas();
      setGuardando(false);
    }
  }

  return (
    <CtxCubiertas.Provider value={contexto}>
    <div className="space-y-5 pb-24">
      {vehiculo.id == null && (
        <p role="alert" className="border border-st-amberBd bg-st-amberBg px-4 py-3 text-sm text-st-amberTx">
          Este vehículo es de ejemplo (no está en Camiones): no se puede guardar un service real.
        </p>
      )}
      <div>
        <Link to={`/panel/taller/${enLaDireccion(vehiculo.patente)}?tab=services`} className="font-cond text-xs font-semibold uppercase tracking-[0.12em] text-brand-700">
          ← Cancelar
        </Link>
        <h2 className="font-cond text-3xl leading-none">Nuevo service · {vehiculo.patente}</h2>
      </div>

      <ol className="grid grid-cols-3 gap-px bg-ink/10" aria-label="Pasos">
        {["Datos", "Qué se hizo", "Revisar y guardar"].map((t, i) => {
          const n = i + 1;
          const alcanzable = n === 1 || faltan.length === 0;
          return (
            <li key={t} className="bg-bg">
              <button
                type="button"
                onClick={() => alcanzable && irA(n)}
                aria-current={paso === n ? "step" : undefined}
                disabled={!alcanzable}
                className={`flex min-h-[44px] w-full items-center justify-center gap-2 border-b-[3px] px-2 py-2 font-cond text-[13px] font-semibold uppercase tracking-[0.08em] disabled:opacity-40 ${
                  paso === n ? "border-brand text-ink" : paso > n ? "border-st-greenDot text-st-greenTx" : "border-transparent text-ink/50"
                }`}
              >
                <span className={`grid h-5 w-5 place-items-center text-[11px] ${paso === n ? "bg-navy text-bg" : "border border-ink/30"}`}>{paso > n ? "✓" : n}</span>
                <span className="hidden sm:inline">{t}</span>
                <span className="sm:hidden">{n === 1 ? "Datos" : n === 2 ? "Hacer" : "Guardar"}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {paso === 1 && (
        <PasoDatos vehiculo={vehiculo} datos={datos} tipos={tipos} onTipos={cambiarTipos} onCambio={cambiarDato} faltan={faltan} onSiguiente={() => irA(2)} sumarMecanico={sumarMecanico} onSumar={setSumarMecanico} />
      )}

      {paso === 2 && esDeControl && (
        <PasoControl vehiculo={vehiculo} revisados={revisados} onCambio={setRevisados} obs={datos.obs} onAtras={() => irA(1)} onRevisar={() => irA(3)} />
      )}

      {paso === 2 && !esDeControl && (
        <PasoMarcar
          tipos={tipos}
          secciones={secciones}
          marcas={marcas}
          abierta={abierta}
          onAbrir={setAbierta}
          onMarcar={marcar}
          onCambio={cambiarMarca}
          marcadas={marcadas}
          onRevisar={() => irA(3)}
          onAtras={() => irA(1)}
          onOtroCambio={() => setAbierta(secciones.find((x) => x.nombre === SECCION.filtros)?.id ?? null)}
          dibujo={usaDibujo ? { cantidad: accionesDeCubiertas.length, contenido: <CubiertasDelService vehiculo={vehiculo} tipos={tipos} acciones={cubiertas} onCambio={setCubiertas} /> } : undefined}
        />
      )}

      {paso === 3 && (
        <section className="space-y-4">
          <div className="panel grid grid-cols-2 gap-x-4 gap-y-3 px-4 py-4 md:grid-cols-5">
            <Corners />
            <Resumen titulo="Tipos" valor={<CodigoPill tipos={tipos} />} />
            <Resumen titulo="Fecha" valor={fmtDate(datos.fecha)} />
            <Resumen titulo={vehiculo.unidad === "h" ? "Horas" : "Km"} valor={`${kmNumero.toLocaleString("es-UY")} ${vehiculo.unidad}`} />
            <Resumen titulo={datos.mecanicos.length + (datos.mecanico.trim() ? 1 : 0) > 1 ? "Mecánicos" : "Mecánico"} valor={nombresDeMecanicos([...datos.mecanicos, datos.mecanico.trim()].filter(Boolean)) || "—"} />
            <Resumen titulo={vehiculo.unidad === "h" ? "Operador" : "Chofer"} valor={datos.chofer.trim() || "—"} />
          </div>

          <ul className="space-y-0.5 text-xs text-ink/60">
            {tipos.map((t) => {
              const def = tiposDisponibles(vehiculo).find((d) => d.codigo === t);
              return (
                <li key={t}>
                  <b className="text-ink/80">{t === "otro" ? "Otro" : t}</b> · {def ? descripcionDeTipo(def) : NOMBRE_OTRO}
                </li>
              );
            })}
          </ul>

          <h3 className="font-cond text-xl">
            Lo que se va a guardar <span className="text-base text-ink/50">({marcadas})</span>
          </h3>
          {!esDeControl && accionesDeCubiertas.length > 0 && (
            <ul data-cubiertas-a-guardar className="panel divide-y divide-ink/10">
              {accionesDeCubiertas.map((a) => (
                <li key={a.posicion} className="px-4 py-2.5 text-[15px]">
                  <b>Cubiertas · Posición {a.posicion}</b>{" "}
                  <span className="text-ink/60">· {textoDeAccion(a, (x) => stockDePantalla(instantaneaDeCubiertas()).find((s) => s.id === x?.id)?.codigo || "una del stock")}</span>
                </li>
              ))}
              <li className="bg-surface/60 px-4 py-2 text-xs text-ink/60">Las cubiertas se mueven al guardar, en el mismo paso que el service.</li>
            </ul>
          )}
          {datos.obs.trim() && (
            <p data-obs-del-service className="border-l-4 border-l-ink/30 bg-surface/60 px-3 py-2 text-sm text-ink/75">
              <b>Observación: </b>
              {datos.obs.trim()}
            </p>
          )}
          {marcadas === 0 ? (
            <p className="border border-st-amberBd bg-st-amberBg px-4 py-3 text-sm text-st-amberTx">
              {esDeControl
                ? "Se guarda como un control sin componentes marcados: deja constancia con la fecha, el km y la observación."
                : tipos.length > 0
                  ? "No marcaste ítems: se guarda solo con el tipo de service."
                  : "No marcaste nada todavía. Un service guarda sólo lo que se marca: volvé y marcá lo que se hizo."}
            </p>
          ) : (
            <ul className="panel divide-y divide-ink/10">
              {items.map((i, k) => (
                <li key={`${i.pieza}-${k}`} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-4 py-2.5">
                  <div className="min-w-0">
                    <div className="text-[15px] font-semibold">
                      {i.pieza}
                      <span className="font-normal text-ink/55"> · {i.seccion}{i.sujeto && !i.pieza.includes(i.sujeto.split(" ")[1] ?? "§") ? ` · ${i.sujeto}` : ""}</span>
                    </div>
                    {(i.medida || i.obs) && <div className="text-xs text-ink/60">{[i.medida, i.obs].filter(Boolean).join(" · ")}</div>}
                  </div>
                  <Accion accion={i.accion} />
                </li>
              ))}
            </ul>
          )}

          {datos.cargaInicial ? (
            <p className="border border-ink/15 bg-surface/60 px-4 py-2 text-sm text-ink/70">Es una carga inicial: no se descuenta nada del stock.</p>
          ) : (
            usos.length > 0 && (
              <div data-descuento-stock className="panel px-4 py-3 text-sm">
                <b className="block">Se descuenta del stock</b>
                <ul className="mt-1 list-disc pl-5">
                  {usos.map((u, k) => {
                    const i = insumos.find((x) => x.id === u.insumo_id);
                    return (
                      <li key={k}>
                        {i ? `${nombreDeInsumo(i)} (${u.item.pieza})` : u.item.pieza}: {i && u.cantidad != null ? fmtCantidad(u.cantidad, i.unidad) : "falta decir cuántos"}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )
          )}

          {sinStock.length > 0 && (
            <div role="alert" className="border border-st-redBd bg-st-redBg px-4 py-3 text-sm text-st-redTx">
              <b className="block">No alcanza el stock, pero se puede guardar igual.</b>
              <ul className="mt-1 list-disc pl-5">
                {sinStock.map((f) => (
                  <li key={f.insumo!.id}>
                    {nombreDeInsumo(f.insumo!)}: quedan {fmtCantidad(f.insumo!.existencia, f.insumo!.unidad)} y se piden {fmtCantidad(f.pedido, f.insumo!.unidad)}. Va a quedar en negativo.
                  </li>
                ))}
              </ul>
              <span className="mt-1 block text-xs">Pueden haberlo comprado y no cargado: se corrige con una compra en Stock.</span>
            </div>
          )}

          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => irA(2)} className="btn btn-secondary min-h-[44px]">
              ← Seguir marcando
            </button>
            <button
              type="button"
              data-guardar
              onClick={() => void guardar()}
              disabled={(marcadas === 0 && tipos.length === 0) || litrosSinDecir.length > 0 || guardando || vehiculo.id == null}
              className="btn btn-primary min-h-[44px]"
            >
              {guardando ? "Guardando…" : "Guardar service"}
            </button>
          </div>
          {litrosSinDecir.length > 0 && <p className="text-sm text-st-redTx">Falta decir cuántos litros se usaron en: {litrosSinDecir.map((u) => u.item.pieza).join(", ")}.</p>}
          {errorAlGuardar && (
            <p role="alert" className="border-l-4 border-l-st-redDot bg-st-redBg px-3 py-3 text-sm text-st-redTx">
              {errorAlGuardar}
              {/Otra persona movió/.test(errorAlGuardar) && (
                <button
                  type="button"
                  data-volver-a-marcar
                  onClick={() => {
                    setCubiertas({});
                    setErrorAlGuardar("");
                    irA(2);
                  }}
                  className="btn btn-secondary mt-2 block min-h-[44px]"
                >
                  Volver a marcar las cubiertas con lo que hay ahora
                </button>
              )}
            </p>
          )}
        </section>
      )}
    </div>
    </CtxCubiertas.Provider>
  );
}

function Resumen({ titulo, valor }: { titulo: string; valor: React.ReactNode }) {
  return (
    <div>
      <div className="font-cond text-[11px] font-semibold uppercase tracking-[0.12em] text-ink/50">{titulo}</div>
      <div className="mt-0.5 font-cond text-lg font-semibold">{valor}</div>
    </div>
  );
}

// ── Paso 1: los datos obligatorios ──
function PasoDatos({
  vehiculo,
  datos,
  tipos,
  onTipos,
  onCambio,
  faltan,
  onSiguiente,
  sumarMecanico,
  onSumar,
}: {
  sumarMecanico: boolean;
  onSumar: (on: boolean) => void;
  vehiculo: Vehiculo;
  datos: Datos;
  tipos: TipoService[];
  onTipos: (t: TipoService[]) => void;
  onCambio: (p: Partial<Datos>) => void;
  faltan: string[];
  onSiguiente: () => void;
}) {
  const { choferes } = useFlota();
  const { mecanicos } = useServices();
  const esHoras = vehiculo.unidad === "h";
  const disponibles = tiposDisponibles(vehiculo);
  // El control («revisado, todo bien») va solo: no se mezcla con un service de trabajo ni con una reparación.
  const alternar = (codigo: TipoService, on: boolean) =>
    onTipos(!on ? tipos.filter((t) => t !== codigo) : codigo === CODIGO_DE_CONTROL ? [codigo] : [...tipos.filter((t) => t !== CODIGO_DE_CONTROL), codigo]);
  const nombresNuevos = [...datos.mecanicos, datos.mecanico.trim()].filter((n) => n && !mecanicos.some((m) => mismoNombre(m.nombre, n)));
  const agregarMecanico = () => {
    const nombre = datos.mecanico.trim();
    if (!nombre) return;
    onCambio({ mecanicos: datos.mecanicos.some((m) => mismoNombre(m, nombre)) ? datos.mecanicos : [...datos.mecanicos, nombre], mecanico: "" });
  };
  return (
    <section className="panel space-y-5 p-4">
      <Corners />
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="label">Fecha</span>
          <input type="date" className="input min-h-[44px]" value={datos.fecha} onChange={(e) => onCambio({ fecha: e.target.value })} />
        </label>
        <label className="block">
          <span className="label">{esHoras ? "Horas" : "Km"}</span>
          <input
            inputMode="decimal"
            className="input min-h-[44px] tabular-nums"
            value={datos.km}
            onChange={(e) => onCambio({ km: e.target.value.replace(/[^\d.,]/g, "") })}
          />
          <span className="mt-1 block text-xs text-ink/55">
            Poné el {esHoras ? "valor" : "km"} real del trabajo; el sugerido es el último que tiene el sistema ({vehiculo.km.toLocaleString("es-UY")}, lectura del{" "}
            {fmtDate(vehiculo.lectura)}). El tacógrafo puede estar corrido hasta 1.000 km.
          </span>
        </label>
      </div>

      <fieldset>
        <legend className="label">Tipos de service</legend>
        <p className="mb-2 text-xs text-ink/55">
          Opcional: se pueden elegir varios a la vez (A + D + R). Si no es de ningún tipo (por ejemplo, cambiar un filtro de cabina), no elijas ninguno y marcá lo que
          hiciste en el paso siguiente.
        </p>
        {(["motor", "cubiertas"] as const).map((grupo) => {
          const lista = disponibles.filter((t) => t.grupo === grupo);
          if (lista.length === 0) return null;
          return (
            <div key={grupo} className="mb-3">
              <div className="mb-1 font-cond text-[11px] font-semibold uppercase tracking-[0.14em] text-ink/55">{grupo === "motor" ? "Motor" : "Cubiertas"}</div>
              <div className="grid gap-2 sm:grid-cols-2">
                {lista.map((t) => (
                  <OpcionDeTipo key={t.codigo} codigo={t.codigo} nombre={t.nombre} detalle={contenidoDeTipo(t)} activo={tipos.includes(t.codigo)} onCambio={alternar} />
                ))}
              </div>
            </div>
          );
        })}
        <div className="grid gap-2 sm:grid-cols-2">
          <OpcionDeTipo codigo="otro" nombre={NOMBRE_OTRO} detalle={EXPLICACION_OTRO} activo={tipos.includes("otro")} onCambio={alternar} />
          {disponibles
            .filter((t) => t.grupo === "control")
            .map((t) => (
              <OpcionDeTipo key={t.codigo} codigo={t.codigo} nombre={t.nombre} detalle={contenidoDeTipo(t)} activo={tipos.includes(t.codigo)} onCambio={alternar} />
            ))}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <div data-mecanicos>
          <label className="block">
            <span className="label">Mecánicos</span>
            <div className="flex gap-2">
              <input
                list="mecanicos"
                className="input min-h-[44px] flex-1"
                value={datos.mecanico}
                onChange={(e) => onCambio({ mecanico: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    agregarMecanico();
                  }
                }}
              />
              <button type="button" data-agregar-mecanico onClick={agregarMecanico} disabled={!datos.mecanico.trim()} className="btn btn-secondary min-h-[44px]">
                Agregar
              </button>
            </div>
            <datalist id="mecanicos">
              {mecanicos
                .filter((m) => m.activo === 1)
                .map((m) => (
                  <option key={m.id} value={m.nombre} />
                ))}
            </datalist>
          </label>
          {datos.mecanicos.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-2" aria-label="Mecánicos del service">
              {datos.mecanicos.map((n) => (
                <li key={n} data-mecanico-elegido className="flex items-center gap-1 border border-ink/20 bg-white py-1 pl-3 pr-1 text-sm">
                  {n}
                  <button
                    type="button"
                    aria-label={`Quitar a ${n}`}
                    onClick={() => onCambio({ mecanicos: datos.mecanicos.filter((x) => x !== n) })}
                    className="grid h-8 w-8 place-items-center text-ink/55 hover:text-ink"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          <span className="mt-1 block text-xs text-ink/55">Opcional. Elegí de la lista o escribí el nombre, y tocá Agregar: pueden ser varios.</span>
          {nombresNuevos.length > 0 && (
            <label className="mt-1 flex min-h-[44px] items-center gap-2 text-sm">
              <input type="checkbox" className="h-5 w-5" checked={sumarMecanico} onChange={(e) => onSumar(e.target.checked)} />
              Sumar {nombresNuevos.length === 1 ? `a «${nombresNuevos[0]}»` : "los nombres nuevos"} a la lista de mecánicos
            </label>
          )}
        </div>
        <label className="block">
          <span className="label">{esHoras ? "Operador" : "Chofer que anda en el camión"}</span>
          <input list="choferes" className="input min-h-[44px]" value={datos.chofer} onChange={(e) => onCambio({ chofer: e.target.value })} />
          <datalist id="choferes">
            {choferes.map((c) => (
              <option key={c} value={c}>
                {c === vehiculo.choferAsignado ? "(asignado)" : ""}
              </option>
            ))}
          </datalist>
          <span className="mt-1 block text-xs text-ink/55">Se elige de los choferes cargados, o se escribe el nombre si no está.</span>
        </label>
      </div>

      <label className="block">
        <span className="label">{tipos.includes(CODIGO_DE_CONTROL) ? "Observación del control (opcional)" : "Observación (opcional)"}</span>
        <textarea
          data-obs
          rows={2}
          maxLength={500}
          className="input w-full"
          value={datos.obs}
          onChange={(e) => onCambio({ obs: e.target.value })}
          placeholder={tipos.includes(CODIGO_DE_CONTROL) ? "Por ejemplo: sin pérdidas, juego normal. No hace falta escribir nada para dejar constancia." : ""}
        />
      </label>

      <label className="flex min-h-[44px] items-start gap-3 border border-ink/[.2] bg-white px-3 py-2.5" data-carga-inicial>
        <input type="checkbox" className="mt-1 h-5 w-5 flex-none" checked={datos.cargaInicial} onChange={(e) => onCambio({ cargaInicial: e.target.checked })} />
        <span className="text-sm">
          <b>Es el último service que tenía antes del sistema.</b>
          <span className="block text-xs text-ink/55">Se guarda con su fecha y km viejos para calcular el próximo; no descuenta nada del stock.</span>
        </span>
      </label>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={onSiguiente} disabled={faltan.length > 0} className="btn btn-primary min-h-[44px]">
          Siguiente: qué se hizo →
        </button>
        {faltan.length > 0 && <span className="text-sm text-st-redTx">Falta {faltan.join(", ")}.</span>}
      </div>
    </section>
  );
}

function OpcionDeTipo({
  codigo,
  nombre,
  detalle,
  activo,
  onCambio,
}: {
  codigo: TipoService;
  nombre: string;
  detalle: string;
  activo: boolean;
  onCambio: (codigo: TipoService, on: boolean) => void;
}) {
  return (
    <label
      data-tipo-opcion={codigo}
      className={`flex min-h-[44px] cursor-pointer items-start gap-3 border px-3 py-2.5 ${activo ? "border-navy bg-brand-100" : "border-ink/[.2] bg-white hover:bg-ink/[.04]"}`}
    >
      <input type="checkbox" className="mt-1 h-5 w-5 flex-none" checked={activo} onChange={(e) => onCambio(codigo, e.target.checked)} />
      <span className="min-w-0">
        <span className="block font-semibold text-ink">
          {codigo !== "otro" && <span className="mr-2 font-cond font-bold tracking-[0.06em]">{codigo}</span>}
          {nombre}
        </span>
        <span className="block text-xs text-ink/55">{detalle}</span>
      </span>
    </label>
  );
}

// ── Paso 2 de un control: qué componentes se revisaron (sin piezas, sin cambios, sin insumos) ──
function PasoControl({
  vehiculo,
  revisados,
  onCambio,
  obs,
  onAtras,
  onRevisar,
}: {
  vehiculo: Vehiculo;
  revisados: string[];
  onCambio: (ids: string[]) => void;
  obs: string;
  onAtras: () => void;
  onRevisar: () => void;
}) {
  const alternar = (id: string, on: boolean) => onCambio(on ? [...revisados, id] : revisados.filter((x) => x !== id));
  return (
    <section data-paso-control className="panel space-y-4 p-4">
      <Corners />
      <p className="text-sm text-ink/70">
        Un control deja constancia de que se miró y estaba todo bien: no cambia el estado de ninguna pieza (sigue original, reparada o nueva) y no descuenta stock. Marcá lo que se revisó.
      </p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {vehiculo.componentes.map((c) => (
          <li key={c.id}>
            <label data-revisado={c.id} className={`flex min-h-[44px] cursor-pointer items-center gap-3 border px-3 py-2.5 ${revisados.includes(c.id) ? "border-navy bg-brand-100" : "border-ink/[.2] bg-white hover:bg-ink/[.04]"}`}>
              <input type="checkbox" className="h-5 w-5 flex-none" checked={revisados.includes(c.id)} onChange={(e) => alternar(c.id, e.target.checked)} />
              <span className="font-semibold">{c.nombre}</span>
              <span className="ml-auto text-xs text-ink/55">revisado, todo bien</span>
            </label>
          </li>
        ))}
      </ul>
      <p className="text-xs text-ink/55">
        {obs.trim() ? `Observación: ${obs.trim()}` : "Sin observación: no hace falta escribir nada para dejar constancia (se puede agregar en el paso de los datos)."}
      </p>
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={onAtras} className="btn btn-secondary min-h-[44px]">
          ← Datos
        </button>
        <button type="button" data-revisar onClick={onRevisar} className="btn btn-primary min-h-[44px]">
          Revisar y guardar →
        </button>
      </div>
    </section>
  );
}

// ── Paso 2: marcar lo que se hizo, por secciones ──
function PasoMarcar({
  tipos,
  secciones,
  marcas,
  abierta,
  onAbrir,
  onMarcar,
  onCambio,
  marcadas,
  onRevisar,
  onAtras,
  onOtroCambio,
  dibujo,
}: {
  dibujo?: { cantidad: number; contenido: React.ReactNode };
  onOtroCambio: () => void;
  tipos: TipoService[];
  secciones: SeccionDeService[];
  marcas: Marcas;
  abierta: string | null;
  onAbrir: (id: string | null) => void;
  onMarcar: (clave: string, on: boolean) => void;
  onCambio: (clave: string, p: Partial<Marcas[string]>) => void;
  marcadas: number;
  onRevisar: () => void;
  onAtras: () => void;
}) {
  return (
    <section className="space-y-3">
      <p className="max-w-prose text-sm text-ink/60">
        Abrí cada sección y marcá sólo lo que se hizo. En cada ítem elegí si se reparó, se cambió por uno nuevo o sólo se revisó.
        {tipos.length > 0 && " Lo de los tipos elegidos ya viene marcado: desmarcá lo que no se hizo."}
      </p>
      <button type="button" data-otro-cambio onClick={onOtroCambio} className="btn btn-secondary min-h-[44px]">
        + Agregar otro cambio (un filtro o un aceite suelto)
      </button>
      {!dibujo && <p data-aviso-cubiertas className="border border-st-amberBd bg-st-amberBg px-4 py-2 text-sm text-st-amberTx">
        <b>El service no mueve las cubiertas.</b> Lo que marques en <b>Cubiertas</b> queda anotado en el service, pero sacar, cambiar,
        rotar o balancear una cubierta de verdad se hace desde la cubierta: <b>Mantenimiento → Cubiertas</b>, tocando la rueda.
      </p>}
      {!dibujo && flujoDeCubiertas(tipos).rotacion && (
        <p data-ayuda-rotacion className="border border-ink/15 bg-surface/60 px-4 py-2 text-sm text-ink/70">
          Rotación: en <b>Cubiertas</b>, marcá cada cubierta que rotaste y anotá a qué posición pasó. Después hacé la rotación desde la cubierta.
        </p>
      )}
      {!dibujo && flujoDeCubiertas(tipos).nueva && (
        <p data-ayuda-nueva className="border border-ink/15 bg-surface/60 px-4 py-2 text-sm text-ink/70">
          Cubiertas nuevas: en <b>Cubiertas</b>, marcá cada posición donde pusiste una nueva. La cubierta nueva se pone desde la cubierta.
        </p>
      )}
      {!dibujo && flujoDeCubiertas(tipos).balanceo && (
        <p data-ayuda-balanceo className="border border-ink/15 bg-surface/60 px-4 py-2 text-sm text-ink/70">
          Balanceo: lo que marques queda anotado en el service. El balanceo de la cubierta se registra desde la cubierta.
        </p>
      )}
      {dibujo && (
        <div data-seccion-cubiertas className="panel">
          <button
            type="button"
            aria-expanded={abierta === "cubiertas"}
            onClick={() => onAbrir(abierta === "cubiertas" ? null : "cubiertas")}
            className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2 text-left"
          >
            <span className="font-cond text-lg font-semibold">Cubiertas</span>
            <span className="flex items-center gap-3">
              {dibujo.cantidad > 0 && <span className="bg-navy px-2 py-0.5 font-cond text-xs font-semibold tabular-nums text-bg">{dibujo.cantidad} {dibujo.cantidad === 1 ? "marcada" : "marcadas"}</span>}
              <span aria-hidden className="font-cond text-xl text-ink/50">{abierta === "cubiertas" ? "−" : "+"}</span>
            </span>
          </button>
          {abierta === "cubiertas" && <div className="border-t border-ink/10">{dibujo.contenido}</div>}
        </div>
      )}
      {secciones.map((s) => {
        const n = marcadosEn(s, marcas);
        const abierto = abierta === s.id;
        return (
          <div key={s.id} className="panel">
            <button
              type="button"
              aria-expanded={abierto}
              onClick={() => onAbrir(abierto ? null : s.id)}
              className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-2 text-left"
            >
              <span className="font-cond text-lg font-semibold">{s.nombre}</span>
              <span className="flex items-center gap-3">
                {n > 0 && <span className="bg-navy px-2 py-0.5 font-cond text-xs font-semibold tabular-nums text-bg">{n} {n === 1 ? "marcado" : "marcados"}</span>}
                <span aria-hidden className="font-cond text-xl text-ink/50">{abierto ? "−" : "+"}</span>
              </span>
            </button>
            {abierto && (
              <div className="border-t border-ink/10">
                {s.grupos.map((g, gi) => (
                  <GrupoDeItems key={`${s.id}-${gi}`} seccion={s} grupo={g} marcas={marcas} onMarcar={onMarcar} onCambio={onCambio} />
                ))}
              </div>
            )}
          </div>
        );
      })}

      <div className="fixed inset-x-0 bottom-0 z-[400] border-t-[3px] border-navy md:left-60 bg-white px-4 py-3 shadow-elev-lg">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <button type="button" onClick={onAtras} className="btn btn-secondary min-h-[44px] whitespace-nowrap px-3">
            ← Datos
          </button>
          <span className="whitespace-nowrap font-cond text-base font-semibold tabular-nums sm:text-lg">{marcadas} {marcadas === 1 ? "marcado" : "marcados"}</span>
          <button type="button" onClick={onRevisar} className="btn btn-primary min-h-[44px] whitespace-nowrap px-3">
            Revisar →
          </button>
        </div>
      </div>
    </section>
  );
}

function GrupoDeItems({
  seccion,
  grupo,
  marcas,
  onMarcar,
  onCambio,
}: {
  seccion: SeccionDeService;
  grupo: SeccionDeService["grupos"][number];
  marcas: Marcas;
  onMarcar: (clave: string, on: boolean) => void;
  onCambio: (clave: string, p: Partial<Marcas[string]>) => void;
}) {
  const marcados = grupo.items.filter((it) => marcas[claveDeItem(seccion.nombre, it)]).length;
  // Una rueda se abre sola si ya tiene algo marcado: si no, 16 piezas por rueda serían una pared.
  const [abierto, setAbierto] = useState(marcados > 0);
  const lista = (
    <ul className="divide-y divide-ink/10">
      {grupo.items.map((it) => (
        <ItemMarcable key={claveDeItem(seccion.nombre, it)} seccion={seccion.nombre} it={it} marca={marcas[claveDeItem(seccion.nombre, it)]} onMarcar={onMarcar} onCambio={onCambio} />
      ))}
    </ul>
  );
  if (!grupo.titulo) return lista;
  return (
    <div className="border-b border-ink/10 last:border-b-0">
      <button
        type="button"
        aria-expanded={abierto}
        onClick={() => setAbierto(!abierto)}
        className="flex min-h-[44px] w-full items-center justify-between gap-3 bg-surface/60 px-4 py-2 text-left"
      >
        <span className="text-sm font-semibold text-ink">{grupo.titulo}</span>
        <span className="flex items-center gap-2">
          {marcados > 0 && <span className="bg-navy px-1.5 py-0.5 font-cond text-xs font-semibold tabular-nums text-bg">{marcados}</span>}
          <span aria-hidden className="font-cond text-lg text-ink/50">{abierto ? "−" : "+"}</span>
        </span>
      </button>
      {abierto && lista}
    </div>
  );
}

function ItemMarcable({
  seccion,
  it,
  marca,
  onMarcar,
  onCambio,
}: {
  seccion: string;
  it: ItemCatalogo;
  marca: Marcas[string] | undefined;
  onMarcar: (clave: string, on: boolean) => void;
  onCambio: (clave: string, p: Partial<Marcas[string]>) => void;
}) {
  const clave = claveDeItem(seccion, it);
  return (
    <li className={marca ? "bg-brand-100/60" : undefined}>
      <label className="flex min-h-[44px] cursor-pointer items-center gap-3 px-4 py-2">
        <input type="checkbox" className="h-5 w-5 flex-none" checked={!!marca} onChange={(e) => onMarcar(clave, e.target.checked)} />
        <span className="text-[15px] text-ink">{it.pieza}</span>
      </label>
      {marca && (
        <div className="space-y-3 px-4 pb-3 pl-12">
          <div role="radiogroup" aria-label={`Qué se hizo con ${it.pieza}`} className="flex">
            {(it.acciones ?? ACCIONES).map((a) => (
              <button
                key={a}
                type="button"
                role="radio"
                aria-checked={marca.accion === a}
                onClick={() => onCambio(clave, { accion: a })}
                className={`min-h-[44px] flex-1 border px-2 font-cond text-sm font-semibold uppercase tracking-[0.06em] ${
                  marca.accion === a ? "border-navy bg-navy text-bg" : "-ml-px border-ink/[.25] bg-white text-ink/70 hover:bg-ink/[.05]"
                }`}
              >
                {TEXTO_ACCION[a]}
              </button>
            ))}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {it.medida && (
              <label className="block">
                <span className="label">Medida ({it.medida.unidad})</span>
                <input inputMode="decimal" className="input min-h-[44px]" value={marca.medida} onChange={(e) => onCambio(clave, { medida: e.target.value.replace(/[^\d.,]/g, "") })} />
                <span className="mt-0.5 block text-xs text-ink/50">{it.medida.ayuda}</span>
              </label>
            )}
            {it.conCodigo && <DatosDeCubierta it={it} marca={marca} onCambio={(p) => onCambio(clave, p)} />}
            {esDeInsumo(seccion) && <DescuentoDeInsumo pieza={it.pieza} marca={marca} onCambio={(p) => onCambio(clave, p)} />}
            <label className={`block ${it.medida || it.conCodigo ? "" : "sm:col-span-2"}`}>
              <span className="label">Observaciones</span>
              <input className="input min-h-[44px]" value={marca.obs} onChange={(e) => onCambio(clave, { obs: e.target.value })} />
            </label>
          </div>
        </div>
      )}
    </li>
  );
}

/**
 * Lo propio de una cubierta en el service: sólo se ANOTA (si se balanceó, a qué posición pasó, que se cambió por una nueva).
 * El movimiento real —sacar la vieja, poner la nueva, rotar, balancear— se hace desde la cubierta, en la base: el service
 * todavía no mueve cubiertas (se unirá en la fase de services).
 */
function DatosDeCubierta({ it, marca, onCambio }: { it: ItemCatalogo; marca: Marcas[string]; onCambio: (p: Partial<Marcas[string]>) => void }) {
  const ctx = useContext(CtxCubiertas);
  const numero = Number(it.sujeto.replace(/\D+/g, ""));
  const balanceo = (
    <label className="flex min-h-[44px] items-center gap-2 sm:col-span-2">
      <input type="checkbox" className="h-5 w-5" checked={marca.balanceada} onChange={(e) => onCambio({ balanceada: e.target.checked })} />
      <span className="text-sm text-ink">Balanceada (queda anotado en el service)</span>
    </label>
  );
  if (marca.accion === "nuevo") {
    return (
      <>
        <p className="text-xs text-ink/55 sm:col-span-2">
          Queda anotado que se cambió por una nueva. Para sacar la que estaba y poner la nueva, hacelo desde la cubierta (Mantenimiento →
          Cubiertas): ahí queda el recorrido de las dos.
        </p>
        {balanceo}
      </>
    );
  }  return (
    <>
    {balanceo}
    <label className="block sm:col-span-2">
      <span className="label">Rotada a la posición (opcional, sólo se anota)</span>
      <select className="input min-h-[44px]" value={marca.rotaA} onChange={(e) => onCambio({ rotaA: e.target.value })}>
        <option value="">No se rotó</option>
        {ctx.posiciones
          .filter((p) => p.numero !== numero)
          .map((p) => (
            <option key={p.numero} value={p.numero}>
              {p.numero} · {p.nombre}
            </option>
          ))}
      </select>
      {marca.rotaA && <span className="mt-1 block text-xs text-ink/55">Queda anotado. La rotación de verdad se hace desde la cubierta.</span>}
    </label>
    </>
  );
}
