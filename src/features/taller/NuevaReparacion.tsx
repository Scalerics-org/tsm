import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Corners } from "../../components/ui";
import { mensajeDe } from "../../lib/api";
import { enLaDireccion } from "./datos";
import { hoyEnUruguay } from "@shared/vencimientos";
import { useFlota } from "./FlotaReal";
import { CampoMecanicos, mismoNombre } from "./CampoMecanicos";
import { crearMecanico, crearServiceEnLaBase, useServices } from "./services-api";
import { recargarRepuestos, useRepuestos } from "./repuestos-api";
import { PLANTILLA_DE_COMPONENTES, type IdDeComponente } from "@shared/taller/componentes";
import { ACCIONES_DE_REPARACION, PIEZA_OTROS, TRABAJOS_COMUNES, cantidadDeRepuestos, faltaEnElRenglon, itemsDeRenglones, piezasParaElegir, renglonDeTrabajo, renglonEnBlanco, renglonVacio, type Renglon } from "@shared/taller/mecanica";
import type { Vehiculo } from "@shared/taller/tipos";

const esComponenteConPlanilla = (id: string): id is IdDeComponente => id in PLANTILLA_DE_COMPONENTES;

/**
 * «Nueva reparación»: el formulario corto de Raúl, sin el paso de tipos de service. Una reparación es un service sin tipo (no cuenta
 * para el próximo service) con sus renglones: pieza del componente y qué se le hizo. «2 barras: 1 reparada y 1 nueva» son 2 renglones.
 */
export function NuevaReparacion({ vehiculo }: { vehiculo: Vehiculo }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { mecanicos } = useServices();
  const { choferes, choferesConId } = useFlota();
  const { repuestos } = useRepuestos();
  const conExistencia = repuestos.filter((r) => r.existencia > 0);
  const componentes = vehiculo.componentes.filter((c) => esComponenteConPlanilla(c.id));
  const pedido = params.get("comp");
  const inicial = componentes.find((c) => c.id === pedido)?.id ?? "";
  const esHoras = vehiculo.unidad === "h";

  const [fecha, setFecha] = useState(hoyEnUruguay());
  const [km, setKm] = useState(vehiculo.kmSinDato ? "" : String(vehiculo.km));
  const [renglones, setRenglones] = useState<Renglon[]>([renglonVacio(inicial as IdDeComponente | "")]);
  const [mecanico, setMecanico] = useState("");
  const [nombres, setNombres] = useState<string[]>([]);
  const [sumar, setSumar] = useState(false);
  const [chofer, setChofer] = useState(vehiculo.choferAsignado);
  const [obs, setObs] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  const kmNumero = Number(km.replace(",", "."));
  const cambiar = (i: number, parcial: Partial<Renglon>) => setRenglones((rs) => rs.map((r, k) => (k === i ? { ...r, ...parcial } : r)));
  // Un atajo (Soldadura, Herrería) agrega un trabajo con la descripción hecha; si el último renglón está en blanco, lo reemplaza.
  const agregarTrabajo = (descripcion: string) =>
    setRenglones((rs) => (rs.length > 0 && renglonEnBlanco(rs[rs.length - 1]) ? [...rs.slice(0, -1), renglonDeTrabajo(descripcion)] : [...rs, renglonDeTrabajo(descripcion)]));
  const faltas = [
    !fecha && "la fecha",
    (!(kmNumero >= 0) || km.trim() === "") && (esHoras ? "las horas" : "los km"),
    ...renglones.map((r, i) => {
      const f = faltaEnElRenglon(r);
      return f && `${f} del renglón ${i + 1}`;
    }),
  ].filter(Boolean) as string[];
  // Lo que la reparación saca de cada repuesto no puede pasar de lo que hay (el servidor lo vuelve a comprobar y, si no alcanza, no guarda nada).
  const pedidos = new Map<number, number>();
  for (const r of renglones) if (r.accion === "nuevo" && r.repuestoId != null) pedidos.set(r.repuestoId, (pedidos.get(r.repuestoId) ?? 0) + (cantidadDeRepuestos(r.repuestoCant) ?? 0));
  for (const [id, n] of pedidos) {
    const rep = repuestos.find((x) => x.id === id);
    if (rep && n > rep.existencia) faltas.push(`stock de «${rep.nombre}» (hay ${rep.existencia}, pedís ${n})`);
  }
  const volver = `/panel/taller/${enLaDireccion(vehiculo.patente)}?tab=mecanica`;

  async function guardar() {
    if (vehiculo.id == null || faltas.length > 0) return;
    setGuardando(true);
    setError("");
    try {
      const todos = [...nombres, mecanico.trim()].filter((n, i, xs) => n && xs.findIndex((x) => mismoNombre(x, n)) === i);
      const quienes: ({ id: number } | { texto: string })[] = [];
      for (const nombre of todos) {
        let m = mecanicos.find((x) => mismoNombre(x.nombre, nombre));
        if (!m && sumar) m = await crearMecanico(nombre);
        quienes.push(m ? { id: m.id } : { texto: nombre });
      }
      const nombreChofer = chofer.trim();
      const conId = choferesConId.find((c) => mismoNombre(c.name, nombreChofer));
      await crearServiceEnLaBase({
        truck_id: vehiculo.id,
        fecha,
        km: kmNumero,
        tipos: [],
        mecanicos: quienes,
        driver_id: conId?.id ?? null,
        chofer_texto: conId ? "" : nombreChofer,
        obs: obs.trim(),
        items: itemsDeRenglones(renglones),
      });
      void recargarRepuestos();
      navigate(volver);
    } catch (e) {
      setError(mensajeDe(e, "No se pudo guardar la reparación."));
      setGuardando(false);
    }
  }

  return (
    <div className="space-y-5 pb-24">
      {vehiculo.id == null && (
        <p role="alert" className="border border-st-amberBd bg-st-amberBg px-4 py-3 text-sm text-st-amberTx">
          Este vehículo es de ejemplo (no está en Camiones): no se puede guardar una reparación real.
        </p>
      )}
      <div>
        <Link to={volver} className="font-cond text-xs font-semibold uppercase tracking-[0.12em] text-brand-700">
          ← Cancelar
        </Link>
        <h2 className="font-cond text-3xl leading-none">Nueva reparación · {vehiculo.patente}</h2>
      </div>

      <section className="panel space-y-5 p-4" data-nueva-reparacion>
        <Corners />
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="label">Fecha</span>
            <input type="date" className="input min-h-[44px]" value={fecha} onChange={(e) => setFecha(e.target.value)} />
          </label>
          <label className="block">
            <span className="label">{esHoras ? "Horas" : "Km"}</span>
            <input inputMode="decimal" className="input min-h-[44px] tabular-nums" value={km} onChange={(e) => setKm(e.target.value.replace(/[^\d.,]/g, ""))} />
          </label>
        </div>

        <fieldset className="space-y-3">
          <legend className="label">Qué se hizo</legend>
          <p className="text-xs text-ink/55">
            Un renglón por pieza y por lo que se le hizo: si de dos barras una se reparó y la otra se cambió, son dos renglones. Si el trabajo no es de una pieza
            (una soldadura, herrería), elegí «Trabajo» y escribí qué se hizo.
          </p>
          <div className="flex flex-wrap gap-2" aria-label="Trabajos comunes">
            {TRABAJOS_COMUNES.map((t) => (
              <button key={t} type="button" data-atajo-trabajo={t} onClick={() => agregarTrabajo(t)} className="btn btn-secondary min-h-[44px]">
                + {t}
              </button>
            ))}
          </div>
          {renglones.map((r, i) => (
            <div key={i} data-renglon className="space-y-3 border border-ink/15 bg-white p-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="label">Componente</span>
                  <select data-componente className="input min-h-[44px]" value={r.componente} onChange={(e) => cambiar(i, { componente: e.target.value as IdDeComponente | "", pieza: "", ...(r.accion === "trabajo" ? {} : { cual: "" }) })}>
                    <option value="">{r.accion === "trabajo" ? "General / sin componente" : "Elegir…"}</option>
                    {componentes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre}
                      </option>
                    ))}
                  </select>
                </label>
                {r.accion !== "trabajo" && (
                <label className="block">
                  <span className="label">Pieza</span>
                  <select data-pieza className="input min-h-[44px]" value={r.pieza} disabled={!r.componente} onChange={(e) => cambiar(i, { pieza: e.target.value })}>
                    <option value="">Elegir…</option>
                    {r.componente && piezasParaElegir(r.componente).map((p) => (
                      <option key={p} value={p}>
                        {p === PIEZA_OTROS ? "Otra (escribirla)" : p}
                      </option>
                    ))}
                  </select>
                </label>
                )}
              </div>
              {r.accion === "trabajo" && (
                <label className="block">
                  <span className="label">¿Qué trabajo se hizo?</span>
                  <input data-trabajo className="input min-h-[44px]" maxLength={80} value={r.cual} placeholder="Por ejemplo: soldadura de soporte de tanque" onChange={(e) => cambiar(i, { cual: e.target.value })} />
                </label>
              )}
              {r.accion !== "trabajo" && r.pieza === PIEZA_OTROS && (
                <label className="block">
                  <span className="label">¿Cuál?</span>
                  <input data-cual className="input min-h-[44px]" maxLength={80} value={r.cual} onChange={(e) => cambiar(i, { cual: e.target.value })} />
                </label>
              )}
              <div role="radiogroup" aria-label="Qué se le hizo" className="grid grid-cols-2 gap-px bg-ink/15 sm:grid-cols-4">
                {ACCIONES_DE_REPARACION.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    role="radio"
                    aria-checked={r.accion === a.id}
                    data-accion={a.id}
                    onClick={() => cambiar(i, a.id === "trabajo" ? { accion: a.id, pieza: "", repuestoId: null } : { accion: a.id, ...(r.accion === "trabajo" ? { cual: "" } : {}), ...(a.id === "nuevo" ? {} : { repuestoId: null }) })}
                    className={`min-h-[44px] px-2 font-cond text-[13px] font-semibold uppercase tracking-[0.06em] ${r.accion === a.id ? "bg-navy text-bg" : "bg-white text-ink/70"}`}
                  >
                    {a.texto}
                  </button>
                ))}
              </div>
              {r.accion === "nuevo" && (
                <div data-repuesto className="grid grid-cols-[1fr_5rem] gap-3">
                  <label className="block">
                    <span className="label">Repuesto del stock (opcional)</span>
                    <select data-repuesto-id className="input min-h-[44px]" value={r.repuestoId ?? ""} onChange={(e) => cambiar(i, { repuestoId: e.target.value ? Number(e.target.value) : null })}>
                      <option value="">No sacar nada del stock</option>
                      {conExistencia.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.nombre} · {x.condicion} · hay {x.existencia}
                        </option>
                      ))}
                    </select>
                  </label>
                  {r.repuestoId != null && (
                    <label className="block">
                      <span className="label">Cant.</span>
                      <input data-repuesto-cantidad inputMode="numeric" className="input min-h-[44px] tabular-nums" value={r.repuestoCant} onChange={(e) => cambiar(i, { repuestoCant: e.target.value.replace(/\D/g, "") })} />
                    </label>
                  )}
                </div>
              )}
              <label className="block">
                <span className="label">Detalle (opcional)</span>
                <input className="input min-h-[44px]" maxLength={200} value={r.obs} placeholder="Por ejemplo: la del lado izquierdo" onChange={(e) => cambiar(i, { obs: e.target.value })} />
              </label>
              {renglones.length > 1 && (
                <button type="button" data-quitar-renglon onClick={() => setRenglones((rs) => rs.filter((_, k) => k !== i))} className="min-h-[44px] text-sm font-semibold text-st-redTx">
                  Quitar este renglón
                </button>
              )}
            </div>
          ))}
          <button type="button" data-agregar-renglon onClick={() => setRenglones((rs) => [...rs, renglonVacio(rs[rs.length - 1]?.componente ?? "")])} className="btn btn-secondary min-h-[44px]">
            + Agregar otro renglón
          </button>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <CampoMecanicos mecanico={mecanico} mecanicos={nombres} onCambio={(p) => (p.mecanico !== undefined && setMecanico(p.mecanico), p.mecanicos && setNombres(p.mecanicos))} sumar={sumar} onSumar={setSumar} />
          <label className="block">
            <span className="label">{esHoras ? "Operador" : "Chofer que anda en el camión"}</span>
            <input list="choferes-reparacion" className="input min-h-[44px]" value={chofer} onChange={(e) => setChofer(e.target.value)} />
            <datalist id="choferes-reparacion">
              {choferes.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </label>
        </div>

        <label className="block">
          <span className="label">Observación (opcional)</span>
          <textarea data-obs rows={2} maxLength={500} className="input w-full" value={obs} onChange={(e) => setObs(e.target.value)} />
        </label>

        {error && (
          <p role="alert" className="border border-st-redBd bg-st-redBg px-3 py-2 text-sm text-st-redTx">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" data-guardar-reparacion onClick={guardar} disabled={guardando || faltas.length > 0 || vehiculo.id == null} className="btn btn-primary min-h-[44px]">
            {guardando ? "Guardando…" : "Guardar reparación"}
          </button>
          {faltas.length > 0 && <span className="text-sm text-st-redTx">Falta {faltas.join(", ")}.</span>}
        </div>
      </section>
    </div>
  );
}
