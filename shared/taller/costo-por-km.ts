/**
 * El costo por km de una cubierta: lo que costó dividido los km que hizo (el total de todos sus tramos, por todos los camiones
 * donde estuvo). Siempre en dólares. Cuenta pura: sin base ni pantalla.
 *
 * Ejemplo de Raúl: una R269 hizo 100.000 km en dirección y 50.000 en un eje de atrás y se descarta; se pagó US$ 300 →
 * 300 / 150.000 = US$ 0,002 el km.
 */

/** US$ por km, o `null` si no hay precio o todavía no hizo ningún km. */
export function costoPorKm(precioUsd: number | null | undefined, kmRecorridos: number | null | undefined): number | null {
  if (precioUsd == null || !Number.isFinite(precioUsd) || precioUsd < 0) return null;
  if (kmRecorridos == null || !Number.isFinite(kmRecorridos) || kmRecorridos <= 0) return null;
  return precioUsd / kmRecorridos;
}

/** Cómo se muestra: "US$ 0,0020", con 4 decimales. */
export const fmtCostoPorKm = (usdPorKm: number): string =>
  `US$ ${usdPorKm.toLocaleString("es-UY", { minimumFractionDigits: 4, maximumFractionDigits: 4 })}`;

/** Un precio, "US$ 300,00". */
export const fmtPrecioUsd = (usd: number): string => `US$ ${usd.toLocaleString("es-UY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * El precio que escribieron, listo para guardar: `null` si no escribieron nada (sin precio), un número si es válido (no negativo).
 * Acepta la coma decimal ("300,50"). Devuelve `undefined` si lo escrito no sirve, para que quien llama decida cómo avisar.
 */
export function precioEscrito(x: unknown): number | null | undefined {
  if (x == null) return null;
  if (typeof x === "number") return Number.isFinite(x) && x >= 0 ? x : undefined;
  if (typeof x !== "string") return undefined;
  const t = x.trim().replace(",", ".");
  if (t === "") return null;
  if (!/^\d+(\.\d+)?$/.test(t)) return undefined;
  return Number(t);
}

export interface CubiertaParaElCosto {
  modelo_id: number;
  estado: string;
  precio_usd?: number | null;
  km_recorridos: number;
  /** Sus km están incompletos (algún tramo sin dato): no entra en el promedio, para no dividir por un total parcial. */
  km_sin_dato?: boolean;
}

export interface CostoDelModelo {
  /** El promedio del costo por km de las cubiertas terminadas del modelo (cada una pesa lo mismo). */
  promedio: number;
  /** Cuántas cubiertas entraron en la cuenta. */
  cubiertas: number;
}

/**
 * Por modelo, el costo por km promedio de las cubiertas DADAS DE BAJA que tienen precio y hicieron km. Las que siguen en uso o en el
 * stock todavía no terminaron de rendir y no entran. Un modelo sin ninguna cubierta así no aparece.
 */
export function costoPorModelo(cubiertas: readonly CubiertaParaElCosto[]): Map<number, CostoDelModelo> {
  const sumas = new Map<number, { suma: number; n: number }>();
  for (const c of cubiertas) {
    if (c.estado !== "baja" || c.km_sin_dato) continue;
    const costo = costoPorKm(c.precio_usd, c.km_recorridos);
    if (costo == null) continue;
    const previa = sumas.get(c.modelo_id) ?? { suma: 0, n: 0 };
    sumas.set(c.modelo_id, { suma: previa.suma + costo, n: previa.n + 1 });
  }
  return new Map([...sumas].map(([modelo, { suma, n }]) => [modelo, { promedio: suma / n, cubiertas: n }]));
}
