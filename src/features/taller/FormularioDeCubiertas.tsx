import { usePuedeEditarPrecios } from "../../lib/auth";
import { nombreYMedida } from "./datos-extra";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { hoyEnUruguay } from "@shared/vencimientos";
import type { CubiertaEnStock } from "@shared/taller/tipos";
import { precioEscrito } from "@shared/taller/costo-por-km";
import { MAXIMO_POR_COMPRA } from "@shared/taller/cubiertas-plan";
import { codigosDeRango, erroresDeCubiertas, type DatosDeCompraDeCubiertas } from "@shared/taller/stock-cubiertas";
import { mensajeDe } from "../../lib/api";
import { precioDeReferencia, primerModeloActivo, useModelosActivos } from "./cubiertas-api";
import { Campo, Errores } from "./CamposDeStock";

type ComoSeNumeran = "sin" | "rango" | "lista";

const MENSAJE_KM_PREVIOS = "Los km que ya traía tienen que ser un número entero, cero o más.";
const esKmPrevios = (s: string) => /^\d+$/.test(s.trim());

const COMO: { id: ComoSeNumeran; titulo: string; detalle: string }[] = [
  { id: "rango", titulo: "Un rango", detalle: "Correlativas: «desde 1001 hasta 1040»." },
  { id: "lista", titulo: "Una lista", detalle: "Pegá los códigos, uno por línea." },
  { id: "sin", titulo: "Sin código", detalle: "Sólo la cantidad: se numeran después." },
];

/** Los códigos de una lista pegada: uno por línea (o separados por coma, punto y coma o espacio). Los vacíos no cuentan. */
const codigosDeLista = (texto: string): string[] =>
  texto
    .split(/[\n\r,;\t ]+/)
    .map((c) => c.trim())
    .filter(Boolean);

/**
 * El alta de una compra de cubiertas: un modelo, y cómo vienen numeradas (un rango correlativo, una lista, o sin código).
 * Todas son de la misma compra (misma fecha, proveedor y estado). `existentes` son los códigos que ya hay, para avisar antes de
 * mandar; la última palabra la tiene el servidor, que contesta 409 si alguien cargó el mismo código mientras tanto.
 */
export function FormularioDeAltaDeCubiertas({
  existentes,
  onGuardar,
  onCancelar,
}: {
  existentes: string[];
  onGuardar: (compra: DatosDeCompraDeCubiertas & { codigos: string[]; precioUsd: number | null; kmPrevios: number }) => Promise<void>;
  onCancelar: () => void;
}) {
  const modelos = useModelosActivos();
  const conPrecio = usePuedeEditarPrecios();
  const [datos, setDatos] = useState<DatosDeCompraDeCubiertas>({ modeloId: primerModeloActivo(), estado: "nueva", fecha: hoyEnUruguay(), proveedor: "", obs: "" });
  const [como, setComo] = useState<ComoSeNumeran>("rango");
  const [prefijo, setPrefijo] = useState("");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [lista, setLista] = useState("");
  const [cantidad, setCantidad] = useState("1");
  const [precio, setPrecio] = useState("");
  const [kmPrevios, setKmPrevios] = useState("");
  // El precio arranca con el último que se pagó por el modelo elegido; se puede cambiar. Si se cambia el modelo (o llega su precio), se recarga.
  const referencia = precioDeReferencia(datos.modeloId, modelos);
  useEffect(() => setPrecio(referencia), [datos.modeloId, referencia]);
  const [errores, setErrores] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);
  const cambiar = (parcial: Partial<DatosDeCompraDeCubiertas>) => setDatos((d) => ({ ...d, ...parcial }));

  // Los códigos que van a quedar, según cómo se numeren. Un código vacío es una cubierta sin número.
  const armado = useMemo<{ codigos: string[]; error?: string }>(() => {
    if (como === "sin") {
      const n = Math.floor(Number(cantidad));
      if (!Number.isFinite(n) || n < 1) return { codigos: [], error: "Poné cuántas cubiertas son." };
      if (n > MAXIMO_POR_COMPRA) return { codigos: [], error: `Como mucho ${MAXIMO_POR_COMPRA} cubiertas por compra.` };
      return { codigos: Array.from({ length: n }, () => "") };
    }
    if (como === "lista") return { codigos: codigosDeLista(lista) };
    if (!desde.trim() && !hasta.trim()) return { codigos: [] };
    const r = codigosDeRango(desde, hasta, prefijo);
    return "error" in r ? { codigos: [], error: r.error } : { codigos: r.codigos };
  }, [como, cantidad, lista, desde, hasta, prefijo]);

  async function guardar(e: FormEvent) {
    e.preventDefault();
    const precioUsd = precioEscrito(precio);
    const hallados = [
      ...(armado.error ? [armado.error] : []),
      ...(datos.estado === "usada" && kmPrevios !== "" && !esKmPrevios(kmPrevios) ? [MENSAJE_KM_PREVIOS] : []),
      ...(precioUsd === undefined ? ["El precio tiene que ser un monto en dólares (por ejemplo 300 o 300,50)."] : []),
      ...erroresDeCubiertas(datos, armado.codigos, existentes, modelos.map((m) => String(m.id))),
    ];
    setErrores(hallados);
    if (hallados.length > 0) return;
    setEnviando(true);
    try {
      await onGuardar({ ...datos, codigos: armado.codigos, precioUsd: precioUsd ?? null, kmPrevios: datos.estado === "usada" ? Number(kmPrevios || 0) : 0 });
    } catch (err) {
      setErrores([mensajeDe(err, "No se pudo guardar la compra.")]);
    } finally {
      setEnviando(false);
    }
  }

  const n = armado.codigos.length;
  const vista =
    como === "rango" && n > 0
      ? `${n} ${n === 1 ? "cubierta" : "cubiertas"}: ${armado.codigos[0]}${n > 1 ? ` … ${armado.codigos[n - 1]}` : ""}`
      : como === "lista" && n > 0
        ? `${n} ${n === 1 ? "código" : "códigos"}`
        : null;

  return (
    <form onSubmit={guardar} className="panel space-y-4 p-4" aria-label="Alta de cubiertas compradas">
      <div className="kicker">Cubiertas compradas</div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo titulo="Modelo">
          <select className="input min-h-[44px]" value={datos.modeloId} onChange={(e) => cambiar({ modeloId: e.target.value })}>
            {modelos.map((m) => (
              <option key={m.id} value={String(m.id)}>
                {nombreYMedida(m.nombre, m.medida)}
              </option>
            ))}
          </select>
        </Campo>
        <Campo titulo="Estado">
          <select className="input min-h-[44px]" value={datos.estado} onChange={(e) => cambiar({ estado: e.target.value as "nueva" | "usada" })}>
            <option value="nueva">Nueva</option>
            <option value="usada">Usada</option>
          </select>
        </Campo>
        {datos.estado === "usada" && (
          <Campo titulo="Km que ya traía (opcional)">
            <input inputMode="numeric" data-km-previos className="input min-h-[44px] tabular-nums" value={kmPrevios} onChange={(e) => setKmPrevios(e.target.value.replace(/[^\d]/g, ""))} placeholder="0" />
            <span className="mt-1 block text-xs text-ink/55">Lo que ya había rodado antes de entrar al sistema. Es para cada una de estas cubiertas.</span>
          </Campo>
        )}
        <Campo titulo="Fecha de compra">
          <input type="date" className="input min-h-[44px]" value={datos.fecha} onChange={(e) => cambiar({ fecha: e.target.value })} />
        </Campo>
        <Campo titulo="Proveedor (opcional)">
          <input className="input min-h-[44px]" value={datos.proveedor} onChange={(e) => cambiar({ proveedor: e.target.value })} />
        </Campo>
        {conPrecio && (
          <Campo titulo="Precio por cubierta (US$, opcional)">
            <input inputMode="decimal" className="input min-h-[44px] tabular-nums" value={precio} onChange={(e) => setPrecio(e.target.value.replace(/[^\d.,]/g, ""))} placeholder="300" />
          </Campo>
        )}
        <Campo titulo="Observaciones">
          <input className="input min-h-[44px]" value={datos.obs} onChange={(e) => cambiar({ obs: e.target.value })} />
        </Campo>
      </div>

      <fieldset>
        <legend className="label">¿Cómo vienen numeradas?</legend>
        <div role="radiogroup" className="grid gap-2 sm:grid-cols-3">
          {COMO.map((o) => (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={como === o.id}
              data-como={o.id}
              onClick={() => setComo(o.id)}
              className={`min-h-[52px] border px-3 py-2 text-left ${como === o.id ? "border-navy bg-brand-100" : "border-ink/[.2] bg-white hover:bg-ink/[.04]"}`}
            >
              <span className="block text-[15px] font-semibold text-ink">{o.titulo}</span>
              <span className="block text-xs text-ink/55">{o.detalle}</span>
            </button>
          ))}
        </div>
      </fieldset>

      {como === "rango" && (
        <div className="grid gap-3 sm:grid-cols-3">
          <Campo titulo="Prefijo (opcional)">
            <input className="input min-h-[44px]" value={prefijo} onChange={(e) => setPrefijo(e.target.value)} placeholder="Ej.: TSM" />
          </Campo>
          <Campo titulo="Desde">
            <input inputMode="numeric" className="input min-h-[44px] tabular-nums" value={desde} onChange={(e) => setDesde(e.target.value.replace(/\D/g, ""))} placeholder="1001" />
          </Campo>
          <Campo titulo="Hasta">
            <input inputMode="numeric" className="input min-h-[44px] tabular-nums" value={hasta} onChange={(e) => setHasta(e.target.value.replace(/\D/g, ""))} placeholder="1040" />
          </Campo>
        </div>
      )}
      {como === "lista" && (
        <Campo titulo="Códigos (uno por línea)">
          <textarea className="input min-h-[120px] font-mono" value={lista} onChange={(e) => setLista(e.target.value)} placeholder={"1001\n1002\n1003"} />
        </Campo>
      )}
      {como === "sin" && (
        <Campo titulo="Cuántas">
          <input inputMode="numeric" className="input min-h-[44px] tabular-nums sm:max-w-[160px]" value={cantidad} onChange={(e) => setCantidad(e.target.value.replace(/\D/g, ""))} />
        </Campo>
      )}
      {vista && (
        <p data-vista-compra className="text-sm font-semibold text-ink">
          {vista}
        </p>
      )}

      <Errores errores={errores} />
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={enviando || n === 0} className="btn btn-primary min-h-[44px]">
          {enviando ? "Guardando…" : n === 0 ? "Agregar" : `Agregar ${n === 1 ? "cubierta" : `${n} cubiertas`}`}
        </button>
        <button type="button" onClick={onCancelar} className="btn btn-secondary min-h-[44px]">
          Cancelar
        </button>
      </div>
    </form>
  );
}

/** Editar una cubierta del stock: su código, modelo, estado, fecha, proveedor y observaciones. El recorrido no se toca. */
export function FormularioDeEdicionDeCubierta({
  c,
  existentes,
  onGuardar,
  onCancelar,
}: {
  c: CubiertaEnStock;
  existentes: string[];
  onGuardar: (cambios: Partial<Pick<CubiertaEnStock, "codigo" | "modeloId" | "estado" | "desde" | "proveedor" | "obs">> & { precioUsd: number | null; kmPrevios: number }) => Promise<void>;
  onCancelar: () => void;
}) {
  const modelos = useModelosActivos();
  const conPrecio = usePuedeEditarPrecios();
  const [codigo, setCodigo] = useState(c.codigo);
  const [modeloId, setModeloId] = useState(c.modeloId);
  const [estado, setEstado] = useState<"nueva" | "usada">(c.estado);
  const [fecha, setFecha] = useState(c.desde ?? hoyEnUruguay());
  const [proveedor, setProveedor] = useState(c.proveedor ?? "");
  const [obs, setObs] = useState(c.obs);
  const [precio, setPrecio] = useState(c.precioUsd == null ? "" : String(c.precioUsd).replace(".", ","));
  const [kmPrevios, setKmPrevios] = useState(c.kmPrevios ? String(c.kmPrevios) : "");
  const [errores, setErrores] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);

  async function guardar(e: FormEvent) {
    e.preventDefault();
    const datosDelForm = { modeloId, estado, fecha, proveedor, obs };
    const hallados = erroresDeCubiertas(datosDelForm, [codigo], existentes, [...modelos.map((m) => String(m.id)), c.modeloId]);
    const precioUsd = precioEscrito(precio);
    if (precioUsd === undefined) hallados.push("El precio tiene que ser un monto en dólares (por ejemplo 300 o 300,50).");
    if (kmPrevios !== "" && !esKmPrevios(kmPrevios)) hallados.push(MENSAJE_KM_PREVIOS);
    setErrores(hallados);
    if (hallados.length > 0) return;
    setEnviando(true);
    try {
      await onGuardar({ codigo, modeloId, estado, desde: fecha, proveedor: proveedor.trim() || undefined, obs, precioUsd: precioUsd ?? null, kmPrevios: Number(kmPrevios || 0) });
    } catch (err) {
      setErrores([mensajeDe(err, "No se pudo guardar.")]);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form onSubmit={guardar} className="panel space-y-4 p-4" aria-label="Editar cubierta">
      <div className="kicker">Editar cubierta</div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo titulo="Código (opcional)">
          <input className="input min-h-[44px]" value={codigo} onChange={(e) => setCodigo(e.target.value)} />
        </Campo>
        <Campo titulo="Modelo">
          <select className="input min-h-[44px]" value={modeloId} onChange={(e) => setModeloId(e.target.value)}>
            {modelos.map((m) => (
              <option key={m.id} value={String(m.id)}>
                {nombreYMedida(m.nombre, m.medida)}
              </option>
            ))}
            {!modelos.some((m) => String(m.id) === c.modeloId) && <option value={c.modeloId}>{c.modeloId}</option>}
          </select>
        </Campo>
        <Campo titulo="Estado">
          <select className="input min-h-[44px]" value={estado} onChange={(e) => setEstado(e.target.value as "nueva" | "usada")}>
            <option value="nueva">Nueva</option>
            <option value="usada">Usada</option>
          </select>
        </Campo>
        <Campo titulo="Fecha de compra">
          <input type="date" className="input min-h-[44px]" value={fecha} onChange={(e) => setFecha(e.target.value)} />
        </Campo>
        <Campo titulo="Proveedor (opcional)">
          <input className="input min-h-[44px]" value={proveedor} onChange={(e) => setProveedor(e.target.value)} />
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
      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={enviando} className="btn btn-primary min-h-[44px]">
          {enviando ? "Guardando…" : "Guardar cambios"}
        </button>
        <button type="button" onClick={onCancelar} className="btn btn-secondary min-h-[44px]">
          Cancelar
        </button>
      </div>
    </form>
  );
}
