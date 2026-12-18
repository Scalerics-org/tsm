import { nombreDeInsumo, tiposDeLaClase, type ClaseDeInsumo, type Insumo } from "@shared/taller/insumos";
import { comparable } from "./patentes";

/**
 * El buscador de Stock → Filtros y Aceites (SCAL-313). Puro: el componente sólo pinta. Todo lo que necesita (los insumos, lo que usa
 * cada camión y la flota) ya está en el navegador, así que no pide nada al servidor.
 *
 * Una búsqueda puede ser una MATRÍCULA (y entonces se muestra lo que lleva ese camión) o parte del nombre de un modelo. Los
 * espacios, los guiones y las mayúsculas no cuentan: «b 9532» encuentra «B9532 / 953250».
 */

export interface CamionBuscable {
  id?: number;
  patente: string;
}

export interface AsignacionBuscable {
  truck_id: number;
  tipo: string;
  insumo_id: number;
}

/** Menos que esto no alcanza para decir «es una matrícula» («44» está en media flota). */
export const MIN_PARA_MATRICULA = 3;

/**
 * El camión al que se refiere lo escrito, o `null`. Vale la matrícula entera («GTP 4413», «gtp4413») o una parte (por ejemplo los
 * números, «4413») SI en toda la flota la tiene un solo camión: con dos camiones posibles no se adivina.
 */
export function camionBuscado<C extends CamionBuscable>(busqueda: string, flota: readonly C[]): C | null {
  const q = comparable(busqueda);
  if (q.length < MIN_PARA_MATRICULA) return null;
  const conId = flota.filter((c) => c.id != null);
  const exacto = conId.filter((c) => comparable(c.patente) === q);
  if (exacto.length === 1) return exacto[0];
  const parecidos = conId.filter((c) => comparable(c.patente).includes(q));
  return parecidos.length === 1 ? parecidos[0] : null;
}

/** Las partes de un modelo escrito con equivalentes: «B9532 / 953250» → «B9532», «953250». */
const partesDelModelo = (modelo: string): string[] => modelo.split("/").map((p) => p.trim()).filter(Boolean);

/**
 * Si el modelo coincide con lo buscado: por marca + modelo, o por cada parte separada con «/» (con o sin la marca). Sin búsqueda
 * coinciden todos. Cada parte se mira sola, así que lo buscado no puede «cruzar» de una parte a la otra.
 */
export function modeloCoincide(insumo: Pick<Insumo, "marca" | "modelo">, busqueda: string): boolean {
  const q = comparable(busqueda);
  if (q === "") return true;
  const partes = partesDelModelo(insumo.modelo);
  const candidatos = partes.length > 1 ? partes.flatMap((p) => [p, `${insumo.marca} ${p}`]) : [insumo.modelo, nombreDeInsumo(insumo)];
  return candidatos.some((c) => comparable(c).includes(q));
}

/** Los modelos que se ven con esta búsqueda. Con una matrícula la lista no se filtra (arriba va el bloque del camión). */
export function modelosVisibles<I extends Pick<Insumo, "marca" | "modelo">>(insumos: readonly I[], busqueda: string, hayCamion: boolean): I[] {
  return hayCamion ? [...insumos] : insumos.filter((i) => modeloCoincide(i, busqueda));
}

export type AvisoDeStock = "sin_stock" | "negativo" | null;

export interface LineaDeLoQueLleva {
  tipo: string;
  nombreDelTipo: string;
  insumo: Insumo;
  aviso: AvisoDeStock;
}

export const avisoDeStock = (existencia: number): AvisoDeStock => (existencia < 0 ? "negativo" : existencia === 0 ? "sin_stock" : null);

/**
 * Lo que lleva un camión de esa clase (filtros o aceites), un renglón por tipo, en el orden de los tipos. Sólo lo asignado: lo que no
 * tiene modelo para un tipo no aparece. Un modelo dado de baja sí, marcado por quien lo pinta: el camión lo sigue llevando.
 */
export function loQueLleva(
  camionId: number,
  clase: ClaseDeInsumo,
  insumos: readonly Insumo[],
  asignaciones: readonly AsignacionBuscable[],
): LineaDeLoQueLleva[] {
  const lineas: LineaDeLoQueLleva[] = [];
  for (const t of tiposDeLaClase(clase)) {
    const a = asignaciones.find((x) => x.truck_id === camionId && x.tipo === t.id);
    const insumo = a ? insumos.find((i) => i.id === a.insumo_id) : undefined;
    if (insumo) lineas.push({ tipo: t.id, nombreDelTipo: t.nombre, insumo, aviso: avisoDeStock(insumo.existencia) });
  }
  return lineas;
}
