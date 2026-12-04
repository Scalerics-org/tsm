import { ROLES } from "../domain";

/**
 * Quién escribe en el Taller (services, cubiertas, insumos, mecánicos, matrículas de los modelos) y quién sólo lo mira.
 *
 * Escriben el administrador, el encargado y el mecánico. El lector (Aníbal) ve el Taller entero, precios incluidos, pero SÓLO PARA
 * MIRAR: decisión de Gonzalo del 4/12/2026, para que vea los precios de las cubiertas sin poder tocar nada. Una sola definición:
 * el servidor la usa para cada ruta (`requireRole`) y la pantalla para no dibujar ningún botón que escriba.
 */
export const ESCRIBEN_EN_EL_TALLER = [ROLES.ADMIN, ROLES.ENCARGADO, ROLES.MECANICO] as const;

/** Los que entran al Taller: los que escriben y el lector. */
export const VEN_EL_TALLER = [...ESCRIBEN_EN_EL_TALLER, ROLES.LECTOR] as const;

export const puedeEscribirTaller = (rol: string | null | undefined): boolean => (ESCRIBEN_EN_EL_TALLER as readonly string[]).includes(rol ?? "");

export const puedeVerTaller = (rol: string | null | undefined): boolean => (VEN_EL_TALLER as readonly string[]).includes(rol ?? "");
