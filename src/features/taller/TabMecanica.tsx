import { Link } from "react-router-dom";
import { Corners } from "../../components/ui";
import { usePuedeCargarTaller } from "../../lib/auth";
import { fmtDate } from "../../lib/format";
import { enLaDireccion } from "./datos";
import { esTrabajo } from "@shared/taller/componentes";
import { reparacionesDelVehiculo } from "@shared/taller/mecanica";
import { fmtUso, type Service, type Vehiculo } from "@shared/taller/tipos";

const TEXTO_DE_ACCION: Record<string, string> = { nuevo: "Nueva", reparado: "Reparada", hecho: "Hecha", revisado: "Revisada" };
const COLOR_DE_ACCION: Record<string, string> = {
  nuevo: "border-st-greenBd bg-st-greenBg text-st-greenTx",
  reparado: "border-st-amberBd bg-st-amberBg text-st-amberTx",
  hecho: "border-ink/25 bg-white text-ink",
  revisado: "border-ink/25 bg-white text-ink/70",
};

/**
 * Mecánica: las reparaciones sueltas del vehículo (lo que Raúl arregla fuera de un service), la más nueva primero. No son services de
 * mantenimiento: no cuentan para el próximo service y por eso no están en la solapa Services.
 */
export function TabMecanica({ vehiculo }: { vehiculo: Vehiculo }) {
  const puedeCargar = usePuedeCargarTaller() && vehiculo.id != null;
  const reparaciones = reparacionesDelVehiculo(vehiculo);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-prose text-sm text-ink/60">
          Las reparaciones sueltas: lo que se arregló o se cambió fuera de un service de mantenimiento, pieza por pieza. No mueven el próximo service.
        </p>
        {puedeCargar && (
          <Link data-nueva-reparacion-boton to={`/panel/taller/${enLaDireccion(vehiculo.patente)}/nueva-reparacion`} className="btn btn-navy min-h-[44px]">
            + Nueva reparación
          </Link>
        )}
      </div>

      {reparaciones.length === 0 ? (
        <div className="panel p-5">
          <Corners />
          <div className="kicker">Sin reparaciones</div>
          <p className="mt-2 max-w-prose text-sm text-ink/65">Este vehículo no tiene reparaciones sueltas cargadas.</p>
        </div>
      ) : (
        <ul className="space-y-3" aria-label="Reparaciones">
          {reparaciones.map((s) => (
            <Reparacion key={s.id} s={s} v={vehiculo} />
          ))}
        </ul>
      )}
    </div>
  );
}

function Reparacion({ s, v }: { s: Service; v: Vehiculo }) {
  return (
    <li data-reparacion className="panel">
      <Corners />
      <Link to={`/panel/taller/${enLaDireccion(v.patente)}/service/${s.id}`} className="block px-4 py-3 active:bg-brand-100">
        <div className="flex items-center justify-between gap-3">
          <span className="font-cond text-lg font-semibold">{fmtDate(s.fecha)}</span>
          <span className="font-cond text-sm font-semibold tabular-nums text-ink/70">{fmtUso(v, s.km)}</span>
        </div>
        <div className="mt-1 text-xs text-ink/55">
          {v.unidad === "h" ? "Operador" : "Chofer"} {s.chofer || "—"} · {(s.mecanicos?.length ?? 0) > 1 ? "Mecánicos" : "Mecánico"} {s.mecanicos?.length ? s.mecanicos.join(", ") : s.mecanico || "—"}
        </div>
        <ul className="mt-2 space-y-1">
          {s.items.map((i, k) => (
            <li key={k} data-renglon-guardado className="flex flex-wrap items-baseline gap-x-2 text-sm">
              <span className={`border px-1.5 font-cond text-[11px] font-semibold uppercase tracking-[0.06em] ${esTrabajo(i) ? COLOR_DE_ACCION.hecho : (COLOR_DE_ACCION[i.accion] ?? "")}`}>{esTrabajo(i) ? "Trabajo" : (TEXTO_DE_ACCION[i.accion] ?? i.accion)}</span>
              <span className="font-semibold">{i.pieza}</span>
              <span className="text-ink/55">{i.seccion}</span>
              {i.obs && <span className="text-ink/65">· {i.obs}</span>}
            </li>
          ))}
        </ul>
        {s.obs && <p className="mt-2 border-t border-ink/10 pt-2 text-xs text-ink/60">{s.obs}</p>}
      </Link>
    </li>
  );
}
