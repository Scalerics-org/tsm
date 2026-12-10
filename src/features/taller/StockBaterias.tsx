import { useState } from "react";
import { Link } from "react-router-dom";
import { mensajeDe } from "../../lib/api";
import { usePuedeCargarTaller, usePuedeEditarPrecios, usePuedeVerPrecios } from "../../lib/auth";
import { fmtDate } from "../../lib/format";
import { hoyEnUruguay } from "@shared/vencimientos";
import { GARANTIA_POR_DEFECTO_MESES } from "@shared/taller/baterias";
import { COLOR_ESTADO } from "./VistaSuperior";
import { Campo, Errores } from "./CamposDeStock";
import { enLaDireccion } from "./datos";
import { cargarBaterias, crearModeloDeBateria, useBaterias } from "./baterias-api";
import { garantiaDe, nombreDelModelo, textoDeGarantia, type BateriaDeLaBase } from "./baterias-vista";
import { SacarBateria } from "./BateriasDialogos";

/**
 * La pestaña «Baterías» de Stock: los modelos (marca, amperes, garantía), las que hay en stock con su fecha de compra y su garantía,
 * y dónde está puesta cada una de las demás. El precio sólo lo ven admin, mecánico y lector (el servidor ni se lo manda al encargado).
 */
export function StockBaterias() {
  const datos = useBaterias();
  const puede = usePuedeCargarTaller();
  const verPrecios = usePuedeVerPrecios();
  const [formulario, setFormulario] = useState<null | "modelo" | "baterias">(null);
  const [aDarDeBaja, setADarDeBaja] = useState<BateriaDeLaBase | null>(null);
  if (!datos.listo) return <p className="text-sm text-ink/60">Cargando las baterías…</p>;
  const hoy = hoyEnUruguay();
  const stock = datos.baterias.filter((b) => b.estado === "stock");
  const puestas = datos.baterias.filter((b) => b.estado === "puesta");
  const deBaja = datos.baterias.filter((b) => b.estado === "baja");

  return (
    <div data-stock-baterias className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-prose text-sm text-ink/60">Los modelos de batería, las que hay en el depósito y dónde está puesta cada una. La garantía cuenta desde la compra; avisa en ámbar a los 2 meses de vencer.</p>
        {puede && (
          <div className="flex flex-wrap gap-2">
            <button type="button" data-agregar-modelo-bateria onClick={() => setFormulario("modelo")} className="btn btn-secondary min-h-[44px]">
              + Modelo
            </button>
            <button type="button" data-cargar-baterias onClick={() => setFormulario("baterias")} disabled={datos.modelos.length === 0} className="btn btn-navy min-h-[44px]">
              + Cargar baterías
            </button>
          </div>
        )}
      </div>

      {formulario === "modelo" && <FormularioDeModelo onListo={() => setFormulario(null)} />}
      {formulario === "baterias" && <FormularioDeAlta onListo={() => setFormulario(null)} />}

      <section className="panel">
        <h3 className="border-b border-ink/10 px-4 py-2.5 font-cond text-lg">Modelos</h3>
        {datos.modelos.length === 0 ? (
          <p className="px-4 py-3 text-sm text-ink/50">Todavía no hay modelos cargados.</p>
        ) : (
          <ul className="divide-y divide-ink/10">
            {datos.modelos.map((m) => (
              <li key={m.id} data-modelo-bateria={m.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                <span className="font-semibold">{nombreDelModelo(m)}</span>
                <span className="text-ink/65">
                  garantía {m.garantia_meses} meses · en stock {stock.filter((b) => b.modelo_id === m.id).length} · puestas {puestas.filter((b) => b.modelo_id === m.id).length}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel" data-baterias-en-stock>
        <h3 className="border-b border-ink/10 px-4 py-2.5 font-cond text-lg">En stock ({stock.length})</h3>
        {stock.length === 0 ? (
          <p className="px-4 py-3 text-sm text-ink/50">No hay baterías en el depósito.</p>
        ) : (
          <ul className="divide-y divide-ink/10">
            {stock.map((b) => {
              const g = garantiaDe(datos, b, null, hoy);
              return (
                <li key={b.id} data-bateria-en-stock={b.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5 text-sm">
                  <div className="min-w-0">
                    <span className="font-semibold">{nombreDelModelo(datos.modelos.find((m) => m.id === b.modelo_id))}</span>
                    {b.codigo && <span className="ml-2 text-ink/65">{b.codigo}</span>}
                    <span className="block text-xs text-ink/55">
                      {b.fecha_compra ? `Comprada el ${fmtDate(b.fecha_compra)}` : "Sin fecha de compra"}
                      {b.proveedor ? ` · ${b.proveedor}` : ""}
                      {verPrecios && b.precio_usd != null ? ` · US$ ${b.precio_usd.toLocaleString("es-UY")}` : ""}
                    </span>
                    {g && (
                      <span data-garantia={g.estado} className="block text-xs font-semibold" style={{ color: COLOR_ESTADO[g.estado] }}>
                        {textoDeGarantia(g, hoy, fmtDate)}
                      </span>
                    )}
                  </div>
                  {puede && (
                    <button type="button" data-dar-de-baja onClick={() => setADarDeBaja(b)} className="btn btn-secondary min-h-[44px]">
                      Dar de baja
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {puestas.length > 0 && (
        <section className="panel">
          <h3 className="border-b border-ink/10 px-4 py-2.5 font-cond text-lg">Puestas ({puestas.length})</h3>
          <ul className="divide-y divide-ink/10">
            {puestas.map((b) => {
              const p = datos.puestas.find((x) => x.bateria_id === b.id && x.hasta == null);
              const v = p ? datos.vehiculos.find((x) => x.id === p.truck_id) : undefined;
              const g = garantiaDe(datos, b, p?.desde ?? null, hoy);
              return (
                <li key={b.id} className="px-4 py-2.5 text-sm">
                  <span className="font-semibold">{nombreDelModelo(datos.modelos.find((m) => m.id === b.modelo_id))}</span>
                  {b.codigo && <span className="ml-2 text-ink/65">{b.codigo}</span>}
                  {v && p && (
                    <span className="block text-xs text-ink/60">
                      En{" "}
                      <Link to={`/panel/taller/${enLaDireccion(v.plate)}?tab=baterias`} className="font-semibold underline">
                        {v.plate}
                      </Link>{" "}
                      · posición {p.posicion} · desde el {fmtDate(p.desde)}
                    </span>
                  )}
                  {g && g.estado !== "verde" && (
                    <span className="block text-xs font-semibold" style={{ color: COLOR_ESTADO[g.estado] }}>
                      {textoDeGarantia(g, hoy, fmtDate)}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {deBaja.length > 0 && <p className="text-xs text-ink/50">{deBaja.length} {deBaja.length === 1 ? "batería dada de baja" : "baterías dadas de baja"} (la historia queda en la ficha de cada vehículo).</p>}
      {aDarDeBaja && <SacarBateria datos={datos} bateria={aDarDeBaja} soloBaja onCerrar={() => setADarDeBaja(null)} />}
    </div>
  );
}

function FormularioDeModelo({ onListo }: { onListo: () => void }) {
  const [marca, setMarca] = useState("");
  const [modelo, setModelo] = useState("");
  const [amperes, setAmperes] = useState("");
  const [garantia, setGarantia] = useState(String(GARANTIA_POR_DEFECTO_MESES));
  const [errores, setErrores] = useState<string[]>([]);
  const [guardando, setGuardando] = useState(false);
  async function guardar() {
    const a = Number(amperes);
    const g = Number(garantia);
    if (!marca.trim()) return setErrores(["Falta la marca."]);
    if (!Number.isInteger(a) || a <= 0) return setErrores(["Los amperes tienen que ser un número entero (por ejemplo 180)."]);
    if (!Number.isInteger(g) || g < 1) return setErrores(["La garantía son meses, por ejemplo 18."]);
    setGuardando(true);
    try {
      await crearModeloDeBateria({ marca: marca.trim(), modelo: modelo.trim(), amperes: a, garantia_meses: g });
      onListo();
    } catch (e) {
      setErrores([mensajeDe(e, "No se pudo guardar el modelo.")]);
      setGuardando(false);
    }
  }
  return (
    <div className="panel grid gap-3 p-4 sm:grid-cols-4">
      <Campo titulo="Marca">
        <input data-marca className="input min-h-[44px]" value={marca} maxLength={40} onChange={(e) => setMarca(e.target.value)} />
      </Campo>
      <Campo titulo="Modelo (opcional)">
        <input data-modelo className="input min-h-[44px]" value={modelo} maxLength={40} onChange={(e) => setModelo(e.target.value)} />
      </Campo>
      <Campo titulo="Amperes">
        <input data-amperes inputMode="numeric" className="input min-h-[44px] tabular-nums" value={amperes} onChange={(e) => setAmperes(e.target.value.replace(/\D/g, ""))} />
      </Campo>
      <Campo titulo="Garantía (meses)">
        <input data-garantia-meses inputMode="numeric" className="input min-h-[44px] tabular-nums" value={garantia} onChange={(e) => setGarantia(e.target.value.replace(/\D/g, ""))} />
      </Campo>
      <div className="sm:col-span-4">
        <Errores errores={errores} />
      </div>
      <div className="flex flex-wrap gap-2 sm:col-span-4">
        <button type="button" data-guardar-modelo-bateria disabled={guardando} onClick={() => void guardar()} className="btn btn-primary min-h-[44px]">
          Guardar el modelo
        </button>
        <button type="button" onClick={onListo} className="btn btn-secondary min-h-[44px]">
          Cancelar
        </button>
      </div>
    </div>
  );
}

function FormularioDeAlta({ onListo }: { onListo: () => void }) {
  const { modelos } = useBaterias();
  const editaPrecio = usePuedeEditarPrecios();
  const [modeloId, setModeloId] = useState(modelos.find((m) => m.activo)?.id ?? 0);
  const [cantidad, setCantidad] = useState("1");
  const [codigo, setCodigo] = useState("");
  const [fecha, setFecha] = useState(hoyEnUruguay());
  const [proveedor, setProveedor] = useState("");
  const [precio, setPrecio] = useState("");
  const [errores, setErrores] = useState<string[]>([]);
  const [guardando, setGuardando] = useState(false);
  async function guardar() {
    const n = Number(cantidad);
    if (!Number.isInteger(n) || n < 1) return setErrores(["Poné cuántas baterías son."]);
    if (codigo.trim() && n > 1) return setErrores(["Un código es de una sola batería: cargalas de a una si tienen código."]);
    setGuardando(true);
    try {
      await cargarBaterias({
        modelo_id: modeloId,
        cantidad: n,
        codigo: codigo.trim() || undefined,
        fecha_compra: fecha || undefined,
        proveedor: proveedor.trim() || undefined,
        precio_usd: editaPrecio && precio.trim() ? Number(precio.replace(",", ".")) : undefined,
      });
      onListo();
    } catch (e) {
      setErrores([mensajeDe(e, "No se pudieron cargar.")]);
      setGuardando(false);
    }
  }
  return (
    <div className="panel grid gap-3 p-4 sm:grid-cols-3">
      <Campo titulo="Modelo">
        <select data-modelo-de-alta className="input min-h-[44px]" value={modeloId} onChange={(e) => setModeloId(Number(e.target.value))}>
          {modelos.filter((m) => m.activo).map((m) => (
            <option key={m.id} value={m.id}>
              {nombreDelModelo(m)}
            </option>
          ))}
        </select>
      </Campo>
      <Campo titulo="Cuántas">
        <input data-cantidad-de-alta inputMode="numeric" className="input min-h-[44px] tabular-nums" value={cantidad} onChange={(e) => setCantidad(e.target.value.replace(/\D/g, ""))} />
      </Campo>
      <Campo titulo="Código (opcional, de una sola)">
        <input data-codigo-bateria className="input min-h-[44px]" value={codigo} maxLength={40} onChange={(e) => setCodigo(e.target.value)} />
      </Campo>
      <Campo titulo="Fecha de compra">
        <input type="date" data-fecha-compra className="input min-h-[44px]" value={fecha} max={hoyEnUruguay()} onChange={(e) => setFecha(e.target.value)} />
      </Campo>
      <Campo titulo="Proveedor (opcional)">
        <input data-proveedor className="input min-h-[44px]" value={proveedor} maxLength={80} onChange={(e) => setProveedor(e.target.value)} />
      </Campo>
      {editaPrecio && (
        <Campo titulo="Precio US$ de cada una (opcional)">
          <input data-precio-bateria inputMode="decimal" className="input min-h-[44px] tabular-nums" value={precio} onChange={(e) => setPrecio(e.target.value.replace(/[^\d.,]/g, ""))} />
        </Campo>
      )}
      <div className="sm:col-span-3">
        <Errores errores={errores} />
      </div>
      <div className="flex flex-wrap gap-2 sm:col-span-3">
        <button type="button" data-guardar-baterias disabled={guardando || modeloId === 0} onClick={() => void guardar()} className="btn btn-primary min-h-[44px]">
          Cargar al stock
        </button>
        <button type="button" onClick={onListo} className="btn btn-secondary min-h-[44px]">
          Cancelar
        </button>
      </div>
    </div>
  );
}
