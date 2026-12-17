import { llegadaCorregida } from "../lib/llegada";
import { bloqueoPorCambioDeCargas, bloqueoPorFacturacion } from "../../shared/bloqueo-facturacion";
import { esReenvioDeCarga } from "../../shared/reenvio-de-carga";
import { campoSiNoInvalido, conCantidadesFijas, grupoIncompleto, missingField, problemaDeCantidad } from "../../shared/domain";
import { listaDeFacturas } from "../../shared/facturacion-por-cliente";
import { Hono } from "hono";
import type { Env, Vars } from "../env";
import { ok, fail } from "../lib/response";
import { requireAuth, requireRole } from "../middleware/auth";
import {
  FIELD_STAGE,
  PHOTO_KIND,
  type Descarga,
  MENSAJE_LECTURA_PENDIENTE,
  CODIGO_PIDE_CARGA_AL_SALIR,
  COBRO_TIPO,
  ROLES,
  bloqueaSalidaPorLectura,
  corrimientoEnDias,
  esFechaValida,
  plantillaParaCamion,
  plantillaVisibleParaChofer,
  TRIP_STATUS,
  UNIDAD,
  aplicarCobro,
  avisoViajeCerrado,
  destinoVisible,
  origenVisible,
  fotosFaltantes,
  parseRenglon,
  recorridoSegunCargas,
  requiereFotoCarga,
  sinCobro,
  sirveComoLugarDeCarga,
  type Trip,
  type TripSegment,
  type TripSegmentInput,
  type TripTemplate,
} from "../../shared/domain";
import { finDelViaje, kmEstimadosDelViaje } from "../../shared/vacios";
import { hoyEnUruguay } from "../../shared/vencimientos";
import {
  camposDeRuta,
  descargasDelPedido,
  destinoAlCierre,
  destinoSeEligeAlCerrar,
  pesoDe,
  valoresDeRuta,
} from "../../shared/en-ruta";
import * as tripsRepo from "../repos/trips";
import * as templatesRepo from "../repos/templates";
import * as photosRepo from "../repos/photos";
import { borrarObjeto } from "../lib/objetos-r2";
import * as libretaRepo from "../repos/libreta";
import * as lecturasRepo from "../repos/lecturas";
import * as driversRepo from "../repos/drivers";
import * as trucksRepo from "../repos/trucks";
import { MENSAJE_NO_ES_CAMION, esCamion } from "../../shared/clase-vehiculo";
import { salidaValida } from "../../shared/salida";
import { conDesvioDeEstancias } from "../../shared/estancias";
import { periodoDeHoy } from "../lib/periodo";
import { notificarOficina } from "../lib/avisos";
import { cabeceraCorregida } from "../lib/cabecera-viaje";

const trips = new Hono<{ Bindings: Env; Variables: Vars }>();
trips.use("*", requireAuth);

const nowIso = () => new Date().toISOString().replace("T", " ").slice(0, 19);

type Scope = { trip: Trip } | { error: string; status: 403 | 404 };
async function scoped(c: any): Promise<Scope> {
  const trip = await tripsRepo.getTrip(c.env.DB, Number(c.req.param("id")));
  if (!trip) return { error: "Viaje no encontrado", status: 404 };
  const user = c.get("user");
  if (user.role === ROLES.CHOFER && trip.driver_id !== user.driver_id) {
    return { error: "No podés acceder a este viaje", status: 403 };
  }
  return { trip };
}

/**
 * Id de la carga. Se respeta el que manda el cliente —así la foto que subió recién sigue
 * apuntando a su carga, y editar desde oficina no deja fotos huérfanas— pero se garantiza
 * que sea único dentro del viaje.
 */
function sidDe(raw: unknown, usados: Set<string>): string {
  const propuesto = typeof raw === "string" ? raw.trim() : "";
  const sid = propuesto && !usados.has(propuesto) ? propuesto : crypto.randomUUID();
  usados.add(sid);
  return sid;
}

// El mapeo de los once campos vive en domain.ts, compartido con la ruta de plantillas.
// Acá sólo se le agrega el sid y se descarta el renglón sin lugar de carga.
// (Ciudad y destino propios del renglón sólo llegan en el combinado genérico; en los demás
//  quedan null y vale lo del viaje.)
function parseSegments(raw: any, usados = new Set<string>()): TripSegmentInput[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((r: any) => ({ sid: sidDe(r?.sid, usados), ...parseRenglon(r) }))
    .filter((r) => r.remitente);
}

/**
 * Devuelve el viaje sacándole la facturación si quien pregunta es un chofer.
 * Se usa en TODA respuesta que lleve un viaje: alcanza con olvidarse en una para filtrarla.
 *
 * `extra` es para las respuestas que además del viaje llevan algo de la operación —los avisos
 * de una corrección, por ejemplo—. Existe para que esas rutas no tengan que salirse de acá:
 * la corrección de cabecera había armado su respuesta con `ok` a mano, y así es como el cobro
 * volvió a viajar al celular la vez pasada. Lo que se agregue por acá no es del viaje, así
 * que no vuelve a meter facturación.
 */
function okViaje(c: any, trip: Trip | null, extra?: Record<string, unknown>) {
  const esChofer = c.get("user").role === ROLES.CHOFER;
  const visible = trip && esChofer ? sinCobro(trip) : trip;
  return ok(c, visible && extra ? { ...visible, ...extra } : visible);
}

/** Completa la facturación de cada carga con las reglas. El chofer nunca manda esto. */
async function conCobro(db: D1Database, segs: TripSegmentInput[]) {
  if (!segs.length) return [];
  // Cada renglón que se guarda cuenta como un uso de los nombres que eligió. De ese contador
  // cuelgan el orden de la libreta (los más usados arriba, que es lo que hace que el chofer
  // los encuentre) y el aviso de la oficina antes de borrar. Estaba escrito y sin llamar:
  // los 42 nombres decían 0 usos.
  await libretaRepo.bumpUsos(db, segs.flatMap((s) => [s.remitente_id, ...s.cliente_ids]));
  // Y de paso se aprende de qué departamento es cada lugar de carga: el chofer eligió
  // "Artigas" y después "TIMBER", así que TIMBER es de Artigas. Con eso el selector se afina
  // solo y deja de mostrarle los de Montevideo a alguien que está cargando en el norte.
  await libretaRepo.aprenderDepartamento(
    db,
    segs
      .filter((s) => s.remitente_id != null && s.origen)
      .map((s) => ({ entryId: s.remitente_id as number, departamento: s.origen as string })),
  );
  return aplicarCobro(await libretaRepo.listReglas(db), segs);
}

/**
 * El primer renglón cuyo lugar de carga es un agrupador, o null si están todos bien.
 *
 * Los tres caminos que guardan renglones tienen que aplicar la misma regla. Antes vivía
 * inline en uno solo, y por eso la oficina podía grabar "Varios" como lugar de carga.
 */
async function primerAgrupador(db: D1Database, segs: TripSegmentInput[]): Promise<string | null> {
  for (const seg of segs) {
    if (seg.remitente_id == null) continue;
    const entrada = await libretaRepo.getEntry(db, seg.remitente_id);
    if (!sirveComoLugarDeCarga(entrada)) return entrada?.nombre ?? seg.remitente;
  }
  return null;
}

/**
 * Rearma el recorrido del viaje con sus cargas, si es de los que lo derivan.
 *
 * Se llama después de CADA escritura de renglones —agregar, corregir, borrar, y la edición
 * de oficina— porque el recorrido cambia con ellas: borrar la última carga mueve el destino
 * del viaje. Sólo aplica a las plantillas donde cada carga trae su propia ubicación; en las
 * de recorrido fijo (Mdeo → Bella Unión) el viaje ya sabe por dónde va y no se toca.
 */
async function recalcularRecorrido(
  db: D1Database,
  tripId: number,
  tpl: Pick<TripTemplate, "renglon_pide_ubicacion"> | null,
  segments: Pick<TripSegment, "origen" | "destino">[],
): Promise<void> {
  if (!tpl?.renglon_pide_ubicacion) return;
  const r = recorridoSegunCargas(segments);
  if (r) await tripsRepo.setRecorrido(db, tripId, r.origin, r.destination);
}

const mensajeAgrupador = (nombre: string) =>
  `"${nombre}" no sirve como lugar de carga: elegí dónde cargaste.`;


// GET /api/trips
trips.get("/", async (c) => {
  const user = c.get("user");
  const q = c.req.query();
  const filters: tripsRepo.TripFilters = {
    truckId: q.truck ? Number(q.truck) : undefined,
    status: (q.status as Trip["status"]) || undefined,
    provider: q.provider || undefined,
    cliente: q.cliente || undefined,
    templateId: Number(q.plantilla) > 0 ? Number(q.plantilla) : undefined,
    facturado: q.facturado === "si" || q.facturado === "no" ? q.facturado : undefined,
    pago: q.pago === "si" || q.pago === "no" ? q.pago : undefined,
    factura: listaDeFacturas(c.req.queries("factura")).slice(0, 40),
    from: q.from || undefined,
    to: q.to || undefined,
  };
  if (user.role === ROLES.CHOFER) {
    if (user.driver_id == null) return ok(c, []);
    filters.onlyDriverId = user.driver_id;
  } else if (q.driver) {
    filters.driverId = Number(q.driver);
  }
  if (user.role === ROLES.CHOFER) {
    return ok(c, (await tripsRepo.listTrips(c.env.DB, filters)).map(sinCobro));
  }
  // La oficina ve la marca de facturado en la lista: es donde filtra por mes y camión.
  return ok(c, await tripsRepo.listTripsFacturables(c.env.DB, filters));
});

// GET /api/trips/clientes — los clientes de las cargas, para filtrar Viajes. Sólo oficina: dice
// a quién se le cobra, y eso no baja al chofer.
// El lector también: es uno de los desplegables de la pantalla que mira.
trips.get("/clientes", requireRole(ROLES.ENCARGADO, ROLES.ADMIN, ROLES.LECTOR, ROLES.MECANICO), async (c) =>
  ok(c, await tripsRepo.listClientesDeCarga(c.env.DB)),
);

// GET /api/trips/facturas — las facturas y referencias que tienen los viajes, para filtrar Viajes.
// Sólo oficina y lector: es la misma información que ya ve en la columna de la lista. El chofer no.
trips.get("/facturas", requireRole(ROLES.ENCARGADO, ROLES.ADMIN, ROLES.LECTOR, ROLES.MECANICO), async (c) =>
  ok(c, await tripsRepo.listReferenciasDeFactura(c.env.DB)),
);

// GET /api/trips/active — viaje en curso del chofer
trips.get("/active", async (c) => {
  const user = c.get("user");
  if (user.role !== ROLES.CHOFER || user.driver_id == null) return ok(c, null);
  const activo = await tripsRepo.activeTripForDriver(c.env.DB, user.driver_id);
  return ok(c, activo ? sinCobro(activo) : null);
});

// GET /api/trips/salida-sugerida?truck=ID — desde dónde sale el camión: donde terminó su último viaje.
//
// Es la sugerencia de la pantalla de salida ("¿Desde dónde salís?"): casi siempre el chofer sólo confirma.
// Si no hay viaje anterior, o terminó en un lugar que la lista no conoce, no sugiere nada.
trips.get("/salida-sugerida", async (c) => {
  const user = c.get("user");
  const pedido = Number(c.req.query("truck"));
  const truckId = Number.isInteger(pedido) && pedido > 0 ? pedido : user.truck_id;
  if (!truckId) return ok(c, { sugerida: null });
  const ultimo = await tripsRepo.ultimoViajeDelCamion(c.env.DB, truckId);
  return ok(c, { sugerida: ultimo ? salidaValida(finDelViaje(ultimo)) : null });
});

// GET /api/trips/:id — detalle + fotos + definición de campos de la plantilla
trips.get("/:id", async (c) => {
  const s = await scoped(c);
  if ("error" in s) return fail(c, s.error, s.status);
  const [photos, tpl] = await Promise.all([
    photosRepo.listPhotos(c.env.DB, s.trip.id),
    s.trip.template_id ? templatesRepo.getTemplate(c.env.DB, s.trip.template_id) : Promise.resolve(null),
  ]);
  const esChofer = c.get("user").role === ROLES.CHOFER;
  const base = esChofer ? sinCobro(s.trip) : s.trip;
  const trip = { ...base, fields: tpl?.fields ?? [] };
  return ok(c, {
    trip,
    photos,
    arrival_photo_label: tpl?.arrival_photo_label ?? null,
    carga_photo_label: tpl?.carga_photo_label ?? null,
    // Lo que la pantalla del chofer necesita saber de la plantilla.
    multi_renglon: !!tpl?.multi_renglon,
    pide_kilometros: !!tpl?.pide_kilometros,
    viaje_vacio: !!tpl?.viaje_vacio,
    // Misma regla que valida el cierre: la pantalla no puede pedir algo que el backend no
    // exige. Sin R2 las fotos ni se guardan, así que tampoco se piden — si no, el chofer
    // no podría registrar una carga y le quedaría un "falta la foto" que nunca se va.
    foto_carga_requerida: !!c.env.FOTOS && requiereFotoCarga(tpl),
    renglon_pide_ubicacion: !!tpl?.renglon_pide_ubicacion,
    renglon_pide_departamento: !!tpl?.renglon_pide_departamento,
    provider_id: tpl?.provider_id ?? null,
    // Para que el cierre sepa qué partes del destino quedaron para el final. Es la misma
    // configuración que el chofer ya recibe en la lista de plantillas: no lleva facturación.
    campos_ubicacion: tpl?.campos_ubicacion ?? null,
  });
});

// POST /api/trips — el chofer inicia un viaje desde una plantilla
trips.post("/", async (c) => {
  const user = c.get("user");
  const esChoferQueSale = user.role === ROLES.CHOFER && user.driver_id != null;
  const esOficina = user.role === ROLES.ENCARGADO || user.role === ROLES.ADMIN;
  if (!esChoferQueSale && !esOficina) {
    return fail(c, "Solo un chofer puede iniciar un viaje", 403);
  }

  const b = await c.req.json<any>().catch(() => null);
  if (!b || !b.template_id) return fail(c, "Elegí el viaje", 400);

  // La oficina puede cargar un viaje a mano, para corregir uno que el chofer no registró.
  // Como no lo está manejando ella, tiene que decir de quién es; el chofer siempre es él.
  const driverId = esChoferQueSale ? user.driver_id : b.driver_id ? Number(b.driver_id) : null;
  if (driverId == null) return fail(c, "Elegí de qué chofer es el viaje", 400);

  // Un viaje a la vez: hasta no cerrar el actual no se puede abrir otro. Evita que se
  // acumulen viajes abiertos sin evidencia y que la oficina no sepa cuál está en curso.
  // No aplica a la oficina: está cargando un viaje que YA pasó, no abriendo uno.
  if (esChoferQueSale) {
    const abierto = await tripsRepo.activeTripForDriver(c.env.DB, driverId);
    if (abierto) {
      return fail(
        c,
        `Todavía tenés un viaje sin cerrar: ${origenVisible(abierto)} → ${destinoVisible(abierto)}. Registrá la llegada antes de empezar otro.`,
        409,
      );
    }
  }

  const truckId = b.truck_id ? Number(b.truck_id) : user.truck_id;
  // La oficina nunca tiene camión propio, así que "no tenés un camión asignado" no le decía
  // nada: lo que le falta es elegirlo.
  if (!truckId) {
    const suyo = user.role === ROLES.CHOFER;
    return fail(c, suyo ? "No tenés un camión asignado" : "Elegí el camión del viaje", 400);
  }

  // Un remolque no sale de viaje: el chofer no lo ve en la lista, pero el servidor no se fía de eso.
  if (await trucksRepo.esRemolqueOMontacargas(c.env.DB, truckId)) return fail(c, MENSAJE_NO_ES_CAMION, 400);

  // La foto del tacógrafo del mes, antes de salir.
  //
  // "Por ahora vamos a bloquearla, total es solo una foto al tacógrafo, no es complicado."
  // Bloquea EMPEZAR, no cerrar: el que arrancó el 31 termina su viaje el 1 sin que le pidan
  // nada —"si un chofer justo está en ruta cuando cambia el día, que le permita terminar el
  // viaje"— justamente porque este control está acá y no en el cierre.
  //
  // La oficina pasa: está cargando un viaje que ya pasó, no saliendo a la ruta.
  if (esChoferQueSale) {
    // El camión ASIGNADO, que es el mismo del que la pantalla le pide la foto. Si acá se
    // mirara el que sale manejando hoy, el que agarra otro camión quedaría trabado por una
    // lectura que la app nunca le va a pedir, y no tendría forma de destrabarse.
    // Sin `?? truckId`: si el chofer se quedó sin camión asignado, la pantalla de inicio no
    // le ofrece cargar ninguna foto —para ella no tiene camión— y bloquearlo por el que
    // agarró hoy lo dejaba sin ninguna acción posible en la app, esperando un llamado a la
    // oficina. `bloqueaSalidaPorLectura` con null no bloquea, y es a propósito.
    // El asignado ya lo releyó `requireAuth` de la base para este pedido.
    const suyo = user.truck_id;
    const lectura = suyo == null ? null : await lecturasRepo.getLectura(c.env.DB, suyo, periodoDeHoy());
    if (bloqueaSalidaPorLectura(suyo, lectura != null)) {
      return fail(c, MENSAJE_LECTURA_PENDIENTE, 409);
    }
  }

  const tpl = await templatesRepo.getTemplate(c.env.DB, Number(b.template_id));
  if (!tpl || !tpl.active) return fail(c, "Plantilla de viaje no disponible", 404);
  // Una plantilla con fecha `visible_desde` futura (la zafra de arroz, hasta el 15/1) no existe para el chofer: la lista
  // no se la ofrece y esto cierra el otro lado, el id mandado a mano. Es la misma regla que la lista
  // (`plantillaVisibleParaChofer`). La oficina pasa: carga viajes que ya pasaron y ve la plantilla siempre.
  if (user.role === ROLES.CHOFER && !plantillaVisibleParaChofer(tpl, hoyEnUruguay())) {
    return fail(c, "Plantilla de viaje no disponible", 404);
  }

  // El destino se sigue exigiendo, SALVO en los viajes donde cada carga trae su propia
  // ubicación: ahí el recorrido lo arman las cargas y preguntarlo antes de arrancar era
  // pedirle al chofer dos veces el mismo dato.
  //
  // Tampoco al chofer cuando la plantilla lo deja para el cierre: "hoy sólo donde cargo y le dé
  // iniciar viaje" (Rodrigo, de los internacionales). La oficina sí lo manda siempre: carga un
  // viaje que ya pasó y nace cerrado, así que no hay un cierre después donde preguntarlo.
  const destinoAlFinal = esChoferQueSale && destinoSeEligeAlCerrar(tpl.campos_ubicacion);
  if (!tpl.renglon_pide_ubicacion && !destinoAlFinal && !b.destino) return fail(c, "Elegí el destino", 400);

  const values: Record<string, string> = b.field_values ?? {};
  const missing = missingField(tpl, "carga", values);
  if (missing) return fail(c, `Falta: ${missing}`, 400);
  const grupo = grupoIncompleto(tpl, "carga", values);
  if (grupo) return fail(c, grupo, 400);
  const noEsSiNo = campoSiNoInvalido(tpl, "carga", values);
  if (noEsSiNo) return fail(c, `${noEsSiNo}: elegí Sí o No`, 400);

  const weightField = tpl.fields.find((f) => f.is_weight);
  const weight = weightField && values[weightField.key] ? Number(values[weightField.key]) : null;

  // Esconder la plantilla de la lista no alcanza: el id viaja en el pedido y se puede mandar
  // igual. Sin este control la restricción por camión es decorativa.
  // La oficina pasa: es quien define la asignación, y puede necesitar una excepción puntual.
  if (
    user.role === ROLES.CHOFER &&
    !plantillaParaCamion(tpl, truckId, await trucksRepo.plantillasDelCamion(c.env.DB, truckId))
  ) {
    return fail(c, "Ese viaje no es de tu camión", 403);
  }

  // Los fijos se instancian SIEMPRE, no solo cuando el pedido no trae renglones: si no,
  // alcanzaba con crear el viaje mandando `segments` propios para que la ida y la vuelta de
  // la oficina no existieran nunca.
  const deLaPlantilla = (await conCobro(c.env.DB, parseSegments(tpl.renglones_fijos ?? []))).map((x) => ({
    ...x,
    fijo: true,
  }));
  // La oficina carga un viaje que YA PASÓ: nace cerrado, y no hay un paso después donde
  // completarles la cantidad a las cargas fijas — el chofer la completa con el viaje en
  // curso, y éste nunca lo está. Por eso viene en el mismo pedido y es obligatoria. Sin esto,
  // la ida y la vuelta de Manassi o el tramo de Agencia nacían sin cantidad y sin ninguna
  // forma de ponérsela; y si la oficina la volvía a cargar a mano, quedaba duplicada.
  const fijos = esOficina ? conCantidadesFijas(deLaPlantilla, b.cantidades_fijas) : deLaPlantilla;
  if (esOficina) {
    const sinCantidad = fijos.find((x) => x.cantidad == null);
    if (sinCantidad) return fail(c, `Falta la cantidad de la carga fija "${sinCantidad.remitente}".`, 400);
  }
  // Un viaje de un solo tramo no lleva renglones del chofer: cada renglón es una unidad
  // facturable, y ahí no hay ninguna que armar. La oficina sí puede, por PUT /:id/segments.
  const propios =
    user.role === ROLES.CHOFER && !tpl.multi_renglon
      ? []
      : parseSegments(b.segments, new Set(fijos.map((x) => x.sid)));

  // Las plantillas que salen ya cargadas piden la carga ANTES de salir: sin esto el viaje figura
  // "en curso" sin que el chofer haya cargado nada (Rodrigo, 24/9, Otros Viajes). Cuenta también
  // el renglón que la plantilla ya trae puesto. Sólo al chofer: la oficina carga viajes que ya
  // pasaron y nacen cerrados. Y sólo si la plantilla admite cargas: en una de un solo tramo el
  // chofer no las puede armar, y exigirlas lo dejaría sin poder salir nunca.
  //
  // La foto de esa carga se sube en un pedido aparte, después del alta: acá no se puede exigir.
  // La pantalla no deja confirmar sin ella, y el cierre del viaje la sigue exigiendo.
  if (esChoferQueSale && tpl.exige_carga_al_salir && tpl.multi_renglon && fijos.length + propios.length === 0) {
    // Con código: la pantalla pudo haber traído la plantilla ANTES de que se prendiera el tilde, y
    // entonces no dibujó el formulario. Sabiéndolo, vuelve a traerla y lo muestra.
    return fail(c, "Para salir tenés que agregar la carga.", 400, CODIGO_PIDE_CARGA_AL_SALIR);
  }

  const cantidadMala = [...fijos, ...propios].map((x) => problemaDeCantidad(x.cantidad)).find(Boolean);
  if (cantidadMala) return fail(c, cantidadMala, 400);

  const agrupadorAlta = await primerAgrupador(c.env.DB, propios);
  if (agrupadorAlta) return fail(c, mensajeAgrupador(agrupadorAlta), 400);

  const extra = await conCobro(c.env.DB, propios);

  const id = await tripsRepo.startTrip(c.env.DB, {
    template_id: tpl.id,
    provider_name: tpl.provider_name ?? "",
    origin: b.origin ? String(b.origin) : tpl.origin,
    // El remitente puede venir de la libreta (plantillas con campos_ubicacion);
    // si no, se mantiene el fijo de la plantilla.
    remite: b.remitente ? String(b.remitente).trim() : tpl.remite,
    destination: b.destino ? String(b.destino) : "",
    destinatario: b.destinatario ? String(b.destinatario) : null,
    driver_id: driverId,
    truck_id: truckId,
    cargo_type: tpl.cargo_type,
    kilos_carga: weight != null && !isNaN(weight) ? weight : null,
    field_values: values,
    // Los renglones que la oficina dejó puestos (la ida y la vuelta de Manassi) se crean
    // junto con el viaje: el chofer no los arma, sólo les completa la cantidad y la foto.
    // Cada viaje los instancia con su propio sid — si vinieran con uno de la plantilla,
    // todos los viajes compartirían el mismo y las fotos de uno aparecerían en los demás.
    segments: [...fijos, ...extra],
    kilometros: b.kilometros != null && b.kilometros !== "" ? Number(b.kilometros) : null,
    // Opcional y a prueba de versiones viejas: sin el campo, o con algo que la lista no reconoce, queda en
    // null y los vacíos se calculan como siempre. Nunca frena la salida.
    salida_desde: salidaValida(b.salida_desde),
  },
  // Si lo carga la oficina es porque el viaje ya se hizo y no quedó registrado: nace cerrado,
  // con la fecha que indique. Por eso tampoco se le exigen las fotos — no hubo app en el
  // momento, que es justamente el motivo por el que se está cargando a mano.
  esOficina
    ? {
        userId: user.id,
        when: nowIso(),
        startedAt: b.fecha ? `${String(b.fecha).slice(0, 10)} 00:00:00` : nowIso(),
      }
    : undefined,
  );
  // Si el viaje nace con cargas propias (la salida de las plantillas que piden la carga antes de
  // salir), el recorrido se arma ya con ellas: sin esto quedaba "origen a definir → destino a
  // definir" hasta que se agregara otra carga, con la primera ya puesta.
  await recalcularRecorrido(c.env.DB, id, tpl, [...fijos, ...extra]);
  return okViaje(c, await tripsRepo.getTrip(c.env.DB, id));
});

// POST /api/trips/:id/segments — el chofer suma una carga al viaje en curso.
trips.post("/:id/segments", async (c) => {
  const s = await scoped(c);
  if ("error" in s) return fail(c, s.error, s.status);
  if (s.trip.status !== TRIP_STATUS.EN_CURSO) return fail(c, "El viaje no está en curso", 409);

  // Esconder el panel de cargas no alcanza: el id del viaje viaja en el pedido y se puede
  // mandar igual. Si la plantilla es de un solo tramo el chofer no arma renglones.
  // La oficina pasa: corrige por PUT /:id/segments.
  const tplSeg = s.trip.template_id
    ? await templatesRepo.getTemplate(c.env.DB, s.trip.template_id)
    : null;
  if (c.get("user").role === ROLES.CHOFER && tplSeg && !tplSeg.multi_renglon) {
    return fail(c, "Este viaje no lleva cargas por renglón", 403);
  }

  const b = (await c.req.json().catch(() => ({}))) as { segments?: unknown };
  // Un renglón con un sid que ya está guardado (y el mismo lugar de carga) es un reenvío: el
  // pedido llegó, se perdió la respuesta y el celular lo mandó otra vez. No se guarda de nuevo,
  // y si eran todos reenvíos se devuelve el viaje tal cual.
  const pedidas = Array.isArray(b.segments) ? b.segments : [];
  const sinReenvios = pedidas.filter((r) => !esReenvioDeCarga(r, s.trip.segments));
  if (pedidas.length && !sinReenvios.length) return okViaje(c, s.trip);

  // Los sid ya usados entran al set para que una carga nueva no pise el de otra —
  // y con él, la foto de otra.
  const nuevos = parseSegments(sinReenvios, new Set(s.trip.segments.map((x) => x.sid)));
  if (!nuevos.length) return fail(c, "Falta el lugar de carga", 400);
  const cantidadMala = nuevos.map((x) => problemaDeCantidad(x.cantidad)).find(Boolean);
  if (cantidadMala) return fail(c, cantidadMala, 400);

  const agrupador = await primerAgrupador(c.env.DB, nuevos);
  if (agrupador) return fail(c, mensajeAgrupador(agrupador), 400);

  const todos = [...s.trip.segments, ...(await conCobro(c.env.DB, nuevos))];
  await tripsRepo.updateSegments(c.env.DB, s.trip.id, todos);
  await recalcularRecorrido(c.env.DB, s.trip.id, tplSeg, todos);
  return okViaje(c, await tripsRepo.getTrip(c.env.DB, s.trip.id));
});

/**
 * PATCH /api/trips/:id/segments/:sid — el chofer completa la cantidad de una carga.
 *
 * Es lo que necesitan los viajes con renglones ya puestos: la oficina dejó armada la ida
 * y la vuelta, y al chofer sólo le queda decir cuántos pallets y sacar la foto. No puede
 * tocar el lugar ni los clientes — eso lo definió la oficina y es de donde sale el cobro.
 */
trips.patch("/:id/segments/:sid", async (c) => {
  const s = await scoped(c);
  if ("error" in s) return fail(c, s.error, s.status);
  if (s.trip.status !== TRIP_STATUS.EN_CURSO) return fail(c, "El viaje no está en curso", 409);

  const sid = c.req.param("sid");
  if (!s.trip.segments.some((x) => x.sid === sid)) return fail(c, "Carga inexistente", 404);

  const b = (await c.req.json().catch(() => ({}))) as { cantidad?: unknown; unidad?: unknown; remito?: unknown };
  const cantidad = b.cantidad != null && b.cantidad !== "" ? Number(b.cantidad) : null;
  const cantidadMala = problemaDeCantidad(cantidad);
  if (cantidadMala) return fail(c, cantidadMala, 400);

  const actualizados = s.trip.segments.map((x) =>
    x.sid !== sid
      ? x
      : {
          ...x,
          cantidad,
          unidad: cantidad != null && (b.unidad === UNIDAD.KILOS || b.unidad === UNIDAD.PALLETS)
            ? b.unidad
            : cantidad != null
              ? x.unidad
              : null,
          remito: b.remito ? String(b.remito).trim() : x.remito,
        },
  );
  await tripsRepo.updateSegments(c.env.DB, s.trip.id, actualizados);
  return okViaje(c, await tripsRepo.getTrip(c.env.DB, s.trip.id));
});

// DELETE /api/trips/:id/segments/:sid — quitar una carga cargada por error.
trips.delete("/:id/segments/:sid", async (c) => {
  const s = await scoped(c);
  if ("error" in s) return fail(c, s.error, s.status);
  if (s.trip.status !== TRIP_STATUS.EN_CURSO) return fail(c, "El viaje no está en curso", 409);
  // Se identifica por `sid` y no por posición. Con el índice, un segundo toque sobre la misma
  // fila (señal mala, la pantalla no se había refrescado) borraba la carga SIGUIENTE: el
  // backend ya había sacado la primera y la posición pasaba a apuntar a otra. Probado, y era
  // una carga facturable perdida sin rastro. `sid` es lo único estable — el resto del renglón
  // (la cantidad, la foto, la corrección de oficina) ya se direccionaba así.
  const sid = c.req.param("sid");
  const objetivo = s.trip.segments.find((x) => x.sid === sid);
  if (!objetivo) return fail(c, "Esa carga ya no está en el viaje", 404);

  // La ida y la vuelta las dejó puestas la oficina, y de ahí sale el cobro: el chofer les
  // completa la cantidad y la foto, no las saca. Es la misma razón por la que el PATCH no lo
  // deja tocar el lugar ni los clientes. La oficina corrige por PUT /:id/segments.
  if (c.get("user").role === ROLES.CHOFER && objetivo.fijo) {
    return fail(c, "Ese renglón lo puso la oficina: no se puede quitar.", 403);
  }

  const quedan = s.trip.segments.filter((x) => x.sid !== sid);
  await tripsRepo.updateSegments(c.env.DB, s.trip.id, quedan);
  // Borrar la primera o la última carga mueve el recorrido del viaje.
  await recalcularRecorrido(
    c.env.DB,
    s.trip.id,
    s.trip.template_id ? await templatesRepo.getTemplate(c.env.DB, s.trip.template_id) : null,
    quedan,
  );
  return okViaje(c, await tripsRepo.getTrip(c.env.DB, s.trip.id));
});

// PUT /api/trips/:id/segments — la oficina corrige las cargas, incluso de un viaje cerrado.
trips.put("/:id/segments", requireRole(ROLES.ENCARGADO, ROLES.ADMIN), async (c) => {
  const facturable = await tripsRepo.getTripFacturable(c.env.DB, Number(c.req.param("id")));
  if (!facturable) return fail(c, "Viaje no encontrado", 404);
  // Borrar y cambiar la fecha ya frenaban acá; esto se había quedado afuera y dejaba
  // cambiar cantidades — y con ellas el cobro— de un viaje que ya está en una factura emitida.
  const bloqueo = bloqueoPorFacturacion(facturable, { tipo: "viaje", cambio: "cargas" });
  if (bloqueo) return fail(c, bloqueo, 409);
  const trip = facturable;
  const b = (await c.req.json().catch(() => ({}))) as { segments?: unknown };
  const segs = parseSegments(b.segments);
  const cantidadMala = segs.map((x) => problemaDeCantidad(x.cantidad)).find(Boolean);
  if (cantidadMala) return fail(c, cantidadMala, 400);

  // La misma regla que ya frena al chofer: "Varios" no vale como lugar de carga. Faltaba
  // acá, así que la oficina podía dejarlo grabado — y ése es el dato que no se puede perder.
  const agrupador = await primerAgrupador(c.env.DB, segs);
  if (agrupador) return fail(c, mensajeAgrupador(agrupador), 400);

  const conReglas = await conCobro(c.env.DB, segs);

  // `fijo` no viaja en lo que manda el cliente (no está en TripSegmentInput), así que sin
  // esto una corrección de oficina le sacaba la marca a la ida y la vuelta de Manassi y el
  // chofer pasaba a poder borrarlas. Se recupera por sid, que es lo único estable: el orden
  // de los renglones lo decide quien corrige.
  const eranFijos = new Set(trip.segments.filter((x) => x.fijo).map((x) => x.sid));

  // La oficina puede fijar el cobro a mano; eso no lo pisa la regla después.
  //
  // Se empareja por `sid` y no por posición: `parseSegments` descarta los renglones sin lugar
  // de carga, así que una fila vacía en el medio corría el índice y el cobro escrito a mano
  // aterrizaba en OTRO renglón, o se perdía. Verificado antes de arreglarlo.
  const manuales = new Map<string, any>();
  if (Array.isArray(b.segments)) {
    for (const m of b.segments as any[]) {
      if (m?.cobro_manual && m?.sid) manuales.set(String(m.sid), m);
    }
  }

  const finales = conReglas.map((seg) => {
    const conFijo = eranFijos.has(seg.sid) ? { ...seg, fijo: true } : seg;
    const m = manuales.get(seg.sid);
    if (!m) return conFijo;
    // El id de la libreta se conserva sólo si el nombre sigue siendo el mismo: si la oficina
    // escribió otro a mano, el id viejo apuntaría a un cliente que ya no es.
    const previo = trip.segments.find((x) => x.sid === seg.sid);
    const cobroId = previo && previo.cobro_a === (m.cobro_a ?? null) ? (previo.cobro_id ?? null) : null;
    return {
      ...conFijo,
      cobro_tipo: m.cobro_tipo ?? null,
      cobro_a: m.cobro_a ?? null,
      cobro_manual: true,
      cobro_id: cobroId,
    };
  });

  // En un viaje por cliente, lo único que se frena es lo que toca a un cliente ya facturado.
  const bloqueoCargas = bloqueoPorCambioDeCargas(facturable, finales);
  if (bloqueoCargas) return fail(c, bloqueoCargas, 409);

  await tripsRepo.updateSegments(c.env.DB, trip.id, finales, {
    userId: c.get("user").id,
    when: nowIso(),
  });
  await recalcularRecorrido(
    c.env.DB,
    trip.id,
    trip.template_id ? await templatesRepo.getTemplate(c.env.DB, trip.template_id) : null,
    finales,
  );
  return ok(c, await tripsRepo.getTrip(c.env.DB, trip.id));
});

/**
 * PUT /api/trips/:id/descargas — la oficina corrige dónde descargó un viaje del modelo nuevo.
 *
 * Por cada lugar: departamento, dónde descargó, kilos o pallets y la marca de "falta la boleta".
 * Puede agregar o quitar un lugar: el chofer pudo olvidarse de uno o cargar uno de más. Un lugar
 * con `sid` conserva sus fotos; uno sin `sid` es nuevo y recibe uno.
 *
 * Los viajes del modelo anterior (la descarga vive en cada carga) NO entran por acá: se siguen
 * corrigiendo donde se corrigen hoy. Un viaje facturado no se toca (409), y quitar un lugar que
 * tiene fotos de boleta tampoco: primero se borran las fotos, para no dejarlas colgando de un
 * lugar que ya no existe. Queda registrado quién y cuándo.
 */
trips.put("/:id/descargas", requireRole(ROLES.ENCARGADO, ROLES.ADMIN), async (c) => {
  const trip = await tripsRepo.getTripFacturable(c.env.DB, Number(c.req.param("id")));
  if (!trip) return fail(c, "Viaje no encontrado", 404);
  const bloqueo = bloqueoPorFacturacion(trip, { tipo: "viaje", cambio: "descargas" });
  if (bloqueo) return fail(c, bloqueo, 409);
  if (!trip.descargas) {
    return fail(
      c,
      "Este viaje es del modelo anterior: dónde descargó se corrige en cada carga, con Corregir lugares.",
      409,
    );
  }

  const b = (await c.req.json().catch(() => ({}))) as { descargas?: unknown };
  const pedido = Array.isArray(b.descargas)
    ? b.descargas.map((d: any) => ({ ...d, sid: String(d?.sid ?? "").trim() || crypto.randomUUID() }))
    : b.descargas;
  const r = descargasDelPedido(pedido);
  if ("error" in r) return fail(c, r.error, 400);

  // Un lugar con fotos no se quita: sus fotos quedarían colgando de algo que ya no existe.
  const quedan = new Set(r.descargas.map((d) => d.sid));
  const fotos = await photosRepo.listPhotos(c.env.DB, trip.id);
  const conFotos = trip.descargas.filter(
    (d) => !quedan.has(d.sid) && fotos.some((f) => f.kind === PHOTO_KIND.DESCARGA && f.segment_sid === d.sid),
  );
  if (conFotos.length) {
    return fail(
      c,
      `Antes de sacar ${conFotos.map((d) => d.lugar).join(", ")} borrá las fotos de su boleta: no pueden quedar sin un lugar.`,
      409,
    );
  }

  const destination = r.descargas[r.descargas.length - 1].departamento;
  const conDesvio = conDesvioDeEstancias(r.descargas, await libretaRepo.estanciasConKm(c.env.DB));
  await tripsRepo.setDescargas(c.env.DB, trip.id, conDesvio, { userId: c.get("user").id, when: nowIso() });
  await tripsRepo.setRecorrido(c.env.DB, trip.id, trip.origin, destination);
  return ok(c, await tripsRepo.getTrip(c.env.DB, trip.id));
});

/**
 * PUT /api/trips/:id/segments/:sid/cobro — la oficina fija a quién se le cobra UNA carga.
 *
 * Es el tick de la columna Cliente en la lista de Viajes. Existe aparte de `PUT /segments` porque
 * ése recibe la lista entera y, por cada guardado, cuenta usos de la libreta, vuelve a resolver
 * por regla las cargas que no son manuales y depende de que el navegador reenvíe bien todas las
 * demás. Acá se toca una sola carga y las otras quedan exactamente como estaban.
 *
 * Body: { cobro_tipo: "cliente" | "proveedor", cobro_a?: string, cobro_id?: number }.
 *  - Con `cobro_id` (cliente de la libreta) el nombre lo pone el servidor: el que manda el navegador
 *    no puede contradecir a la entrada.
 *  - `{ cobro_tipo: null }` saca la asignación y la carga vuelve a las reglas de la libreta.
 *
 * Lo que se guarda queda `cobro_manual: true`: ninguna regla lo pisa después. Un viaje facturado
 * no se toca (409), igual que en las demás rutas de corrección.
 */
trips.put("/:id/segments/:sid/cobro", requireRole(ROLES.ENCARGADO, ROLES.ADMIN), async (c) => {
  const trip = await tripsRepo.getTripFacturable(c.env.DB, Number(c.req.param("id")));
  if (!trip) return fail(c, "Viaje no encontrado", 404);
  const bloqueo = bloqueoPorFacturacion(trip, { tipo: "carga", sid: c.req.param("sid") });
  if (bloqueo) return fail(c, bloqueo, 409);
  if (trip.status === TRIP_STATUS.CANCELADO) return fail(c, "Un viaje cancelado no se factura.", 409);

  const sid = c.req.param("sid");
  if (!trip.segments.some((x) => x.sid === sid)) return fail(c, "Esa carga no existe en el viaje", 404);

  const b = (await c.req.json().catch(() => ({}))) as { cobro_tipo?: unknown; cobro_a?: unknown; cobro_id?: unknown };

  let cambio: Pick<TripSegment, "cobro_tipo" | "cobro_a" | "cobro_manual" | "cobro_id">;
  if (b.cobro_tipo === null) {
    cambio = { cobro_tipo: null, cobro_a: null, cobro_manual: false, cobro_id: null };
  } else {
    if (b.cobro_tipo !== COBRO_TIPO.CLIENTE && b.cobro_tipo !== COBRO_TIPO.PROVEEDOR) {
      return fail(c, "Elegí si se le cobra a un cliente o a un proveedor.", 400);
    }
    let nombre = typeof b.cobro_a === "string" ? b.cobro_a.trim() : "";
    let cobroId: number | null = null;
    if (b.cobro_tipo === COBRO_TIPO.CLIENTE && b.cobro_id != null) {
      const entrada = await libretaRepo.getEntry(c.env.DB, Number(b.cobro_id));
      if (!entrada) return fail(c, "Ese cliente no está en la libreta", 404);
      nombre = entrada.nombre;
      cobroId = entrada.id;
    }
    if (!nombre) return fail(c, "Falta a quién se le cobra.", 400);
    if (nombre.length > 120) return fail(c, "El nombre es demasiado largo.", 400);
    cambio = { cobro_tipo: b.cobro_tipo, cobro_a: nombre, cobro_manual: true, cobro_id: cobroId };
  }

  let segments = trip.segments.map((x) => (x.sid === sid ? { ...x, ...cambio } : x));
  if (cambio.cobro_tipo === null) {
    // Sin asignación a mano, esa carga vuelve a lo que digan las reglas de hoy.
    const reglas = await libretaRepo.listReglas(c.env.DB);
    segments = segments.map((x) => (x.sid === sid ? aplicarCobro(reglas, [x])[0] : x));
  }

  // La carga de un cliente facturado no se mueve (arriba), y tampoco se le suma una a uno ya facturado.
  const bloqueoNuevo = bloqueoPorCambioDeCargas(trip, segments);
  if (bloqueoNuevo) return fail(c, bloqueoNuevo, 409);

  await tripsRepo.updateSegments(c.env.DB, trip.id, segments, {
    userId: c.get("user").id,
    when: nowIso(),
  });
  return ok(c, await tripsRepo.getTrip(c.env.DB, trip.id));
});

/**
 * PATCH /api/trips/:id/campos — el chofer completa en el camino los datos del puente.
 *
 * "Después para continuar, que le pida el nro del MIC y la foto. Y luego sí cerrarlo." La hoja
 * del MIC se la dan en la frontera, así que no se puede pedir al salir. La foto va por
 * /photos como cualquier otra; acá van sólo los campos, y sólo los de la etapa "ruta": los de
 * la carga ya se dieron al salir y los corrige la oficina.
 */
trips.patch("/:id/campos", async (c) => {
  const s = await scoped(c);
  if ("error" in s) return fail(c, s.error, s.status);
  if (s.trip.status !== TRIP_STATUS.EN_CURSO) return fail(c, "El viaje no está en curso", 409);

  const tpl = s.trip.template_id ? await templatesRepo.getTemplate(c.env.DB, s.trip.template_id) : null;
  const campos = tpl?.fields ?? [];
  if (!camposDeRuta(campos).length) return fail(c, "Este viaje no lleva datos para completar en el camino", 400);

  const b = (await c.req.json().catch(() => null)) as { field_values?: unknown } | null;
  const r = valoresDeRuta(campos, b?.field_values);
  if ("error" in r) return fail(c, r.error, 400);

  const merged = { ...s.trip.field_values, ...r.values };
  await tripsRepo.setFieldValues(c.env.DB, s.trip.id, merged);
  // Si el peso fuera de los del camino, la columna "Kilos" del Excel sale de acá.
  await guardarPesoSiCambio(c.env.DB, s.trip, campos, merged);
  return okViaje(c, await tripsRepo.getTrip(c.env.DB, s.trip.id));
});

/**
 * Pasa el peso del campo a `trips.kilos` si cambió.
 *
 * Al salir lo hace el alta. Pero si el peso se pide en el camino o al cerrar —"cuando lleguen:
 * …kilos y foto"— nadie lo pasaba, y la columna "Kilos" del Excel y los totales por cliente,
 * que salen de `trips.kilos`, quedaban vacíos para esos viajes.
 *
 * Sólo si el peso NO es de la carga: ése ya lo guardó el alta, y si la oficina lo corrigió
 * después, volver a leerlo del texto crudo del campo podría pisar el corregido.
 */
async function guardarPesoSiCambio(
  db: D1Database,
  trip: Trip,
  campos: TripTemplate["fields"],
  values: Record<string, string>,
): Promise<void> {
  if (campos.some((f) => f.is_weight && f.stage === FIELD_STAGE.CARGA)) return;
  const peso = pesoDe(campos, values);
  if (peso != null && peso !== trip.kilos_carga) await tripsRepo.setKilos(db, trip.id, peso);
}

// POST /api/trips/:id/finish — registrar llegada (campos de descarga + observaciones)
trips.post("/:id/finish", async (c) => {
  const s = await scoped(c);
  if ("error" in s) return fail(c, s.error, s.status);
  if (s.trip.status !== TRIP_STATUS.EN_CURSO) return fail(c, "El viaje no está en curso", 409);

  const b = (await c.req.json().catch(() => ({}))) as {
    field_values?: Record<string, string>;
    notes?: string;
    kilometros?: number;
    destino?: unknown;
    destinatario?: unknown;
    descargas?: unknown;
  };
  const merged = { ...s.trip.field_values, ...(b.field_values ?? {}) };

  const tpl = s.trip.template_id ? await templatesRepo.getTemplate(c.env.DB, s.trip.template_id) : null;
  if (tpl) {
    // Los del camino también: si no los cargó en el puente, se los pide el cierre.
    const missing = missingField(tpl, FIELD_STAGE.DESCARGA, merged) ?? missingField(tpl, FIELD_STAGE.RUTA, merged);
    if (missing) return fail(c, `Falta: ${missing}`, 400);
    const grupo = grupoIncompleto(tpl, FIELD_STAGE.DESCARGA, merged) ?? grupoIncompleto(tpl, FIELD_STAGE.RUTA, merged);
    if (grupo) return fail(c, grupo, 400);
    const noEsSiNo = campoSiNoInvalido(tpl, FIELD_STAGE.DESCARGA, merged) ?? campoSiNoInvalido(tpl, FIELD_STAGE.RUTA, merged);
    if (noEsSiNo) return fail(c, `${noEsSiNo}: elegí Sí o No`, 400);
  }

  // "Cuando lleguen: departamento, donde descargo…". Se valida con los campos, antes de
  // escribir nada: si falta el destino, el viaje queda como estaba.
  // Con las descargas por lugar el destino del viaje sale del último lugar (más abajo) y no se pide
  // aparte: una plantilla que todavía tenga el destino "al cerrar" configurado no puede frenar el cierre.
  const destino = tpl?.renglon_pide_ubicacion
    ? { destination: s.trip.destination, destinatario: s.trip.destinatario, cambia: false }
    : destinoAlCierre(tpl?.campos_ubicacion, s.trip, b);
  if ("error" in destino) return fail(c, destino.error, 400);

  // Un viaje combinado sin ninguna carga registrada no sirve para facturar.
  if (tpl?.multi_renglon && !tpl.viaje_vacio && !s.trip.segments.length) {
    return fail(c, "Registrá al menos una carga antes de cerrar el viaje.", 409);
  }

  if (tpl?.pide_kilometros && b.kilometros == null && s.trip.kilometros == null) {
    return fail(c, "Falta: kilómetros del recorrido.", 400);
  }

  // Dónde descargó el viaje, por LUGAR (Otros Viajes): el chofer sólo dijo dónde cargó, y acá dice
  // dónde descargó, uno por lugar y sin atarlo a ninguna carga. Siempre hay al menos uno. Se guarda
  // ANTES de estimar los km, que salen del recorrido, y el destino del viaje pasa a ser el
  // departamento del último lugar.
  let base: Trip = s.trip;
  let descargasNuevas: Descarga[] = [];
  if (tpl?.renglon_pide_ubicacion) {
    const r = descargasDelPedido(b.descargas);
    if ("error" in r) return fail(c, r.error, 400);
    // Si dónde descargó es una estancia de la libreta, la descarga guarda su desvío (suma a los km de abajo).
    descargasNuevas = conDesvioDeEstancias(r.descargas, await libretaRepo.estanciasConKm(c.env.DB));
    const origin = recorridoSegunCargas(s.trip.segments)?.origin || s.trip.origin;
    const destination = descargasNuevas[descargasNuevas.length - 1].departamento;
    await tripsRepo.setDescargas(c.env.DB, s.trip.id, descargasNuevas);
    await tripsRepo.setRecorrido(c.env.DB, s.trip.id, origin, destination);
    base = { ...s.trip, descargas: descargasNuevas, origin, destination };
  }

  // El destino elegido al cerrar se guarda ANTES de estimar los km: la estimación sale del
  // origen y el destino del viaje, y con el destino todavía vacío daba null — un internacional
  // sin kilómetros, que en el control de fin de mes aparece como un hueco.
  // Si después rebotan las fotos, el destino queda guardado: ya lo eligió, y al volver a
  // intentar no se le pregunta de nuevo.
  const trip: Trip = destino.cambia
    ? { ...base, destination: destino.destination, destinatario: destino.destinatario }
    : base;
  if (destino.cambia) {
    await tripsRepo.setDestino(c.env.DB, trip.id, trip.destination, trip.destinatario);
  }

  if (b.kilometros != null) {
    await tripsRepo.setKilometros(c.env.DB, s.trip.id, Number(b.kilometros));
  } else if (s.trip.kilometros == null) {
    // Si nadie los puso, los estima la app con el origen y el destino.
    //
    // Es lo que hace posible el control de fin de mes sin pedirle un dato más al chofer:
    // "el vacío, si bien está buenazo, lo veo muy llenador para ellos" — y los kilómetros
    // la app ya los sabe. Es un aproximado y así se usa: sirve para detectar que faltan
    // 3.000 km en el mes, no para facturar por kilómetro.
    //
    // Si no reconoce alguna de las dos puntas queda en null, que es lo honesto: mejor un
    // hueco visible que un número inventado que después nadie sabe de dónde salió.
    // Con las cargas: una ida y vuelta cuenta los dos tramos, la vuelta va cargada (Manassi).
    //
    // Si la plantilla trae km fijos (la zafra de arroz: los km que el cliente da por buenos para cada viaje), son esos
    // y no la estimación: la app no conoce B. Brum, Patitas ni Puesto. Los km reales que cargó el chofer o la oficina
    // mandan siempre: este bloque sólo corre cuando nadie los puso.
    const estimado = tpl?.km_fijos ?? kmEstimadosDelViaje(trip);
    if (estimado != null) await tripsRepo.setKilometros(c.env.DB, s.trip.id, estimado);
  }

  // Un viaje no se cierra sin su evidencia: queda pendiente hasta que estén las fotos.
  // Solo se exige si R2 está configurado — sin R2 las fotos no se guardan y el viaje
  // nunca podría cerrarse. Al habilitarlo, la regla empieza a aplicar sola.
  if (c.env.FOTOS) {
    const fotos = await photosRepo.listPhotos(c.env.DB, s.trip.id);
    // Con descargas por lugar la evidencia de la llegada ES la boleta de cada lugar: una foto por lugar
    // donde descargó, y no una foto de llegada aparte que en un viaje de un solo lugar es la misma.
    // Por eso la foto de llegada de la plantilla no se pide acá (las viejas con SIN_FOTO_LLEGADA siguen
    // leyéndose en la oficina, pero ya no se generan).
    const faltantes = fotosFaltantes(
      tpl?.renglon_pide_ubicacion ? { ...tpl, arrival_photo_label: null } : tpl,
      s.trip.segments,
      fotos,
    );
    // La boleta de cada lugar es obligatoria, salvo que el chofer haya dicho que no pudo sacarla.
    const conBoleta = new Set(fotos.filter((p) => p.kind === PHOTO_KIND.DESCARGA && p.segment_sid).map((p) => p.segment_sid));
    for (const d of descargasNuevas) {
      if (!d.sin_boleta && !conBoleta.has(d.sid)) faltantes.push(`la foto de la boleta de ${d.lugar}`);
    }
    if (faltantes.length) {
      return fail(c, `El viaje queda pendiente hasta que cargues ${faltantes.join(" y ")}.`, 409);
    }
  }

  if (tpl) await guardarPesoSiCambio(c.env.DB, s.trip, tpl.fields, merged);
  await tripsRepo.finishTrip(c.env.DB, s.trip.id, nowIso(), merged, b.notes ?? s.trip.notes ?? null);
  const cerrado = await tripsRepo.getTrip(c.env.DB, s.trip.id);

  // El aviso a la oficina va DESPUÉS de cerrar y sin esperarlo: si el servidor de push está
  // caído o el celular no existe más, el chofer igual terminó su viaje. Con waitUntil el
  // Worker no corta la tarea al responder, así que el chofer no espera por esto.
  if (cerrado) {
    c.executionCtx.waitUntil(
      avisarViajeCerrado(c.env, cerrado, tpl?.fields ?? []).catch(() => {}),
    );
  }

  return okViaje(c, cerrado);
});

/**
 * Aviso de viaje cerrado a los celulares de la oficina.
 *
 * "Al finalizar el viaje, notificar el celular." El reparto —a quiénes, con qué claves y qué
 * hacer con las suscripciones muertas— vive en lib/avisos: acá sólo se arma el texto.
 */
async function avisarViajeCerrado(env: Env, trip: Trip, campos: TripTemplate["fields"]): Promise<void> {
  await notificarOficina(env, avisoViajeCerrado(trip, campos));
}

/**
 * POST /api/trips/:id/cancel
 *
 * Un viaje ya facturado NO se cancela. Era el último hueco de "un viaje facturado no se
 * toca": borrar, corregir las cargas, cambiar la fecha y corregir la cabecera ya frenaban, y
 * cancelar se había quedado afuera. Cancelarlo lo saca del resumen —`viajesAFacturar` filtra
 * los CANCELADO—, o sea le quita el respaldo a una factura ya emitida y deja el número
 * colgando de un viaje que el resumen no muestra más.
 */
trips.post("/:id/cancel", async (c) => {
  const s = await scoped(c);
  if ("error" in s) return fail(c, s.error, s.status);

  // `scoped` trae el viaje sin la facturación: hay que volver a pedirlo para poder mirarla.
  const facturable = await tripsRepo.getTripFacturable(c.env.DB, s.trip.id);
  const bloqueo = bloqueoPorFacturacion(facturable, { tipo: "viaje", cambio: "cancelar" });
  if (bloqueo) return fail(c, bloqueo, 409);

  // El chofer cancela lo que está haciendo —arrancó un viaje por error, que es para lo que
  // existe el botón—, no lo que ya cerró. Un viaje COMPLETADO cancelado sale del resumen y no
  // se cobra nunca: eso lo decide la oficina, que es la que mira la plata.
  if (c.get("user").role === ROLES.CHOFER && s.trip.status !== TRIP_STATUS.EN_CURSO) {
    return fail(c, "Ese viaje ya está cerrado. Si hay que anularlo, avisale a la oficina.", 409);
  }

  const b = (await c.req.json().catch(() => ({}))) as { notes?: string };
  await tripsRepo.cancelTrip(c.env.DB, s.trip.id, b.notes ?? "");
  return okViaje(c, await tripsRepo.getTrip(c.env.DB, s.trip.id));
});

/**
 * PATCH /api/trips/:id — la oficina corrige la cabecera de un viaje ya cargado.
 *
 * "Borrar viajes o agregar viajes desde oficina, para posibles correcciones." Faltaba el caso
 * del medio, que es el más común: el viaje está bien salvo un dato —el destino que el chofer
 * eligió de apuro, los kilos mal tipeados, el camión equivocado—, y hasta ahora la única
 * salida era borrarlo y cargarlo de nuevo, perdiendo las fotos.
 *
 * Tres cosas que quedan afuera a propósito:
 *
 * - Un viaje ya facturado no se toca, igual que en borrar y en corregir la fecha.
 * - El cobro NO se vuelve a calcular. Las reglas de hoy no son las de hace tres meses, y
 *   recalcular acá le cambiaría en silencio el "se cobra a" a un viaje viejo. Las cargas se
 *   corrigen por PUT /:id/segments, que es donde eso sí corresponde.
 * - `provider_name` tampoco: es la clave con la que se filtra el resumen de facturación.
 *
 * Cambiar el camión o los kilómetros mueve la auditoría de kilómetros de dos camiones; por eso
 * queda registrado quién lo editó y cuándo, y la pantalla lo muestra.
 */
trips.patch("/:id", requireRole(ROLES.ENCARGADO, ROLES.ADMIN), async (c) => {
  const trip = await tripsRepo.getTripFacturable(c.env.DB, Number(c.req.param("id")));
  if (!trip) return fail(c, "Viaje no encontrado", 404);
  const bloqueo = bloqueoPorFacturacion(trip, { tipo: "viaje", cambio: "cabecera" });
  if (bloqueo) return fail(c, bloqueo, 409);

  const b = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b) return fail(c, "Faltan datos", 400);

  const tpl = trip.template_id ? await templatesRepo.getTemplate(c.env.DB, trip.template_id) : null;
  const r = cabeceraCorregida(trip, b, tpl?.fields.find((f) => f.is_weight)?.key ?? null, {
    recorridoPorCargas: !!tpl?.renglon_pide_ubicacion,
    campos: (tpl?.fields ?? [])
      .filter((f) => !f.is_weight)
      .map((f) => ({ key: f.key, type: f.type, required: f.required, label: f.label })),
  });
  if ("error" in r) return fail(c, r.error, 400);

  // El chofer y el camión se validan contra la base: un id que no existe rompería el JOIN de
  // la lista y el viaje desaparecería de todas las pantallas sin ningún error visible.
  const [chofer, camion] = await Promise.all([
    driversRepo.getDriver(c.env.DB, r.patch.driver_id),
    trucksRepo.getTruck(c.env.DB, r.patch.truck_id),
  ]);
  if (!chofer) return fail(c, "Ese chofer no existe", 400);
  if (!camion) return fail(c, "Ese camión no existe", 400);
  if (!esCamion(camion)) return fail(c, MENSAJE_NO_ES_CAMION, 400);

  await tripsRepo.updateCabecera(c.env.DB, trip.id, r.patch, {
    userId: c.get("user").id,
    when: nowIso(),
  });
  // Los avisos no son errores: la corrección se guardó. Son lo que la oficina tiene que
  // mirar después de guardar, como los km que quedaron de un recorrido que ya no es ése.
  return okViaje(c, await tripsRepo.getTrip(c.env.DB, trip.id), { avisos: r.avisos });
});

/**
 * PATCH /api/trips/:id/fecha — la oficina corrige la fecha de un viaje ya cargado.
 *
 * "Pidió que pueda cambiar la fecha porque si quiere ingresar un viaje pasado, no puede." Al
 * CREARLO ya se podía elegir la fecha; lo que faltaba era corregirla después, que es el caso
 * real: el viaje se carga rápido y la fecha se mira al otro día.
 *
 * Un viaje ya facturado NO se mueve: cambiarlo de mes lo saca del resumen del período que
 * cubre una factura que ya se emitió, y el número de factura se quedaría donde estaba.
 */
trips.patch("/:id/fecha", requireRole(ROLES.ENCARGADO, ROLES.ADMIN), async (c) => {
  const trip = await tripsRepo.getTripFacturable(c.env.DB, Number(c.req.param("id")));
  if (!trip) return fail(c, "Viaje no encontrado", 404);
  const bloqueo = bloqueoPorFacturacion(trip, { tipo: "viaje", cambio: "fecha" });
  if (bloqueo) return fail(c, bloqueo, 409);

  const b = (await c.req.json().catch(() => null)) as { fecha?: unknown } | null;
  if (!esFechaValida(b?.fecha)) return fail(c, "La fecha va como 2026-08-21", 400);

  const dias = corrimientoEnDias(trip.started_at, b!.fecha as string);
  if (dias !== 0) {
    await tripsRepo.correrFecha(c.env.DB, trip.id, dias, { userId: c.get("user").id, when: nowIso() });
  }
  return okViaje(c, await tripsRepo.getTrip(c.env.DB, trip.id));
});

/**
 * PATCH /api/trips/:id/llegada — la oficina corrige sólo la llegada de un viaje cerrado.
 *
 * El cierre graba la hora en que el chofer toca "confirmar llegada". Si se olvida y lo cierra
 * días después, el viaje queda de varios días —pasó con el 48 y el 94— y la oficina no podía
 * arreglarlo: PATCH /fecha corre salida y llegada juntas. En octubre, con los choferes usando
 * la app, esto va a pasar cada vez que alguien se olvide de cerrar.
 *
 * Un viaje ya facturado no se toca, igual que en el resto de las correcciones.
 */
trips.patch("/:id/llegada", requireRole(ROLES.ENCARGADO, ROLES.ADMIN), async (c) => {
  const trip = await tripsRepo.getTripFacturable(c.env.DB, Number(c.req.param("id")));
  if (!trip) return fail(c, "Viaje no encontrado", 404);
  const bloqueo = bloqueoPorFacturacion(trip, { tipo: "viaje", cambio: "llegada" });
  if (bloqueo) return fail(c, bloqueo, 409);
  if (trip.status !== TRIP_STATUS.COMPLETADO) return fail(c, "Sólo se corrige la llegada de un viaje cerrado", 409);

  const b = (await c.req.json().catch(() => null)) as { llegada?: unknown } | null;
  const r = llegadaCorregida(trip.started_at, b?.llegada, new Date());
  if (!r.ok) return fail(c, r.motivo, 400);

  await tripsRepo.corregirLlegada(c.env.DB, trip.id, r.valor, { userId: c.get("user").id, when: nowIso() });
  return okViaje(c, await tripsRepo.getTrip(c.env.DB, trip.id));
});

/**
 * DELETE /api/trips/:id — la oficina borra un viaje cargado por error.
 *
 * "Rodrigo también quiere poder borrar viajes." Cancelar sigue siendo la opción blanda —el
 * viaje queda marcado y sale de la auditoría y de la facturación igual—; esto es para el que
 * nunca tendría que haber existido.
 *
 * Dos frenos que antes no había: un viaje que ya está en una factura no se borra (el número
 * quedó emitido y nadie sabría después qué cubría), y las fotos se borran también del bucket
 * —la fila se iba sola por CASCADE, pero el archivo quedaba pagando espacio para siempre.
 */
trips.delete("/:id", requireRole(ROLES.ENCARGADO, ROLES.ADMIN), async (c) => {
  const trip = await tripsRepo.getTripFacturable(c.env.DB, Number(c.req.param("id")));
  if (!trip) return fail(c, "Viaje no encontrado", 404);
  const bloqueo = bloqueoPorFacturacion(trip, { tipo: "viaje", cambio: "borrar" });
  if (bloqueo) return fail(c, bloqueo, 409);

  // Las claves se leen ANTES: después del DELETE la fila ya no está y no habría contra qué
  // borrar en R2.
  const fotos = await photosRepo.listPhotos(c.env.DB, trip.id);
  await tripsRepo.deleteTrip(c.env.DB, trip.id);

  const bucket = c.env.FOTOS;
  if (bucket) {
    const claves = fotos.map((f) => f.r2_key).filter((k): k is string => !!k);
    // El viaje ya se borró: que la limpieza del bucket tarde o falle no puede hacer fallar
    // la respuesta ni dejar a la oficina sin saber si borró o no.
    c.executionCtx.waitUntil(
      Promise.all(claves.map((k) => borrarObjeto(bucket, k, "borrar viaje"))).then(() => {}),
    );
  }
  return ok(c, { deleted: true, fotos: fotos.length });
});

export default trips;
