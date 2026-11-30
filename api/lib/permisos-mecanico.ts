import type { PedidoPermitido } from "./permisos-lector";

/**
 * Qué puede pedirle al servidor el rol "mecánico" (`mecanico`): Raúl.
 *
 * Ve el Taller, y para mirar nada más: la lista de Camiones (km y vencimientos), la de Choferes (vencimientos) y los avisos
 * de vencimientos (pedido de Rodrigo, 28/11). El presupuesto que aceptó dice que "no ve viajes, ni facturación, ni
 * cobranza, ni las surtidas de gasoil", así que NO ve la ficha de cada camión (viajes, surtidas, consumo, fotos del tacógrafo
 * y de la cámara de frío) ni nada de eso.
 *
 * Es una lista blanca, igual que la del lector y por lo mismo (ver `permisos-lector.ts`): la API tiene más de cien rutas y
 * varias no llevan `requireRole`, así que con una lista de prohibiciones cada ruta nueva le quedaría abierta. Con la lista
 * blanca le queda cerrada por omisión y hay que acordarse de abrirla, que es el error barato.
 *
 * El Taller todavía es la maqueta (lo que se carga queda en el navegador y sólo baja la flota y los nombres de los
 * choferes); cuando los services pasen a la base (fase 2 del plan) sus rutas se suman acá, a propósito y una por una.
 *
 * El freno se aplica en `requireAuth`, por donde pasan todas las rutas.
 */
export const LO_QUE_MIRA_EL_MECANICO: PedidoPermitido[] = [
  { metodo: "GET", ruta: /^\/api\/auth\/me$/, porque: "su propia sesión: sin esto no entra ni a la pantalla" },

  // La flota del Taller y la lista de Camiones: km y vencimientos, sin la ficha ni el rendimiento (km/L), que la ruta le saca.
  { metodo: "GET", ruta: /^\/api\/trucks$/, porque: "la flota del Taller y la lista de Camiones" },

  // El Taller muestra el chofer que anda en cada camión y sugiere los nombres al cargar un service; la lista de Choferes
  // muestra además los vencimientos. La ruta le contesta sólo id, nombre, estado, camión asignado y vencimientos: el
  // teléfono, el documento, el número de licencia y el viaje en curso no son de él, y el PIN nunca sale de la base.
  { metodo: "GET", ruta: /^\/api\/drivers$/, porque: "los choferes con sus vencimientos, recortada" },

  // Los avisos de documentos vencidos o por vencer de camiones y choferes. Sólo avisan: no traen viajes ni surtidas.
  { metodo: "GET", ruta: /^\/api\/reports\/vencimientos$/, porque: "los avisos de vencimientos" },
];

/** ¿Este pedido está en la lista blanca del mecánico? Todo lo que no esté es 403. */
export function mecanicoPuede(metodo: string, ruta: string): boolean {
  const m = metodo.toUpperCase();
  return LO_QUE_MIRA_EL_MECANICO.some((p) => p.metodo === m && p.ruta.test(ruta));
}
