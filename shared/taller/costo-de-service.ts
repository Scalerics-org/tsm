import { tipoDeInsumo } from "./insumos";

/**
 * Lo que costó un service: la suma de lo que gastó de filtros y aceites (cantidad × el precio que quedó guardado en cada salida de
 * stock). Cuenta pura: sin base ni pantalla. El costo NO se guarda: se calcula siempre de los movimientos, que sí guardan su precio.
 */

/** Una salida de stock de un service: lo que se gastó y el precio unitario con el que quedó (`null` = el insumo no tenía precio). */
export interface UsoConPrecio {
  service_id: number;
  insumo_id: number;
  /** Lo gastado, positivo (unidades o litros). */
  cantidad: number;
  precio_usd: number | null;
  /** El tipo del insumo (`aceite_motor`, `motor`…): de ahí sale el nombre de lo que falta. */
  tipo: string;
}

export interface CostoDeService {
  /** La suma de lo que tiene precio, en US$; `null` si ningún uso tiene precio (o el service no gastó insumos). */
  usd: number | null;
  /** Qué insumos gastó y no tenían precio ("Filtro de aire"), sin repetir, en el orden en que aparecen. */
  faltan: string[];
  /** Cuántos usos de insumo tuvo el service. Sin usos (una carga inicial, un arreglo) no hay costo que contar. */
  usos: number;
}

const aCentavos = (n: number) => Math.round(n * 100) / 100;

const nombreDelTipo = (tipo: string) => tipoDeInsumo(tipo)?.nombre ?? tipo;

export function costoDeService(usos: readonly UsoConPrecio[]): CostoDeService {
  let suma = 0;
  let conPrecio = 0;
  const faltan: string[] = [];
  for (const u of usos) {
    if (u.precio_usd == null || !Number.isFinite(u.precio_usd)) {
      const nombre = nombreDelTipo(u.tipo);
      if (!faltan.includes(nombre)) faltan.push(nombre);
      continue;
    }
    suma += u.cantidad * u.precio_usd;
    conPrecio += 1;
  }
  return { usd: conPrecio > 0 ? aCentavos(suma) : null, faltan, usos: usos.length };
}

/** ¿El costo está entero? Sí gastó insumos y a todos les conocemos el precio. */
export const costoCompleto = (c: CostoDeService | undefined): c is CostoDeService & { usd: number } => !!c && c.usos > 0 && c.faltan.length === 0 && c.usd != null;

/** Cómo se lee en la tarjeta: «Costo US$ 182,40», «Costo US$ 120,00 · faltan precios de: Filtro de aire» o «Sin precio». */
export function textoDelCosto(c: CostoDeService | undefined): string | null {
  if (!c || c.usos === 0) return null;
  const faltan = c.faltan.length > 0 ? `faltan precios de: ${c.faltan.join(", ")}` : "";
  if (c.usd == null) return faltan ? `Sin precio · ${faltan}` : "Sin precio";
  const plata = `Costo US$ ${c.usd.toLocaleString("es-UY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return faltan ? `${plata} · ${faltan}` : plata;
}
