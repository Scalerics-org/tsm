import { cantidadEscrita, type Insumo } from "@shared/taller/insumos";

/**
 * «Corregir cantidad» de Stock (SCAL-313). Puro: la pantalla sólo pinta. La cantidad se escribe SIEMPRE en positivo y el signo lo
 * pone el botón (Sumar / Restar): el teclado numérico del iPhone no tiene el signo menos.
 */

export type ModoDeCorreccion = "sumar" | "restar";

export const MOTIVO_SUGERIDO = "Cargué en el modelo equivocado";

const redondear = (n: number) => Math.round(n * 100) / 100;

/** La cantidad escrita (acepta coma), o `undefined` si no es un número mayor que cero. */
export const cantidadDeLaCorreccion = (texto: string): number | undefined => cantidadEscrita(texto);

/** Lo que se manda al servidor como ajuste: positivo para sumar, negativo para restar. */
export const cantidadFirmada = (modo: ModoDeCorreccion, cantidad: number): number => (modo === "restar" ? -cantidad : cantidad);

/** Cuánto va a haber después de la corrección. Puede quedar en cero o en negativo (se permite, como siempre). */
export const quedaran = (existencia: number, modo: ModoDeCorreccion, cantidad: number): number => redondear(existencia + cantidadFirmada(modo, cantidad));

/** A qué modelos se puede pasar una carga: los activos de la misma clase y del mismo tipo, menos el de origen. */
export function destinosPosibles(origen: Pick<Insumo, "id" | "clase" | "tipo">, insumos: readonly Insumo[]): Insumo[] {
  return insumos.filter((i) => i.id !== origen.id && i.activo && i.clase === origen.clase && i.tipo === origen.tipo);
}

/** Lo que se le deja escribir en el campo de la cantidad: sólo dígitos y coma o punto (nunca el menos). */
export const soloDigitos = (texto: string): string => texto.replace(/[^\d.,]/g, "");
