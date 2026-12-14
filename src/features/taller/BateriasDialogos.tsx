import { useState } from "react";
import { mensajeDe } from "../../lib/api";
import { usePuedeEditarPrecios } from "../../lib/auth";
import { precioEscrito } from "@shared/taller/costo-por-km";
import { fmtDate } from "../../lib/format";
import { hoyEnUruguay } from "@shared/vencimientos";
import { BATERIAS_MAX_POR_VEHICULO, GARANTIA_POR_DEFECTO_MESES } from "@shared/taller/baterias";
import { Dialogo } from "./Dialogo";
import { Campo, Errores } from "./CamposDeStock";
import { useFlotaSiHay } from "./FlotaReal";
import { useServices } from "./services-api";
import { cambiarCantidadDeBaterias, cargarBateriaYaPuesta, darDeBajaLaBateria, ponerBateria, sacarBateria } from "./baterias-api";
import { nombreDelModelo, type BateriaDeLaBase, type DatosDeBaterias } from "./baterias-vista";

/** Los diálogos de las baterías: poner una en un vehículo, sacarla o darla de baja, y cambiar cuántas lleva. */

const OTRO = "otro";

/** Quién o qué chofer: de la lista, o escrito (a veces el vendedor de Montevideo las deja puestas). */
function PersonaElegida({ titulo, opciones, valor, texto, onValor, onTexto, dato }: { titulo: string; opciones: { id: number; nombre: string }[]; valor: string; texto: string; onValor: (v: string) => void; onTexto: (t: string) => void; dato: string }) {
  return (
    <Campo titulo={titulo}>
      <select data-persona={dato} className="input min-h-[44px]" value={valor} onChange={(e) => onValor(e.target.value)}>
        <option value="">— sin decir —</option>
        {opciones.map((o) => (
          <option key={o.id} value={o.id}>
            {o.nombre}
          </option>
        ))}
        <option value={OTRO}>Otro (escribirlo)</option>
      </select>
      {valor === OTRO && <input data-persona-texto={dato} className="input mt-2 min-h-[44px]" value={texto} maxLength={80} onChange={(e) => onTexto(e.target.value)} placeholder="Nombre" />}
    </Campo>
  );
}

const comoPedido = (valor: string, texto: string): { id?: number; texto?: string } => (valor === OTRO ? (texto.trim() ? { texto: texto.trim() } : {}) : valor ? { id: Number(valor) } : {});

export function PonerBateria({ datos, truckId, posicion, patente, onCerrar }: { datos: DatosDeBaterias; truckId: number; posicion: number; patente: string; onCerrar: () => void }) {
  const stock = datos.baterias.filter((b) => b.estado === "stock");
  const { mecanicos } = useServices();
  const choferes = useFlotaSiHay()?.choferesConId ?? [];
  const [bateriaId, setBateriaId] = useState(stock[0]?.id ?? 0);
  // Sin stock, lo normal es cargar la que ya está puesta (Raúl, 14/12): viene elegida y el aviso rojo no aparece.
  const [modo, setModo] = useState<"stock" | "ya">(stock.length === 0 ? "ya" : "stock");
  const editaPrecios = usePuedeEditarPrecios();
  const ya = useCargaYaPuesta(datos);
  const [fecha, setFecha] = useState(hoyEnUruguay());
  const [donde, setDonde] = useState("Taller");
  const [mecanico, setMecanico] = useState("");
  const [mecanicoTexto, setMecanicoTexto] = useState("");
  const [chofer, setChofer] = useState("");
  const [choferTexto, setChoferTexto] = useState("");
  const [errores, setErrores] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);

  const guardar = async () => {
    if (modo === "ya") {
      const m = comoPedido(mecanico, mecanicoTexto);
      const c = comoPedido(chofer, choferTexto);
      const resultado = ya.pedido(editaPrecios);
      if (typeof resultado === "string") return setErrores([resultado]);
      setEnviando(true);
      try {
        await cargarBateriaYaPuesta({ ...resultado, truck_id: truckId, posicion, fecha, donde: donde.trim(), mecanico_id: m.id, mecanico_texto: m.texto, driver_id: c.id, chofer_texto: c.texto });
        onCerrar();
      } catch (e) {
        setErrores([mensajeDe(e, "No se pudo cargar la batería.")]);
      } finally {
        setEnviando(false);
      }
      return;
    }
    const elegida = stock.find((b) => b.id === bateriaId);
    if (!elegida) return setErrores(["No hay baterías en stock: cargá una desde Stock → Baterías."]);
    const m = comoPedido(mecanico, mecanicoTexto);
    const c = comoPedido(chofer, choferTexto);
    setEnviando(true);
    try {
      await ponerBateria({
        bateria_id: elegida.id,
        version: elegida.version,
        truck_id: truckId,
        posicion,
        fecha,
        donde: donde.trim(),
        mecanico_id: m.id,
        mecanico_texto: m.texto,
        driver_id: c.id,
        chofer_texto: c.texto,
      });
      onCerrar();
    } catch (e) {
      setErrores([mensajeDe(e, "No se pudo poner la batería.")]);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialogo titulo={`Poner una batería · ${patente} · posición ${posicion}`} onCerrar={onCerrar}>
      <div className="space-y-4">
        <div role="radiogroup" aria-label="De dónde sale la batería" className="flex flex-wrap gap-2">
          {([["stock", "Elegir del stock"], ["ya", "Cargar una que ya está puesta"]] as const).map(([m, t]) => (
            <button key={m} type="button" role="radio" aria-checked={modo === m} data-modo={m} onClick={() => setModo(m)} className={`min-h-[44px] border px-3 font-cond text-sm font-semibold uppercase tracking-[0.06em] ${modo === m ? "border-brand bg-brand-100 text-ink" : "border-ink/25 bg-white text-ink/70"}`}>
              {t}
            </button>
          ))}
        </div>
        {modo === "ya" ? (
          <CamposDeYaPuesta datos={datos} ya={ya} editaPrecios={editaPrecios} />
        ) : stock.length === 0 ? (
          <p data-sin-stock className="border-l-4 border-l-st-amberDot bg-st-amberBg px-3 py-2 text-sm text-st-amberTx">No hay baterías en stock. Elegí «Cargar una que ya está puesta» o cargalas en Stock → Baterías.</p>
        ) : (
          <Campo titulo="Batería del stock">
            <select data-bateria className="input min-h-[44px]" value={bateriaId} onChange={(e) => setBateriaId(Number(e.target.value))}>
              {stock.map((b) => (
                <option key={b.id} value={b.id}>
                  {nombreDelModelo(datos.modelos.find((m) => m.id === b.modelo_id))}
                  {b.codigo ? ` · ${b.codigo}` : ""}
                  {b.fecha_compra ? ` · comprada ${fmtDate(b.fecha_compra)}` : ""}
                </option>
              ))}
            </select>
          </Campo>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo titulo="Fecha de colocación">
            <input type="date" data-fecha className="input min-h-[44px]" value={fecha} max={hoyEnUruguay()} onChange={(e) => setFecha(e.target.value)} />
          </Campo>
          <Campo titulo="Dónde (el taller, o por ejemplo «vendedor Montevideo»)">
            <input data-donde className="input min-h-[44px]" value={donde} maxLength={80} onChange={(e) => setDonde(e.target.value)} />
          </Campo>
          <PersonaElegida dato="mecanico" titulo="Quién la puso" opciones={mecanicos.filter((m) => m.activo).map((m) => ({ id: m.id, nombre: m.nombre }))} valor={mecanico} texto={mecanicoTexto} onValor={setMecanico} onTexto={setMecanicoTexto} />
          <PersonaElegida dato="chofer" titulo="Chofer que está" opciones={choferes.map((c) => ({ id: c.id, nombre: c.name }))} valor={chofer} texto={choferTexto} onValor={setChofer} onTexto={setChoferTexto} />
        </div>
        <Errores errores={errores} />
        <div className="flex flex-wrap gap-2">
          <button type="button" data-guardar-puesta onClick={() => void guardar()} disabled={enviando || (modo === "stock" && stock.length === 0)} className="btn btn-primary min-h-[48px]">
            {enviando ? "Guardando…" : modo === "ya" ? "Cargar la batería" : "Poner la batería"}
          </button>
          <button type="button" onClick={onCerrar} className="btn btn-secondary min-h-[48px]">
            Cancelar
          </button>
        </div>
      </div>
    </Dialogo>
  );
}

/** Lo que se pide de más cuando la batería ya está puesta: el modelo (de la lista o uno nuevo), el código, la compra y el precio. */
function useCargaYaPuesta(datos: DatosDeBaterias) {
  const modelos = datos.modelos.filter((m) => m.activo === 1);
  const [modeloId, setModeloId] = useState<string>(modelos[0] ? String(modelos[0].id) : "nuevo");
  const [marca, setMarca] = useState("");
  const [modeloTexto, setModeloTexto] = useState("");
  const [amperes, setAmperes] = useState("");
  const [garantia, setGarantia] = useState(String(GARANTIA_POR_DEFECTO_MESES));
  const [codigo, setCodigo] = useState("");
  const [compra, setCompra] = useState("");
  const [precio, setPrecio] = useState("");
  const pedido = (editaPrecios: boolean) => {
    const p = editaPrecios ? precioEscrito(precio) : null;
    if (p === undefined) return "El precio tiene que ser un número de dólares (por ejemplo 210).";
    const comun = { ...(codigo.trim() ? { codigo: codigo.trim() } : {}), ...(compra ? { fecha_compra: compra } : {}), ...(p != null ? { precio_usd: p } : {}) };
    if (modeloId !== "nuevo") return { modelo_id: Number(modeloId), ...comun };
    const a = Number(amperes);
    const g = Number(garantia);
    if (!marca.trim()) return "Falta la marca del modelo.";
    if (!Number.isInteger(a) || a < 1) return "Los amperes tienen que ser un número entero (por ejemplo 180).";
    if (!Number.isInteger(g) || g < 1 || g > 120) return "La garantía tiene que ser de 1 a 120 meses.";
    return { modelo_nuevo: { marca: marca.trim(), modelo: modeloTexto.trim(), amperes: a, garantia_meses: g }, ...comun };
  };
  return { modelos, modeloId, setModeloId, marca, setMarca, modeloTexto, setModeloTexto, amperes, setAmperes, garantia, setGarantia, codigo, setCodigo, compra, setCompra, precio, setPrecio, pedido };
}

function CamposDeYaPuesta({ datos, ya, editaPrecios }: { datos: DatosDeBaterias; ya: ReturnType<typeof useCargaYaPuesta>; editaPrecios: boolean }) {
  void datos;
  return (
    <div data-ya-puesta className="grid gap-3 sm:grid-cols-2">
      <Campo titulo="Modelo">
        <select data-modelo className="input min-h-[44px]" value={ya.modeloId} onChange={(e) => ya.setModeloId(e.target.value)}>
          {ya.modelos.map((m) => (
            <option key={m.id} value={m.id}>
              {nombreDelModelo(m)}
            </option>
          ))}
          <option value="nuevo">Otro modelo (cargarlo ahora)</option>
        </select>
      </Campo>
      {ya.modeloId === "nuevo" && (
        <>
          <Campo titulo="Marca">
            <input data-modelo-marca className="input min-h-[44px]" value={ya.marca} maxLength={40} onChange={(e) => ya.setMarca(e.target.value)} />
          </Campo>
          <Campo titulo="Modelo (opcional)">
            <input data-modelo-nombre className="input min-h-[44px]" value={ya.modeloTexto} maxLength={40} onChange={(e) => ya.setModeloTexto(e.target.value)} />
          </Campo>
          <Campo titulo="Amperes">
            <input data-modelo-amperes inputMode="numeric" className="input min-h-[44px] tabular-nums" value={ya.amperes} onChange={(e) => ya.setAmperes(e.target.value.replace(/\D/g, ""))} />
          </Campo>
          <Campo titulo="Garantía (meses)">
            <input data-modelo-garantia inputMode="numeric" className="input min-h-[44px] tabular-nums" value={ya.garantia} onChange={(e) => ya.setGarantia(e.target.value.replace(/\D/g, ""))} />
          </Campo>
        </>
      )}
      <Campo titulo="Código (opcional)">
        <input data-codigo className="input min-h-[44px]" value={ya.codigo} maxLength={40} onChange={(e) => ya.setCodigo(e.target.value)} />
      </Campo>
      <Campo titulo="Fecha de compra (opcional: si no, la garantía cuenta desde la colocación)">
        <input type="date" data-fecha-compra className="input min-h-[44px]" value={ya.compra} max={hoyEnUruguay()} onChange={(e) => ya.setCompra(e.target.value)} />
      </Campo>
      {editaPrecios && (
        <Campo titulo="Precio US$ (opcional)">
          <input data-precio inputMode="decimal" className="input min-h-[44px] tabular-nums" value={ya.precio} onChange={(e) => ya.setPrecio(e.target.value.replace(/[^\d.,]/g, ""))} />
        </Campo>
      )}
    </div>
  );
}

/** Sacar una batería puesta (a stock o de baja), o dar de baja una de stock (`soloBaja`). La baja pide el motivo. */
export function SacarBateria({ datos, bateria, soloBaja, onCerrar }: { datos: DatosDeBaterias; bateria: BateriaDeLaBase; soloBaja: boolean; onCerrar: () => void }) {
  const [destino, setDestino] = useState<"stock" | "baja">(soloBaja ? "baja" : "stock");
  const [fecha, setFecha] = useState(hoyEnUruguay());
  const [motivo, setMotivo] = useState("");
  const [errores, setErrores] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);
  const modelo = nombreDelModelo(datos.modelos.find((m) => m.id === bateria.modelo_id));

  const guardar = async () => {
    if (destino === "baja" && !motivo.trim()) return setErrores(["Contá por qué se da de baja (por ejemplo «se rompió en garantía»)."]);
    setEnviando(true);
    try {
      const p = { bateria_id: bateria.id, version: bateria.version, fecha, motivo: motivo.trim() };
      await (destino === "baja" ? darDeBajaLaBateria(p) : sacarBateria(p));
      onCerrar();
    } catch (e) {
      setErrores([mensajeDe(e, "No se pudo guardar.")]);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <Dialogo titulo={soloBaja ? "Dar de baja una batería" : "Sacar la batería"} onCerrar={onCerrar}>
      <div className="space-y-4">
        <p className="text-sm text-ink/70">
          {modelo}
          {bateria.codigo ? ` · ${bateria.codigo}` : ""}
        </p>
        {!soloBaja && (
          <div role="radiogroup" aria-label="A dónde va" className="flex flex-wrap gap-2">
            {(["stock", "baja"] as const).map((d) => (
              <button key={d} type="button" role="radio" aria-checked={destino === d} data-destino={d} onClick={() => setDestino(d)} className={`min-h-[44px] border px-4 font-cond text-sm font-semibold uppercase tracking-[0.06em] ${destino === d ? "border-brand bg-brand-100 text-ink" : "border-ink/25 bg-white text-ink/70"}`}>
                {d === "stock" ? "Volver a stock" : "Dar de baja"}
              </button>
            ))}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo titulo="Fecha">
            <input type="date" data-fecha className="input min-h-[44px]" value={fecha} max={hoyEnUruguay()} onChange={(e) => setFecha(e.target.value)} />
          </Campo>
          <Campo titulo={destino === "baja" ? "Motivo (obligatorio)" : "Motivo (opcional)"}>
            <input data-motivo className="input min-h-[44px]" value={motivo} maxLength={200} onChange={(e) => setMotivo(e.target.value)} placeholder={destino === "baja" ? "se rompió en garantía" : ""} />
          </Campo>
        </div>
        <Errores errores={errores} />
        <div className="flex flex-wrap gap-2">
          <button type="button" data-guardar-salida onClick={() => void guardar()} disabled={enviando} className="btn btn-primary min-h-[48px]">
            {enviando ? "Guardando…" : destino === "baja" ? "Dar de baja" : "Sacar a stock"}
          </button>
          <button type="button" onClick={onCerrar} className="btn btn-secondary min-h-[48px]">
            Cancelar
          </button>
        </div>
      </div>
    </Dialogo>
  );
}

/** Cuántas baterías lleva el vehículo (0 a 4): los camiones 2 y los remolques 0 hasta que se diga otra cosa. */
export function CantidadDeBaterias({ truckId, patente, actual, onCerrar }: { truckId: number; patente: string; actual: number; onCerrar: () => void }) {
  const [n, setN] = useState(actual);
  const [errores, setErrores] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);
  const guardar = async () => {
    setEnviando(true);
    try {
      await cambiarCantidadDeBaterias(truckId, n);
      onCerrar();
    } catch (e) {
      setErrores([mensajeDe(e, "No se pudo guardar.")]);
    } finally {
      setEnviando(false);
    }
  };
  return (
    <Dialogo titulo={`Baterías de ${patente}`} onCerrar={onCerrar}>
      <div className="space-y-4">
        <p className="text-sm text-ink/65">Cuántas baterías lleva este vehículo. Los remolques frigoríficos llevan una; los demás, ninguna.</p>
        <div role="radiogroup" aria-label="Cuántas lleva" className="flex flex-wrap gap-2">
          {Array.from({ length: BATERIAS_MAX_POR_VEHICULO + 1 }, (_, i) => i).map((i) => (
            <button key={i} type="button" role="radio" aria-checked={n === i} data-cantidad={i} onClick={() => setN(i)} className={`min-h-[44px] min-w-[44px] border font-cond text-lg font-semibold ${n === i ? "border-brand bg-brand-100 text-ink" : "border-ink/25 bg-white text-ink/70"}`}>
              {i}
            </button>
          ))}
        </div>
        <Errores errores={errores} />
        <div className="flex flex-wrap gap-2">
          <button type="button" data-guardar-cantidad onClick={() => void guardar()} disabled={enviando || n === actual} className="btn btn-primary min-h-[48px]">
            {enviando ? "Guardando…" : "Guardar"}
          </button>
          <button type="button" onClick={onCerrar} className="btn btn-secondary min-h-[48px]">
            Cancelar
          </button>
        </div>
      </div>
    </Dialogo>
  );
}
