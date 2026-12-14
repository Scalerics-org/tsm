/**
 * Qué puede pedirle al servidor el rol "solo mirar" (`lector`).
 *
 * "Y que él tenga opción solo de mirar, no tocar ni corregir. Vaya que toque un dedazo y borre
 * algo jajaja." — Rodrigo, 19/9/2026, dando de alta a su hermano Aníbal.
 *
 * Es una lista blanca y no una lista de prohibiciones a propósito. La API tiene más de cien
 * rutas y varias no llevan `requireRole`: se apoyan en la diferencia chofer/oficina, que a un
 * lector lo deja del lado de la oficina —o sea, del lado que borra viajes—. Con una lista de
 * prohibiciones, cada ruta nueva que alguien escriba mañana le queda abierta y nadie se entera
 * hasta que pase. Con la lista blanca, la ruta nueva le queda cerrada por omisión y hay que
 * acordarse de abrirla, que es el error barato.
 *
 * El freno se aplica en `requireAuth`, que es el único lugar por el que pasan todas las rutas.
 *
 * Los cinco pedidos de `/push` escriben, sí, pero sólo la fila de SU propio celular, y sin
 * ellas el aviso no le llega —que es la mitad de lo que Rodrigo pidió—.
 */
export interface PedidoPermitido {
  metodo: string;
  /** Contra `c.req.path`, que ya viene con el prefijo /api y sin la query. */
  ruta: RegExp;
  /** Para el reporte de la auditoría y para que se lea la lista de un vistazo. */
  porque: string;
}

export const LO_QUE_MIRA_EL_LECTOR: PedidoPermitido[] = [
  { metodo: "GET", ruta: /^\/api\/auth\/me$/, porque: "su propia sesión: sin esto no entra ni a la pantalla" },

  // La pantalla de Viajes.
  { metodo: "GET", ruta: /^\/api\/trips$/, porque: "la lista de viajes" },
  { metodo: "GET", ruta: /^\/api\/trips\/clientes$/, porque: "el filtro por cliente de la carga" },
  { metodo: "GET", ruta: /^\/api\/trips\/facturas$/, porque: "el filtro por factura o referencia" },
  { metodo: "GET", ruta: /^\/api\/trips\/\d+$/, porque: "la ficha de un viaje" },
  { metodo: "GET", ruta: /^\/api\/drivers$/, porque: "el filtro por chofer" },
  { metodo: "GET", ruta: /^\/api\/trucks$/, porque: "el filtro por camión" },
  { metodo: "GET", ruta: /^\/api\/providers$/, porque: "el filtro por viaje (proveedor)" },
  { metodo: "GET", ruta: /^\/api\/templates$/, porque: "el filtro por tipo de viaje" },
  { metodo: "GET", ruta: /^\/api\/photos\/.+$/, porque: "las fotos del viaje que está mirando" },
  // Bajarse el Excel de lo que está mirando sigue siendo mirar: no cambia un solo dato.
  { metodo: "GET", ruta: /^\/api\/reports\/trips\.csv$/, porque: "el Excel de la lista filtrada" },

  // Camiones, en SOLO LECTURA: la lista (`GET /api/trucks`, de arriba) y la ficha de cada uno.
  // "Raúl tiene que poder ver los camiones" — pedido del 7/10/2026, sin rol nuevo. Sólo GET: crear,
  // editar o borrar un camión, cargar una lectura o las horas de frío, y corregir o borrar una
  // surtida siguen cerrados (un test fija el 403 de cada uno).
  { metodo: "GET", ruta: /^\/api\/reports\/truck\/\d+$/, porque: "la ficha del camión: km, consumo mensual, viajes, vacíos y surtidas" },
  { metodo: "GET", ruta: /^\/api\/lecturas$/, porque: "las fotos del tacógrafo de la ficha, mes a mes (no la auditoría)" },
  { metodo: "GET", ruta: /^\/api\/frio$/, porque: "la cámara de frío de la ficha, en los camiones que la llevan" },

  // La pantalla de Consumo.
  // "Si al usuario de mi hermano le agregamos el resumen de los consumos, para ver. Solo esas dos
  // cosas: Viajes y Consumo." — Rodrigo, 22/9/2026. Es un endpoint propio y no `/reports/summary`
  // a propósito: el resumen trae además los kilos por cliente y lo que se factura, y eso no se
  // le abre. Éste devuelve sólo km, litros y rendimiento por camión.
  { metodo: "GET", ruta: /^\/api\/reports\/consumo$/, porque: "el consumo por camión, sin kilos ni cobros" },

  // El Taller, SÓLO PARA MIRAR (decisión de Gonzalo del 4/12/2026, para que Aníbal vea los precios de las cubiertas): cada GET
  // de `api/routes/taller-cubiertas.ts` y `taller-services.ts`. Ninguna escritura del Taller está acá: POST, PUT, PATCH y DELETE
  // siguen cerrados para el lector (un test recorre las dos listas y lo fija).
  { metodo: "GET", ruta: /^\/api\/taller\/modelos$/, porque: "los modelos de cubierta (con el último precio)" },
  { metodo: "GET", ruta: /^\/api\/taller\/cubiertas$/, porque: "las cubiertas, con su recorrido, sus km y su precio" },
  { metodo: "GET", ruta: /^\/api\/taller\/cubiertas\/\d+$/, porque: "el recorrido de una cubierta" },
  { metodo: "GET", ruta: /^\/api\/taller\/equipos$/, porque: "qué tractor lleva a qué remolque, con su historia" },
  { metodo: "GET", ruta: /^\/api\/taller\/equipos\/odometro\/\d+$/, porque: "el tacógrafo conocido de un tractor en una fecha" },
  { metodo: "GET", ruta: /^\/api\/taller\/baterias$/, porque: "las baterías: modelos, stock, qué lleva cada vehículo y su garantía (con el precio, que el lector sí ve)" },
  { metodo: "GET", ruta: /^\/api\/taller\/repuestos$/, porque: "los repuestos sueltos: lo que hay, su condición y su historia de entradas y salidas" },
  { metodo: "GET", ruta: /^\/api\/taller\/mecanicos$/, porque: "la lista de mecánicos" },
  { metodo: "GET", ruta: /^\/api\/taller\/insumos$/, porque: "los modelos de filtro y los aceites, con lo que hay de cada uno" },
  { metodo: "GET", ruta: /^\/api\/taller\/insumos\/\d+\/movimientos$/, porque: "las compras y los usos de un insumo" },
  { metodo: "GET", ruta: /^\/api\/taller\/asignaciones$/, porque: "qué insumo usa cada camión" },
  { metodo: "GET", ruta: /^\/api\/taller\/camiones\/\d+\/insumos$/, porque: "qué insumo usa un camión" },
  { metodo: "GET", ruta: /^\/api\/taller\/services$/, porque: "los services, con sus ítems" },
  { metodo: "GET", ruta: /^\/api\/taller\/costo-mantenimiento$/, porque: "el costo por km de mantenimiento (real y estimado) de cada vehículo y el promedio de la flota; con precios, que el lector sí ve" },
  { metodo: "GET", ruta: /^\/api\/taller\/services\/\d+$/, porque: "un service" },

  // Los avisos en su celular. Escriben, pero sólo su propia suscripción.
  { metodo: "GET", ruta: /^\/api\/push\/clave$/, porque: "la clave VAPID para suscribir el celular" },
  { metodo: "GET", ruta: /^\/api\/push\/estado$/, porque: "si ya tiene los avisos prendidos" },
  { metodo: "POST", ruta: /^\/api\/push\/suscribir$/, porque: "prender los avisos en su celular" },
  { metodo: "DELETE", ruta: /^\/api\/push\/suscribir$/, porque: "apagarlos" },
  { metodo: "POST", ruta: /^\/api\/push\/probar$/, porque: "probar que le llegan sin esperar un viaje" },
];

/** ¿Este pedido está en la lista blanca? Todo lo que no esté es 403. */
export function lectorPuede(metodo: string, ruta: string): boolean {
  const m = metodo.toUpperCase();
  return LO_QUE_MIRA_EL_LECTOR.some((p) => p.metodo === m && p.ruta.test(ruta));
}
