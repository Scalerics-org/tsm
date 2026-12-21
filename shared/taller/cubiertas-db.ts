import { formaDelCodigo } from "./codigo-cubierta";
import type { ClaseDeEje } from "./disposicion";
import type { Estado } from "./tipos";
import { colorAlSalirDelUltimo, coloresAlSalir, estadoPorKm } from "./vida-util";

/**
 * Las cubiertas como se guardan en la base (migración 0062) y las cuentas que no necesitan saber de pantallas ni de D1.
 *
 * Una cubierta es UNA fila que la sigue entre camiones, stock y baja. Su recorrido son los TRAMOS: cada uno es un lugar donde
 * estuvo (un camión en una posición, o el stock) con los km del tacógrafo de ese camión al entrar y al salir. Sumar los tramos
 * da lo que lleva la cubierta aunque haya pasado por varios camiones; el tramo abierto (sin `hasta`) es dónde está hoy.
 */

export const ESTADO_CUBIERTA = {
  stockNueva: "stock_nueva",
  stockUsada: "stock_usada",
  enUso: "en_uso",
  baja: "baja",
} as const;
export type EstadoCubierta = (typeof ESTADO_CUBIERTA)[keyof typeof ESTADO_CUBIERTA];

export const esEstadoCubierta = (x: unknown): x is EstadoCubierta => Object.values(ESTADO_CUBIERTA).includes(x as EstadoCubierta);
export const estaEnStock = (e: EstadoCubierta) => e === ESTADO_CUBIERTA.stockNueva || e === ESTADO_CUBIERTA.stockUsada;

export interface FilaDeCubierta {
  id: number;
  codigo: string | null;
  /** La forma para comparar el código ("TSM1"); la calcula el servidor al guardar. */
  codigo_clave?: string | null;
  /** Lo que costó, en dólares. `null`: sin precio. */
  precio_usd?: number | null;
  modelo_id: number;
  estado: EstadoCubierta;
  truck_id: number | null;
  posicion: number | null;
  km_inicial: number | null;
  fecha_colocacion: string | null;
  motivo_baja: string | null;
  fecha_baja: string | null;
  obs: string;
  proveedor: string | null;
  comprada_el: string | null;
  /** Los km que ya traía al entrar al sistema (una usada): se suman a los de sus tramos. 0 si no se sabe (migración 0066). */
  km_previos?: number;
  /** Sube en cada cambio: es lo que el usuario "vio" y manda de vuelta para que el servidor note si otro se le adelantó. */
  version: number;
  created_at: string;
  updated_at: string;
}

export interface FilaDeTramo {
  id: number;
  cubierta_id: number;
  /** `null`: estuvo en el stock. */
  truck_id: number | null;
  posicion: number | null;
  desde: string;
  km_desde: number | null;
  /** `null`: es el tramo de hoy. */
  hasta: string | null;
  km_hasta: number | null;
  /** Por qué terminó el tramo (sólo los cerrados). */
  motivo: string | null;
  /** El service donde se abrió y donde se cerró este tramo (si fue desde un service; migración 0065). */
  service_abre_id?: number | null;
  service_cierra_id?: number | null;
  /** Lo calcula el servidor (no se guarda): la clase del eje de la posición, y el color con el que salió (sólo tramos cerrados en un vehículo). */
  clase?: ClaseDeEje;
  color_al_salir?: Estado | null;
}

export interface FilaDeBalanceo {
  id: number;
  cubierta_id: number;
  fecha: string;
  km: number | null;
  service_id?: number | null;
}

/** Lo que la API devuelve de cada cubierta: la fila, su recorrido, y lo que el servidor ya calculó (km y color). */
export interface CubiertaConRecorrido extends FilaDeCubierta {
  tramos: FilaDeTramo[];
  balanceos: FilaDeBalanceo[];
  /** Los km que lleva en total (todos los tramos en camiones). */
  km_recorridos: number;
  /** Algún tramo en un camión no tiene km (o el camión no tiene odómetro hoy): `km_recorridos` es parcial, no sirve para el costo por km. */
  km_sin_dato?: boolean;
  /**
   * El color de su vida útil: colocada, el de sus km totales con los límites de su posición de hoy; en el stock o de baja, el que
   * tenía al salir de su último tramo.
   */
  color: Estado;
  /** La clase del eje donde está (o donde estuvo por última vez); `null` si nunca estuvo en un vehículo. */
  clase: ClaseDeEje | null;
  /** Si el km de alguno de sus tramos quedó para que Raúl lo revise (carga inicial de equipos): el tramo, el km que se sugiere y por qué. */
  revisar_km?: { tramo_id: number; km_sugerido: number | null; motivo: string } | null;
}

const kmDeTramo = (t: Pick<FilaDeTramo, "km_desde" | "km_hasta">) =>
  t.km_desde == null || t.km_hasta == null ? 0 : Math.max(0, Math.round(t.km_hasta - t.km_desde));

/** Si a alguno de los tramos en camiones le faltan los km (cerrado sin km, o abierto sin km al colocarla o sin odómetro de hoy). */
export function tramosSinKm(tramos: readonly FilaDeTramo[], odometro: (truckId: number) => number | undefined): boolean {
  return tramos.some((t) => t.truck_id != null && (t.km_desde == null || (t.hasta != null ? t.km_hasta == null : odometro(t.truck_id) == null)));
}

/**
 * Los km que lleva una cubierta: los de los tramos cerrados en camiones (cada uno contra el tacógrafo de ese camión) más el
 * del tramo abierto, que es el odómetro de hoy menos el km al colocarla. Una cubierta que se mueve no vuelve a cero.
 * `odometro` da el odómetro de hoy de un camión (o `undefined` si no se sabe: ese tramo no suma).
 */
export function kmRecorridosDeCubierta(tramos: FilaDeTramo[], odometro: (truckId: number) => number | undefined, kmPrevios = 0): number {
  let total = Math.max(0, Math.round(kmPrevios || 0));
  for (const t of tramos) {
    if (t.truck_id == null) continue;
    if (t.hasta != null) {
      total += kmDeTramo(t);
      continue;
    }
    const hoy = odometro(t.truck_id);
    if (hoy != null && t.km_desde != null) total += Math.max(0, Math.round(hoy - t.km_desde));
  }
  return total;
}

/** Arma lo que la API devuelve de una cubierta, con sus km y su color. */
export function conRecorrido(
  fila: FilaDeCubierta,
  tramos: FilaDeTramo[],
  balanceos: FilaDeBalanceo[],
  odometro: (truckId: number) => number | undefined,
  claseDe: (truckId: number, posicion: number) => ClaseDeEje = () => "resto",
): CubiertaConRecorrido {
  const propios = tramos
    .filter((t) => t.cubierta_id === fila.id)
    .sort((a, b) => a.desde.localeCompare(b.desde) || a.id - b.id);
  const km = kmRecorridosDeCubierta(propios, odometro, fila.km_previos ?? 0);
  const claseDelTramo = (t: FilaDeTramo): ClaseDeEje => claseDe(t.truck_id as number, t.posicion ?? 0);
  const cerradosEnVehiculo = propios.filter((t) => t.truck_id != null && t.hasta != null);
  const salidas = coloresAlSalir(cerradosEnVehiculo.map((t) => ({ km: kmDeTramo(t), clase: claseDelTramo(t) })), fila.km_previos ?? 0);
  const alSalir = new Map(cerradosEnVehiculo.map((t, i) => [t.id, salidas[i].color]));
  const abierto = propios.find((t) => t.truck_id != null && t.hasta == null);
  const conClases = propios.map((t) =>
    t.truck_id == null ? t : { ...t, clase: claseDelTramo(t), color_al_salir: t.hasta != null ? (alSalir.get(t.id) ?? null) : null },
  );
  const ultimoCerrado = cerradosEnVehiculo.at(-1);
  const colocada = fila.estado === ESTADO_CUBIERTA.enUso && abierto != null;
  return {
    ...fila,
    tramos: conClases,
    balanceos: balanceos.filter((b) => b.cubierta_id === fila.id).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id - b.id),
    km_recorridos: km,
    km_sin_dato: tramosSinKm(propios, odometro),
    color: colocada
      ? estadoPorKm(km, claseDelTramo(abierto))
      : colorAlSalirDelUltimo(cerradosEnVehiculo.map((t) => ({ km: kmDeTramo(t), clase: claseDelTramo(t) })), fila.km_previos ?? 0),
    clase: colocada ? claseDelTramo(abierto) : ultimoCerrado ? claseDelTramo(ultimoCerrado) : null,
  };
}

/** El código como se guarda y se ve ("TSM 01"), y `null` si quedó vacío (una cubierta sin número no choca con nadie). */
export const normalizarCodigo = (codigo: unknown): string | null => {
  const { mostrar } = formaDelCodigo(typeof codigo === "string" ? codigo : "");
  return mostrar === "" ? null : mostrar;
};

/** La clave con la que se comparan los códigos ("TSM1"), o `null` si no hay código. */
export const claveDelCodigo = (codigo: string | null | undefined): string | null => {
  const { clave } = formaDelCodigo(codigo ?? "");
  return clave === "" ? null : clave;
};

export const esFechaDeDia = (x: unknown): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) && !Number.isNaN(Date.parse(`${x}T12:00:00Z`));
