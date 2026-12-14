import { ROLES } from "../domain";

/**
 * El precio de las cubiertas (de cada una y de cada modelo), el costo por km y cualquier total en dólares NO lo ve la oficina.
 * Pedido de Raúl del 4/12/2026: «el precio de las cubiertas, con la información de km y precio, los usuarios que podemos ver:
 * Raúl, Rodrigo, Aníbal, solo nosotros 3. Si yo le tengo que pedir a los gurices que me carguen cubiertas y códigos no hay problema,
 * pero el precio le agrego yo después y los de la oficina no lo ven».
 *
 * Lo ven el administrador (Rodrigo), el mecánico (Raúl) y el lector (Aníbal); NO lo ve el encargado. Esta es la única definición:
 * el servidor la usa para sacar los campos de cada respuesta y la pantalla para no dibujarlos. Los km los ve todo el que ve el
 * Taller; lo que se oculta es el dinero. Si un día hay otro lector, también va a ver los precios.
 */
export const puedeVerPrecios = (rol: string | null | undefined): boolean => rol === ROLES.ADMIN || rol === ROLES.MECANICO || rol === ROLES.LECTOR;

/** Quién carga y corrige precios: el administrador y el mecánico (el lector sólo mira). Al encargado se le ignora el que mande. */
export const puedeEditarPrecios = (rol: string | null | undefined): boolean => rol === ROLES.ADMIN || rol === ROLES.MECANICO;

/** La misma cosa sin el precio: para las respuestas que van a quien no puede verlo. */
export function sinPrecio<T extends { precio_usd?: unknown }>(x: T): Omit<T, "precio_usd"> {
  const { precio_usd: _precio, ...resto } = x;
  return resto;
}

/** Un service sin su costo: para el encargado. */
export function sinCosto<T extends { costo?: unknown }>(x: T): Omit<T, "costo"> {
  const { costo: _costo, ...resto } = x;
  return resto;
}

/** Lo que una respuesta lleva según quién la pide: con el precio para quien lo ve, sin él para el resto. */
export function segunQuienMira<T extends { precio_usd?: unknown }>(rol: string | null | undefined, filas: T[]): (T | Omit<T, "precio_usd">)[] {
  return puedeVerPrecios(rol) ? filas : filas.map(sinPrecio);
}
