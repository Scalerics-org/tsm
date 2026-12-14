import { ErrorDePlan } from "./cubiertas-plan";
import { esFechaDeDia } from "./cubiertas-db";

/**
 * Las baterías del Taller (SCAL-235): qué baterías lleva cada vehículo, cuándo se pusieron, quién y dónde, y el aviso de garantía.
 * Todo puro (sin D1 ni pantallas): el repo escribe lo que acá se planea, y las pantallas dibujan lo que acá se calcula.
 *
 * Raúl: «las baterías de los camiones grandes tienen 1 año y medio de garantía y siempre parece que al año y medio más un día se
 * rompen. Algo como que diga baterías en verde y faltando 2 meses quede en amarillo, así como lo de las cubiertas».
 */

// ── Constantes (un solo lugar) ──

/** La garantía de un modelo nuevo, en meses (la de los camiones grandes: año y medio). */
export const GARANTIA_POR_DEFECTO_MESES = 18;
/** Cuántos meses antes de que venza la garantía la batería pasa a ámbar. */
export const AVISO_BATERIA_MESES = 2;
/** Lo más que lleva un vehículo (posiciones 1 a 4). */
export const BATERIAS_MAX_POR_VEHICULO = 4;
/** Cuántas lleva por defecto cada clase de vehículo hasta que Raúl diga otra cosa: los camiones 2, los remolques ninguna. */
export const BATERIAS_POR_DEFECTO: Readonly<Record<"camion" | "remolque", number>> = { camion: 2, remolque: 0 };

const MAX_TEXTO = 80;
const MAX_MOTIVO = 200;

// ── Fechas ──

const diasDelMes = (anio: number, mes: number) => new Date(Date.UTC(anio, mes, 0)).getUTCDate();

/** Suma (o resta) meses a un día «AAAA-MM-DD». Si el día no existe en el mes de destino queda el último (31/8 + 6 meses → 28/2). */
export function sumarMeses(dia: string, meses: number): string {
  const [a, m, d] = dia.split("-").map(Number);
  const total = a * 12 + (m - 1) + meses;
  const anio = Math.floor(total / 12);
  const mes = (((total % 12) + 12) % 12) + 1;
  return `${String(anio).padStart(4, "0")}-${String(mes).padStart(2, "0")}-${String(Math.min(d, diasDelMes(anio, mes))).padStart(2, "0")}`;
}

// ── El aviso de garantía ──

export type EstadoDeGarantia = "verde" | "ambar" | "rojo";

export interface GarantiaDeBateria {
  /** Desde cuándo corre: la compra o, si no hay, la colocación. */
  desde: string;
  vence: string;
  estado: EstadoDeGarantia;
}

/** El día en que vence la garantía (el último día que todavía vale). */
export const venceLaGarantia = (desde: string, garantiaMeses: number): string => sumarMeses(desde, garantiaMeses);

/**
 * Verde; ámbar cuando faltan `AVISO_BATERIA_MESES` meses o menos (el día de la fecha de aviso ya es ámbar); rojo desde el día siguiente
 * al que vence («al año y medio más un día»). El mismo día del vencimiento todavía está en garantía: ámbar.
 */
export function estadoDeGarantia(vence: string, hoy: string): EstadoDeGarantia {
  if (hoy > vence) return "rojo";
  return hoy >= sumarMeses(vence, -AVISO_BATERIA_MESES) ? "ambar" : "verde";
}

/** La garantía de una batería: desde la compra o, si no se sabe, desde que se puso. Sin ninguna de las dos fechas no hay qué avisar. */
export function garantiaDeLaBateria(b: { fecha_compra: string | null; garantia_meses: number }, puestaDesde: string | null, hoy: string): GarantiaDeBateria | null {
  const desde = b.fecha_compra ?? puestaDesde;
  if (!desde) return null;
  const vence = venceLaGarantia(desde, b.garantia_meses);
  return { desde, vence, estado: estadoDeGarantia(vence, hoy) };
}

/** El peor de varios avisos (rojo > ámbar > verde): lo que marca la Flota. */
export function peorEstado(estados: readonly EstadoDeGarantia[]): EstadoDeGarantia | null {
  if (estados.length === 0) return null;
  return estados.includes("rojo") ? "rojo" : estados.includes("ambar") ? "ambar" : "verde";
}

// ── Cuántas lleva cada vehículo ──

/** Cuántas baterías lleva: lo que se eligió para ese vehículo o, si no se eligió, lo de su clase (camión 2, remolque 0). */
export function cantidadDeBaterias(clase: string | null | undefined, elegida: number | null | undefined): number {
  if (elegida != null) return elegida;
  return clase === "remolque" ? BATERIAS_POR_DEFECTO.remolque : BATERIAS_POR_DEFECTO.camion;
}

export function validarCantidad(x: unknown): number {
  if (typeof x !== "number" || !Number.isInteger(x) || x < 0 || x > BATERIAS_MAX_POR_VEHICULO) {
    throw new ErrorDePlan(400, `La cantidad de baterías tiene que ser un número de 0 a ${BATERIAS_MAX_POR_VEHICULO}.`);
  }
  return x;
}

// ── Poner, sacar, dar de baja ──

export type EstadoDeBateria = "stock" | "puesta" | "baja";

/** Lo que el planificador necesita saber de la batería (y de lo que el usuario vio de ella). */
export interface BateriaParaPlanear {
  id: number;
  estado: EstadoDeBateria;
  version: number;
  fecha_compra: string | null;
}

/** Quién la puso o qué chofer estaba: de la lista (`id`) o escrito (`texto`), nunca los dos. */
export interface PersonaDeLaPuesta {
  id: number | null;
  texto: string | null;
}

export interface IntencionDePoner {
  bateria_id: number;
  truck_id: number;
  posicion: number;
  fecha: string;
  donde?: unknown;
  mecanico_id?: unknown;
  mecanico_texto?: unknown;
  driver_id?: unknown;
  chofer_texto?: unknown;
  /** La versión de la batería que el usuario vio. */
  version: number;
}

export interface ContextoDePoner {
  bateria: BateriaParaPlanear | undefined;
  /** Cuántas lleva ese vehículo (`cantidadDeBaterias`). */
  cantidadDelVehiculo: number;
  /** Las posiciones del vehículo que ya tienen una batería puesta. */
  ocupadas: readonly number[];
  hoy: string;
}

export interface PlanDePoner {
  bateria_id: number;
  version_vista: number;
  truck_id: number;
  posicion: number;
  desde: string;
  donde: string;
  mecanico: PersonaDeLaPuesta;
  chofer: PersonaDeLaPuesta;
}

const texto = (x: unknown): string => (typeof x === "string" ? x.trim() : "");

function dia(x: unknown, nombre: string, hoy: string): string {
  if (!esFechaDeDia(x)) throw new ErrorDePlan(400, `Falta ${nombre} (un día válido).`);
  if (x > hoy) throw new ErrorDePlan(400, `${nombre[0].toUpperCase()}${nombre.slice(1)} no puede ser de un día que todavía no llegó.`);
  return x;
}

/** De la lista (un id) o escrita (un texto): uno u otro. Un nombre muy largo se rechaza. */
function persona(id: unknown, texto_: unknown, quien: string): PersonaDeLaPuesta {
  const t = texto(texto_);
  if (t.length > MAX_TEXTO) throw new ErrorDePlan(400, `El nombre ${quien} es demasiado largo (hasta ${MAX_TEXTO} letras).`);
  if (id != null && id !== "") {
    if (typeof id !== "number" || !Number.isInteger(id) || id <= 0) throw new ErrorDePlan(400, `El ${quien === "del chofer" ? "chofer" : "mecánico"} no es válido.`);
    return { id, texto: null };
  }
  return { id: null, texto: t || null };
}

/** Poner una batería de stock en una posición libre de un vehículo. */
export function planearPoner(ctx: ContextoDePoner, i: IntencionDePoner): PlanDePoner {
  const b = ctx.bateria;
  if (!b) throw new ErrorDePlan(404, "La batería no existe.");
  if (b.version !== i.version) throw new ErrorDePlan(409, MENSAJE_BATERIA_CAMBIO);
  if (b.estado !== "stock") throw new ErrorDePlan(409, b.estado === "puesta" ? "Esa batería ya está puesta en un vehículo: sacala primero." : "Esa batería está dada de baja.");
  if (ctx.cantidadDelVehiculo <= 0) throw new ErrorDePlan(400, "Este vehículo no lleva baterías: cambiá cuántas lleva antes de poner una.");
  if (!Number.isInteger(i.posicion) || i.posicion < 1 || i.posicion > ctx.cantidadDelVehiculo) {
    throw new ErrorDePlan(400, `La posición tiene que ser de 1 a ${ctx.cantidadDelVehiculo}: es lo que lleva este vehículo.`);
  }
  if (ctx.ocupadas.includes(i.posicion)) throw new ErrorDePlan(409, `La posición ${i.posicion} ya tiene una batería puesta: sacala primero.`);
  const donde = texto(i.donde);
  if (donde.length > MAX_TEXTO) throw new ErrorDePlan(400, `«Dónde» es demasiado largo (hasta ${MAX_TEXTO} letras).`);
  return {
    bateria_id: b.id,
    version_vista: i.version,
    truck_id: i.truck_id,
    posicion: i.posicion,
    desde: dia(i.fecha, "la fecha de colocación", ctx.hoy),
    donde,
    mecanico: persona(i.mecanico_id, i.mecanico_texto, "del mecánico"),
    chofer: persona(i.driver_id, i.chofer_texto, "del chofer"),
  };
}

export const MENSAJE_BATERIA_CAMBIO = "Otra persona cambió esa batería; recargá y probá de nuevo.";

// ── Cargar una batería que YA ESTÁ puesta (Raúl, 14/12: la del camión que no pasó nunca por Stock) ──

export interface IntencionDeYaPuesta {
  truck_id: number;
  posicion: number;
  /** El día en que se puso (puede ser viejo, no futuro). */
  fecha: unknown;
  /** La compra, si se sabe: si no, la garantía corre desde la colocación. */
  fecha_compra?: string | null;
  donde?: unknown;
  mecanico_id?: unknown;
  mecanico_texto?: unknown;
  driver_id?: unknown;
  chofer_texto?: unknown;
}

export interface ContextoDeYaPuesta {
  /** Cuántas lleva ese vehículo (`cantidadDeBaterias`). */
  cantidadDelVehiculo: number;
  ocupadas: readonly number[];
  hoy: string;
}

export interface PlanDeYaPuesta {
  truck_id: number;
  posicion: number;
  desde: string;
  donde: string;
  mecanico: PersonaDeLaPuesta;
  chofer: PersonaDeLaPuesta;
}

/**
 * Lo mismo que poner una de stock (posición libre dentro de las que lleva el vehículo, día no futuro, quién y dónde) pero sin batería
 * previa. Una compra posterior a la colocación no tiene sentido: la batería se compró antes de ponerla.
 */
export function planearYaPuesta(ctx: ContextoDeYaPuesta, i: IntencionDeYaPuesta): PlanDeYaPuesta {
  if (ctx.cantidadDelVehiculo <= 0) throw new ErrorDePlan(400, "Este vehículo no lleva baterías: cambiá cuántas lleva antes de cargar una.");
  if (!Number.isInteger(i.posicion) || i.posicion < 1 || i.posicion > ctx.cantidadDelVehiculo) {
    throw new ErrorDePlan(400, `La posición tiene que ser de 1 a ${ctx.cantidadDelVehiculo}: es lo que lleva este vehículo.`);
  }
  if (ctx.ocupadas.includes(i.posicion)) throw new ErrorDePlan(409, `La posición ${i.posicion} ya tiene una batería puesta: sacala primero.`);
  const donde = texto(i.donde);
  if (donde.length > MAX_TEXTO) throw new ErrorDePlan(400, `«Dónde» es demasiado largo (hasta ${MAX_TEXTO} letras).`);
  const desde = dia(i.fecha, "la fecha de colocación", ctx.hoy);
  if (i.fecha_compra != null && i.fecha_compra > desde) throw new ErrorDePlan(400, "La fecha de compra no puede ser posterior a la de colocación.");
  return { truck_id: i.truck_id, posicion: i.posicion, desde, donde, mecanico: persona(i.mecanico_id, i.mecanico_texto, "del mecánico"), chofer: persona(i.driver_id, i.chofer_texto, "del chofer") };
}

export interface IntencionDeSalida {
  bateria_id: number;
  destino: unknown;
  fecha: unknown;
  motivo?: unknown;
  version: number;
}

export interface ContextoDeSalida {
  bateria: BateriaParaPlanear | undefined;
  /** El período abierto de la batería, si está puesta. */
  puestaAbierta: { id: number; desde: string } | undefined;
  hoy: string;
}

export interface PlanDeSalida {
  bateria_id: number;
  version_vista: number;
  /** El período que se cierra (null si la batería estaba en stock y se da de baja directamente). */
  cerrar: { puesta_id: number; hasta: string } | null;
  /** A dónde va: a stock (usada) o de baja. */
  destino: "stock" | "baja";
  fecha: string;
  motivo: string;
}

/**
 * Sacar una batería de un vehículo (a stock o de baja) o dar de baja una que está en stock. La baja pide el motivo («se rompió en
 * garantía»); el período no puede cerrarse antes de empezar.
 */
export function planearSalida(ctx: ContextoDeSalida, i: IntencionDeSalida): PlanDeSalida {
  const b = ctx.bateria;
  if (!b) throw new ErrorDePlan(404, "La batería no existe.");
  if (b.version !== i.version) throw new ErrorDePlan(409, MENSAJE_BATERIA_CAMBIO);
  if (i.destino !== "stock" && i.destino !== "baja") throw new ErrorDePlan(400, "Tiene que ir a stock o de baja.");
  if (b.estado === "baja") throw new ErrorDePlan(409, "Esa batería ya está dada de baja.");
  if (b.estado === "stock" && i.destino === "stock") throw new ErrorDePlan(409, "Esa batería ya está en stock.");
  const motivo = texto(i.motivo);
  if (motivo.length > MAX_MOTIVO) throw new ErrorDePlan(400, `El motivo es demasiado largo (hasta ${MAX_MOTIVO} letras).`);
  if (i.destino === "baja" && !motivo) throw new ErrorDePlan(400, "Contá por qué se da de baja (por ejemplo «se rompió en garantía»).");
  const fecha = dia(i.fecha, "la fecha", ctx.hoy);
  if (b.estado === "puesta") {
    if (!ctx.puestaAbierta) throw new ErrorDePlan(409, MENSAJE_BATERIA_CAMBIO);
    if (fecha < ctx.puestaAbierta.desde) throw new ErrorDePlan(400, "La fecha no puede ser anterior a la de colocación.");
  }
  return {
    bateria_id: b.id,
    version_vista: i.version,
    cerrar: b.estado === "puesta" && ctx.puestaAbierta ? { puesta_id: ctx.puestaAbierta.id, hasta: fecha } : null,
    destino: i.destino,
    fecha,
    motivo,
  };
}
