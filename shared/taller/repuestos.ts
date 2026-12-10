import { ErrorDePlan } from "./cubiertas-plan";
import { esFechaDeDia } from "./cubiertas-db";

/**
 * Los repuestos del Taller (migración 0071): piezas sueltas con nombre libre, cantidad, condición y observación. Cuentas puras: sin
 * base ni pantalla. La existencia es la suma de los movimientos (+ entra, − sale) y nunca puede quedar por debajo de cero.
 */

export const CONDICIONES = ["nueva", "usada", "reparada"] as const;
export type CondicionDeRepuesto = (typeof CONDICIONES)[number];

export const NOMBRE_DE_CONDICION: Record<CondicionDeRepuesto, string> = { nueva: "Nueva", usada: "Usada", reparada: "Reparada" };

export const MAX_NOMBRE = 80;
export const MAX_OBS = 200;
export const MAX_CANTIDAD = 100_000;

export const MENSAJE_REPUESTO_CAMBIO = "El stock de ese repuesto cambió mientras lo mirabas. Volvé a abrirlo y probá de nuevo.";

/** El nombre sin mayúsculas ni espacios de más: «Bomba  de AGUA » y «bomba de agua» son el mismo repuesto. */
export const claveDeRepuesto = (nombre: string): string => nombre.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

const texto = (x: unknown, max: number, que: string): string => {
  if (x == null) return "";
  if (typeof x !== "string") throw new ErrorDePlan(400, `${que} tiene que ser un texto.`);
  const t = x.trim();
  if (t.length > max) throw new ErrorDePlan(400, `${que} no puede pasar de ${max} letras.`);
  return t;
};

const cantidadEntera = (x: unknown): number => {
  if (typeof x !== "number" || !Number.isInteger(x) || x < 1 || x > MAX_CANTIDAD) {
    throw new ErrorDePlan(400, `La cantidad tiene que ser un número entero de 1 a ${MAX_CANTIDAD.toLocaleString("es-UY")}.`);
  }
  return x;
};

function fechaDelMovimiento(x: unknown, hoy: string): string {
  if (x == null || x === "") return hoy;
  // `esFechaDeDia` deja pasar un 31 de febrero (Date lo corre a marzo): acá además tiene que ser el mismo día al volver a escribirlo.
  const existe = typeof x === "string" && esFechaDeDia(x) && new Date(`${x}T12:00:00Z`).toISOString().slice(0, 10) === x;
  if (typeof x !== "string" || !existe || x > hoy) throw new ErrorDePlan(400, "La fecha tiene que ser un día válido y no futuro.");
  return x;
}

const condicionDe = (x: unknown): CondicionDeRepuesto => {
  if (typeof x !== "string" || !(CONDICIONES as readonly string[]).includes(x)) throw new ErrorDePlan(400, "Elegí si el repuesto es nuevo, usado o reparado.");
  return x as CondicionDeRepuesto;
};

export interface AltaPlaneada {
  nombre: string;
  clave: string;
  condicion: CondicionDeRepuesto;
  cantidad: number;
  fecha: string;
  obs: string;
}

/** El alta de un repuesto (o más unidades de uno que ya está: lo decide la base por nombre + condición). */
export function planearAlta(b: Record<string, unknown>, hoy: string): AltaPlaneada {
  const nombre = texto(b.nombre, MAX_NOMBRE, "El nombre");
  if (!nombre) throw new ErrorDePlan(400, "Falta el nombre del repuesto.");
  return {
    nombre,
    clave: claveDeRepuesto(nombre),
    condicion: condicionDe(b.condicion),
    cantidad: cantidadEntera(b.cantidad),
    fecha: fechaDelMovimiento(b.fecha, hoy),
    obs: texto(b.obs, MAX_OBS, "La observación"),
  };
}

export interface MovimientoPlaneado {
  repuesto_id: number;
  /** Con signo: positivo entra, negativo sale. */
  cantidad: number;
  fecha: string;
  truck_id: number | null;
  obs: string;
}

/** Una entrada o una salida de un repuesto que ya existe. En la salida, la matrícula (de la lista) y la observación son opcionales. */
export function planearMovimiento(b: Record<string, unknown>, hoy: string, existencia: number | undefined): MovimientoPlaneado {
  if (typeof b.repuesto_id !== "number" || !Number.isInteger(b.repuesto_id)) throw new ErrorDePlan(400, "Falta elegir el repuesto.");
  if (existencia === undefined) throw new ErrorDePlan(404, "Ese repuesto no existe.");
  if (b.tipo !== "entra" && b.tipo !== "sale") throw new ErrorDePlan(400, "Decí si el repuesto entra o sale.");
  const cantidad = cantidadEntera(b.cantidad);
  const sale = b.tipo === "sale";
  if (sale && cantidad > existencia) {
    throw new ErrorDePlan(409, existencia === 0 ? "No queda ninguno de ese repuesto." : `Sólo quedan ${existencia}: no se pueden sacar ${cantidad}.`);
  }
  let truck: number | null = null;
  if (b.truck_id != null) {
    if (!sale) throw new ErrorDePlan(400, "La matrícula es sólo para lo que sale.");
    if (typeof b.truck_id !== "number" || !Number.isInteger(b.truck_id)) throw new ErrorDePlan(400, "La matrícula elegida no es válida.");
    truck = b.truck_id;
  }
  return {
    repuesto_id: b.repuesto_id,
    cantidad: sale ? -cantidad : cantidad,
    fecha: fechaDelMovimiento(b.fecha, hoy),
    truck_id: truck,
    obs: texto(b.obs, MAX_OBS, "La observación"),
  };
}

export interface EdicionPlaneada {
  id: number;
  nombre: string;
  clave: string;
  obs: string;
}

/** Corregir el nombre o la observación de un repuesto (la condición y la cantidad no se editan: la cantidad se mueve con entradas y salidas). */
export function planearEdicion(b: Record<string, unknown>): EdicionPlaneada {
  if (typeof b.id !== "number" || !Number.isInteger(b.id)) throw new ErrorDePlan(400, "Falta elegir el repuesto.");
  const nombre = texto(b.nombre, MAX_NOMBRE, "El nombre");
  if (!nombre) throw new ErrorDePlan(400, "Falta el nombre del repuesto.");
  return { id: b.id, nombre, clave: claveDeRepuesto(nombre), obs: texto(b.obs, MAX_OBS, "La observación") };
}

/** Lo que hay: la suma de los movimientos. */
export const existenciaDeRepuesto = (cantidades: readonly number[]): number => cantidades.reduce((suma, n) => suma + n, 0);

/** ¿El repuesto coincide con lo que se buscó? Sin mayúsculas ni espacios de más; busca en el nombre y la observación. */
export const coincideConLaBusqueda = (r: { nombre: string; obs: string }, busqueda: string): boolean => {
  const q = claveDeRepuesto(busqueda);
  return q === "" || claveDeRepuesto(r.nombre).includes(q) || claveDeRepuesto(r.obs).includes(q);
};
