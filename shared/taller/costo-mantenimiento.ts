import { costoCompleto, type CostoDeService } from "./costo-de-service";
import { tipoDeInsumo } from "./insumos";
import { cuentaParaElProximo, ultimoPorFecha } from "./tipos";

/**
 * El costo por km de MANTENIMIENTO de un vehículo (filtros y aceites de los services), en dólares. Cuentas puras: sin base ni
 * pantalla. Dos números, siempre rotulados y nunca mezclados:
 *
 *  · REAL: lo que de verdad costaron los services ya cargados con precio, sobre los km que anduvo el vehículo entre ellos.
 *    Cada service cubre los km hasta el SIGUIENTE service: por eso el último no cuenta (sus km recién empiezan). Sólo entran los
 *    services de mantenimiento cuyo costo está completo (todos sus insumos con precio); si no, se subestimaría.
 *  · ESTIMADO: lo que costaría HOY repetir el último service (sus insumos con el último precio de cada uno) repartido en los km
 *    del intervalo hasta el próximo. Sirve cuando los services viejos no tienen precio. No se guarda en ningún lado.
 *
 * Un control («todo bien») y una reparación suelta no son services de mantenimiento: no entran en ninguna de las dos cuentas.
 */

/** Menos km que estos entre el primero y el último service con precio no dicen nada: el real no se muestra. */
export const MIN_KM_PARA_EL_REAL = 5000;

export const SIN_DATOS_SUFICIENTES = "todavía no hay datos suficientes";

export interface ServicioParaElCosto {
  fecha: string;
  km: number;
  /** Los códigos separados por coma (como en la base); vacío = una reparación suelta. */
  tipos: string;
  es_carga_inicial?: number | boolean;
  /** Lo que costó, ya calculado de los movimientos (`costoDeService`). */
  costo?: CostoDeService;
  items: readonly { insumo_id: number | null; cantidad: number | null; pieza: string }[];
}

/** El último precio de un insumo, para valuar el estimado a precios de hoy. */
export interface InsumoVigente {
  id: number;
  tipo: string;
  precio_usd: number | null;
}

export interface CostoReal {
  usd_por_km: number | null;
  /** El gasto y los km que entraron en la cuenta (los intervalos de los services con precio completo). */
  usd: number | null;
  km: number | null;
  /** Desde la fecha del primer service que entró hasta la del siguiente al último que entró. */
  desde: string | null;
  hasta: string | null;
  /** Cuántos services con precio completo entraron. */
  services: number;
  /** Services de mantenimiento que NO entraron porque les falta algún precio (o no gastaron insumos). */
  sin_precio: number;
  /** Por qué no hay número ("todavía no hay datos suficientes"), o `null`. */
  motivo: string | null;
}

export interface CostoEstimado {
  usd_por_km: number | null;
  /** Lo que costaría hoy repetir el último service. */
  usd: number | null;
  /** Los km del intervalo hasta el próximo service. */
  intervalo_km: number | null;
  /** La fecha del último service que se valuó. */
  service_fecha: string | null;
  /** Qué insumos del último service no tienen precio hoy: si falta alguno no se muestra el número. */
  faltan: string[];
  motivo: string | null;
}

export interface CostoDeMantenimiento {
  real: CostoReal;
  estimado: CostoEstimado;
}

const cuenta = (s: ServicioParaElCosto) => cuentaParaElProximo(s.tipos === "" ? [] : s.tipos.split(","));
const esInicial = (s: ServicioParaElCosto) => s.es_carga_inicial === true || s.es_carga_inicial === 1;
const porFecha = (a: ServicioParaElCosto, b: ServicioParaElCosto) => (a.fecha === b.fecha ? a.km - b.km : a.fecha < b.fecha ? -1 : 1);

export function costoReal(services: readonly ServicioParaElCosto[]): CostoReal {
  const normales = services.filter(cuenta).sort(porFecha);
  const conCosto = (s: ServicioParaElCosto) => !esInicial(s) && costoCompleto(s.costo);
  const sinPrecio = normales.filter((s) => !esInicial(s) && !conCosto(s)).length;
  const vacio = (motivo: string, entraron = 0): CostoReal => ({ usd_por_km: null, usd: null, km: null, desde: null, hasta: null, services: entraron, sin_precio: sinPrecio, motivo });

  if (normales.filter(conCosto).length < 2) return vacio(SIN_DATOS_SUFICIENTES);

  // Cada service completo cubre los km hasta el siguiente de mantenimiento (completo o no); el último de la lista no tiene siguiente.
  let usd = 0;
  let km = 0;
  let entraron = 0;
  let desde: string | null = null;
  let hasta: string | null = null;
  for (let i = 0; i < normales.length - 1; i++) {
    const s = normales[i];
    if (!conCosto(s)) continue;
    const tramo = normales[i + 1].km - s.km;
    // El odómetro no es monótono (se cambia el tacógrafo, se corrige una lectura): un tramo sin km positivos no se puede contar.
    if (tramo <= 0) continue;
    usd += (s.costo as { usd: number }).usd;
    km += tramo;
    entraron += 1;
    desde ??= s.fecha;
    hasta = normales[i + 1].fecha;
  }
  if (entraron === 0 || km < MIN_KM_PARA_EL_REAL) return vacio(SIN_DATOS_SUFICIENTES, entraron);
  return { usd_por_km: usd / km, usd, km, desde, hasta, services: entraron, sin_precio: sinPrecio, motivo: null };
}

/**
 * `cadaService`: el intervalo del vehículo en km (`null` si no tiene, como un remolque). `insumos`: el último precio de cada uno.
 */
export function costoEstimado(services: readonly ServicioParaElCosto[], cadaService: number | null, insumos: readonly InsumoVigente[]): CostoEstimado {
  const sin = (motivo: string, extra: Partial<CostoEstimado> = {}): CostoEstimado => ({ usd_por_km: null, usd: null, intervalo_km: cadaService, service_fecha: null, faltan: [], motivo, ...extra });
  if (cadaService == null || cadaService <= 0) return sin("este vehículo no tiene un intervalo de service por km");
  const ultimo = ultimoPorFecha(services.filter(cuenta));
  if (!ultimo) return sin("todavía no tiene ningún service cargado");
  const usados = ultimo.items.filter((i) => i.insumo_id != null);
  if (usados.length === 0) return sin("el último service no gastó filtros ni aceites", { service_fecha: ultimo.fecha });

  const vigentes = new Map(insumos.map((i) => [i.id, i]));
  let usd = 0;
  const faltan: string[] = [];
  for (const item of usados) {
    const insumo = vigentes.get(item.insumo_id as number);
    if (insumo?.precio_usd == null) {
      const nombre = (insumo && tipoDeInsumo(insumo.tipo)?.nombre) || item.pieza;
      if (!faltan.includes(nombre)) faltan.push(nombre);
      continue;
    }
    usd += (item.cantidad ?? 1) * insumo.precio_usd;
  }
  if (faltan.length > 0) return sin(`faltan precios de: ${faltan.join(", ")}`, { service_fecha: ultimo.fecha, faltan });
  return { usd_por_km: usd / cadaService, usd, intervalo_km: cadaService, service_fecha: ultimo.fecha, faltan: [], motivo: null };
}

export const costoDeMantenimiento = (services: readonly ServicioParaElCosto[], cadaService: number | null, insumos: readonly InsumoVigente[]): CostoDeMantenimiento => ({
  real: costoReal(services),
  estimado: costoEstimado(services, cadaService, insumos),
});

/** El promedio simple de los valores que hay (cada vehículo pesa lo mismo, como en el costo de cubiertas por modelo); `null` si no hay ninguno. */
export function promedio(valores: readonly (number | null | undefined)[]): number | null {
  const hay = valores.filter((v): v is number => v != null && Number.isFinite(v));
  return hay.length === 0 ? null : hay.reduce((suma, v) => suma + v, 0) / hay.length;
}

/** «del 05/03 al 12/09»: el período del real (día/mes de cada punta). */
export function textoDelPeriodo(desde: string, hasta: string): string {
  const dm = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}`;
  return `del ${dm(desde)} al ${dm(hasta)}`;
}
