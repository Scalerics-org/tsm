import { useState } from "react";
import { mensajeDe } from "../../lib/api";
import { fmtDate } from "../../lib/format";
import { hoyEnUruguay } from "@shared/vencimientos";
import { BATERIAS_MAX_POR_VEHICULO } from "@shared/taller/baterias";
import { Dialogo } from "./Dialogo";
import { Campo, Errores } from "./CamposDeStock";
import { useFlotaSiHay } from "./FlotaReal";
import { useServices } from "./services-api";
import { cambiarCantidadDeBaterias, darDeBajaLaBateria, ponerBateria, sacarBateria } from "./baterias-api";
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
  const [fecha, setFecha] = useState(hoyEnUruguay());
  const [donde, setDonde] = useState("Taller");
  const [mecanico, setMecanico] = useState("");
  const [mecanicoTexto, setMecanicoTexto] = useState("");
  const [chofer, setChofer] = useState("");
  const [choferTexto, setChoferTexto] = useState("");
  const [errores, setErrores] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);

  const guardar = async () => {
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
        {stock.length === 0 ? (
          <p data-sin-stock className="border-l-4 border-l-st-amberDot bg-st-amberBg px-3 py-2 text-sm text-st-amberTx">No hay baterías en stock. Cargalas primero en Stock → Baterías.</p>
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
          <button type="button" data-guardar-puesta onClick={() => void guardar()} disabled={enviando || stock.length === 0} className="btn btn-primary min-h-[48px]">
            {enviando ? "Guardando…" : "Poner la batería"}
          </button>
          <button type="button" onClick={onCerrar} className="btn btn-secondary min-h-[48px]">
            Cancelar
          </button>
        </div>
      </div>
    </Dialogo>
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
