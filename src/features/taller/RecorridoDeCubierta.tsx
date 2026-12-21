import { usePuedeVerPrecios } from "../../lib/auth";
import { nombreYMedida } from "./datos-extra";
import { fmtDate } from "../../lib/format";
import { MODELOS } from "./base";
import { Dialogo } from "./Dialogo";
import { recorridoDeCubierta, type CubiertaBaja, type RecorridoDeCubierta } from "@shared/taller/movimientos";
import type { CubiertaEnStock } from "@shared/taller/tipos";
import { cubiertasPorPosicion, fmtKm, type Cubierta, type Vehiculo } from "@shared/taller/tipos";
import { COLOR_ESTADO } from "./VistaSuperior";
import { costoPorKm, fmtCostoPorKm, fmtPrecioUsd } from "@shared/taller/costo-por-km";

/** El recorrido de una cubierta que está en un vehículo: sus tramos cerrados y el de hoy, contra el tacógrafo de cada uno. */
export const recorridoEnVehiculo = (v: Vehiculo, c: Cubierta): RecorridoDeCubierta => {
  const color = cubiertasPorPosicion(v).find((i) => i.cubierta === c)?.estado ?? undefined;
  return recorridoDeCubierta(c.historial ?? [], { tipo: "vehiculo", patente: v.patente, posicion: c.numero, desde: c.fecha, kmDesde: c.kmInicial, kmActual: v.km, color, kmSinDato: !!(v.kmSinDato || c.kmInicialSinDato) }, fmtDate, c.balanceos, c.kmPrevios);
};

export const recorridoEnStock = (s: CubiertaEnStock): RecorridoDeCubierta =>
  recorridoDeCubierta(s.historial ?? [], { tipo: "stock", desde: s.desde, nueva: s.estado === "nueva", color: s.color }, fmtDate, s.balanceos, s.kmPrevios);

export const recorridoDeBaja = (b: CubiertaBaja): RecorridoDeCubierta =>
  recorridoDeCubierta(b.historial, { tipo: "baja", fecha: b.fecha, motivo: b.motivo }, fmtDate, b.balanceos, b.kmPrevios);

/** El total de km de un recorrido: «Sin dato» si no se sabe nada, o lo que se sabe marcado como incompleto (nunca un 0 ni un total falso). */
export const fmtTotalDelRecorrido = (r: Pick<RecorridoDeCubierta, "totalKm" | "kmSinDato">): string =>
  !r.kmSinDato ? fmtKm(r.totalKm) : r.totalKm > 0 ? `${fmtKm(r.totalKm)} + sin dato` : "Sin dato";

const TEXTO_DEL_COLOR = { verde: "Verde", ambar: "Amarillo", rojo: "Rojo" } as const;

/**
 * Dónde estuvo la cubierta y cuántos km hizo en cada lado. Los tramos siguen a la cubierta (por su id interno) entre
 * vehículos y stock, tenga o no código. El total es la suma de los tramos.
 */
export function ListaDeRecorrido({ recorrido, precioUsd, terminada = false }: { recorrido: RecorridoDeCubierta; precioUsd?: number | null; terminada?: boolean }) {
  const veLosPrecios = usePuedeVerPrecios();
  // Con algún tramo sin km, el total no es el real: el costo por km no se puede calcular (no se divide por un total parcial).
  const costo = recorrido.kmSinDato ? null : costoPorKm(precioUsd, recorrido.totalKm);
  return (
    <div>
      <ol className="relative border-l-2 border-ink/15 pl-4">
        {recorrido.lineas.map((l, i) => (
          <li key={i} className="relative pb-3 last:pb-0">
            <i className={`absolute -left-[22px] top-[5px] block h-3 w-3 border-2 ${l.actual ? "border-navy bg-navy" : "border-ink/35 bg-white"}`} />
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="text-[15px] font-semibold text-ink">
                {l.color && <i data-color-del-tramo={l.color} title={TEXTO_DEL_COLOR[l.color]} aria-label={TEXTO_DEL_COLOR[l.color]} className="mr-2 inline-block h-2.5 w-2.5 align-baseline" style={{ background: COLOR_ESTADO[l.color] }} />}
                {l.donde}
              </span>
              {l.km != null && <span className="font-cond text-sm font-semibold tabular-nums text-ink/70">{fmtKm(l.km)}</span>}
            </div>
            {l.cuando && <div className="text-xs text-ink/55">{l.cuando}</div>}
          </li>
        ))}
      </ol>
      {recorrido.balanceos.length > 0 && (
        <div className="mt-3 border-t border-ink/10 pt-2">
          <div className="font-cond text-[11px] font-semibold uppercase tracking-[0.12em] text-ink/50">Balanceos</div>
          <ul className="mt-1 space-y-0.5 text-sm">
            {recorrido.balanceos.map((b, i) => (
              <li key={i} data-balanceo>
                Balanceada el {fmtDate(b.fecha)} <span className="text-ink/50">· {b.km == null ? "km sin dato" : `a los ${fmtKm(b.km)} del vehículo`}{b.service ? ` · en el service ${b.service}` : ""}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-3 flex items-baseline justify-between gap-3 border-t border-ink/10 pt-2">
        <span className="font-cond text-[11px] font-semibold uppercase tracking-[0.12em] text-ink/50">Total · suma de los tramos</span>
        <span className="whitespace-nowrap font-cond text-xl font-semibold tabular-nums">{fmtTotalDelRecorrido(recorrido)}</span>
      </div>
      {veLosPrecios && precioUsd != null && (
        <div data-costo-por-km className="mt-2 space-y-1 border-t border-ink/10 pt-2">
          <div className="flex items-baseline justify-between gap-3">
            <span className="font-cond text-[11px] font-semibold uppercase tracking-[0.12em] text-ink/50">Precio de compra</span>
            <span className="whitespace-nowrap font-cond text-base font-semibold tabular-nums">{fmtPrecioUsd(precioUsd)}</span>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <span className="font-cond text-[11px] font-semibold uppercase tracking-[0.12em] text-ink/50">
              Costo por km {terminada ? "al darse de baja" : "hasta ahora"}
            </span>
            <span className="whitespace-nowrap font-cond text-xl font-semibold tabular-nums">{costo != null ? fmtCostoPorKm(costo) : recorrido.kmSinDato ? "Sin dato: faltan km" : "Sin km todavía"}</span>
          </div>
        </div>
      )}
    </div>
  );
}

/** El recorrido de una cubierta de stock o de baja, en una ventana (se abre desde Stock). */
export function DialogoDeRecorrido({
  titulo,
  codigo,
  modeloId,
  recorrido,
  precioUsd,
  terminada,
  onCerrar,
}: {
  titulo: string;
  codigo?: string;
  modeloId: string;
  recorrido: RecorridoDeCubierta;
  precioUsd?: number | null;
  terminada?: boolean;
  onCerrar: () => void;
}) {
  return (
    <Dialogo titulo={titulo} onCerrar={onCerrar}>
      <div className="mb-4">
        <div className="font-cond text-2xl font-semibold">{codigo || <span className="text-ink/45">Sin código</span>}</div>
        <div className="text-sm text-ink/60">
          {nombreYMedida(MODELOS[modeloId]?.nombre ?? "", MODELOS[modeloId]?.medida)}
        </div>
      </div>
      <ListaDeRecorrido recorrido={recorrido} precioUsd={precioUsd} terminada={terminada} />
    </Dialogo>
  );
}
