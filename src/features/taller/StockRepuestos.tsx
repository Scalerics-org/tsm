import { useState } from "react";
import { mensajeDe } from "../../lib/api";
import { usePuedeCargarTaller } from "../../lib/auth";
import { fmtDate } from "../../lib/format";
import { CONDICIONES, MAX_NOMBRE, MAX_OBS, NOMBRE_DE_CONDICION, coincideConLaBusqueda, type CondicionDeRepuesto } from "@shared/taller/repuestos";
import { Campo, Errores } from "./CamposDeStock";
import { cargarRepuesto, useRepuestos, type RepuestoDeLaBase } from "./repuestos-api";
import { EditarRepuesto, MoverRepuesto } from "./RepuestosDialogos";

/**
 * La pestaña «Repuestos» de Stock: piezas sueltas con nombre libre, su cantidad, su condición (nueva, usada o reparada) y una
 * observación. Entran y salen; en una salida se puede decir para qué vehículo. Dar de alta algo que ya está (mismo nombre y condición) lo suma.
 */
export function StockRepuestos() {
  const datos = useRepuestos();
  const puede = usePuedeCargarTaller();
  const [buscar, setBuscar] = useState("");
  const [verAgotados, setVerAgotados] = useState(false);
  const [agregando, setAgregando] = useState(false);
  const [mover, setMover] = useState<null | { repuesto: RepuestoDeLaBase; tipo: "entra" | "sale" }>(null);
  const [editando, setEditando] = useState<RepuestoDeLaBase | null>(null);
  const [abierto, setAbierto] = useState<number | null>(null);
  if (!datos.listo) return <p className="text-sm text-ink/60">Cargando los repuestos…</p>;

  const visibles = datos.repuestos.filter((r) => coincideConLaBusqueda(r, buscar) && (verAgotados || r.existencia > 0 || buscar.trim() !== ""));
  const agotados = datos.repuestos.filter((r) => r.existencia === 0).length;

  return (
    <div data-stock-repuestos className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-prose text-sm text-ink/60">Piezas sueltas del taller. Si cargás una que ya está con la misma condición, se suma a la que hay.</p>
        {puede && (
          <button type="button" data-agregar-repuesto onClick={() => setAgregando(true)} className="btn btn-navy min-h-[44px]">
            + Agregar un repuesto
          </button>
        )}
      </div>

      {datos.error && <p className="border-l-4 border-l-st-redDot bg-st-redBg px-3 py-2 text-sm text-st-redTx">No se pudieron leer los repuestos. Recargá la página.</p>}
      {agregando && <FormularioDeAlta nombres={datos.repuestos.map((r) => r.nombre)} onListo={() => setAgregando(false)} />}

      <div className="flex flex-wrap items-center gap-3">
        <input data-buscar-repuesto type="search" className="input min-h-[44px] w-full sm:max-w-xs" placeholder="Buscar por nombre u observación" value={buscar} onChange={(e) => setBuscar(e.target.value)} />
        {agotados > 0 && (
          <label className="flex min-h-[44px] items-center gap-2 text-sm text-ink/70">
            <input type="checkbox" data-ver-agotados checked={verAgotados} onChange={(e) => setVerAgotados(e.target.checked)} />
            Ver los {agotados} sin existencias
          </label>
        )}
      </div>

      <section className="panel">
        {visibles.length === 0 ? (
          <p className="px-4 py-3 text-sm text-ink/50">{datos.repuestos.length === 0 ? "Todavía no hay repuestos cargados." : "No hay repuestos que coincidan."}</p>
        ) : (
          <ul className="divide-y divide-ink/10">
            {visibles.map((r) => (
              <li key={r.id} data-repuesto={r.id} className="px-4 py-3 text-sm">
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                  <div className="min-w-0">
                    <span className="font-semibold">{r.nombre}</span>
                    <span data-condicion={r.condicion} className="ml-2 border border-ink/25 px-1.5 py-0.5 text-xs uppercase tracking-wide text-ink/70">
                      {NOMBRE_DE_CONDICION[r.condicion]}
                    </span>
                    {r.obs && <span className="block text-xs text-ink/60">{r.obs}</span>}
                    <button type="button" data-historial={r.id} onClick={() => setAbierto(abierto === r.id ? null : r.id)} className="mt-1 text-xs underline">
                      {abierto === r.id ? "ocultar historial" : "historial"}
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span data-existencia className="font-cond text-2xl tabular-nums">
                      {r.existencia}
                    </span>
                    {puede && (
                      <>
                        <button type="button" data-entra onClick={() => setMover({ repuesto: r, tipo: "entra" })} className="btn btn-secondary min-h-[44px]">
                          Entra
                        </button>
                        <button type="button" data-sale disabled={r.existencia === 0} onClick={() => setMover({ repuesto: r, tipo: "sale" })} className="btn btn-secondary min-h-[44px]">
                          Sale
                        </button>
                        <button type="button" data-editar onClick={() => setEditando(r)} className="btn btn-secondary min-h-[44px]">
                          Corregir
                        </button>
                      </>
                    )}
                  </div>
                </div>
                {abierto === r.id && <Historial movimientos={datos.movimientos.filter((m) => m.repuesto_id === r.id)} />}
              </li>
            ))}
          </ul>
        )}
      </section>

      {mover && <MoverRepuesto datos={datos} repuesto={datos.repuestos.find((r) => r.id === mover.repuesto.id) ?? mover.repuesto} tipo={mover.tipo} onCerrar={() => setMover(null)} />}
      {editando && <EditarRepuesto repuesto={editando} onCerrar={() => setEditando(null)} />}
    </div>
  );
}

function Historial({ movimientos }: { movimientos: { id: number; fecha: string; cantidad: number; matricula: string | null; obs: string }[] }) {
  if (movimientos.length === 0) return <p className="mt-2 text-xs text-ink/50">Sin movimientos.</p>;
  return (
    <ul data-historial-de-repuesto className="mt-2 space-y-0.5 border-l-2 border-ink/15 pl-3 text-xs text-ink/70">
      {movimientos.map((m) => (
        <li key={m.id}>
          {fmtDate(m.fecha)} · <span className="font-semibold">{m.cantidad > 0 ? `entró ${m.cantidad}` : `salió ${-m.cantidad}`}</span>
          {m.matricula ? ` · para ${m.matricula}` : ""}
          {m.obs ? ` · ${m.obs}` : ""}
        </li>
      ))}
    </ul>
  );
}

function FormularioDeAlta({ nombres, onListo }: { nombres: string[]; onListo: () => void }) {
  const [nombre, setNombre] = useState("");
  const [condicion, setCondicion] = useState<CondicionDeRepuesto>("nueva");
  const [cantidad, setCantidad] = useState("1");
  const [obs, setObs] = useState("");
  const [errores, setErrores] = useState<string[]>([]);
  const [guardando, setGuardando] = useState(false);

  async function guardar() {
    const n = Number(cantidad);
    if (!nombre.trim()) return setErrores(["Falta el nombre del repuesto."]);
    if (!Number.isInteger(n) || n < 1) return setErrores(["La cantidad tiene que ser un número entero, de 1 para arriba."]);
    setGuardando(true);
    try {
      await cargarRepuesto({ nombre: nombre.trim(), condicion, cantidad: n, obs: obs.trim() || undefined });
      onListo();
    } catch (e) {
      setErrores([mensajeDe(e, "No se pudo cargar el repuesto.")]);
      setGuardando(false);
    }
  }

  return (
    <div className="panel grid gap-3 p-4 sm:grid-cols-4">
      <Campo titulo="Nombre">
        <input data-nombre-repuesto list="nombres-de-repuestos" className="input min-h-[44px]" value={nombre} maxLength={MAX_NOMBRE} onChange={(e) => setNombre(e.target.value)} />
        <datalist id="nombres-de-repuestos">
          {[...new Set(nombres)].map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
      </Campo>
      <Campo titulo="Condición">
        <select data-condicion-repuesto className="input min-h-[44px]" value={condicion} onChange={(e) => setCondicion(e.target.value as CondicionDeRepuesto)}>
          {CONDICIONES.map((c) => (
            <option key={c} value={c}>
              {NOMBRE_DE_CONDICION[c]}
            </option>
          ))}
        </select>
      </Campo>
      <Campo titulo="Cantidad">
        <input data-cantidad-alta-repuesto inputMode="numeric" className="input min-h-[44px] tabular-nums" value={cantidad} onChange={(e) => setCantidad(e.target.value.replace(/\D/g, ""))} />
      </Campo>
      <Campo titulo="Observación (opcional)">
        <input data-obs-repuesto className="input min-h-[44px]" value={obs} maxLength={MAX_OBS} onChange={(e) => setObs(e.target.value)} />
      </Campo>
      <div className="sm:col-span-4">
        <Errores errores={errores} />
      </div>
      <div className="flex flex-wrap gap-2 sm:col-span-4">
        <button type="button" data-guardar-repuesto disabled={guardando} onClick={() => void guardar()} className="btn btn-primary min-h-[44px]">
          Cargar al stock
        </button>
        <button type="button" onClick={onListo} className="btn btn-secondary min-h-[44px]">
          Cancelar
        </button>
      </div>
    </div>
  );
}
