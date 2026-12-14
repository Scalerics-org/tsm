import { Corners } from "../../components/ui";
import { costoPorModelo, fmtCostoPorKm } from "@shared/taller/costo-por-km";
import { promedio } from "@shared/taller/costo-mantenimiento";
import { useCostoMantenimiento } from "./costo-api";
import { TextoDelEstimado, TextoDelReal } from "./CostoPorKmDeMantenimiento";
import { useCubiertas } from "./cubiertas-api";

const dolares = (n: number | null) => (n == null ? "—" : fmtCostoPorKm(n));

/**
 * El costo por km de mantenimiento de toda la flota (Stock → Costo por km), para cotizar un trabajo: el real y el estimado de cada
 * vehículo, el promedio, y al final una línea con el promedio de las cubiertas. Sólo lo ven quienes ven precios.
 */
export function StockCostos() {
  const { datos, error } = useCostoMantenimiento();
  const { cubiertas } = useCubiertas();
  if (error) return <p role="alert" className="text-sm text-st-redTx">{error}</p>;
  if (!datos) return <p className="text-sm text-ink/60">Calculando el costo por km…</p>;

  // Cada modelo de cubierta pesa lo mismo: el promedio de sus costos por km (los de cubiertas ya terminadas).
  const cubiertasPorKm = promedio([...costoPorModelo(cubiertas).values()].map((m) => m.promedio));
  const sumar = (a: number | null, b: number | null) => (a == null || b == null ? null : a + b);
  const conNumero = datos.camiones.filter((c) => c.real.usd_por_km != null || c.estimado.usd_por_km != null);
  const sinNumero = datos.camiones.length - conNumero.length;

  return (
    <div className="space-y-5">
      <p className="max-w-prose text-sm text-ink/60">
        Lo que cuesta el mantenimiento (filtros y aceites de los services) por cada km. El <b>real</b> sale de los services ya cargados con precio completo; el{" "}
        <b>estimado</b> repite el último service con los precios de hoy. Son números distintos y no se mezclan.
      </p>

      <section className="panel px-4 py-3" aria-label="Promedio de la flota" data-promedio-de-la-flota>
        <Corners />
        <div className="kicker">Promedio de la flota</div>
        <dl className="mt-2 grid gap-3 sm:grid-cols-3">
          <Dato titulo="Mantenimiento · real" valor={dolares(datos.promedio_real)} />
          <Dato titulo="Mantenimiento · estimado" valor={dolares(datos.promedio_estimado)} />
          <Dato titulo="Cubiertas (promedio de los modelos)" valor={dolares(cubiertasPorKm)} />
        </dl>
        <div data-mantenimiento-mas-cubiertas className="mt-3 border-t border-ink/10 pt-2 text-sm text-ink/75">
          <b>Mantenimiento + cubiertas</b> (promedio de la flota + promedio de cubiertas por modelo): real <b className="font-cond tabular-nums">{dolares(sumar(datos.promedio_real, cubiertasPorKm))}</b>
          /km · estimado <b className="font-cond tabular-nums">{dolares(sumar(datos.promedio_estimado, cubiertasPorKm))}</b>/km
        </div>
      </section>

      <section className="panel" aria-label="Costo por vehículo">
        <Corners />
        <h2 className="border-b border-ink/10 px-4 py-3 font-cond text-lg">
          Por vehículo <span className="text-base text-ink/50">({conNumero.length})</span>
        </h2>
        {conNumero.length === 0 ? (
          <p className="px-4 py-3 text-sm text-ink/60">Todavía no hay ningún vehículo con precios suficientes. Cargá el precio de los filtros y aceites en sus pestañas de Stock.</p>
        ) : (
          <ul className="divide-y divide-ink/10">
            {conNumero.map((c) => (
              <li key={c.truck_id} data-costo-del-vehiculo={c.truck_id} className="grid gap-2 px-4 py-3 sm:grid-cols-3">
                <div className="font-cond text-lg font-semibold">{c.patente}</div>
                <div className="text-sm">
                  <div className="font-cond text-[11px] font-semibold uppercase tracking-[0.14em] text-ink/55">Real</div>
                  <TextoDelReal real={c.real} />
                </div>
                <div className="text-sm">
                  <div className="font-cond text-[11px] font-semibold uppercase tracking-[0.14em] text-ink/55">Estimado</div>
                  <TextoDelEstimado estimado={c.estimado} />
                </div>
              </li>
            ))}
          </ul>
        )}
        {sinNumero > 0 && <p className="border-t border-ink/10 px-4 py-2 text-xs text-ink/55">{sinNumero} {sinNumero === 1 ? "vehículo sin" : "vehículos sin"} número todavía (sin services con precio o sin intervalo por km).</p>}
      </section>
    </div>
  );
}

function Dato({ titulo, valor }: { titulo: string; valor: string }) {
  return (
    <div>
      <dt className="font-cond text-[11px] font-semibold uppercase tracking-[0.14em] text-ink/55">{titulo}</dt>
      <dd className="font-cond text-2xl font-semibold tabular-nums">
        {valor}
        {valor !== "—" && <span className="text-sm font-normal text-ink/55">/km</span>}
      </dd>
    </div>
  );
}
