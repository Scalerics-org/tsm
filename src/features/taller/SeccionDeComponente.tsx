import { Link } from "react-router-dom";
import { Corners } from "../../components/ui";
import { usePuedeCargarTaller } from "../../lib/auth";
import { fmtDate } from "../../lib/format";
import { enLaDireccion } from "./datos";
import { fmtUso, fmtUsoDelVehiculo, type Componente, type EntradaDeHistoria, type PiezaDeComponente, type Vehiculo } from "@shared/taller/tipos";

/** «05/12» de «2026-12-05»: lo corto que va al lado de «Control ✓». */
const diaYMes = (fecha: string) => fmtDate(fecha).slice(0, 5);

const TEXTO_DE_ACCION: Record<string, string> = { nuevo: "Cambio (nuevo)", reparado: "Reparación", hecho: "Hecho", revisado: "Control ✓" };

/**
 * La hoja de un componente: por pieza, cómo está (original, reparada o nueva, con su fecha y km) y cuándo fue su último control, y
 * debajo la historia de todo lo que se le hizo. Lo que sale de los services de verdad; un vehículo de ejemplo sólo tiene su planilla.
 * Desde acá se carga una reparación: abre «Nueva reparación» (la solapa Mecánica) con este componente ya elegido.
 */
export function SeccionDeComponente({ vehiculo, componente }: { vehiculo: Vehiculo; componente: Componente }) {
  const unidad = vehiculo.unidad === "h" ? "horímetro" : "odómetro";
  const puedeCargar = usePuedeCargarTaller() && vehiculo.id != null;
  const historia = componente.historia ?? [];
  // Electricidad de un vehículo de ejemplo es sólo la observación: su planilla no tiene piezas.
  if (componente.id === "electricidad" && vehiculo.id == null) {
    return (
      <section className="panel">
        <Corners />
        <h2 className="border-b border-ink/10 px-4 py-3 font-cond text-lg">{componente.nombre}</h2>
        <p className="px-4 py-3 text-sm text-ink/75">{componente.obs || "Sin observaciones."}</p>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      <p className="max-w-prose text-xs leading-relaxed text-ink/55">
        Lo que se le fue cambiando o reparando, con el {unidad} del momento ({fmtUsoDelVehiculo(vehiculo)} hoy). Una pieza «original» es la de fábrica,
        que nunca se tocó. Un control («revisado, todo bien») no cambia el estado de la pieza: sólo deja constancia.
      </p>
      <section className="panel" data-componente={componente.id}>
        <Corners />
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/10 px-4 py-3">
          <h2 className="font-cond text-lg">{componente.nombre}</h2>
          {puedeCargar && (
            <Link
              data-cargar-reparacion
              to={`/panel/taller/${enLaDireccion(vehiculo.patente)}/nueva-reparacion?comp=${componente.id}`}
              className="btn btn-navy min-h-[44px]"
            >
              + Cargar reparación
            </Link>
          )}
        </div>
        {componente.ultimoControl && (
          <p data-ultimo-control className="border-b border-ink/10 bg-st-greenBg/60 px-4 py-2 text-sm text-st-greenTx">
            <b>Control ✓ {diaYMes(componente.ultimoControl.fecha)}</b> · a {vehiculo.unidad === "h" ? "las" : "los"} {fmtUso(vehiculo, componente.ultimoControl.alKm)}
            {componente.ultimoControl.obs ? ` · ${componente.ultimoControl.obs}` : ""}
          </p>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="font-cond text-[11px] uppercase tracking-[0.12em] text-ink/50">
                {["Pieza", "Estado", "Último control", "Obs."].map((c) => (
                  <th key={c} className="px-4 py-2 font-semibold">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {componente.piezas.map((p) => (
                <FilaDePieza key={p.nombre} p={p} vehiculo={vehiculo} />
              ))}
            </tbody>
          </table>
        </div>
        {componente.obs && (
          <p className="border-t border-ink/10 px-4 py-2.5 text-xs text-ink/65">
            <b className="font-cond uppercase tracking-[0.1em] text-ink/50">Obs. </b>
            {componente.obs}
          </p>
        )}
      </section>
      {historia.length > 0 && <HistoriaDelComponente historia={historia} vehiculo={vehiculo} />}
    </div>
  );
}

function FilaDePieza({ p, vehiculo }: { p: PiezaDeComponente; vehiculo: Vehiculo }) {
  const cuando = `${fmtDate(p.fecha)} · a ${vehiculo.unidad === "h" ? "las" : "los"} ${fmtUso(vehiculo, p.alKm)}`;
  const estado =
    p.condicion === "original" ? (
      <span className="text-ink/55">Original (de fábrica)</span>
    ) : (
      <>
        <b>{p.condicion === "nuevo" ? "Nueva" : "Reparada"}</b>
        <span className="block text-xs text-ink/65">{cuando}</span>
      </>
    );
  return (
    <tr className="border-t border-ink/10 align-top" data-pieza={p.nombre}>
      <td className="px-4 py-2.5 font-semibold text-ink">{p.nombre}</td>
      <td className="px-4 py-2.5 text-sm text-ink/80">{estado}</td>
      <td className="px-4 py-2.5 text-xs text-ink/70">
        {p.ultimoControl ? (
          <>
            <b className="text-st-greenTx">Control ✓ {diaYMes(p.ultimoControl.fecha)}</b>
            {p.ultimoControl.obs && <span className="block">{p.ultimoControl.obs}</span>}
          </>
        ) : (
          "—"
        )}
      </td>
      <td className="px-4 py-2.5 text-xs text-ink/65">{p.condicion === "original" ? "" : p.obs || "—"}</td>
    </tr>
  );
}

/** Todo lo que se le hizo al componente, lo más reciente primero. Un control se ve como «Control ✓ 05/12» con su observación. */
function HistoriaDelComponente({ historia, vehiculo }: { historia: EntradaDeHistoria[]; vehiculo: Vehiculo }) {
  return (
    <section className="panel" data-historia-del-componente>
      <Corners />
      <h3 className="border-b border-ink/10 px-4 py-3 font-cond text-lg">Historia</h3>
      <ul className="divide-y divide-ink/10">
        {historia.map((e, i) => {
          const control = e.accion === "revisado";
          return (
            <li key={`${e.serviceDbId}-${e.pieza}-${i}`} className="px-4 py-2.5 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-semibold">
                  {control ? `Control ✓ ${diaYMes(e.fecha)}` : e.trabajo ? "Trabajo" : TEXTO_DE_ACCION[e.accion] ?? e.accion}
                  <span className="font-normal text-ink/65"> · {e.pieza}</span>
                </span>
                <span className="text-xs tabular-nums text-ink/55">
                  {fmtDate(e.fecha)} · {fmtUso(vehiculo, e.km)}
                </span>
              </div>
              {e.obs && <div className="text-xs text-ink/65">{e.obs}</div>}
              {e.mecanico && <div className="text-xs text-ink/50">Mecánico: {e.mecanico}</div>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
