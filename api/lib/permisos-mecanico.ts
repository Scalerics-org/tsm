import { LO_QUE_MIRA_EL_LECTOR, type PedidoPermitido } from "./permisos-lector";

/**
 * Qué puede pedirle al servidor el rol "mecánico" (`mecanico`): Raúl.
 *
 * Ve TODO LO QUE VE EL LECTOR (viajes, kilómetros y consumo, sólo para mirar, como los veía cuando era lector: decisión de
 * Gonzalo del 30/11/2026, después de reunirse con Raúl), MÁS lo suyo: el Taller (donde sí escribe cubiertas), la lista de
 * Choferes con sus vencimientos y los avisos de vencimientos.
 *
 * La lista del lector se COMPONE, no se copia: si mañana el lector suma una pantalla, el mecánico la tiene. Lo que el lector NO
 * ve, el mecánico tampoco: la planilla para facturar, la facturación, Control, Usuarios, las plantillas, y cualquier escritura
 * fuera del Taller (hay un test que lo fija).
 *
 * Es una lista blanca, igual que la del lector y por lo mismo (ver `permisos-lector.ts`): la API tiene más de cien rutas y
 * varias no llevan `requireRole`, así que con una lista de prohibiciones cada ruta nueva le quedaría abierta. Con la lista
 * blanca le queda cerrada por omisión y hay que acordarse de abrirla, que es el error barato.
 *
 * Las CUBIERTAS del Taller ya están en la base (migración 0062): las lee y las escribe (poner, mover, rotar, sacar, dar de baja,
 * balancear, comprar y editar los modelos), una ruta por una. NO cambia el tipo de vehículo de un camión
 * (`PUT /api/trucks/:id/disposicion`) ni su intervalo de service (`PUT /api/trucks/:id/intervalo-service`): eso es de la oficina.
 *
 * Los SERVICES, los insumos (filtros y aceites) y los mecánicos también están en la base (migración 0064): los lee y los escribe,
 * una ruta por una (`api/routes/taller-services.ts`). Sale sólo lo que está en la lista: nada de borrar insumos ni mecánicos.
 *
 * Los GET del Taller los trae la lista del lector (el lector también mira el Taller, sólo para mirar: decisión del 4/12); acá quedan
 * las ESCRITURAS del Taller, que son sólo del mecánico.
 *
 * El freno se aplica en `requireAuth`, por donde pasan todas las rutas.
 */
export const LO_PROPIO_DEL_MECANICO: PedidoPermitido[] = [
  // La lista de Choferes y el Taller muestran los choferes con sus vencimientos. `GET /api/drivers` ya está en la lista del
  // lector; la ruta le contesta al mecánico sólo id, nombre, estado, camión asignado y vencimientos: el teléfono, el documento,
  // el número de licencia y el viaje en curso no son de él, y el PIN nunca sale de la base.

  // Los avisos de documentos vencidos o por vencer de camiones y choferes. Sólo avisan.
  { metodo: "GET", ruta: /^\/api\/reports\/vencimientos$/, porque: "los avisos de vencimientos" },

  // ── Las cubiertas del Taller (`api/routes/taller-cubiertas.ts`) ──
  { metodo: "POST", ruta: /^\/api\/taller\/modelos$/, porque: "dar de alta un modelo de cubierta (se edita desde Stock)" },
  { metodo: "PATCH", ruta: /^\/api\/taller\/modelos\/\d+$/, porque: "editar un modelo de cubierta" },
  { metodo: "POST", ruta: /^\/api\/taller\/cubiertas\/compras$/, porque: "el alta de una compra de cubiertas" },
  { metodo: "POST", ruta: /^\/api\/taller\/cubiertas\/varias$/, porque: "sacar y poner varias cubiertas de un vehículo a la vez (un solo paso)" },
  { metodo: "POST", ruta: /^\/api\/taller\/cubiertas\/poner$/, porque: "poner una cubierta (del stock o la carga inicial) en una posición vacía" },
  { metodo: "POST", ruta: /^\/api\/taller\/cubiertas\/mover$/, porque: "mover una cubierta a otra posición o a otro vehículo" },
  { metodo: "POST", ruta: /^\/api\/taller\/cubiertas\/sacar$/, porque: "sacar una cubierta a stock usada" },
  { metodo: "POST", ruta: /^\/api\/taller\/cubiertas\/baja$/, porque: "dar de baja una cubierta, con su motivo" },
  { metodo: "POST", ruta: /^\/api\/taller\/cubiertas\/rotar$/, porque: "rotar: intercambiar dos posiciones del mismo vehículo" },
  { metodo: "POST", ruta: /^\/api\/taller\/cubiertas\/\d+\/balanceos$/, porque: "registrar un balanceo" },
  { metodo: "PATCH", ruta: /^\/api\/taller\/cubiertas\/\d+$/, porque: "corregir los datos de una cubierta (código, modelo, observaciones)" },
  { metodo: "DELETE", ruta: /^\/api\/taller\/cubiertas\/\d+$/, porque: "sacar del stock una cubierta que nunca se usó" },
  { metodo: "PATCH", ruta: /^\/api\/taller\/cubiertas\/\d+\/tramos\/\d+$/, porque: "corregir la fecha y el km de un tramo del recorrido" },
  { metodo: "DELETE", ruta: /^\/api\/taller\/cubiertas\/\d+\/carga$/, porque: "deshacer una carga que no tuvo más historia que su puesta" },

  // ── Los equipos del Taller (`api/routes/taller-equipos.ts`): qué tractor lleva a qué remolque ──
  { metodo: "POST", ruta: /^\/api\/taller\/equipos\/enganchar$/, porque: "enganchar un remolque a un tractor (o cambiarlo de tractor)" },
  { metodo: "POST", ruta: /^\/api\/taller\/equipos\/desenganchar$/, porque: "soltar un remolque de su tractor" },

  // ── Las baterías del Taller (`api/routes/taller-baterias.ts`); el GET está en la lista del lector ──
  { metodo: "POST", ruta: /^\/api\/taller\/baterias\/modelos$/, porque: "dar de alta un modelo de batería" },
  { metodo: "POST", ruta: /^\/api\/taller\/baterias$/, porque: "cargar al stock una o varias baterías de un modelo" },
  { metodo: "POST", ruta: /^\/api\/taller\/baterias\/poner$/, porque: "poner una batería de stock en un vehículo" },
  { metodo: "POST", ruta: /^\/api\/taller\/baterias\/ya-puesta$/, porque: "cargar una batería que ya está puesta en un vehículo, sin pasar por Stock" },
  { metodo: "POST", ruta: /^\/api\/taller\/baterias\/sacar$/, porque: "sacar una batería de un vehículo y dejarla en stock" },
  { metodo: "POST", ruta: /^\/api\/taller\/baterias\/baja$/, porque: "dar de baja una batería, con su motivo" },
  { metodo: "POST", ruta: /^\/api\/taller\/baterias\/cantidad$/, porque: "cambiar cuántas baterías lleva un vehículo" },

  // ── Los repuestos sueltos del Taller (`api/routes/taller-repuestos.ts`); el GET está en la lista del lector ──
  { metodo: "POST", ruta: /^\/api\/taller\/repuestos$/, porque: "dar de alta un repuesto (suma si ya hay uno igual)" },
  { metodo: "POST", ruta: /^\/api\/taller\/repuestos\/movimiento$/, porque: "una entrada o una salida de un repuesto" },
  { metodo: "POST", ruta: /^\/api\/taller\/repuestos\/editar$/, porque: "corregir el nombre o la observación de un repuesto" },

  // ── Los services, los insumos y los mecánicos del Taller (`api/routes/taller-services.ts`) ──
  { metodo: "POST", ruta: /^\/api\/taller\/mecanicos$/, porque: "agregar un mecánico a la lista" },
  { metodo: "PATCH", ruta: /^\/api\/taller\/mecanicos\/\d+$/, porque: "corregir o dar de baja un mecánico" },
  { metodo: "POST", ruta: /^\/api\/taller\/insumos$/, porque: "agregar un modelo de filtro o un aceite" },
  { metodo: "PATCH", ruta: /^\/api\/taller\/insumos\/\d+$/, porque: "editar o dar de baja un modelo de filtro o un aceite" },
  { metodo: "POST", ruta: /^\/api\/taller\/insumos\/\d+\/movimientos$/, porque: "cargar una compra o un ajuste de stock" },
  { metodo: "POST", ruta: /^\/api\/taller\/insumos\/\d+\/pasar$/, porque: "pasar una carga al modelo correcto (dos ajustes en un paso)" },
  { metodo: "PUT", ruta: /^\/api\/taller\/camiones\/\d+\/insumos$/, porque: "cambiar qué insumo usa un camión" },
  { metodo: "PUT", ruta: /^\/api\/taller\/insumos\/\d+\/camiones$/, porque: "elegir qué matrículas usan un modelo de filtro o aceite" },
  { metodo: "POST", ruta: /^\/api\/taller\/services$/, porque: "cargar un service (descuenta los insumos del stock)" },
  { metodo: "PATCH", ruta: /^\/api\/taller\/services\/\d+$/, porque: "corregir un service" },
  { metodo: "DELETE", ruta: /^\/api\/taller\/services\/\d+$/, porque: "borrar un service (devuelve los insumos al stock)" },
];

export const LO_QUE_MIRA_EL_MECANICO: PedidoPermitido[] = [...LO_QUE_MIRA_EL_LECTOR, ...LO_PROPIO_DEL_MECANICO];

/** ¿Este pedido está en la lista blanca del mecánico? Todo lo que no esté es 403. */
export function mecanicoPuede(metodo: string, ruta: string): boolean {
  const m = metodo.toUpperCase();
  return LO_QUE_MIRA_EL_MECANICO.some((p) => p.metodo === m && p.ruta.test(ruta));
}
