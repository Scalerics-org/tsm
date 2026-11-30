import type { Modelo } from "@shared/taller/tipos";

/**
 * Los modelos de cubierta, como están en la base (tabla `cubierta_modelos`), por id (en texto: es lo que usan las pantallas).
 *
 * Es un registro VIVO: `cubiertas-api.ts` lo llena cuando llegan los modelos de la API y cada vez que se recargan. Las
 * pantallas lo leen al dibujarse, y se vuelven a dibujar porque se suscriben al mismo almacén de cubiertas. Incluye los
 * modelos dados de baja (una cubierta vieja tiene que poder mostrar cómo se llamaba su modelo).
 */
export const MODELOS: Record<string, Modelo> = {};
