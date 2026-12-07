import { ESTADO_CUBIERTA, esFechaDeDia, type FilaDeBalanceo, type FilaDeCubierta, type FilaDeTramo } from "./cubiertas-db";
import { ErrorDePlan } from "./cubiertas-plan";

/**
 * Corregir lo que se cargó mal (pedido de Raúl del 5/12): la fecha y el km de un tramo del recorrido, y deshacer una carga que
 * nunca tuvo más historia. Cuentas puras, sin D1: el repo escribe lo que acá se decide, en un solo batch con candado.
 */

const SIN_FIN = "9999-12-31";

export interface CorreccionDeTramo {
  desde: string;
  /** Km del tacógrafo al entrar. Un tramo de stock no tiene km. */
  km_desde?: number | null;
  /** `null` o ausente en el tramo abierto (el de hoy): no se le puede poner un fin desde acá. */
  hasta?: string | null;
  km_hasta?: number | null;
}

/** Un tramo de OTRA cubierta que estuvo en la misma posición del mismo camión: no se puede cruzar con él. */
export interface TramoAjeno {
  tramo: Pick<FilaDeTramo, "desde" | "hasta">;
  codigo: string | null;
}

export interface ResultadoDeCorreccion {
  tramo: { desde: string; km_desde: number | null; hasta: string | null; km_hasta: number | null };
  /** Si el tramo es el abierto en un camión, la cubierta guarda esa fecha y ese km como los de su colocación. */
  cubierta: { fecha_colocacion: string; km_inicial: number } | null;
  /** Si el tramo es el último de una cubierta dada de baja, la fecha de baja sigue a su `hasta`. */
  fecha_baja: string | null;
  avisos: string[];
}

const fechaEs = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}`;
const kmEs = (km: number) => Math.round(km).toLocaleString("es-UY");

function kmNumero(x: unknown, que: string): number {
  if (typeof x !== "number" || !Number.isFinite(x) || x < 0) throw new ErrorDePlan(400, `${que} tiene que ser un número, cero o más.`);
  return x;
}

/** Dos tramos se cruzan si cada uno empieza antes de que el otro termine. Terminar el día en que el otro empieza no es cruzarse. */
const seCruzan = (a: { desde: string; hasta: string | null }, b: { desde: string; hasta: string | null }) =>
  a.desde < (b.hasta ?? SIN_FIN) && b.desde < (a.hasta ?? SIN_FIN);

export function planearCorreccionDeTramo(
  cubierta: FilaDeCubierta,
  tramos: FilaDeTramo[],
  tramoId: number,
  c: CorreccionDeTramo,
  ajenos: TramoAjeno[] = [],
  odometroDelCamion?: number,
): ResultadoDeCorreccion {
  const actual = tramos.find((t) => t.id === tramoId && t.cubierta_id === cubierta.id);
  if (!actual) throw new ErrorDePlan(404, "Ese tramo no existe: recargá la pantalla.");
  const abierto = actual.hasta == null;
  const enCamion = actual.truck_id != null;

  if (!esFechaDeDia(c.desde)) throw new ErrorDePlan(400, "La fecha de entrada tiene que ser un día válido (AAAA-MM-DD).");
  let hasta: string | null = null;
  if (abierto) {
    if (c.hasta != null && c.hasta !== "") throw new ErrorDePlan(400, "Este es el tramo de hoy: todavía no terminó, no tiene fecha de salida.");
  } else {
    if (!esFechaDeDia(c.hasta)) throw new ErrorDePlan(400, "La fecha de salida tiene que ser un día válido (AAAA-MM-DD).");
    hasta = c.hasta;
    if (hasta < c.desde) throw new ErrorDePlan(400, `La fecha de salida (${fechaEs(hasta)}) no puede ser anterior a la de entrada (${fechaEs(c.desde)}).`);
  }

  let km_desde: number | null = null;
  let km_hasta: number | null = null;
  if (enCamion) {
    km_desde = kmNumero(c.km_desde, "El km de entrada");
    if (!abierto) {
      km_hasta = kmNumero(c.km_hasta, "El km de salida");
      if (km_hasta < km_desde) throw new ErrorDePlan(400, `El km de salida (${kmEs(km_hasta)}) no puede ser menor al de entrada (${kmEs(km_desde)}).`);
    }
  }

  const nuevo = { desde: c.desde, hasta };
  for (const otro of tramos) {
    if (otro.id === tramoId) continue;
    if (seCruzan(nuevo, otro)) {
      const rango = `${fechaEs(otro.desde)} → ${otro.hasta ? fechaEs(otro.hasta) : "hoy"}`;
      throw new ErrorDePlan(409, `Las fechas se cruzan con otro tramo de esta misma cubierta (${rango}). Corregí también ese tramo, o cambiá estas fechas.`);
    }
  }
  if (enCamion) {
    for (const a of ajenos) {
      if (seCruzan(nuevo, a.tramo)) {
        const rango = `${fechaEs(a.tramo.desde)} → ${a.tramo.hasta ? fechaEs(a.tramo.hasta) : "hoy"}`;
        throw new ErrorDePlan(409, `Las fechas se cruzan con la cubierta ${a.codigo ?? "sin código"}, que estuvo en esa misma posición (${rango}).`);
      }
    }
  }

  const avisos: string[] = [];
  if (enCamion && abierto && odometroDelCamion != null && (km_desde as number) > odometroDelCamion) {
    avisos.push(`El km de entrada (${kmEs(km_desde as number)}) es mayor al del tacógrafo de hoy (${kmEs(odometroDelCamion)}): se guardó igual, revisá que sea el km real.`);
  }

  const ultimo = tramos.reduce((m, t) => (t.id > m ? t.id : m), 0) === tramoId;
  return {
    tramo: { desde: c.desde, km_desde, hasta, km_hasta },
    cubierta: enCamion && abierto ? { fecha_colocacion: c.desde, km_inicial: km_desde as number } : null,
    fecha_baja: cubierta.estado === ESTADO_CUBIERTA.baja && ultimo && hasta != null ? hasta : null,
    avisos,
  };
}

// ── Deshacer una carga ──

export type DeshacerCarga =
  /** La cubierta se cargó puesta (carga inicial): no existía antes, se borra. */
  | { que: "borrar"; tramoAbierto: number }
  /** Salió del stock a la posición: se deshace la puesta y vuelve al stock con su tramo de stock reabierto. */
  | { que: "devolver"; tramoAbierto: number; tramoDeStock: number };

/**
 * ¿Se puede deshacer la carga de esta cubierta en un paso? Sólo si su única historia es haber sido puesta: un tramo en un camión,
 * abierto, sin services ligados, y a lo sumo el tramo de stock de donde salió. Si ya tiene más, se corrige tramo por tramo.
 */
export function planearDeshacerCarga(cubierta: FilaDeCubierta, tramos: FilaDeTramo[], balanceos: FilaDeBalanceo[]): DeshacerCarga {
  const MAS_HISTORIA = "Esta cubierta ya tiene más historia que la puesta: no se borra de un paso. Corregí sus tramos uno por uno, o sacala y dala de baja.";
  if (cubierta.estado !== ESTADO_CUBIERTA.enUso) throw new ErrorDePlan(409, "Esta cubierta no está colocada en un vehículo.");
  const enCamion = tramos.filter((t) => t.truck_id != null);
  const deStock = tramos.filter((t) => t.truck_id == null);
  const abierto = enCamion[0];
  if (enCamion.length !== 1 || abierto.hasta != null) throw new ErrorDePlan(409, MAS_HISTORIA);
  if (tramos.some((t) => t.service_abre_id != null || t.service_cierra_id != null) || balanceos.some((b) => b.service_id != null)) {
    throw new ErrorDePlan(409, "Esta cubierta está ligada a un service: no se borra de un paso. Corregí el service o sus tramos.");
  }
  if (deStock.length === 0) return { que: "borrar", tramoAbierto: abierto.id };
  if (deStock.length === 1 && deStock[0].hasta != null) return { que: "devolver", tramoAbierto: abierto.id, tramoDeStock: deStock[0].id };
  throw new ErrorDePlan(409, MAS_HISTORIA);
}
