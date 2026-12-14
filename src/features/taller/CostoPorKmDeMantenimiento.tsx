import { Corners } from "../../components/ui";
import { fmtDate } from "../../lib/format";
import { fmtCostoPorKm } from "@shared/taller/costo-por-km";
import type { CostoEstimado, CostoReal } from "@shared/taller/costo-mantenimiento";
import { textoDelPeriodo } from "@shared/taller/costo-mantenimiento";
import { useCostoMantenimiento } from "./costo-api";

/** El costo REAL de un vehículo en una línea: el número y de qué período sale, o por qué todavía no hay. */
export function TextoDelReal({ real }: { real: CostoReal }) {
  if (real.usd_por_km == null || real.desde == null || real.hasta == null) {
    return (
      <span data-costo-real="sin-datos" className="text-ink/60">
        {real.motivo ?? "todavía no hay datos suficientes"}
        {real.sin_precio > 0 && <span className="block text-xs">{real.sin_precio} {real.sin_precio === 1 ? "service sin precio completo no entra" : "services sin precio completo no entran"}.</span>}
      </span>
    );
  }
  return (
    <span data-costo-real={real.usd_por_km}>
      <b className="font-cond text-lg tabular-nums">{fmtCostoPorKm(real.usd_por_km)}</b>/km
      <span className="block text-xs text-ink/60">
        real, {textoDelPeriodo(real.desde, real.hasta)} · {real.services} {real.services === 1 ? "service" : "services"}
        {real.sin_precio > 0 && ` · ${real.sin_precio} sin precio completo no ${real.sin_precio === 1 ? "entra" : "entran"}`}
      </span>
    </span>
  );
}

/** El costo ESTIMADO con precios de hoy: el número rotulado «estimado», o qué falta para tenerlo. */
export function TextoDelEstimado({ estimado }: { estimado: CostoEstimado }) {
  if (estimado.usd_por_km == null) {
    return (
      <span data-costo-estimado="sin-datos" className="text-ink/60">
        {estimado.motivo ?? "sin estimado"}
      </span>
    );
  }
  return (
    <span data-costo-estimado={estimado.usd_por_km}>
      <b className="font-cond text-lg tabular-nums">{fmtCostoPorKm(estimado.usd_por_km)}</b>/km
      <span className="block text-xs text-ink/60">
        estimado con precios de hoy
        {estimado.service_fecha && estimado.intervalo_km != null && ` · el service del ${fmtDate(estimado.service_fecha)} repartido en ${estimado.intervalo_km.toLocaleString("es-UY")} km`}
      </span>
    </span>
  );
}

/** En la ficha del vehículo (solapa Services): su costo por km de mantenimiento, real y estimado, bien separados. */
export function CostoPorKmDeMantenimiento({ truckId }: { truckId: number | undefined }) {
  const { datos, error } = useCostoMantenimiento();
  if (truckId == null) return null;
  const fila = datos?.camiones.find((c) => c.truck_id === truckId);
  return (
    <section className="panel px-4 py-3" aria-label="Costo por km de mantenimiento" data-costo-de-mantenimiento>
      <Corners />
      <div className="kicker">Costo por km de mantenimiento</div>
      <p className="mt-0.5 text-xs text-ink/55">Filtros y aceites de los services. Sin cubiertas ni repuestos.</p>
      {error && <p role="alert" className="mt-2 text-sm text-st-redTx">{error}</p>}
      {!fila && !error && <p className="mt-2 text-sm text-ink/60">Calculando…</p>}
      {fila && (
        <dl className="mt-2 grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="font-cond text-[11px] font-semibold uppercase tracking-[0.14em] text-ink/55">Real</dt>
            <dd className="text-sm">
              <TextoDelReal real={fila.real} />
            </dd>
          </div>
          <div>
            <dt className="font-cond text-[11px] font-semibold uppercase tracking-[0.14em] text-ink/55">Estimado</dt>
            <dd className="text-sm">
              <TextoDelEstimado estimado={fila.estimado} />
            </dd>
          </div>
        </dl>
      )}
    </section>
  );
}
