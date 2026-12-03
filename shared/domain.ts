// Dominio compartido (v2) — modelo de viajes precargados.
import { claveDeLugar } from "./distancias";
import type { ClaseVehiculo } from "./clase-vehiculo";

export const ROLES = {
  CHOFER: "chofer",
  ENCARGADO: "encargado",
  ADMIN: "admin",
  /**
   * Mira los viajes y recibe los avisos. Nada más.
   *
   * "A él le hacemos que vea SOLAMENTE LOS VIAJES, y para que le llegue la notificación y
   * listo. (…) Y que él tenga opción solo de mirar, no tocar ni corregir. Vaya que toque un
   * dedazo y borre algo jajaja." — Rodrigo, 19/9/2026, dando de alta a su hermano Aníbal.
   *
   * El miedo del dedazo es el requisito: no alcanza con esconderle los botones. Lo que lo
   * garantiza es la lista blanca de `api/lib/permisos-lector.ts`, que le cierra el servidor
   * a todo lo que no sea mirar viajes y prender sus propios avisos.
   */
  LECTOR: "lector",
  /**
   * Raúl, el mecánico: ve lo mismo que el lector (viajes, km y consumo, sólo para mirar) y escribe en el Taller (services, cubiertas, stock), más Choferes y
   * los avisos de vencimientos. Nada de facturación ni Control. Igual que el lector, lo que lo garantiza es una lista blanca en el servidor
   * (`api/lib/permisos-mecanico.ts`); esconder botones es comodidad.
   */
  MECANICO: "mecanico",
} as const;
export type Role = (typeof ROLES)[keyof typeof ROLES];

/**
 * Si el rol es uno de los que el sistema conoce (`ROLES`). El servidor rechaza por defecto cualquier otro: un rol que no
 * está acá no tiene ninguna lista de permisos, y dejarlo pasar por las rutas que sólo piden estar autenticado sería
 * darle lo mismo que a la oficina. Cada rol nuevo entra a `ROLES` a propósito, con su lista blanca.
 */
export function esRolConocido(rol: unknown): rol is Role {
  return typeof rol === "string" && (Object.values(ROLES) as string[]).includes(rol);
}

/**
 * Cómo se nombra cada rol en pantalla.
 *
 * Vive acá y no en la pantalla de usuarios porque el rol se muestra en dos lados —el
 * desplegable del alta y la firma del menú— y con dos listas sueltas una queda sin el rol
 * nuevo. "Solo mirar" y no "Lector": es lo que Rodrigo pidió, en sus palabras.
 */
export const ROLE_LABEL: Record<Role, string> = {
  chofer: "Chofer",
  encargado: "Encargado",
  admin: "Administrador",
  lector: "Solo mirar",
  mecanico: "Mecánico",
};

export const TRIP_STATUS = {
  EN_CURSO: "EN_CURSO",
  COMPLETADO: "COMPLETADO",
  CANCELADO: "CANCELADO",
} as const;
export type TripStatus = (typeof TRIP_STATUS)[keyof typeof TRIP_STATUS];

export const TRIP_STATUS_LABEL: Record<TripStatus, string> = {
  EN_CURSO: "En curso",
  COMPLETADO: "Completado",
  CANCELADO: "Cancelado",
};

export const PHOTO_KIND = {
  CARGA: "carga",
  DESCARGA: "descarga",
  DOCUMENTO: "documento",
} as const;
export type PhotoKind = (typeof PHOTO_KIND)[keyof typeof PHOTO_KIND];

export const PHOTO_KIND_LABEL: Record<PhotoKind, string> = {
  carga: "Carga",
  descarga: "Descarga",
  documento: "Documento",
};

export const FIELD_TYPE = {
  TEXTO: "texto",
  NUMERO: "numero",
  /** Sí o No ("Sobrepeso" de la zafra de arroz): en el celular son dos botones, y obligatorio es haber elegido uno. */
  SI_NO: "si_no",
} as const;
export type FieldType = (typeof FIELD_TYPE)[keyof typeof FIELD_TYPE];

/**
 * Lo que se guarda en `field_values` de un campo Sí/No: el texto tal cual se lee. Así el Excel, el resumen por
 * cliente y la ficha lo muestran como "Sí" / "No" sin traducir nada, y no hay un "true" que se cuele en una factura.
 * Sin elegir es vacío, y para un campo obligatorio vacío es "Falta: …" como cualquier otro.
 */
export const SI_NO = { SI: "Sí", NO: "No" } as const;

/** Si el valor de un campo Sí/No es uno de los dos (o está vacío: sin elegir todavía). */
export const esValorSiNo = (v: unknown): boolean => v === SI_NO.SI || v === SI_NO.NO;

/**
 * El primer campo Sí/No de la etapa con un valor que no es "Sí" ni "No", o `null`. El servidor lo exige igual que
 * `missingField`: lo único que puede traer un campo así es lo que sacó de los dos botones.
 */
export function campoSiNoInvalido(
  tpl: Pick<TripTemplate, "fields">,
  stage: string,
  values: Record<string, string>,
): string | null {
  for (const f of tpl.fields) {
    const v = String(values[f.key] ?? "").trim();
    if (f.stage === stage && f.type === FIELD_TYPE.SI_NO && v && !esValorSiNo(v)) return f.label;
  }
  return null;
}

export const FIELD_STAGE = {
  CARGA: "carga",
  DESCARGA: "descarga",
  /**
   * Se pide en el camino, con el viaje ya en curso: en los internacionales, en el puente.
   *
   * "Hoy sólo donde cargo y le dé iniciar viaje. Y después sí, cuando lleguen al puente, o
   * cuando lleguen para cerrar, que le pida todo lo otro." — Rodrigo, 18/9/2026. La hoja del
   * MIC se la dan en la frontera: pedírsela al salir era pedirle un papel que todavía no tiene.
   * Si no la cargó en el puente, se la pide el cierre.
   */
  RUTA: "ruta",
} as const;
export type FieldStage = (typeof FIELD_STAGE)[keyof typeof FIELD_STAGE];

/** Campo configurable de una plantilla (ej. "Remito de carga", "Toneladas"). */
export interface TemplateField {
  key: string; // identificador estable
  label: string;
  type: FieldType;
  required: boolean;
  stage: FieldStage; // se pide en la carga, en el camino (el puente) o en la descarga
  is_weight?: boolean; // marca el campo de peso/toneladas (para reportes)
  /**
   * Marca este campo como parte de un grupo "alcanza con uno": dos o más campos de la misma
   * etapa con el mismo valor acá (cualquier texto, es sólo una etiqueta) no se exigen cada uno
   * por separado —eso obligaría a poner 0 en el que no aplica, que en el Excel se lee como "cargó
   * cero" y no como "no corresponde"— sino que alcanza con que UNO de ellos tenga algo. `required`
   * no importa en un campo agrupado: lo exige el grupo, no el campo. Ver `grupoIncompleto`.
   */
  requiere_uno_de?: string;
}

/** Opción de destino que elige el chofer (destino + destinatario). */
export interface DestOption {
  destino: string;
  destinatario: string;
}

export const DRIVER_STATUS = { ACTIVO: "activo", INACTIVO: "inactivo" } as const;
export type DriverStatus = (typeof DRIVER_STATUS)[keyof typeof DRIVER_STATUS];

export const TRUCK_STATUS = {
  DISPONIBLE: "disponible",
  EN_VIAJE: "en_viaje",
  MANTENIMIENTO: "mantenimiento",
} as const;
export type TruckStatus = (typeof TRUCK_STATUS)[keyof typeof TRUCK_STATUS];

export const TRUCK_STATUS_LABEL: Record<TruckStatus, string> = {
  disponible: "Disponible",
  en_viaje: "En viaje",
  mantenimiento: "Mantenimiento",
};

// ── Entidades ──

export interface Truck {
  id: number;
  plate: string;
  brand: string;
  model: string;
  year: number;
  type: string;
  /**
   * Camión, remolque o montacargas (ver `shared/clase-vehiculo.ts`). Opcional en el tipo porque una
   * respuesta vieja no la trae: sin clase es un camión.
   */
  clase?: ClaseVehiculo;
  capacity_kg: number;
  odometer_km: number;
  /** Rendimiento esperado en km por litro. Más alto es mejor. */
  avg_km_litro: number;
  status: TruckStatus;
  /**
   * Cuándo la oficina editó el odómetro. La pone el repo, no el formulario: es lo que le
   * permite a una corrección ganarle a una surtida vieja (ver `kmInicialTacografo`).
   */
  odometer_at?: string | null;
  /**
   * Si lleva cámara de frío (hoy GTP 4382 y 4383). Habilita la surtida de la cámara: el gasoil
   * del equipo va aparte del camión, ver `shared/camara-frio.ts`. En la base es 0/1.
   */
  camara_frio?: boolean | number;
  /**
   * Vencimientos de documentos, "YYYY-MM-DD". Vacío (null) = no se sabe, no "vencido". Sólo avisan:
   * un camión con el SOA vencido sale igual. Ver `shared/vencimientos.ts`.
   */
  venc_soa?: string | null;
  venc_permiso_puerto?: string | null;
  venc_applus?: string | null;
  venc_sticker?: string | null;
  /**
   * El tipo de vehículo del Taller (id de `TIPOS_DE_VEHICULO`): de ahí salen los ejes y las posiciones de las cubiertas. La
   * elige la oficina. `null`: no se eligió y se deduce del texto de `type`, con su aviso "A confirmar".
   */
  disposicion_taller?: string | null;
  /**
   * Cada cuántos km toca el service de este camión. `null`: el de su tipo de vehículo (25.000 los grandes, 15.000 los chicos).
   * Lo cambia la oficina (`PUT /api/trucks/:id/intervalo-service`), camión por camión.
   */
  intervalo_service_km?: number | null;
}

export interface Driver {
  id: number;
  name: string;
  document: string;
  license_number: string;
  license_category: string;
  license_expiry: string;
  phone: string;
  status: DriverStatus;
  default_truck_id: number | null;
  default_truck_plate?: string; // join
  /** Vencimientos, "YYYY-MM-DD". La libreta de conducir es `license_expiry`. Ver `shared/vencimientos.ts`. */
  venc_permiso_puerto?: string | null;
  venc_carnet_salud?: string | null;
  /** El viaje que tiene abierto ahora, si tiene. Join: sirve para no darlo de baja a mitad. */
  viaje_en_curso?: number | null; // join
}

export interface Provider {
  id: number;
  name: string;
}

export interface TripTemplate {
  id: number;
  provider_id: number;
  provider_name?: string; // join
  name: string;
  origin: string;
  remite: string | null; // quién remite/carga (ej. "Saman" para Nayna)
  cargo_type: string;
  dest_options: DestOption[]; // destino + destinatario que puede elegir el chofer
  fields: TemplateField[]; // campos configurables (carga/descarga)
  arrival_photo_label: string | null; // etiqueta de la foto de descarga (ej. "Hoja rosada firmada")
  /** Etiqueta de la foto de carga (ej. "Hoja MIC"). null = "Foto de la carga". */
  carga_photo_label: string | null;
  /** Partes que se resuelven con la libreta. Ausente = flujo clásico con dest_options. */
  campos_ubicacion: CamposUbicacion | null;
  /** El chofer agrega una carga por cada lugar donde cargó (viajes combinados). */
  multi_renglon: boolean;
  /**
   * Cada carga lleva su propia ciudad de carga y su destino, además del lugar y los
   * clientes. Es lo que necesita el combinado genérico, donde nada viene fijo.
   *
   * Se heredan del renglón anterior (o del viaje) y el chofer sólo los cambia en la
   * línea que sea distinta: cargar en dos ciudades el mismo viaje es la excepción,
   * no la regla, y no se le puede cobrar a todos el precio de la excepción.
   */
  renglon_pide_ubicacion: boolean;
  /**
   * El renglón pide el departamento donde cargó, SIN pasar al modo texto libre: el lugar se
   * sigue eligiendo de la lista curada y el renglón conserva los ids que usan las reglas de
   * cobro. Es para los viajes con origen fijo donde las cargas igual salen de varios lados
   * —el combinado Mdeo → Bella Unión— y por eso cada carga heredaba un origen que el chofer
   * nunca eligió.
   */
  renglon_pide_departamento: boolean;
  /** Renglones ya puestos por la oficina (ida y vuelta): el chofer solo completa. */
  renglones_fijos: RenglonFijo[] | null;
  /**
   * Para salir, el viaje tiene que tener al menos una carga y, si la plantilla pide foto de carga,
   * esa carga con su foto. Es para los que salen ya cargados (Otros Viajes); los que cargan en el
   * camino —UAM Bella Unión → Mdeo— no lo llevan. Lo decide la oficina, plantilla por plantilla.
   */
  exige_carga_al_salir: boolean;
  pide_kilometros: boolean;
  /** Viaje sin carga (retornos vacíos). No pide cargas ni fotos de carga. */
  viaje_vacio: boolean;
  /**
   * Si se exige foto de la carga para cerrar el viaje.
   *
   * En los combinados (`multi_renglon`) se exige **una por cada lugar de carga**, no una
   * del viaje: con una sola no se sabe cuál de las tres cargas quedó documentada.
   */
  foto_carga_requerida: boolean;
  /** Camiones que ven esta plantilla. Vacío = la ven todos. */
  truck_ids: number[];
  active: boolean;
  /**
   * Km del viaje que el cliente da por buenos para esta plantilla (la zafra de arroz: "B.Brum-SAMAN T.G, 45 km").
   * Al cerrar, si nadie cargó los km reales, el viaje toma éstos en vez de la estimación entre ciudades.
   * `null`/ausente = como siempre, se estiman.
   */
  km_fijos?: number | null;
  /**
   * Lugar de la plantilla dentro de su cliente. Las que tienen orden van primero, por orden; las demás,
   * alfabéticas como siempre. `null`/ausente = sin orden.
   */
  orden?: number | null;
  /**
   * Desde qué día (de Uruguay, AAAA-MM-DD) la ven los choferes. `null`/ausente = sin fecha, como siempre. La oficina la
   * ve y la edita siempre. Ver `plantillaVisibleParaChofer`.
   */
  visible_desde?: string | null;
}

/**
 * El orden en que se muestran las plantillas: por cliente (alfabético, como siempre) y, adentro de cada cliente,
 * primero las que tienen `orden` —de menor a mayor— y después las demás por nombre. Una sola cuenta para la API y
 * las pantallas que la repiten, así ninguna ordena distinto.
 */
export function compararPlantillas(
  a: { provider_name?: string; name: string; orden?: number | null },
  b: { provider_name?: string; name: string; orden?: number | null },
): number {
  const porCliente = (a.provider_name ?? "").localeCompare(b.provider_name ?? "");
  if (porCliente) return porCliente;
  const ordenA = a.orden ?? null;
  const ordenB = b.orden ?? null;
  if (ordenA !== ordenB) {
    if (ordenA == null) return 1;
    if (ordenB == null) return -1;
    return ordenA - ordenB;
  }
  return a.name.localeCompare(b.name);
}

export interface Trip {
  id: number;
  template_id: number | null;
  provider_name: string;
  origin: string;
  remite: string | null;
  destination: string;
  destinatario: string | null;
  driver_id: number;
  truck_id: number;
  cargo_type: string;
  /**
   * El peso de la carga EN KILOS, del campo marcado como peso en la plantilla.
   *
   * Se llama como la columna de la base (`kilos`) y no "toneladas", que es lo que decía antes:
   * el remito viene en kilos —el de Casarone marca Neto 29.710— y en producción convivían
   * 29200 y 30000 con 29.539 y 29.7 en el mismo lugar. Mil de diferencia, y el total por
   * cliente no servía para nada.
   */
  kilos_carga: number | null;
  field_values: Record<string, string>; // valores de los campos configurables
  status: TripStatus;
  started_at: string;
  finished_at: string | null;
  notes: string | null; // observaciones
  created_at: string;
  /** Cargas del viaje. Vacío en los viajes de un solo tramo. */
  segments: TripSegment[];
  kilometros: number | null;
  /**
   * Desde dónde salió el camión a buscar la carga, para los km vacíos (`shared/salida.ts`). Lo dice el chofer al
   * salir. `null` = no se sabe.
   */
  salida_desde?: string | null;
  /**
   * Auditoría de correcciones de oficina sobre viajes ya cerrados.
   *
   * El nombre viene del JOIN y puede faltar —el usuario que corrigió pudo borrarse—, así que
   * la pantalla muestra la fecha igual: que el viaje se tocó importa aunque no se sepa quién.
   */
  edited_by: number | null;
  edited_at: string | null;
  edited_by_name?: string | null;
  /** Nombre de la plantilla: el tipo de viaje adentro del cliente (Internacional TYCSUR). */
  template_name?: string | null;
  /** La plantilla pregunta dónde descargó cada carga al cerrar el viaje (Otros Viajes). */
  descarga_por_carga?: boolean;
  /**
   * Número del viaje dentro de su mes: 1, 2, 3… y de nuevo desde 1 el mes que viene.
   *
   * Es un número para leer y para nombrar un viaje en un mensaje, no una identidad: se
   * calcula por posición, así que cargar un viaje con fecha vieja corre a los de abajo.
   * Para identificar sin ambigüedad está `id`. Lo calcula el repo, no la base.
   */
  numero_mes?: number;
  /**
   * Dónde descargó el viaje, por lugar (Otros Viajes). `null`/ausente = modelo anterior, donde la
   * descarga vive en cada carga: se lee con `descargasDelViaje`, que junta los dos.
   */
  descargas?: Descarga[] | null;
  // joins
  driver_name?: string;
  truck_plate?: string;
  fields?: TemplateField[]; // definición (para mostrar etiquetas), viene de la plantilla
}

export interface TripPhoto {
  id: number;
  trip_id: number;
  r2_key: string;
  kind: PhotoKind;
  taken_at: string;
  /** Carga a la que pertenece la foto (`TripSegment.sid`). `null` = foto del viaje entero. */
  segment_sid: string | null;
}

export interface FuelLog {
  id: number;
  truck_id: number;
  driver_id: number | null;
  trip_id: number | null;
  odometer_km: number;
  /** Total surtido. De acá sale todo el cálculo de consumo. */
  liters: number;
  /** Desglose por tanque. Null en las surtidas viejas y cuando se cargó uno solo. */
  liters_tanque1?: number | null;
  liters_tanque2?: number | null;
  is_full: boolean;
  /** Foto del tacógrafo: respalda los km. */
  r2_key: string | null;
  /** Foto de la boleta de gasoil: respalda los litros. */
  r2_key_boleta: string | null;
  logged_at: string;
  /** Corrección desde oficina: quién y cuándo. */
  edited_by?: number | null;
  edited_at?: string | null;
  /**
   * "Ya chequeé esta boleta contra los litros que cargó el chofer."
   *
   * Se borra sola en cuanto la surtida se corrige: verificada respalda LOS NÚMEROS que se
   * miraron, y si cambian, la marca dejaría de decir la verdad.
   */
  verificado_by?: number | null;
  verificado_at?: string | null;
  /** Nombre de quien la verificó, del join. */
  verificado_por?: string | null;
  // joins
  truck_plate?: string;
  driver_name?: string;
}

export interface AuthUser {
  id: number;
  name: string;
  role: Role;
  driver_id: number | null;
  truck_id: number | null; // camión habitual del chofer
  email?: string | null;
}

// ── Libreta (remitentes / destinatarios / lugares curados) ──

export const LIBRETA_TIPO = {
  REMITENTE: "remitente",
  DESTINATARIO: "destinatario",
  LUGAR: "lugar",
} as const;
export type LibretaTipo = (typeof LIBRETA_TIPO)[keyof typeof LIBRETA_TIPO];

/**
 * Los departamentos no viven en la libreta, pero se eligen con el mismo selector.
 *
 * Ojo: el tipo "lugar" de la libreta son los orígenes de los internacionales
 * (Arg. Rosario, Concordia…). Para un viaje dentro del país hay que pedir esto.
 */
export const TIPO_DEPARTAMENTO = "departamento" as const;
export type PickerTipo = LibretaTipo | typeof TIPO_DEPARTAMENTO;

export const LIBRETA_ESTADO = {
  CONFIRMADO: "confirmado",
  NUEVO: "nuevo", // alta hecha por un chofer, pendiente de revisión en oficina
} as const;
export type LibretaEstado = (typeof LIBRETA_ESTADO)[keyof typeof LIBRETA_ESTADO];

export const COBRO_TIPO = { CLIENTE: "cliente", PROVEEDOR: "proveedor" } as const;
export type CobroTipo = (typeof COBRO_TIPO)[keyof typeof COBRO_TIPO];

/** Uno de los 19. Lista fija: no se da de alta desde la ruta ni se fusiona. */
export interface Departamento {
  id: number;
  nombre: string;
}

export interface LibretaEntry {
  id: number;
  tipo: LibretaTipo;
  nombre: string;
  /** Para poder filtrar los lugares por departamento antes de buscar. */
  departamento_id?: number | null;
  /**
   * Cuántos km queda de la ciudad de su departamento: lo que hace de este lugar una estancia con desvío
   * (`shared/estancias.ts`). Vacío = no lo es.
   */
  km_desde_ciudad?: number | null;
  provider_id: number | null; // null = disponible para todos los clientes
  /** "Varios" y similares: se pueden usar como nombre de plantilla, nunca dentro de un renglón. */
  agrupador: boolean;
  estado: LibretaEstado;
  usos: number;
  created_by: number | null;
  /**
   * El cliente está sólo para cobrarle: el chofer no lo ve en la lista, la oficina sí. Es una marca
   * y no un tipo, porque alguien puede ser cliente de carga Y a quien se le cobra.
   */
  solo_cobro?: boolean;
}

export const CAMPO_MODO = {
  /** Lo define la oficina en la plantilla; el chofer no lo toca. */
  FIJO: "fijo",
  /** El chofer elige de la libreta curada (y puede dar de alta si `permite_alta`). */
  LIBRETA: "libreta",
  /**
   * El chofer lo escribe. Es el "completar" de la planilla del cliente: lugares que
   * cambian en cada viaje y no vale la pena agendar, como el galpón puntual donde
   * cargó en Rosario o dónde descargó en Durazno.
   */
  TEXTO: "texto",
} as const;
export type CampoModo = (typeof CAMPO_MODO)[keyof typeof CAMPO_MODO];

/** Configuración de una parte del viaje (origen / remitente / destino / destinatario). */
export interface CampoUbicacion {
  modo: CampoModo;
  label?: string;
  /** si modo = "fijo" */
  valor?: string;
  /** si modo = "libreta" */
  libreta_tipo?: LibretaTipo;
  permite_alta?: boolean;
  requerido?: boolean;
  /**
   * Se pregunta al cerrar el viaje y no al salir. Sólo significa algo en `destino` y
   * `destinatario`.
   *
   * "Cuando lleguen: departamento, donde descargo, kilos y foto." — Rodrigo, 18/9/2026. En el
   * internacional el chofer sale de Argentina sin saber todavía a qué depósito va a descargar.
   */
  al_cerrar?: boolean;
}

/** Partes configurables de una plantilla. Ausente = comportamiento clásico (dest_options). */
export interface CamposUbicacion {
  origen?: CampoUbicacion;
  remitente?: CampoUbicacion;
  destino?: CampoUbicacion;
  destinatario?: CampoUbicacion;
}

// ── Renglones (una carga dentro de un viaje) ──

export const UNIDAD = { KILOS: "kilos", PALLETS: "pallets" } as const;
export type Unidad = (typeof UNIDAD)[keyof typeof UNIDAD];

/**
 * Una carga del viaje: dónde cargó y para quién. Es la unidad facturable —
 * equivale a una fila del Excel del cliente.
 */
export interface TripSegment {
  /**
   * Id propio de la carga, estable durante toda su vida.
   *
   * Las cargas se guardan como lista y se borran por posición: si la foto colgara del
   * índice, borrar la primera dejaría a todas las fotos apuntando a la carga equivocada.
   */
  sid: string;
  /**
   * Ciudad donde cargó. Sólo en los viajes que no tienen origen fijo (el combinado
   * genérico); en los demás queda null y vale el origen del viaje.
   */
  origen: string | null;
  origen_id: number | null;
  /** Destino de esta carga. Null = va al destino del viaje. */
  destino: string | null;
  destino_id: number | null;
  /** Lugar de carga. Debe ser una entidad real: "Varios" no vale acá. */
  remitente: string;
  remitente_id: number | null;
  /** Una misma carga puede ir a varios clientes (ej. Timber → Jair y Agronorte). */
  clientes: string[];
  cliente_ids: number[];
  cantidad: number | null;
  unidad: Unidad | null;
  remito: string | null;
  /** Facturación: heredada de las reglas. El chofer no la ve ni la toca. */
  cobro_tipo: CobroTipo | null;
  cobro_a: string | null;
  cobro_manual: boolean;
  /**
   * Id de la libreta del cliente al que se le cobra, cuando la oficina lo eligió de ahí.
   *
   * Sólo para cobro tipo cliente; en proveedor va null (el nombre sale de la lista de
   * proveedores, que no es la libreta). Sin migración: las cargas se guardan como JSON. Sirve
   * para que un cambio de nombre en la libreta se pueda propagar en vez de dejar a los viajes
   * viejos con el nombre viejo. Los viajes anteriores no lo tienen y siguen siendo válidos.
   */
  cobro_id?: number | null;
  /**
   * Renglón que dejó puesta la oficina en la plantilla. El chofer lo completa, no lo borra.
   *
   * Opcional a propósito: los viajes ya guardados no lo tienen y siguen siendo válidos.
   * No entra en `TripSegmentInput`, así que el chofer no puede mandárselo a sí mismo.
   */
  fijo?: boolean;
}

/** Renglón sin la parte de facturación: es lo que manda el chofer. */
export type TripSegmentInput = Pick<
  TripSegment,
  | "sid"
  | "origen"
  | "origen_id"
  | "destino"
  | "destino_id"
  | "remitente"
  | "remitente_id"
  | "clientes"
  | "cliente_ids"
  | "cantidad"
  | "unidad"
  | "remito"
>;

/**
 * Renglón precargado en la plantilla (ida y vuelta de Manassi).
 *
 * Es una definición, no una carga: el `sid` lo recibe cada viaje al instanciarlo, porque
 * si viniera de la plantilla todos los viajes compartirían el mismo y las fotos de uno
 * aparecerían en los demás.
 */
export type RenglonFijo = Omit<TripSegmentInput, "sid">;

/** Regla de facturación. `destinatario_id: null` = aplica a cualquier destino. */
export interface CobroRegla {
  id: number;
  remitente_id: number;
  destinatario_id: number | null;
  cobro_tipo: CobroTipo;
  cobro_a: string;
}

export interface CobroResuelto {
  cobro_tipo: CobroTipo | null;
  cobro_a: string | null;
}

/** Carga que quedó sin regla de facturación, con el viaje del que salió. */
export interface PendienteCobro extends TripSegment {
  idx: number;
  trip_id: number;
  fecha: string;
  cliente: string;
}

/**
 * Resuelve a quién se factura un renglón: primero el par exacto remitente+destinatario,
 * y si no hay, la regla general del remitente (destinatario NULL).
 *
 * Nunca adivina: sin regla devuelve null y el renglón queda "pendiente de asignar" en oficina.
 * Un mismo remitente puede cobrarse distinto según el destino, por eso la clave es el par.
 */
export function resolveCobro(
  reglas: CobroRegla[],
  remitenteId: number | null,
  destinatarioId: number | null,
): CobroResuelto {
  const SIN_REGLA: CobroResuelto = { cobro_tipo: null, cobro_a: null };
  if (remitenteId == null) return SIN_REGLA;

  const delRemitente = reglas.filter((r) => r.remitente_id === remitenteId);
  const exacta =
    destinatarioId != null ? delRemitente.find((r) => r.destinatario_id === destinatarioId) : undefined;
  const general = delRemitente.find((r) => r.destinatario_id == null);

  const match = exacta ?? general;
  return match ? { cobro_tipo: match.cobro_tipo, cobro_a: match.cobro_a } : SIN_REGLA;
}

/**
 * Completa la facturación de cada renglón a partir de las reglas.
 *
 * Un renglón puede ir a varios clientes: alcanza con que uno tenga regla para saber a
 * quién se factura esa carga. Si ninguno matchea queda en null y la oficina lo ve como
 * pendiente — nunca se inventa un cobro, porque facturar mal en silencio es peor que
 * no tener el dato.
 *
 * Respeta los renglones que la oficina corrigió a mano (`cobro_manual`).
 */
export function aplicarCobro(
  reglas: CobroRegla[],
  segmentos: (TripSegmentInput & Partial<Pick<TripSegment, "cobro_tipo" | "cobro_a" | "cobro_manual">>)[],
): TripSegment[] {
  return segmentos.map((s) => {
    if (s.cobro_manual) {
      return {
        ...s,
        cobro_tipo: s.cobro_tipo ?? null,
        cobro_a: s.cobro_a ?? null,
        cobro_manual: true,
      } as TripSegment;
    }

    const destinos: (number | null)[] = s.cliente_ids.length ? s.cliente_ids : [null];
    let resuelto: CobroResuelto = { cobro_tipo: null, cobro_a: null };
    for (const destinatarioId of destinos) {
      const r = resolveCobro(reglas, s.remitente_id, destinatarioId);
      if (r.cobro_tipo) {
        resuelto = r;
        break;
      }
    }
    return { ...s, ...resuelto, cobro_manual: false } as TripSegment;
  });
}

/**
 * Completa solo las cargas que quedaron pendientes, sin tocar las que ya tienen cobro.
 *
 * Se usa cuando la oficina define una regla nueva: sin esto la regla solo valdría para las
 * cargas futuras y el contador de pendientes nunca bajaría — el trabajo dejaría de ser
 * "una vez por combinación" y volvería a ser diario.
 *
 * No reescribe lo ya resuelto: una carga con cobro puede estar facturada, y cambiarla es
 * una corrección explícita de la oficina, no un efecto secundario de crear una regla.
 */
export function completarPendientes(reglas: CobroRegla[], segmentos: TripSegment[]): TripSegment[] {
  return segmentos.map((s) => (s.cobro_manual || s.cobro_tipo ? s : aplicarCobro(reglas, [s])[0]));
}

/** Carga tal como la ve el chofer: sin nada de facturación. */
export type TripSegmentChofer = Omit<TripSegment, "cobro_tipo" | "cobro_a" | "cobro_manual" | "cobro_id">;

/** Viaje tal como se le manda al chofer. */
export type TripChofer = Omit<Trip, "segments"> & { segments: TripSegmentChofer[] };

/**
 * Saca la facturación de las cargas antes de mandarle el viaje al chofer.
 *
 * La pantalla del chofer no la muestra, pero si el dato viaja igual alcanza con abrir las
 * herramientas del navegador en el celular para leerlo. Lo que se le prometió al cliente es
 * que el chofer **no accede** a la facturación, no que no la vea en pantalla.
 */
export function sinCobro(trip: Trip): TripChofer {
  return {
    ...trip,
    segments: trip.segments.map(({ cobro_tipo, cobro_a, cobro_manual, cobro_id, ...carga }) => carga),
  };
}

/**
 * Cargas que todavía no tienen su foto.
 *
 * En los combinados la evidencia es una foto por lugar de carga, no una del viaje: con
 * una sola no se sabe cuál de las tres cargas quedó documentada. Se cruza por `sid` y no
 * por posición, así borrar una carga no corre las fotos de las demás.
 */
export function renglonesSinFoto<T extends Pick<TripSegment, "sid">>(
  segments: T[],
  photos: Pick<TripPhoto, "kind" | "segment_sid">[],
): T[] {
  const conFoto = new Set(
    photos.filter((p) => p.kind === PHOTO_KIND.CARGA && p.segment_sid).map((p) => p.segment_sid),
  );
  return segments.filter((s) => !conFoto.has(s.sid));
}

/**
 * Reparte las fotos entre las cargas a las que pertenecen.
 *
 * En un combinado de tres paradas hay tres fotos de "carga": sin repartirlas, la oficina
 * ve tres imágenes con la misma etiqueta y tiene que adivinar cuál es cuál. Las que no
 * pertenecen a ninguna carga (descarga, documento, o las de antes de este cambio) quedan
 * en `delViaje`.
 */
export function fotosPorRenglon(photos: TripPhoto[]): {
  porCarga: Map<string, TripPhoto[]>;
  delViaje: TripPhoto[];
} {
  const porCarga = new Map<string, TripPhoto[]>();
  const delViaje: TripPhoto[] = [];

  for (const p of photos) {
    if (!p.segment_sid) {
      delViaje.push(p);
      continue;
    }
    const previas = porCarga.get(p.segment_sid);
    if (previas) previas.push(p);
    else porCarga.set(p.segment_sid, [p]);
  }
  return { porCarga, delViaje };
}

/**
 * Si hay que exigir foto de la carga para cerrar el viaje.
 *
 * Un viaje sin plantilla la exige: es como venía funcionando, y quedarse sin evidencia es
 * peor que pedirla de más. Solo la plantilla puede eximir — el vacío no tiene qué
 * fotografiar y el combinado se respalda con el N° de remito de cada renglón.
 */
export function requiereFotoCarga(
  tpl: Pick<TripTemplate, "viaje_vacio" | "foto_carga_requerida"> | null,
): boolean {
  if (!tpl) return true;
  return !tpl.viaje_vacio && tpl.foto_carga_requerida;
}

/**
 * Qué evidencia le falta a un viaje para poder cerrarse. Vacío = puede cerrar.
 *
 * Estaba escrita adentro del handler de cierre, y de las tres piezas sólo dos vivían acá.
 * Por eso nadie notó que a los renglones que pone la oficina se les exige una foto que la
 * pantalla del chofer no ofrecía sacar: los viajes de Manassi y la UAM no se podían cerrar.
 * Con la decisión completa en un solo lugar, eso se ve en un test.
 *
 * Devuelve las descripciones en el orden en que el chofer las va a resolver: primero la
 * carga, después la llegada.
 */
export function fotosFaltantes(
  tpl: Pick<
    TripTemplate,
    "viaje_vacio" | "foto_carga_requerida" | "multi_renglon" | "arrival_photo_label"
  > | null,
  segments: Pick<TripSegment, "sid" | "remitente">[],
  photos: Pick<TripPhoto, "kind" | "segment_sid">[],
): string[] {
  const faltan: string[] = [];

  if (requiereFotoCarga(tpl)) {
    if (tpl?.multi_renglon) {
      // En los combinados la evidencia es una foto por lugar de carga: con una sola no se
      // sabe cuál de las tres cargas quedó documentada.
      const sinFoto = renglonesSinFoto(segments, photos);
      if (sinFoto.length) faltan.push(`la foto de: ${sinFoto.map((x) => x.remitente).join(", ")}`);
    } else if (!photos.some((f) => f.kind === PHOTO_KIND.CARGA)) {
      faltan.push("la foto de la carga");
    }
  }

  if (tpl?.arrival_photo_label && !photos.some((f) => f.kind === PHOTO_KIND.DESCARGA)) {
    faltan.push(`la foto: ${tpl.arrival_photo_label}`);
  }

  return faltan;
}

/**
 * Si una entrada de la libreta sirve como lugar de carga.
 *
 * "Varios" y los demás agrupadores no valen: es justo el dato que el cliente no puede
 * perder. La regla estaba inline en el handler por el que entra el chofer, así que se
 * olvidó en los otros dos caminos que guardan renglones — y la oficina podía dejar
 * "Varios" grabado como lugar de carga.
 *
 * Una entrada que no está en la libreta (`null`) pasa: es un nombre escrito a mano, y ahí
 * el chofer ya dijo dónde cargó.
 */
export function sirveComoLugarDeCarga(entrada: Pick<LibretaEntry, "agrupador"> | null): boolean {
  return !entrada?.agrupador;
}

/**
 * Litros totales de una surtida, a partir de los dos tanques.
 *
 * Los camiones cargan en dos tanques y el chofer los anota por separado, pero el total NO se
 * tipea: se suma. Un total escrito a mano que no coincida con la suma deja el consumo
 * mintiendo, y no habría forma de saber cuál de los tres números está bien.
 *
 * Devuelve null si no se cargó ninguno, para poder distinguir "no puso nada" de "puso 0".
 */
export function litrosTotales(
  tanque1: number | null | undefined,
  tanque2: number | null | undefined,
): number | null {
  const uno = Number.isFinite(tanque1) ? (tanque1 as number) : null;
  const dos = Number.isFinite(tanque2) ? (tanque2 as number) : null;
  if (uno == null && dos == null) return null;
  return (uno ?? 0) + (dos ?? 0);
}

/**
 * Normaliza un renglón que llega en un pedido, sin el `sid`.
 *
 * Estaba copiado en dos rutas —`parseSegments` en trips.ts y `parseRenglonesFijos` en
 * templates.ts— mapeando los mismos once campos del mismo JSON al mismo tipo. Ya habían
 * divergido: una descartaba el renglón sin lugar de carga y la otra lo aceptaba si tenía
 * clientes. Cada llamador decide qué descarta; el mapeo es uno solo.
 */
export function parseRenglon(raw: unknown): Omit<TripSegmentInput, "sid"> {
  const r = (raw ?? {}) as Record<string, unknown>;
  const texto = (v: unknown) => (v ? String(v).trim() : null);
  const numero = (v: unknown) => (v ? Number(v) : null);

  return {
    origen: texto(r.origen),
    origen_id: numero(r.origen_id),
    destino: texto(r.destino),
    destino_id: numero(r.destino_id),
    remitente: String(r.remitente ?? "").trim(),
    remitente_id: numero(r.remitente_id),
    clientes: Array.isArray(r.clientes) ? r.clientes.map((c) => String(c).trim()).filter(Boolean) : [],
    cliente_ids: Array.isArray(r.cliente_ids) ? r.cliente_ids.map(Number).filter((n) => !isNaN(n)) : [],
    cantidad: r.cantidad != null && r.cantidad !== "" ? Number(r.cantidad) : null,
    unidad: r.unidad === UNIDAD.KILOS || r.unidad === UNIDAD.PALLETS ? (r.unidad as Unidad) : null,
    remito: texto(r.remito),
  };
}

/** Marcas de acento que NFD deja sueltas (U+0300–U+036F). Se arma por código para no meter
 *  caracteres combinantes literales en el fuente, que se corrompen fácil al editar. */
const COMBINING_MARKS = new RegExp("[\\u0300-\\u036f]", "g");

/**
 * Clave de comparación de nombres de libreta: sin mayúsculas, acentos ni espacios de más.
 * Sirve para no dar de alta "Galpón" cuando ya existe "GALPON".
 */
export function normalizeNombre(nombre: string): string {
  return nombre
    .normalize("NFD")
    .replace(COMBINING_MARKS, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

// Envelope de API
export interface ApiOk<T> {
  success: true;
  data: T;
}
export interface ApiErr {
  success: false;
  error: string;
  /**
   * Para los rechazos que dependen de algo que la pantalla pudo haber traído viejo (la plantilla).
   * El mensaje se lee; el código lo entiende la pantalla, que vuelve a traer lo que corresponda en
   * vez de dejar al chofer mirando un cartel que le pide algo que ella no le ofrece.
   */
  code?: string;
}

/** Rechazos que significan "tu pantalla está vieja": ver `ApiErr.code`. */
export const CODIGO_PIDE_CARGA_AL_SALIR = "PIDE_CARGA_AL_SALIR";
export type ApiResponse<T> = ApiOk<T> | ApiErr;

// ── Cálculos ──

/**
 * Rendimiento en kilómetros por litro, que es como lo mide el cliente.
 *
 * Ojo con la dirección: acá **más es mejor** (2,80 rinde más que 2,63). Es al revés que
 * L/100 km, así que toda comparación de "está consumiendo de más" se invierte.
 */
export function kmPorLitro(km: number, litros: number): number | null {
  if (km <= 0 || litros <= 0) return null;
  return km / litros;
}

/** Formato del cliente: dos decimales y coma. 2,63 */
export function fmtConsumo(kml: number | null): string {
  return kml == null ? "—" : kml.toFixed(2).replace(".", ",");
}

/** Estimación de combustible a partir del rendimiento esperado: km ÷ (km por litro). */
export function estimateFuelLiters(km: number, kmLitro: number): number {
  if (km <= 0 || kmLitro <= 0) return 0;
  return km / kmLitro;
}

/** De dónde salió el km con el que arranca la pantalla de surtida. */
export type OrigenKmInicial = "surtida" | "oficina" | "sin-dato";

export interface KmInicial {
  km: number;
  origen: OrigenKmInicial;
  /** Fecha de la surtida de donde salió ("YYYY-MM-DD"). Null si no vino de una surtida. */
  fecha: string | null;
}

/** El odómetro que la oficina le tiene cargado al camión, con la fecha en que lo tocó. */
export interface OdometroCamion {
  km: number;
  /**
   * Cuándo lo editó la oficina, "YYYY-MM-DD HH:MM:SS". `null` = nunca lo tocó, o el número
   * que hay lo dejó una surtida y por lo tanto no es una afirmación de la oficina.
   */
  at: string | null;
}

/**
 * El km de arranque del tacógrafo al registrar una surtida.
 *
 * GANA EL DATO MÁS NUEVO: la última surtida o la edición de la oficina, la que sea posterior.
 *
 * No gana "el más alto", y es el punto: "edité el odómetro del camión 4384 y cuando fui a
 * registrar una surtida no se actualizó el tacógrafo". La oficina había puesto 390.000 y la
 * pantalla seguía mostrando los 395.705 de la surtida del 18. Corregir para ABAJO es
 * exactamente lo que la oficina necesita poder hacer —una lectura tipeada de más queda
 * pegada si no— y con el máximo no se puede.
 *
 * Entre surtidas también manda la fecha y no el valor, por lo mismo.
 *
 * Empate exacto de fecha: manda la oficina. Si tocó el odómetro en el mismo segundo en que
 * entró una surtida, lo que está haciendo es corregir lo que acaba de ver.
 *
 * Un odómetro en 0 no es una afirmación, es un camión que nadie cargó todavía: no compite.
 */
export function kmInicialTacografo(
  logs: { odometer_km: number; logged_at: string; id?: number }[],
  odometro: OdometroCamion,
): KmInicial {
  // Empate de fecha (dos surtidas el mismo día): manda la última cargada.
  const porFecha = [...logs].sort(
    (a, b) => a.logged_at.localeCompare(b.logged_at) || (a.id ?? 0) - (b.id ?? 0),
  );
  const ultima = porFecha[porFecha.length - 1];
  const deOficina = odometro.km > 0 ? odometro : null;

  // Las dos fechas salen de `datetime('now')` de SQLite, así que comparar los textos alcanza.
  // Una surtida vieja con fecha sin hora ("2026-08-18") queda antes que cualquier hora de ese
  // día, que es lo que corresponde: de esa lectura no sabemos a qué hora fue.
  const oficinaManda =
    deOficina != null && (ultima == null || (deOficina.at != null && deOficina.at >= ultima.logged_at));

  if (oficinaManda) {
    return { km: deOficina!.km, origen: "oficina", fecha: deOficina!.at?.slice(0, 10) ?? null };
  }
  if (ultima) {
    return { km: ultima.odometer_km, origen: "surtida", fecha: ultima.logged_at.slice(0, 10) };
  }
  return { km: 0, origen: "sin-dato", fecha: null };
}

/**
 * De dónde salió ese número, en criollo.
 *
 * El chofer mira el km inicial parado en el surtidor y tiene que saber a quién preguntarle
 * cuando no le cuadra: si viene de una surtida, la fecha se lo dice; si lo puso la oficina,
 * pregunta ahí. Sin esto el número aparece solo y no hay a quién reclamarle.
 */
export function textoKmInicial(k: KmInicial): string {
  if (k.origen === "surtida" && k.fecha) {
    const [, mes, dia] = k.fecha.split("-");
    return `De la surtida del ${Number(dia)}/${Number(mes)}`;
  }
  if (k.origen === "oficina") {
    if (!k.fecha) return "Cargado por la oficina";
    const [, mes, dia] = k.fecha.split("-");
    return `Cargado por la oficina el ${Number(dia)}/${Number(mes)}`;
  }
  return "Sin dato previo";
}

export interface FuelFeedback {
  closed: boolean; // ¿cerró el tramo? (el chofer llenó)
  segment_km: number | null;
  segment_liters: number | null;
  segment_kml: number | null;
  month_km: number;
  month_liters: number;
  month_kml: number | null;
}

interface FLog {
  odometer_km: number;
  liters: number;
  is_full: boolean;
  logged_at: string; // "YYYY-MM-DD ..."
}

/**
 * El consumo del MES ABIERTO: de tanque lleno a tanque lleno, sin contar el gasoil que sigue en el tanque.
 *
 * Va del PRIMER al ÚLTIMO llenado del mes, no hasta la surtida actual: los litros cargados después del último
 * llenado siguen en el tanque, no se quemaron. Contarlos ya mismo haría parecer que el camión rinde peor de lo
 * que rinde —y es lo que muestra la planilla del cliente, donde el acumulado no se mueve hasta que vuelve a
 * llenar.
 *
 * Se recorre por fecha y no por odómetro: una surtida sin llenar no mueve el tacógrafo, así que puede tener el
 * mismo kilometraje que el llenado anterior.
 *
 * ────────────────────────────────────────────────────────────────────────────────────
 * ES LA ÚNICA CUENTA DEL MES EN CURSO, Y LA USAN EL CHOFER Y LA OFICINA (decidido el 8/10).
 *
 * Antes eran dos: el chofer veía ésta y la oficina veía `consumoDelPeriodo` (por calendario, de la última surtida
 * del mes anterior a la última de éste, con todos los litros adentro). Sobre los mismos datos daban distinto en
 * los decimales y Rodrigo no sabía a cuál creerle. Su pedido: "mientras no altere cómo medir el consumo y lo que
 * te pedí acorde a los cierres, me gustaría ver lo mismo que ellos, para estar alineados".
 *
 * Por eso el mes abierto se muestra igual en las dos puntas (`consumoMensualParaMostrar`). Cuando el mes CIERRA,
 * la oficina vuelve al calendario (`consumoDelPeriodo`): es la cuenta que cierra contra las facturas del gasoil,
 * porque cada litro cae en el mes en que se compró. Ese cambio de regla al cerrar es a propósito: no lo unifiques
 * sin preguntar. La verificación de litros faltantes tampoco lo usa: al mes abierto no lo juzga.
 * ────────────────────────────────────────────────────────────────────────────────────
 *
 * Con menos de dos llenados en el mes no hay tramo que medir: da 0 km, 0 litros y `kml` null, que es lo que ve
 * el chofer en ese caso.
 */
export function consumoDelMesEnCurso(
  logs: FLog[],
  mes: string,
): { km: number; liters: number; kml: number | null } {
  const cronologico = cadenaContinua(
    logs.filter((l) => l.logged_at.slice(0, 7) === mes).sort((a, b) => a.logged_at.localeCompare(b.logged_at)),
  );
  const primerLleno = cronologico.findIndex((l) => l.is_full);
  const ultimoLleno = cronologico.map((l) => l.is_full).lastIndexOf(true);
  if (primerLleno < 0 || ultimoLleno <= primerLleno) return { km: 0, liters: 0, kml: null };

  const km = cronologico[ultimoLleno].odometer_km - cronologico[primerLleno].odometer_km;
  // El llenado inicial es la línea de base y no cuenta: arranca en el siguiente.
  const liters = cronologico.slice(primerLleno + 1, ultimoLleno + 1).reduce((acc, l) => acc + l.liters, 0);
  return { km, liters, kml: kmPorLitro(km, liters) };
}

/**
 * Feedback de consumo al registrar una surtida (según el cliente):
 * - Si llenó, cierra el tramo desde el último llenado completo y devuelve su consumo.
 * - Si no llenó ("chorro"), el tramo queda abierto (closed=false).
 * - Siempre devuelve el acumulado del mes desde el primer llenado del mes.
 * `logs` debe incluir la surtida recién registrada (`current`).
 */
/**
 * La cadena continua más reciente: se corta donde el odómetro cambió de escala.
 *
 * "No me está tirando el acumulado." Pasó de verdad: en agosto el GTP 4325 tenía seis
 * surtidas de prueba de 393.051 a 397.000 km conviviendo con las ocho reales que el cliente
 * cargó después, de 140.076 a 147.200. Medido de la primera a la última, el mes daba -245.851
 * km — y sin kilómetros no hay rendimiento, así que el acumulado salía vacío.
 *
 * LA PARTE FINA es separar un cambio de escala de una lectura que simplemente bajó. Un
 * "chorro" guarda el km de arranque tal cual, así que después de una corrección de oficina
 * puede quedar por debajo del llenado anterior — y ésos SÍ tienen que contar, que fue otro
 * arreglo de este mismo archivo.
 *
 * La diferencia es si la cadena se recupera: si más adelante el odómetro vuelve a pasar el
 * valor de antes del salto, fue un bache y la cadena sigue siendo la misma. Si nunca lo
 * alcanza, el número cambió de escala y los dos lados no se pueden restar entre sí.
 */
export function cadenaContinua<T extends { odometer_km: number }>(enOrden: T[]): T[] {
  let desde = 0;
  for (let i = 1; i < enOrden.length; i++) {
    if (enOrden[i].odometer_km >= enOrden[i - 1].odometer_km) continue;
    const maximoPosterior = Math.max(...enOrden.slice(i).map((l) => l.odometer_km));
    if (maximoPosterior < enOrden[i - 1].odometer_km) desde = i;
  }
  return desde === 0 ? enOrden : enOrden.slice(desde);
}

export function fuelFeedback(logs: FLog[], current: FLog): FuelFeedback {
  // CRONOLÓGICO, no por odómetro. El odómetro dejó de ser monótono desde que la oficina puede
  // corregirlo para abajo: un chorro guarda el km de arranque tal cual, así que puede quedar
  // POR DEBAJO de un llenado anterior. Ordenando por km, esos litros quedaban fuera del tramo
  // y el camión parecía rendir mejor de lo que rinde. El tiempo sí es monótono.
  // (El acumulado del mes, más abajo, ya se recorría así por el mismo motivo.)
  const enOrden = cadenaContinua(
    [...logs].sort((a, b) => a.logged_at.localeCompare(b.logged_at) || a.odometer_km - b.odometer_km),
  );
  const closed = current.is_full;

  let segment_km: number | null = null;
  let segment_liters: number | null = null;
  let segment_kml: number | null = null;

  if (closed) {
    // `logs` incluye la surtida actual, así que el último llenado de la cronología ES ella:
    // el tramo va del llenado anterior a ése. Se toma de `enOrden` y no de `current` para que
    // los dos extremos salgan de la misma lista.
    const hasta = enOrden.map((l) => l.is_full).lastIndexOf(true);
    const llenos = enOrden.slice(0, hasta).map((l) => l.is_full).lastIndexOf(true);
    const prev = llenos >= 0 ? enOrden[llenos] : null;
    if (prev) {
      const km = enOrden[hasta].odometer_km - prev.odometer_km;
      // El llenado de apertura es la línea de base y no cuenta: los litros arrancan en el
      // siguiente. Mismo criterio que el acumulado del mes.
      const liters = enOrden.slice(llenos + 1, hasta + 1).reduce((s, l) => s + l.liters, 0);
      segment_km = km;
      segment_liters = liters;
      segment_kml = kmPorLitro(km, liters);
    }
  }

  // El acumulado del mes: ver `consumoDelMesEnCurso`, que es la cuenta y la explica.
  const { km: month_km, liters: month_liters, kml: month_kml } = consumoDelMesEnCurso(
    logs,
    current.logged_at.slice(0, 7),
  );

  return {
    closed,
    segment_km,
    segment_liters,
    segment_kml,
    month_km,
    month_liters,
    month_kml,
  };
}

export interface MonthlyConsumption {
  month: string; // "YYYY-MM"
  km: number;
  liters: number;
  kml: number | null;
  /** `false` = todavía pueden entrar surtidas de ese mes. El mes en curso. */
  closed: boolean;
  /**
   * `true` = no había una surtida anterior utilizable y el mes se midió desde su propia
   * primera. Los kilómetros que van del cierre del mes anterior a esa surtida quedan afuera.
   * Pasa en el primer mes que existe y cuando la oficina corrigió el odómetro en el medio.
   */
  base_propia: boolean;
}

/**
 * Ordenada por fecha. SIN recortar: el recorte por cambio de escala se hace sobre cada
 * período, no sobre toda la historia.
 *
 * Recortando acá, una corrección de odómetro en setiembre borraba agosto entero del informe
 * —y agosto era perfectamente medible sobre su propia escala—. El salto invalida la resta
 * ENTRE los dos lados, no los datos de cada lado.
 */
function cronologia(logs: FLog[]): FLog[] {
  return [...logs].sort(
    (a, b) => a.logged_at.localeCompare(b.logged_at) || a.odometer_km - b.odometer_km,
  );
}

/**
 * Consumo de un rango de fechas, con la regla de calendario del cliente.
 *
 *   km     = último odómetro DENTRO del rango − último odómetro ANTES del rango
 *   litros = todo lo que se cargó dentro del rango
 *
 * Es LA cuenta del consumo, y está sola a propósito: antes había tres —ésta, la del cierre
 * mensual y la del acumulado que ve el chofer— y las tres daban distinto sobre los mismos
 * datos. El cliente lo vio de dos formas el mismo día: "10.816 km / 2,74" en la tarjeta por
 * camión contra "11.197 km / 2,77" en la de consumo mensual, y los 1.273 km del corte de
 * julio a agosto que no aparecían en agosto.
 *
 * La línea de base sale de ANTES del rango, y ahí está el cambio: el gasoil que se carga el 4
 * de agosto pagó los kilómetros que se hicieron desde la última carga de julio, pero es una
 * compra de agosto. Cerrando el mes contra la surtida anterior, cada litro cae en el mes en
 * que se compró y el resumen cierra contra las facturas. El modelo viejo —de llenado a
 * llenado— era más exacto físicamente y le mandaba a julio litros comprados en agosto.
 *
 * Lo que se paga a cambio: en el corte el tanque no está necesariamente lleno, así que el
 * km/L de un mes suelto queda aproximado. Se compensa de un mes al otro, porque lo que sobra
 * de uno le falta al siguiente.
 *
 * Sin surtida previa (el primer mes que existe) la primera de adentro hace de línea de base y
 * sus litros NO cuentan: llenaron el tanque para kilómetros que se hicieron antes del rango.
 */
export function consumoDelPeriodo(
  logs: FLog[],
  desde: string,
  hasta: string,
): { km: number; liters: number; kml: number | null; base_propia: boolean } {
  const enOrden = cronologia(logs);
  // El recorte por cambio de escala se hace acá, sobre el período: dentro de un mismo mes
  // pueden convivir dos escalas (le pasó al GTP 4325, con seis surtidas de prueba en 393.000
  // km al lado de las reales en 140.000) y restarlas daba el mes en negativo.
  const dentro = cadenaContinua(
    enOrden.filter((l) => {
      const dia = l.logged_at.slice(0, 10);
      return dia >= desde && dia <= hasta;
    }),
  );
  if (dentro.length === 0) return { km: 0, liters: 0, kml: null, base_propia: true };

  const ultimo = dentro[dentro.length - 1];
  const previas = enOrden.filter((l) => l.logged_at.slice(0, 10) < desde);
  const anterior = previas[previas.length - 1] ?? null;

  // La anterior sólo sirve si está en la misma escala. Si el odómetro se corrigió entre medio,
  // los dos extremos no se pueden restar y se mide desde adentro, como si no hubiera nada
  // antes. Es lo que de verdad sabemos, y `base_propia` lo dice en voz alta en vez de
  // devolver un número que parece completo.
  const sirve = anterior != null && anterior.odometer_km <= ultimo.odometer_km;
  const base = sirve ? anterior : dentro[0];
  const km = ultimo.odometer_km - base.odometer_km;
  // Con base de afuera cuentan TODOS los litros del período —es la regla del calendario—.
  // Con base propia, el primero es la línea de base: llenó el tanque para kilómetros que se
  // hicieron antes, y contarlo acá haría parecer que el camión rinde peor de lo que rinde.
  const liters = (sirve ? dentro : dentro.slice(1)).reduce((s, l) => s + l.liters, 0);

  return { km, liters, kml: kmPorLitro(km, liters), base_propia: !sirve };
}

/**
 * El consumo mes por mes, que es `consumoDelPeriodo` aplicado a cada mes calendario.
 *
 * Un mes aparece sólo si hay algo que medir. El primer mes que existe, si trae una sola
 * surtida, no tiene contra qué compararse y no es un mes: es una línea de base. Dejarlo
 * entrar es lo que hacía aparecer "JUL 2026 · 1.273 km", que no era julio sino el pedazo del
 * cruce disfrazado de mes.
 */
export function monthlyConsumption(logs: FLog[]): MonthlyConsumption[] {
  const enOrden = cronologia(logs);
  if (enOrden.length === 0) return [];

  const meses = [...new Set(enOrden.map((l) => l.logged_at.slice(0, 7)))].sort();
  const ultimoMes = meses[meses.length - 1];

  return meses
    .map((mes) => ({
      month: mes,
      ...consumoDelPeriodo(enOrden, `${mes}-01`, `${mes}-31`),
      // Cerrado = el mes terminó y ya no le van a entrar surtidas. Antes quería decir "se
      // pudo cerrar contra el llenado del mes siguiente", que es otra cosa y dejaba meses
      // completos marcados como abiertos.
      closed: mes !== ultimoMes,
    }))
    .filter((m) => m.km > 0 || m.liters > 0)
    .reverse(); // más reciente primero
}

/**
 * El consumo mes por mes TAL COMO SE MUESTRA en la oficina: todos los meses por calendario (`monthlyConsumption`,
 * lo que cierra con las facturas) salvo el MES CALENDARIO ACTUAL, que va con la cuenta del chofer
 * (`consumoDelMesEnCurso`), para que los dos vean el mismo número. Ver el bloque grande de `consumoDelMesEnCurso`.
 *
 * Los meses que aparecen y su orden son exactamente los de `monthlyConsumption`: sólo cambian los números del mes actual.
 * `en_curso` dice si el mes es el de hoy; es lo que decide la etiqueta de la pantalla (un mes pasado nunca dice "en curso").
 * Si todavía no hay dos llenados en el mes (sin tramo que medir) se dejan los km y litros del calendario y el km/L
 * queda vacío, igual que en el celular del chofer: un "0 L" en un mes donde se cargó gasoil engañaría más que ayudar.
 *
 * Las verificaciones (litros faltantes, anomalías) siguen usando `monthlyConsumption`: no juzgan el mes abierto.
 */
export function consumoMensualParaMostrar(
  logs: FLog[],
  hoy: string,
): (MonthlyConsumption & { en_curso: boolean })[] {
  const mesActual = hoy.slice(0, 7);
  return monthlyConsumption(logs).map((m) => {
    // EL MES EN CURSO ES EL MES CALENDARIO DE HOY, no "el último con surtidas" (`closed: false`). Un camión que
    // todavía no cargó nada este mes tiene su mes anterior como último con datos, y ese ya cerró: cambiarle el
    // número rompería lo que Rodrigo pidió que no se toque (los cierres). `hoy` entra por parámetro, en hora de
    // Uruguay ("YYYY-MM-DD"), para que se pueda probar y para no depender del reloj UTC.
    if (m.month !== mesActual) return { ...m, en_curso: false };
    const abierto = consumoDelMesEnCurso(logs, m.month);
    if (abierto.kml == null) return { ...m, kml: null, en_curso: true };
    return { ...m, km: abierto.km, liters: abierto.liters, kml: abierto.kml, base_propia: false, en_curso: true };
  });
}

/** La línea chica de cada tarjeta de mes: de dónde sale el número, para no tener que adivinarlo. */
export const ORIGEN_DEL_CONSUMO_MENSUAL = {
  abierto: "en curso · de tanque lleno a tanque lleno, como lo ve el chofer",
  cerrado: "cerrado · por calendario",
} as const;

/**
 * Consumo de un camión a partir de sus surtidas (modelo llenado a llenado):
 * el primer llenado es la línea de base (tanque lleno) y NO cuenta como consumo;
 * los litros consumidos son los de las cargas siguientes (incluye "chorros").
 * km = odómetro de la última surtida − el de la primera; rendimiento = km ÷ litros.
 * Requiere al menos 2 surtidas para dar consumo.
 */
export function fuelSummary(logs: { odometer_km: number; liters: number }[]): {
  km: number;
  liters: number;
  consumption_kml: number | null;
} {
  if (logs.length === 0) return { km: 0, liters: 0, consumption_kml: null };
  const sorted = [...logs].sort((a, b) => a.odometer_km - b.odometer_km);
  const km = sorted[sorted.length - 1].odometer_km - sorted[0].odometer_km;
  // Litros consumidos = todo lo cargado después del llenado inicial.
  const liters = sorted.slice(1).reduce((s, l) => s + l.liters, 0);
  const consumption_kml = sorted.length > 1 ? kmPorLitro(km, liters) : null;
  return { km, liters, consumption_kml };
}

/**
 * Si un camión puede hacer este viaje.
 *
 * "Hay camiones que directamente no hacen algunas cosas": una tolva no hace el reparto del
 * frigorífico. La oficina le asigna camiones a la plantilla y el resto deja de verla.
 *
 * Sin asignación la ven todos, y ése es el fallo seguro: si la asignación se pierde el viaje
 * sigue disponible para todos. Al revés —lista vacía significando "no la ve nadie"— un borrado
 * accidental de `template_trucks` dejaría a la flota entera sin poder cargar viajes.
 *
 * Un chofer sin camión asignado sólo ve las plantillas libres: no podemos adivinar en cuál
 * anda, y ofrecerle un viaje que su camión no hace es justo lo que el cliente quiere evitar.
 */
export function plantillaHabilitada(
  tpl: Pick<TripTemplate, "truck_ids">,
  truckId: number | null | undefined,
): boolean {
  if (!tpl.truck_ids.length) return true;
  return truckId != null && tpl.truck_ids.includes(truckId);
}

/**
 * Si este camión ve la plantilla, contando la lista de viajes del propio camión.
 *
 * "Esos 4 viajes tendría que ver el 4383, porque ese camión hace solo eso." — Rodrigo, 16/9.
 * La asignación de `plantillaHabilitada` va de la plantilla a los camiones y no sirve para esto:
 * dos de esos viajes (Agencia, Mdeo - BU) son de todos, y restringirlos se los sacaría al resto.
 *
 * Con lista, la lista manda: el camión ve exactamente esas, aunque la plantilla esté asignada
 * a otro camión —la eligió la oficina para él—. Sin lista (vacía) queda la regla de siempre,
 * que es el fallo seguro: si la lista se borra, el camión vuelve a ver lo de todos.
 */
export function plantillaParaCamion(
  tpl: Pick<TripTemplate, "id" | "truck_ids">,
  truckId: number | null | undefined,
  listaDelCamion: number[],
): boolean {
  if (listaDelCamion.length) return listaDelCamion.includes(tpl.id);
  return plantillaHabilitada(tpl, truckId);
}

/** Si el texto es un día real escrito AAAA-MM-DD (el 31/02 no lo es). */
export function esDiaIso(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const fecha = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === v;
}

/**
 * Si los CHOFERES ven la plantilla hoy, sin mirar los camiones: está activa Y ya llegó su fecha `visible_desde`.
 *
 * La zafra de arroz tiene que aparecerle sola a los choferes el 15/01/2027: la plantilla se carga antes con esa fecha y
 * listo, no hay nada que programar ni que tenga que correr ese día. `hoy` es el día de Uruguay ("AAAA-MM-DD",
 * `hoyEnUruguay`): a las 00:00 del 15/1 de Uruguay son las 03:00 UTC, y comparar contra el día UTC la mostraría tres
 * horas tarde... o, el 14 a la noche, tres horas antes de tiempo.
 *
 * Sin fecha (NULL, todas las plantillas de hoy) es como siempre. Una fecha que no se puede leer NO la muestra: si
 * alguien la escribe mal a mano, es preferible que no aparezca a que aparezca antes de lo que pidió el cliente.
 */
export function plantillaVisibleParaChofer(tpl: Pick<TripTemplate, "active" | "visible_desde">, hoy: string): boolean {
  if (!tpl.active) return false;
  if (tpl.visible_desde == null || tpl.visible_desde === "") return true;
  return esDiaIso(tpl.visible_desde) && tpl.visible_desde <= hoy;
}

/**
 * Lo que ve un chofer: la plantilla tiene que estar visible hoy (`plantillaVisibleParaChofer`) Y su camión tiene que
 * poder hacerla (`plantillaParaCamion`). Es la regla de la lista del celular y del alta del viaje: no pueden ser dos.
 */
export function plantillaParaChofer(
  tpl: Pick<TripTemplate, "id" | "truck_ids" | "active" | "visible_desde">,
  truckId: number | null | undefined,
  listaDelCamion: number[],
  hoy: string,
): boolean {
  return plantillaVisibleParaChofer(tpl, hoy) && plantillaParaCamion(tpl, truckId, listaDelCamion);
}

/** Lo que se le manda al celular cuando se cierra un viaje. */
export interface AvisoViaje {
  title: string;
  body: string;
  url: string;
  tag: string;
}

/** Texto que se muestra mientras el viaje todavía no sabe a dónde va. */
export const DESTINO_A_DEFINIR = "destino a definir";

/**
 * El destino para mostrar. Un internacional en curso no lo tiene —se elige al cerrar: "cuando
 * lleguen: departamento, donde descargo…"— y un "Salto → " a secas parece un viaje roto.
 */
export function destinoVisible(trip: Pick<Trip, "destination">): string {
  return trip.destination?.trim() || DESTINO_A_DEFINIR;
}

/** Texto que se muestra mientras el viaje todavía no sabe de dónde sale. */
export const ORIGEN_A_DEFINIR = "origen a definir";

/**
 * El origen para mostrar. En los viajes donde el recorrido lo arman las cargas ("Otros
 * Viajes") el chofer ya no elige el origen al salir: el viaje nace sin él y lo toma de la primera
 * carga. Hasta entonces, un " → destino a definir" a secas parece un viaje roto.
 */
export function origenVisible(trip: Pick<Trip, "origin">): string {
  return trip.origin?.trim() || ORIGEN_A_DEFINIR;
}

/**
 * El recorrido completo del viaje, con todas las paradas: "Mdeo → Salto → BU".
 *
 * "Mdeo → BU" a secas no distingue dos viajes de "Otros Viajes" que pasan por lugares distintos
 * (Rodrigo, 23/9). Sale de las cargas, y hay DOS formas de leerlas según cómo se relacionen:
 *
 * - ENCADENADAS: cada carga sale de donde terminó la anterior (Mdeo → Salto, Salto → BU). Es un
 *   camino: se sigue de punta a punta, y las paradas repetidas seguidas cuentan una vez. Así una
 *   ida y vuelta (Artigas → Minas, Minas → Artigas) conserva el regreso.
 * - NO ENCADENADAS: cargó en varios lados y descargó en uno (Artigas → Mdeo, Salto → Mdeo), o el
 *   camino de las cargas no se corresponde. Pegar los tramos inventa idas y vueltas que no
 *   pasaron ("Artigas → Mdeo → Salto → Mdeo"); en 17 de 29 viajes de producción con varias
 *   cargas no encadenaban. Ahí se juntan los lugares sin repetir: primero donde cargó, en orden,
 *   y después donde descargó (Artigas → Salto → Mdeo).
 *
 * Sin cargas con ubicación —los viajes de recorrido fijo—, es el de siempre: origen → destino.
 * El destino del viaje NO se agrega después de las cargas: en una ida y vuelta la última carga ya
 * dice dónde terminó, y sumarlo mostraba un tramo que no existió.
 */
export function recorridoVisible(
  trip: Pick<Trip, "origin" | "destination"> & {
    segments?: Pick<TripSegment, "origen" | "destino">[];
    descargas?: Pick<Descarga, "departamento">[] | null;
  },
): string {
  // Se compara por la clave del lugar y no por el texto: "Mdeo" y "Montevideo" son la misma parada
  // y no debe salir repetida. La fila muestra la primera grafía que aparece.
  const clave = claveDeLugar;
  const limpio = (p: string | null | undefined) => p?.trim() || "";

  // Con las descargas por lugar (modelo nuevo) ya no se puede emparejar cada carga con su destino:
  // el recorrido son los lugares donde cargó, en orden, y después los lugares donde descargó, en
  // orden, quitando sólo las repeticiones CONSECUTIVAS. Sin emparejar no hay tramos que inventar
  // (el zigzag), y una vuelta ("Artigas → Minas → Artigas") se conserva.
  if (trip.descargas?.length) {
    const paradas: string[] = [];
    const sumar = (p: string) => {
      if (!p || clave(paradas[paradas.length - 1] ?? "") === clave(p)) return;
      paradas.push(p);
    };
    sumar(limpio(trip.origin));
    for (const s of trip.segments ?? []) sumar(limpio(s.origen));
    for (const d of trip.descargas) sumar(limpio(d.departamento));
    return paradas.length === 1 ? `${paradas[0]} → ${paradas[0]}` : paradas.join(" → ");
  }
  const cargas = (trip.segments ?? [])
    .map((s) => ({ origen: limpio(s.origen), destino: limpio(s.destino) }))
    .filter((c) => c.origen || c.destino);
  // Sin ubicación en las cargas no hay paradas intermedias que contar: el de siempre.
  if (cargas.length === 0) return `${origenVisible(trip)} → ${destinoVisible(trip)}`;

  // Encadenan si cada carga arranca donde terminó la anterior. Un extremo sin dato no la rompe:
  // no se sabe, y ante la duda se lee como camino, que es lo que hacía antes.
  const encadenan = cargas.every(
    (c, i) => i === 0 || !c.origen || !cargas[i - 1].destino || clave(c.origen) === clave(cargas[i - 1].destino),
  );

  const paradas: string[] = [];
  const sumar = (p: string, soloSiNoEsta: boolean) => {
    if (!p) return;
    if (soloSiNoEsta ? paradas.some((x) => clave(x) === clave(p)) : clave(paradas[paradas.length - 1] ?? "") === clave(p)) return;
    paradas.push(p);
  };

  if (encadenan) {
    sumar(limpio(trip.origin), false);
    for (const c of cargas) {
      sumar(c.origen, false);
      sumar(c.destino, false);
    }
  } else {
    sumar(limpio(trip.origin), true);
    for (const c of cargas) sumar(c.origen, true);
    for (const c of cargas) sumar(c.destino, true);
  }
  // Ninguna carga dice dónde descargó y el viaje tampoco: todavía no se sabe adónde va. Sin esto,
  // una carga que sólo tiene dónde cargó salía como "Artigas → Artigas", que dice otra cosa: que
  // cargó y descargó en el mismo lugar. El destino del viaje, si lo trae, no es el caso: es el
  // de recorrido fijo y ya sabe adónde va.
  if (!cargas.some((c) => c.destino) && !limpio(trip.destination)) {
    return [...paradas, DESTINO_A_DEFINIR].join(" → ");
  }
  // Una sola parada: cargó y descargó en el mismo lugar. Se muestra como el tramo que fue.
  return paradas.length === 1 ? `${paradas[0]} → ${paradas[0]}` : paradas.join(" → ");
}

/**
 * En qué punto del cobro está un viaje: blanco, rojo o verde en el Excel de Rodrigo.
 *
 * "Blanco: sin facturar. Rojo: facturado y no pago. Verde: facturado y pago." El pago sólo cuenta
 * con factura o referencia: sin ella no hay nada cobrado, aunque la base traiga una marca suelta.
 */
export type EstadoDeCobro = "sin_facturar" | "facturado" | "pago";

export function estadoDeCobro(t: { factura_numero?: string | null; pago_at?: string | null }): EstadoDeCobro {
  if (!t.factura_numero) return "sin_facturar";
  return t.pago_at ? "pago" : "facturado";
}

/**
 * El "Cliente" de un viaje en la lista de Viajes: a quién se le cobra, con lo que ya existe.
 *
 * "Que cada renglón tenga el filtro para elegir cliente" (Rodrigo, 23/9): por ahora SÓLO SE VE.
 * No escribe nada ni toca el cobro; decidió Gonzalo.
 *
 * Sale de `cobro_a` de las cargas —lo que resuelven las reglas de la libreta o fijó la oficina—.
 * Y NADA MÁS: el tipo de viaje (`provider_name`) ya se ve en la columna del recorrido, y repetirlo
 * acá sólo agregaba la chance de leer "Casarone" como "se le cobra a Casarone". Dos estados: hay
 * cobro asignado, o no lo hay ("Sin asignar", que es lo que la oficina tiene que mirar).
 */
export interface ClienteDelViaje {
  /**
   * A quién se le cobra: hasta DOS nombres, en el orden en que aparecen las cargas (o el tipo de
   * viaje en los clásicos). Vacío = sin asignar. Con dos clientes distintos se ven los dos: un
   * "+1" tapaba justo al que importa ("Agencia +1" escondía a Argenzio). Sin un orden armado a
   * mano: una regla del tipo "Agencia al final" se rompe con el próximo nombre que aparezca.
   */
  nombres: string[];
  /** Cuántos más hay desde el tercero. */
  mas: number;
  /** Todos los cobros distintos, para el detalle. */
  todos: string[];
  /** Alguna carga todavía no tiene a quién cobrarle. */
  faltaAsignar: boolean;
}

/**
 * La clave del campo de plantilla con el que el chofer dice PARA QUIÉN cargó, en los viajes sin cargas
 * (Internacional Otros: la empresa todavía no es un cliente de la libreta, y la oficina la da de alta
 * después). Una plantilla opta por esto poniéndole esta clave a un campo de texto de la etapa de carga.
 */
export const CLIENTE_DE_CARGA_KEY = "para_quien";

/** La empresa para la que se cargó, si la plantilla la pide y el chofer la completó. */
export function paraQuienDelViaje(trip: { field_values?: Record<string, string> | null }): string | null {
  const nombre = trip.field_values?.[CLIENTE_DE_CARGA_KEY]?.trim();
  return nombre || null;
}

export function clienteDelViaje(trip: {
  segments?: Pick<TripSegment, "cobro_a">[];
  field_values?: Record<string, string> | null;
}): ClienteDelViaje {
  const cargas = trip.segments ?? [];
  // Un viaje sin cargas que dice para quién se cargó (Internacional Otros) muestra esa empresa: es a quien
  // la oficina le va a facturar. Los clásicos, que no tienen ese campo, siguen sin asignar como siempre.
  if (!cargas.length) {
    const paraQuien = paraQuienDelViaje(trip);
    if (paraQuien) return { nombres: [paraQuien], mas: 0, todos: [paraQuien], faltaAsignar: false };
  }
  const cobros: string[] = [];
  for (const c of cargas) {
    const nombre = c.cobro_a?.trim();
    if (nombre && !cobros.some((x) => x.toLocaleLowerCase("es") === nombre.toLocaleLowerCase("es"))) cobros.push(nombre);
  }
  const faltaAsignar = cargas.some((c) => !c.cobro_a?.trim());
  if (cobros.length) {
    return { nombres: cobros.slice(0, 2), mas: Math.max(0, cobros.length - 2), todos: cobros, faltaAsignar };
  }
  return { nombres: [], mas: 0, todos: [], faltaAsignar: true };
}

/**
 * Si a una carga le falta dónde descargó: el departamento de destino (`destino`) o el lugar
 * (`clientes[0]`, escrito). En los viajes con ubicación por carga (Otros Viajes) el chofer sólo
 * dice dónde cargó al agregarla, porque adónde va todavía no siempre se sabe ("uno no sé para
 * dónde va, no sé aún" — Rodrigo, 25/9), y la descarga se pregunta al cerrar.
 */
export const faltaDescarga = (c: Pick<TripSegment, "destino" | "clientes">): boolean =>
  !c.destino?.trim() || !c.clientes[0]?.trim();

/**
 * Cuántas cargas de un viaje CERRADO quedaron sin dónde descargó.
 *
 * Al cerrar, el chofer puede contestar "todavía no sé" en una carga y el viaje se cierra igual:
 * la carga queda sin destino. Si eso no se ve, nadie la completa nunca y quedan datos a medias sin
 * enterarse. Sólo cuenta en las plantillas que preguntan la descarga por carga (Otros Viajes): las
 * demás guardan el destino en el viaje, y sus cargas sin destino son lo normal. En un viaje en
 * curso también es lo normal (todavía no descargó), así que no se cuenta.
 */
export function cargasSinDescarga(trip: {
  status: Trip["status"];
  descarga_por_carga?: boolean;
  /** Con las descargas por lugar (modelo nuevo) las cargas no llevan destino: no hay nada que contar. */
  descargas?: Descarga[] | null;
  segments?: Pick<TripSegment, "destino" | "clientes">[];
}): number {
  if (trip.status !== TRIP_STATUS.COMPLETADO || !trip.descarga_por_carga || trip.descargas) return 0;
  return (trip.segments ?? []).filter(faltaDescarga).length;
}

/**
 * Un lugar donde el camión descargó. Rodrigo (25/9): "¿descargaste en más de un lugar?" y, por
 * cada uno, departamento, dónde descargaste y foto de la boleta; kilos o pallets si quiere.
 * No cuelga de ninguna carga: en el modelo nuevo no se sabe qué carga fue a qué lugar.
 */
export interface Descarga {
  /** Id de esta descarga: de él cuelgan sus fotos (`trip_photos.segment_sid`). */
  sid: string;
  departamento: string;
  lugar: string;
  kilos: number | null;
  pallets: number | null;
  /**
   * Los km de más que suma haber ido a una estancia fuera de la ruta (`shared/estancias.ts`). Lo pone el servidor
   * al guardar, si el lugar coincide con una estancia de la libreta; una foto del momento. Ausente = ninguno.
   */
  km_desvio?: number;
  /**
   * El chofer no pudo sacar la boleta y lo dijo ("No pude sacar la boleta"). Es lo que deja cerrar
   * el viaje sin foto: un chofer sin señal o sin cámara en un depósito no queda atrapado por un
   * requisito. La fila lo muestra, para que se vea que falta y alguien la pida.
   */
  sin_boleta?: boolean;
}

/**
 * Las descargas de un viaje, sea del modelo que sea.
 *
 * Modelo nuevo: `trip.descargas`, tal cual. Modelo anterior (23 viajes en producción a la fecha):
 * la descarga vive en cada carga (`destino` = departamento, `clientes[0]` = lugar) y se arma una
 * por cada par distinto, sin repetir. Nada se convierte ni se escribe: es una lectura, y la
 * descarga que sale de una carga lleva `sid` de esa carga y sin kilos ni pallets.
 */
export function descargasDelViaje(trip: {
  descargas?: Descarga[] | null;
  segments?: Pick<TripSegment, "sid" | "destino" | "clientes">[];
}): Descarga[] {
  if (trip.descargas) return trip.descargas;
  const vistas = new Set<string>();
  const out: Descarga[] = [];
  for (const s of trip.segments ?? []) {
    const departamento = s.destino?.trim() ?? "";
    const lugar = s.clientes[0]?.trim() ?? "";
    if (!departamento && !lugar) continue;
    const clave = `${departamento.toLocaleLowerCase("es")}|${lugar.toLocaleLowerCase("es")}`;
    if (vistas.has(clave)) continue;
    vistas.add(clave);
    out.push({ sid: s.sid, departamento, lugar, kilos: null, pallets: null });
  }
  return out;
}

/**
 * El nombre de pila de un usuario, para mostrarlo chico ("RODRIGO SILVA" → "Rodrigo"). Vacío si no se
 * sabe: quien marcó algo antes de que existiera el registro no muestra ningún hueco raro.
 */
export function nombreDePila(nombre: string | null | undefined): string {
  const primero = (nombre ?? "").trim().split(/\s+/)[0] ?? "";
  const limpio = primero.replace(/[^\p{L}\p{N}]/gu, "");
  if (!limpio) return "";
  return limpio.charAt(0).toLocaleUpperCase("es") + limpio.slice(1).toLocaleLowerCase("es");
}

/**
 * Clave de `field_values` que deja el chofer cuando no pudo sacar la foto de llegada ("No pude sacar
 * la foto de llegada"). Es una marca y no un campo de la plantilla: ningún export la lista.
 */
export const SIN_FOTO_LLEGADA = "sin_foto_llegada";

export const sinFotoDeLlegada = (trip: { field_values?: Record<string, string> }): boolean =>
  trip.field_values?.[SIN_FOTO_LLEGADA] === "1";

/**
 * Cuántos lugares de descarga quedaron sin boleta: el chofer tocó "No pude sacar la boleta". Es lo
 * que la fila de la lista muestra para que se vea que falta y alguien la pida; si no se ve, el
 * viaje queda con el dato a medias y nadie se entera.
 */
export function descargasSinBoleta(trip: { descargas?: Descarga[] | null }): number {
  return (trip.descargas ?? []).filter((d) => d.sin_boleta).length;
}

/**
 * A quién se le cobra cada carga de un viaje, una entrada por carga y en el orden del viaje.
 *
 * Lo que necesita la lista de Viajes para dibujar un tick por carga: el tick tiene que saber
 * a CUÁL le está cambiando el cobro, y por eso lleva el `sid` (estable) y no la posición.
 * `clienteDelViaje` sigue siendo el resumen del viaje entero; esto es el detalle.
 */
export interface CobroDeCarga {
  sid: string;
  /** Posición en el viaje, desde 1: es como la nombra la oficina ("la carga 2"). */
  numero: number;
  /** A quién se le cobra, o null si todavía no hay a quién. */
  nombre: string | null;
  tipo: CobroTipo | null;
  /** Lo fijó la oficina a mano: ninguna regla lo pisa después. */
  manual: boolean;
  /** Id de la libreta, si se eligió de ahí. */
  cobroId: number | null;
  /** Para reconocer la carga en un tooltip o un título: "Bella Unión → Agronorte". */
  titulo: string;
}

export function cobroPorCarga(trip: {
  segments?: Pick<TripSegment, "sid" | "remitente" | "clientes" | "cobro_a" | "cobro_tipo" | "cobro_manual" | "cobro_id">[];
}): CobroDeCarga[] {
  return (trip.segments ?? []).map((s, i) => {
    const nombre = s.cobro_a?.trim() || null;
    const destino = s.clientes?.filter(Boolean).join(" · ");
    return {
      sid: s.sid,
      numero: i + 1,
      nombre,
      tipo: nombre ? (s.cobro_tipo ?? null) : null,
      manual: !!s.cobro_manual,
      cobroId: nombre ? (s.cobro_id ?? null) : null,
      titulo: destino ? `${s.remitente} → ${destino}` : s.remitente,
    };
  });
}

/**
 * El aviso de viaje cerrado.
 *
 * "Que al finalizar un viaje le mande un aviso con toda la info: qué viaje fue, quién lo
 * hizo, etc." Va a la pantalla bloqueada del celular, así que el orden importa: primero lo
 * que identifica el viaje, después el detalle. Lo que no entra se lee abriendo la app.
 *
 * Los campos propios de cada cliente salen de la plantilla —Casarone muestra remito y
 * toneladas, Cañuelas la hoja de ruta— así que el texto no tiene nada fijo por cliente.
 *
 * `tag` lleva el id del viaje: si llegan dos avisos juntos no se pisan entre ellos.
 */
export function avisoViajeCerrado(
  trip: Pick<
    Trip,
    | "id" | "provider_name" | "origin" | "destination" | "destinatario"
    | "driver_name" | "truck_plate" | "field_values" | "segments" | "notes"
  >,
  campos: Pick<TemplateField, "key" | "label">[],
): AvisoViaje {
  const lineas: string[] = [];

  const quien = [trip.driver_name, trip.truck_plate].filter(Boolean).join(" · ");
  if (quien) lineas.push(quien);

  // Sólo los campos que el chofer completó: una etiqueta con "—" al lado es ruido en una
  // notificación, donde el espacio se cuenta.
  const datos = campos
    .map((c) => ({ label: c.label, valor: (trip.field_values ?? {})[c.key] }))
    .filter((d) => d.valor != null && String(d.valor).trim() !== "")
    .map((d) => `${d.label}: ${d.valor}`);
  if (datos.length) lineas.push(datos.join(" · "));

  // En un combinado, cada carga es una unidad facturable: por eso van todas y no un total.
  for (const s of trip.segments) {
    const cantidad = s.cantidad != null ? ` ${s.cantidad}${s.unidad ? ` ${s.unidad}` : ""}` : "";
    const clientes = s.clientes.length ? ` → ${s.clientes.join(" / ")}` : "";
    lineas.push(`${s.remitente}${cantidad}${clientes}`);
  }

  if (trip.notes?.trim()) lineas.push(`"${trip.notes.trim()}"`);

  const destino = trip.destinatario ? `${destinoVisible(trip)} (${trip.destinatario})` : destinoVisible(trip);
  return {
    title: `Viaje cerrado · ${trip.provider_name}`,
    body: [`${origenVisible(trip)} → ${destino}`, ...lineas].join("\n"),
    url: `/panel/viajes/${trip.id}`,
    tag: `viaje-${trip.id}`,
  };
}

// ── Auditoría de kilómetros (las 12 fotos del tacógrafo) ──

/** Lectura mensual del tacógrafo de un camión. Una por camión y por mes. */
export interface LecturaOdometro {
  id: number;
  truck_id: number;
  /** Mes que cierra la lectura, "YYYY-MM". */
  periodo: string;
  kilometraje: number;
  /** Foto del tacógrafo. Puede faltar: R2 puede no estar bindeado. */
  r2_key: string | null;
  driver_id: number | null;
  /** Día real en que se sacó la foto: se le pide el 1 y la trae el 4. */
  tomada_at: string;
  edited_by?: number | null;
  edited_at?: string | null;
  // joins
  truck_plate?: string;
  driver_name?: string;
}

/** Un viaje del período visto por la auditoría: sólo sus km y si fue vacío. */
export interface ViajeAuditado {
  kilometros: number | null;
  vacio: boolean;
  /**
   * Los kilómetros no los puso nadie: los calculó la app con el origen y el destino. Cuentan
   * igual —si no, cada viaje sin km aparecía como kilómetros sin justificar y la alerta
   * marcaba todo— pero se avisa, para que el número no se lea como exacto.
   */
  estimado?: boolean;
}

export interface AuditoriaKm {
  periodo: string;
  /** Km entre las dos lecturas. `null` = falta alguna y no hay contra qué comparar. */
  km_periodo: number | null;
  km_cargados: number;
  /** Viajes vacíos REGISTRADOS por el chofer, con una plantilla `viaje_vacio`. */
  km_vacios: number;
  /**
   * Vacíos DEDUCIDOS de los viajes cargados, que es de donde salen de verdad: nadie registró
   * nunca un viaje vacío. `retorno` deshace el viaje anterior; `reposicion` es ir a buscar
   * carga a otro lado. Son las dos categorías que pidió el cliente.
   */
  km_retorno: number;
  km_reposicion: number;
  /** Tramos vacíos deducidos, incluidos los que no se pudieron estimar. */
  tramos_vacios: number;
  /** `null` si no hay `km_periodo`. Negativo también es una señal, ver abajo. */
  km_sin_justificar: number | null;
  viajes_cargados: number;
  viajes_vacios: number;
  /** Viajes sin kilómetros NI forma de estimarlos: no se les inventa un recorrido. */
  viajes_sin_km: number;
  /** Viajes cuyos kilómetros los calculó la app. Cuentan, pero el total es aproximado. */
  viajes_estimados: number;
  /** Ventana real comparada (días de las dos fotos), no el mes calendario. */
  desde: string | null;
  hasta: string | null;
}

/**
 * El mes anterior a un "YYYY-MM".
 *
 * Está acá y no inline en la consulta porque enero tiene que ir a diciembre del año pasado,
 * y ése es justo el mes en que la auditoría se estrena delante del cliente.
 */
export function periodoAnterior(periodo: string): string {
  const [anio, mes] = periodo.split("-").map(Number);
  if (!Number.isFinite(anio) || !Number.isFinite(mes)) return periodo;
  return mes > 1 ? `${anio}-${String(mes - 1).padStart(2, "0")}` : `${anio - 1}-12`;
}

/**
 * La auditoría del mes de un camión: lo que el tacógrafo dice contra lo que se cargó.
 *
 * "El primero de enero tengo una foto, el 31 de enero tengo la otra, sé que en enero el
 * camión recorrió X kilómetros... hizo tantos viajes cargados... la diferencia son los
 * kilómetros vacíos." Es la pieza que le permite dejar de perseguir fotos por WhatsApp.
 *
 * Sin lectura previa (el primer mes) NO se inventa un cero: no hay contra qué comparar, y un
 * cero haría aparecer todos los kilómetros del mes como sin justificar el día que se estrena
 * el sistema — que es el peor día para que parezca roto. Queda en `null` y la pantalla dice
 * que falta la lectura anterior.
 *
 * Una diferencia NEGATIVA no es un error de cuentas: significa que los viajes suman más
 * kilómetros que los que marca el tacógrafo, y eso también hay que mirarlo (km inflados en un
 * viaje, o un kilometraje mal tipeado). Por eso se devuelve tal cual y no se recorta a cero.
 */
export function auditoriaKilometros(
  periodo: string,
  lectura: Pick<LecturaOdometro, "kilometraje" | "tomada_at"> | null,
  previa: Pick<LecturaOdometro, "kilometraje" | "tomada_at"> | null,
  viajes: ViajeAuditado[],
  /**
   * Los tramos vacíos deducidos de la seguidilla de viajes (ver `shared/vacios.ts`). Van como
   * parámetro y no se calculan acá porque necesitan el origen y el destino de cada viaje, que
   * `ViajeAuditado` no lleva: acá sólo se restan.
   */
  deducidos: { km: number | null; tipo: "retorno" | "reposicion" | "buscar_carga" }[] = [],
): AuditoriaKm {
  const cargados = viajes.filter((v) => !v.vacio);
  const vacios = viajes.filter((v) => v.vacio);

  const km_cargados = sumaKm(cargados);
  const km_vacios = sumaKm(vacios);
  // Un tramo sin estimación suma 0: no se le inventa un recorrido, igual que a un viaje sin km.
  const sumaTramos = (cuenta: (d: { tipo: string }) => boolean) =>
    redondearKm(deducidos.filter(cuenta).reduce((s, d) => s + (d.km ?? 0), 0));
  const km_retorno = sumaTramos((d) => d.tipo === "retorno");
  // "A buscar carga" es todo lo que no es retorno: la estimación de siempre y los km fijos de las reglas del cliente.
  const km_reposicion = sumaTramos((d) => d.tipo !== "retorno");
  const km_periodo =
    lectura && previa ? redondearKm(lectura.kilometraje - previa.kilometraje) : null;

  return {
    periodo,
    km_periodo,
    km_cargados,
    km_vacios,
    km_retorno,
    km_reposicion,
    tramos_vacios: deducidos.length,
    km_sin_justificar:
      km_periodo == null
        ? null
        : redondearKm(km_periodo - km_cargados - km_vacios - km_retorno - km_reposicion),
    viajes_cargados: cargados.length,
    viajes_vacios: vacios.length,
    viajes_sin_km: viajes.filter((v) => !Number.isFinite(v.kilometros as number)).length,
    viajes_estimados: viajes.filter((v) => v.estimado && Number.isFinite(v.kilometros as number)).length,
    desde: previa?.tomada_at ?? null,
    hasta: lectura?.tomada_at ?? null,
  };
}

/** Un viaje sin kilómetros suma 0 y se cuenta aparte: no se le inventa un recorrido. */
function sumaKm(viajes: ViajeAuditado[]): number {
  return redondearKm(
    viajes.reduce((s, v) => s + (Number.isFinite(v.kilometros as number) ? (v.kilometros as number) : 0), 0),
  );
}

/** El tacógrafo marca enteros y los km de un viaje pueden traer coma: un residuo de punto
 *  flotante mostrado como "-0,0000001 km sin justificar" asusta y no significa nada. */
function redondearKm(n: number): number {
  return Math.round(n * 10) / 10;
}

/** A partir de cuántos kilómetros sin justificar la auditoría lo marca en Control.
 *
 *  "Si un camión se pasa de 100-200 km, que le avise a Rodrigo en Control." Es el punto
 *  medio de lo que pidió, y está acá arriba —y no enterrado en la cuenta— porque es un
 *  número de criterio: cuando el cliente vea unos meses reales va a querer moverlo. */
export const KM_SIN_JUSTIFICAR_ALERTA = 150;

/**
 * Menos días que esto entre las dos fotos del tacógrafo, y la comparación no significa nada.
 *
 * La foto del mes se saca antes del primer viaje del mes, así que entre una y la siguiente pasan
 * entre 26 y 35 días. Una ventana más corta dice que alguna fecha está mal —casi siempre la de
 * SUBIDA en vez de la de la foto—. En setiembre el GTP 4326 comparaba 49 MINUTOS contra un mes
 * de odómetro y Control marcaba "9.743 km sin justificar": un descuadre del camión inventado por
 * un error de carga de la oficina, que es la manera más rápida de que nadie mire más la alarma.
 */
export const VENTANA_MINIMA_DIAS = 20;

const fechaUtc = (s: string) => new Date(s.length <= 10 ? `${s}T00:00:00Z` : `${s.replace(" ", "T")}Z`);

/** Días entre las dos fotos, o `null` si falta alguna. */
export function diasEntreFotos(desde: string | null, hasta: string | null): number | null {
  if (!desde || !hasta) return null;
  const ms = fechaUtc(hasta).getTime() - fechaUtc(desde).getTime();
  return Number.isFinite(ms) ? ms / 86_400_000 : null;
}

function textoDeDistancia(dias: number): string {
  const horas = dias * 24;
  if (horas < 1) return `${Math.max(1, Math.round(horas * 60))} minutos`;
  if (horas < 48) return `${Math.round(horas)} horas`;
  return `${Math.round(dias)} días`;
}

export interface SenalKm {
  /** `revisar` = pasó el umbral. `sin_datos` = falta una lectura y no hay contra qué comparar. */
  nivel: "ok" | "revisar" | "sin_datos";
  /** Qué mirar, en una línea. `null` cuando está todo en orden. */
  motivo: string | null;
}

/**
 * La señal que ve la oficina en Control para el mes de un camión.
 *
 * Separa "está mal" de "no se sabe": un camión sin la foto del mes NO es un camión con
 * kilómetros de más, y pintarlos iguales haría que el aviso pierda sentido justo cuando
 * empiece a haber muchos.
 *
 * El descuadre se mira en valor absoluto. Negativo significa que los viajes suman más de lo
 * que marca el tacógrafo —km inflados o un kilometraje mal tipeado— y eso también hay que
 * mirarlo; se dice distinto porque se busca distinto.
 */
export function senalKilometros(a: AuditoriaKm, umbral = KM_SIN_JUSTIFICAR_ALERTA): SenalKm {
  if (a.km_sin_justificar == null) {
    const cual = a.hasta == null ? "de este mes" : "del mes pasado";
    return { nivel: "sin_datos", motivo: `Falta la lectura del tacógrafo ${cual}` };
  }

  // Una ventana demasiado corta no es un descuadre del camión: es una fecha mal cargada.
  const dias = diasEntreFotos(a.desde, a.hasta);
  if (dias != null && dias < VENTANA_MINIMA_DIAS) {
    return {
      nivel: "sin_datos",
      motivo: `Las dos fotos del tacógrafo tienen ${textoDeDistancia(dias)} de diferencia: corregí la fecha de las fotos para poder comparar`,
    };
  }

  const km = a.km_sin_justificar;
  if (Math.abs(km) < umbral) return { nivel: "ok", motivo: null };

  const cuantos = Math.abs(Math.round(km)).toLocaleString("es-UY");
  if (km < 0) {
    return { nivel: "revisar", motivo: `Los viajes suman ${cuantos} km más de los que marca el tacógrafo` };
  }
  // Un viaje sin kilómetros es la explicación más probable de un descuadre para arriba, y es
  // la que se arregla sola: alcanza con completarlos. Y si hay estimados, se dice: el total
  // es aproximado y nadie tiene que salir a buscar una diferencia que puede ser del cálculo.
  const partes: string[] = [];
  if (a.viajes_sin_km) {
    partes.push(`${a.viajes_sin_km} ${a.viajes_sin_km === 1 ? "viaje" : "viajes"} sin km`);
  }
  if (a.viajes_estimados) {
    partes.push(
      `${a.viajes_estimados} con km estimado${a.viajes_estimados === 1 ? "" : "s"} por la app`,
    );
  }
  const porque = partes.length ? ` · ${partes.join(" · ")}` : "";
  return { nivel: "revisar", motivo: `${cuantos} km sin justificar${porque}` };
}

// ── El bloqueo del 1 de cada mes ──

export const MENSAJE_LECTURA_PENDIENTE =
  "Antes de salir, sacá la foto del tacógrafo con los kilómetros del mes. Es una sola vez por mes.";

/**
 * Si al chofer le falta la lectura del mes y por eso no puede empezar un viaje.
 *
 * "Por ahora vamos a bloquearla, total es solo una foto al tacógrafo, no es complicado."
 *
 * Bloquea SALIR, nunca LLEGAR: "si un chofer justo está en ruta cuando cambia el día, que le
 * permita terminar el viaje y después que le pida la foto". Por eso se llama al abrir un
 * viaje y no al cerrarlo — el que arrancó el 31 se cierra el 1 sin que le pidan nada.
 *
 * Sin camión no hay tacógrafo que fotografiar: no se bloquea a nadie por un dato que no
 * puede conseguir.
 */
export function bloqueaSalidaPorLectura(
  truckId: number | null | undefined,
  tieneLectura: boolean,
): boolean {
  return truckId != null && !tieneLectura;
}

/**
 * El aviso de surtida al celular de la oficina.
 *
 * Mismo canal que el viaje cerrado y por el mismo motivo: es un hecho que pasa en la ruta y
 * que la oficina hoy se entera cuando abre la app. El gasoil es el gasto grande del camión,
 * así que lo primero que se lee es cuántos litros y en qué camión.
 *
 * El desglose por tanque va sólo si vino: en las surtidas viejas —y cuando cargaron uno
 * solo— no existe, y "(0 + 0)" al lado de los litros es mentira, no dato faltante.
 */
export function avisoSurtida(
  log: Pick<FuelLog, "id" | "truck_id" | "odometer_km" | "liters" | "liters_tanque1" | "liters_tanque2" | "is_full">,
  quien: { driver_name?: string | null; truck_plate?: string | null },
  consumo?: Pick<FuelFeedback, "segment_kml"> | null,
): AvisoViaje {
  const litros = redondearKm(log.liters).toLocaleString("es-UY");
  const desglose =
    log.liters_tanque1 != null || log.liters_tanque2 != null
      ? ` (T1 ${log.liters_tanque1 ?? 0} + T2 ${log.liters_tanque2 ?? 0})`
      : "";

  const lineas = [`${litros} L${desglose}${log.is_full ? "" : " · chorro"}`];
  lineas.push(`Tacógrafo: ${Math.round(log.odometer_km).toLocaleString("es-UY")} km`);
  if (consumo?.segment_kml != null) lineas.push(`Rindió ${consumo.segment_kml} km/L`);
  if (quien.driver_name) lineas.push(quien.driver_name);

  return {
    title: `Surtida · ${quien.truck_plate ?? "camión"}`,
    body: lineas.join("\n"),
    url: `/panel/camion/${log.truck_id}`,
    tag: `surtida-${log.id}`,
  };
}

/**
 * Cuántos días hay que correr un viaje para que caiga en la fecha pedida.
 *
 * "Pidió que pueda cambiar la fecha porque si quiere ingresar un viaje pasado, no puede."
 * Se corre el viaje ENTERO —salida y llegada— la misma cantidad de días, en vez de plantarle
 * la fecha nueva a cada extremo: un viaje que salió un día y llegó al otro tiene que seguir
 * durando lo mismo después de corregirle la fecha.
 *
 * Devuelve 0 si alguna de las dos fechas no se entiende: correr por un NaN dejaría el viaje
 * sin fecha, que es peor que no corregirlo.
 */
export function corrimientoEnDias(desde: string, hasta: string): number {
  const a = Date.parse(`${desde.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${hasta.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

/** Una fecha "YYYY-MM-DD" bien formada. Lo que llega del formulario no se cree sin mirar. */
export function esFechaValida(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v;
}

/**
 * El recorrido del viaje, armado con sus cargas.
 *
 * "Sacale esos pasos." En el combinado genérico cada carga es un tramo propio —el chofer
 * elige el departamento donde cargó y el de destino, carga por carga—, así que preguntarle
 * además de dónde sale y adónde va el viaje entero era pedirle dos veces lo mismo. Con tres
 * cargas eran catorce pasos y dos repetidos.
 *
 * Y era ambiguo: si carga en Artigas y en Salto y descarga todo en Montevideo, ¿cuál es "el
 * origen del viaje"? El dato verdadero está en las cargas. El viaje sale de donde salió la
 * primera y termina donde terminó la última.
 *
 * Devuelve `null` si ninguna carga dice dónde estuvo: no se le inventa un recorrido a un
 * viaje que todavía no tiene con qué armarlo. Las cargas sin ubicación propia —los renglones
 * que deja puestos la oficina— se saltean, no cuentan como extremo.
 */
export function recorridoSegunCargas(
  segments: Pick<TripSegment, "origen" | "destino">[],
): { origin: string; destination: string } | null {
  const conOrigen = segments.filter((s) => s.origen?.trim());
  const conDestino = segments.filter((s) => s.destino?.trim());
  if (!conOrigen.length && !conDestino.length) return null;
  return {
    origin: conOrigen[0]?.origen?.trim() ?? "",
    destination: conDestino[conDestino.length - 1]?.destino?.trim() ?? "",
  };
}

// ── El peso de la carga ──

/**
 * Por debajo de esto, un peso de carga casi seguro son toneladas tipeadas como kilos.
 *
 * "En el tema kilos podemos dejar una unidad sola de medida?" En producción convivían 29200
 * y 30000 con 29.539, 29.7 y 29 en la misma columna: mil de diferencia entre unos y otros, y
 * el total por cliente no significaba nada.
 *
 * El umbral es de criterio, por eso está acá arriba: un camión cargado anda por las 30
 * toneladas y el viaje más chico que registran no baja de una. Si un día llevan bultos
 * sueltos, se baja.
 */
export const PESO_MINIMO_ESPERADO = 1_000;

/**
 * Si el peso escrito parece toneladas en un campo que pide kilos.
 *
 * AVISA, NO BLOQUEA. La app no adivina ni convierte sola: si alguien escribe 29 no hay forma
 * de saber si son 29 kilos o 29 toneladas, y ése es el número con el que se factura. Un
 * conversor que acierta el 95% de las veces sobre eso es una factura mal hecha que nadie ve.
 * Se le pregunta y decide la persona, que sí tiene el remito adelante.
 */
export function pesoSospechoso(kilos: number | null | undefined): boolean {
  if (kilos == null || !Number.isFinite(kilos) || kilos <= 0) return false;
  return kilos < PESO_MINIMO_ESPERADO;
}

/** El peso como lo lee el remito: kilos enteros con separador de miles. */
export function fmtKilos(kilos: number | null | undefined): string {
  if (kilos == null || !Number.isFinite(kilos)) return "—";
  return `${Math.round(kilos).toLocaleString("es-UY")} kg`;
}

/**
 * El primer campo obligatorio de una etapa que quedó sin llenar, o `null` si están todos.
 *
 * Vive acá y no en la ruta porque lo usan los dos lados con la MISMA regla: el servidor lo
 * exige al crear el viaje, y el "Nuevo viaje" de oficina lo chequea antes de mandar. Si cada
 * uno tuviera la suya, la pantalla podría dejar pasar algo que el servidor después rebota con
 * "Falta: …" — que es exactamente lo que pasaba: el formulario de oficina no mandaba ningún
 * campo, y toda plantilla con uno obligatorio (Cañuelas: hoja de ruta y pallets) se rechazaba.
 */
export function missingField(
  tpl: Pick<TripTemplate, "fields">,
  stage: string,
  values: Record<string, string>,
): string | null {
  for (const f of tpl.fields) {
    // Un campo agrupado (`requiere_uno_de`) no se exige solo, aunque venga `required: true`:
    // lo exige el grupo entero, en `grupoIncompleto`. Ver el comentario de `requiere_uno_de`.
    if (f.stage === stage && f.required && !f.requiere_uno_de && !String(values[f.key] ?? "").trim()) {
      return f.label;
    }
  }
  return null;
}

/**
 * El grupo "alcanza con uno" que quedó sin ninguno completo, con el mensaje ya armado para
 * mostrar — o `null` si están bien.
 *
 * "Ahí cargó solo en Logipark, pero le decía que no podía estar vacío la cantidad de pallet.
 * Puse cero y quedó bien. Estaría bueno que si ponen el logi y en el otro nada, los deje
 * seguir." (Rodrigo, Molino Cañuelas, 28/9/2026). Un 0 puesto para pasar la validación se lee en
 * el Excel como "cargó cero pallets", no como "no corresponde" — peor que el hueco que evita.
 *
 * Dos o más campos de la MISMA etapa con el mismo `requiere_uno_de` (cualquier texto, es sólo
 * una etiqueta para juntarlos) forman un grupo: alcanza con que uno tenga algo. No es un
 * lenguaje de reglas nuevo, es la misma idea de "obligatorio" pero aplicada al grupo entero en
 * vez de a cada campo — así sirve para cualquier plantilla futura con el mismo problema, sin
 * tocar código de nuevo.
 */
export function grupoIncompleto(
  tpl: Pick<TripTemplate, "fields">,
  stage: string,
  values: Record<string, string>,
): string | null {
  const grupos = new Map<string, TemplateField[]>();
  for (const f of tpl.fields) {
    if (f.stage !== stage || !f.requiere_uno_de) continue;
    const campos = grupos.get(f.requiere_uno_de) ?? [];
    campos.push(f);
    grupos.set(f.requiere_uno_de, campos);
  }
  for (const campos of grupos.values()) {
    if (campos.some((f) => String(values[f.key] ?? "").trim())) continue;
    return `Completá uno de estos: ${campos.map((f) => f.label).join(" o ")}.`;
  }
  return null;
}

/**
 * Qué tiene de malo la cantidad de una carga, o `null` si está bien (o si todavía no hay).
 *
 * Una sola regla para todos los caminos que guardan cargas. Antes sólo la tenía el PATCH, así
 * que por el POST y el PUT entró una carga de Agencia con −3 kg, que es una carga que se cobra.
 */
export function problemaDeCantidad(cantidad: number | null | undefined): string | null {
  if (cantidad == null) return null;
  if (!Number.isFinite(cantidad) || cantidad <= 0) return "La cantidad tiene que ser mayor a cero";
  return null;
}

/**
 * Las cargas fijas de la plantilla, con la cantidad que puso la oficina.
 *
 * Se emparejan POR POSICIÓN con `renglones_fijos` de la plantilla: cada viaje instancia las
 * fijas con un sid propio, así que la pantalla no puede conocerlo de antemano. Lo que no venga
 * queda como estaba (cantidad null), y el que llama decide si eso es un error.
 */
export function conCantidadesFijas<T extends { cantidad: number | null; unidad: Unidad | null }>(
  fijos: T[],
  cantidades: unknown,
): T[] {
  const lista = Array.isArray(cantidades) ? cantidades : [];
  return fijos.map((f, i) => {
    const c = (lista[i] ?? {}) as { cantidad?: unknown; unidad?: unknown };
    const cantidad = c.cantidad != null && c.cantidad !== "" ? Number(c.cantidad) : f.cantidad;
    const unidad = c.unidad === UNIDAD.KILOS || c.unidad === UNIDAD.PALLETS ? (c.unidad as Unidad) : f.unidad;
    return { ...f, cantidad, unidad };
  });
}
