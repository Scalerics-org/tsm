import { esFechaDeDia } from "./cubiertas-db";
import { ErrorDePlan, MENSAJE_DE_CONCURRENCIA } from "./cubiertas-plan";

/**
 * Equipos: qué tractor lleva a qué remolque (pedido de Raúl del 5/12). Los semirremolques y acoplados no tienen tacógrafo propio:
 * los km de sus cubiertas salen del tacógrafo del tractor enganchado. Acá están las cuentas puras (sin D1 ni pantallas).
 *
 * El "km de equipo" del remolque es un contador que no se corta al cambiar de tractor:
 *  - el primer enganche arranca con km_equipo_desde = km_tractor_desde (así lo que ya se cargó con km del tractor queda bien);
 *  - mientras está enganchado avanza lo que avanza el tacógrafo del tractor, y NUNCA resta si el odómetro se corrige para abajo;
 *  - al cerrarse el enganche queda fijo, y el siguiente arranca desde ahí;
 *  - sin enganche, no avanza.
 * Los km de los tramos de cubiertas de un remolque están en unidades de este contador.
 */

export interface Enganche {
  id: number;
  remolque_id: number;
  tractor_id: number;
  /** AAAA-MM-DD */
  desde: string;
  km_tractor_desde: number;
  km_equipo_desde: number;
  hasta: string | null;
  km_tractor_hasta: number | null;
}

/** Lo que el contador del remolque marcaba cuando se cerró el enganche. */
export const kmEquipoAlCierre = (e: Enganche): number => e.km_equipo_desde + Math.max(0, (e.km_tractor_hasta ?? e.km_tractor_desde) - e.km_tractor_desde);

/** Lo que avanzó el contador desde que arrancó el enganche, con el tacógrafo del tractor en `kmTractor`. */
const kmEquipoCon = (e: Enganche, kmTractor: number): number => e.km_equipo_desde + Math.max(0, kmTractor - e.km_tractor_desde);

const masNuevoPrimero = (a: Enganche, b: Enganche) => b.desde.localeCompare(a.desde) || b.id - a.id;

/** El enganche de hoy (el abierto) de una lista de enganches del mismo remolque. */
export const engancheAbierto = (enganches: readonly Enganche[]): Enganche | undefined => enganches.find((e) => e.hasta == null);

/**
 * El contador de equipo de un remolque HOY. `odometroDe` da el tacógrafo de hoy de un tractor (o `undefined` si no se sabe: el contador
 * queda donde arrancó el enganche). Sin ningún enganche: 0.
 */
export function kmDeEquipoHoy(enganches: readonly Enganche[], odometroDe: (tractorId: number) => number | undefined): number {
  const abierto = engancheAbierto(enganches);
  if (abierto) return kmEquipoCon(abierto, odometroDe(abierto.tractor_id) ?? abierto.km_tractor_desde);
  const ultimo = [...enganches].sort(masNuevoPrimero)[0];
  return ultimo ? kmEquipoAlCierre(ultimo) : 0;
}

/** El enganche que cubría el remolque ese día (con `desde` y `hasta` incluidos), si lo había. */
export function engancheEnFecha(enganches: readonly Enganche[], fecha: string): Enganche | undefined {
  return [...enganches].sort(masNuevoPrimero).find((e) => e.desde <= fecha && (e.hasta == null || fecha <= e.hasta));
}

/**
 * Convierte el km que Raúl escribe (el del tacógrafo del tractor ese día) al contador de equipo del remolque. `null` si ese día el
 * remolque no tenía tractor: no se puede cargar un km.
 */
export function kmDeEquipoDesdeTractor(enganches: readonly Enganche[], fecha: string, kmTractor: number): { km: number; tractor_id: number } | null {
  const e = engancheEnFecha(enganches, fecha);
  return e ? { km: kmEquipoCon(e, kmTractor), tractor_id: e.tractor_id } : null;
}

/**
 * El km que se carga en un remolque (el del tacógrafo de su tractor ese día) pasado al contador de equipo, o un 400 claro si ese día
 * no tenía tractor: sin tractor no hay de dónde sacar los km.
 */
export function kmDeCargaEnRemolque(enganches: readonly Enganche[], patente: string, fecha: string, kmTractor: number): number {
  const r = kmDeEquipoDesdeTractor(enganches, fecha, kmTractor);
  if (!r) throw new ErrorDePlan(400, `${patente} no tenía tractor enganchado el ${fecha}: enganchalo primero en Equipos para cargar km.`);
  return r.km;
}

/** El camino de vuelta: de un km de equipo al km del tractor que lo dio (para mostrarlo en pantalla con el nombre del tractor). */
export function kmDeTractorDesdeEquipo(enganches: readonly Enganche[], fecha: string, kmEquipo: number): { km: number; tractor_id: number } | null {
  const e = engancheEnFecha(enganches, fecha);
  return e ? { km: e.km_tractor_desde + (kmEquipo - e.km_equipo_desde), tractor_id: e.tractor_id } : null;
}

// ── Enganchar, cambiar de equipo y desenganchar ──

export interface CamionParaEquipo {
  id: number;
  patente: string;
  /** `remolque` (semirremolques y acoplados), `camion`, `montacargas`… */
  clase: string;
}

export interface EstadoDeEquipos {
  camion(id: number): CamionParaEquipo | undefined;
  /** Todos los enganches de un remolque, abiertos y cerrados. */
  enganchesDe(remolqueId: number): Enganche[];
  /** El enganche abierto de un tractor, si lleva un remolque. */
  abiertoDelTractor(tractorId: number): Enganche | undefined;
}

export interface IntencionDeEquipo {
  remolque_id: number;
  /** `null`: desenganchar, el remolque queda sin tractor. */
  tractor_id: number | null;
  fecha: string;
  /** Km del tacógrafo del tractor NUEVO ese día. */
  km_tractor_nuevo?: number;
  /** Km del tacógrafo del tractor que se suelta ese día (si el remolque tenía uno). */
  km_tractor_viejo?: number;
  /** Lo que el usuario vio: el enganche abierto del remolque y el del tractor nuevo (`null`: no tenían). Si cambió, 409. */
  visto: { abierto_del_remolque: number | null; abierto_del_tractor: number | null };
}

export interface PlanDeEquipo {
  cerrar: { id: number; hasta: string; km_tractor_hasta: number }[];
  abrir: { remolque_id: number; tractor_id: number; desde: string; km_tractor_desde: number; km_equipo_desde: number } | null;
  /** Para el candado: el remolque y el tractor tienen que seguir como se vieron. */
  vistos: { remolque_id: number; abierto_del_remolque: number | null; tractor_id: number | null; abierto_del_tractor: number | null };
  avisos: string[];
}

function kmDeTacografo(km: unknown, que: string): number {
  if (typeof km !== "number" || !Number.isFinite(km) || km < 0) throw new ErrorDePlan(400, `${que} tiene que ser un número, cero o más.`);
  return km;
}

export function planearEquipo(estado: EstadoDeEquipos, i: IntencionDeEquipo): PlanDeEquipo {
  if (!esFechaDeDia(i.fecha)) throw new ErrorDePlan(400, "La fecha tiene que ser un día válido (AAAA-MM-DD).");
  const remolque = estado.camion(i.remolque_id);
  if (!remolque) throw new ErrorDePlan(404, "El remolque no existe.");
  if (remolque.clase !== "remolque") throw new ErrorDePlan(400, `${remolque.patente} no es un remolque: los equipos son un tractor y un remolque.`);
  const tractor = i.tractor_id == null ? undefined : estado.camion(i.tractor_id);
  if (i.tractor_id != null) {
    if (!tractor) throw new ErrorDePlan(404, "El tractor no existe.");
    if (tractor.clase === "remolque" || tractor.clase === "montacargas") throw new ErrorDePlan(400, `${tractor.patente} no puede llevar un remolque.`);
  }

  const delRemolque = estado.enganchesDe(i.remolque_id);
  const abiertoR = engancheAbierto(delRemolque);
  const abiertoT = i.tractor_id == null ? undefined : estado.abiertoDelTractor(i.tractor_id);
  const idDe = (e: Enganche | undefined) => e?.id ?? null;
  if (idDe(abiertoR) !== (i.visto?.abierto_del_remolque ?? null) || (i.tractor_id != null && idDe(abiertoT) !== (i.visto?.abierto_del_tractor ?? null))) {
    throw new ErrorDePlan(409, MENSAJE_DE_CONCURRENCIA);
  }
  if (abiertoR && i.tractor_id != null && abiertoR.tractor_id === i.tractor_id) {
    throw new ErrorDePlan(400, `${remolque.patente} ya está enganchado a ${tractor?.patente}.`);
  }
  if (i.tractor_id == null && !abiertoR) throw new ErrorDePlan(400, `${remolque.patente} no tiene tractor enganchado.`);

  const cerrar: PlanDeEquipo["cerrar"] = [];
  const avisos: string[] = [];
  let kmEquipoAlSoltar: number | null = null;
  if (abiertoR) {
    const kmViejo = kmDeTacografo(i.km_tractor_viejo, `El km del ${estado.camion(abiertoR.tractor_id)?.patente ?? "tractor que se suelta"}`);
    if (i.fecha < abiertoR.desde) throw new ErrorDePlan(400, `La fecha es anterior al enganche actual (${abiertoR.desde}).`);
    if (kmViejo < abiertoR.km_tractor_desde) avisos.push(`El km del tractor que se suelta (${Math.round(kmViejo).toLocaleString("es-UY")}) es menor al que tenía al engancharlo: el contador no resta.`);
    cerrar.push({ id: abiertoR.id, hasta: i.fecha, km_tractor_hasta: kmViejo });
    kmEquipoAlSoltar = kmEquipoAlCierre({ ...abiertoR, hasta: i.fecha, km_tractor_hasta: kmViejo });
  } else {
    const ultimo = [...delRemolque].sort(masNuevoPrimero)[0];
    if (ultimo?.hasta && i.fecha < ultimo.hasta) throw new ErrorDePlan(400, `La fecha es anterior a cuando se soltó el último tractor (${ultimo.hasta}).`);
    if (ultimo) kmEquipoAlSoltar = kmEquipoAlCierre(ultimo);
  }

  if (i.tractor_id == null || !tractor) return { cerrar, abrir: null, vistos: { remolque_id: i.remolque_id, abierto_del_remolque: idDe(abiertoR), tractor_id: null, abierto_del_tractor: null }, avisos };

  const kmNuevo = kmDeTacografo(i.km_tractor_nuevo, `El km del ${tractor.patente}`);
  if (abiertoT) {
    // El tractor llevaba otro remolque: se lo suelta ese mismo día, con el km del tacógrafo del tractor.
    if (i.fecha < abiertoT.desde) throw new ErrorDePlan(400, `La fecha es anterior al enganche del ${tractor.patente} con ${estado.camion(abiertoT.remolque_id)?.patente ?? "otro remolque"}.`);
    cerrar.push({ id: abiertoT.id, hasta: i.fecha, km_tractor_hasta: kmNuevo });
    avisos.push(`${estado.camion(abiertoT.remolque_id)?.patente ?? "El otro remolque"} se queda sin tractor.`);
  }
  return {
    cerrar,
    abrir: { remolque_id: i.remolque_id, tractor_id: tractor.id, desde: i.fecha, km_tractor_desde: kmNuevo, km_equipo_desde: kmEquipoAlSoltar ?? kmNuevo },
    vistos: { remolque_id: i.remolque_id, abierto_del_remolque: idDe(abiertoR), tractor_id: tractor.id, abierto_del_tractor: idDe(abiertoT) },
    avisos,
  };
}
