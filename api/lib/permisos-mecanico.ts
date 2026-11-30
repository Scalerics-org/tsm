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
 * Las CUBIERTAS del Taller ya están en la base (migración 0062): las lee y las escribe (poner, mover, rotar, sacar, dar de baja,
 * balancear, comprar y editar los modelos). Cada ruta está acá, una por una. NO cambia el tipo de vehículo de un camión
 * (`PUT /api/trucks/:id/disposicion`): eso es de la oficina. Los services siguen siendo la maqueta (localStorage); cuando pasen
 * a la base (fase 2 del plan) sus rutas se suman acá, a propósito.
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

  // ── Las cubiertas del Taller (`api/routes/taller-cubiertas.ts`) ──
  { metodo: "GET", ruta: /^\/api\/taller\/modelos$/, porque: "los modelos de cubierta" },
  { metodo: "POST", ruta: /^\/api\/taller\/modelos$/, porque: "dar de alta un modelo de cubierta (se edita desde Stock)" },
  { metodo: "PATCH", ruta: /^\/api\/taller\/modelos\/\d+$/, porque: "editar un modelo de cubierta" },
  { metodo: "GET", ruta: /^\/api\/taller\/cubiertas$/, porque: "las cubiertas, con su recorrido, sus km y su color" },
  { metodo: "GET", ruta: /^\/api\/taller\/cubiertas\/\d+$/, porque: "el recorrido de una cubierta" },
  { metodo: "POST", ruta: /^\/api\/taller\/cubiertas\/compras$/, porque: "el alta de una compra de cubiertas" },
  { metodo: "POST", ruta: /^\/api\/taller\/cubiertas\/poner$/, porque: "poner una cubierta (del stock o la carga inicial) en una posición vacía" },
  { metodo: "POST", ruta: /^\/api\/taller\/cubiertas\/mover$/, porque: "mover una cubierta a otra posición o a otro vehículo" },
  { metodo: "POST", ruta: /^\/api\/taller\/cubiertas\/sacar$/, porque: "sacar una cubierta a stock usada" },
  { metodo: "POST", ruta: /^\/api\/taller\/cubiertas\/baja$/, porque: "dar de baja una cubierta, con su motivo" },
  { metodo: "POST", ruta: /^\/api\/taller\/cubiertas\/rotar$/, porque: "rotar: intercambiar dos posiciones del mismo vehículo" },
  { metodo: "POST", ruta: /^\/api\/taller\/cubiertas\/\d+\/balanceos$/, porque: "registrar un balanceo" },
  { metodo: "PATCH", ruta: /^\/api\/taller\/cubiertas\/\d+$/, porque: "corregir los datos de una cubierta (código, modelo, observaciones)" },
  { metodo: "DELETE", ruta: /^\/api\/taller\/cubiertas\/\d+$/, porque: "sacar del stock una cubierta que nunca se usó" },
];

/** ¿Este pedido está en la lista blanca del mecánico? Todo lo que no esté es 403. */
export function mecanicoPuede(metodo: string, ruta: string): boolean {
  const m = metodo.toUpperCase();
  return LO_QUE_MIRA_EL_MECANICO.some((p) => p.metodo === m && p.ruta.test(ruta));
}
