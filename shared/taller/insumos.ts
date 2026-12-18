import { PIEZA } from "./tipos-de-service";

/**
 * Los insumos del Taller (migración 0064): los modelos de filtro y los tipos de aceite del depósito, qué insumo usa cada
 * camión y cuánto hay. Son cuentas puras: sin base ni pantalla.
 *
 * Cada insumo tiene una CLASE ('filtro' o 'aceite') y un TIPO (qué filtro o qué aceite es). Cada pieza de un service que gasta
 * insumo ("Filtro de cabina", "Aceite de motor") corresponde a un tipo: de ahí sale el insumo que se sugiere en el service.
 */

export type ClaseDeInsumo = "filtro" | "aceite";
export type UnidadDeInsumo = "u" | "L";

export interface TipoDeInsumo {
  /** Lo que se guarda en la base. */
  id: string;
  clase: ClaseDeInsumo;
  /** Cómo se lee en pantalla ("Filtro de aceite de motor", "Aceite de caja"). */
  nombre: string;
  /** La pieza del service que lo gasta (ver `PIEZA`). */
  pieza: string;
  unidad: UnidadDeInsumo;
  /** Un tipo viejo: sus modelos se siguen viendo y editando, pero ya no se elige para un modelo nuevo (ver `tiposParaElegir`). */
  legado?: boolean;
  /** Cómo se titula el grupo en Stock si no es el nombre (el tipo viejo avisa que falta clasificar). */
  tituloEnStock?: string;
}

const filtro = (id: string, pieza: string): TipoDeInsumo => ({ id, clase: "filtro", nombre: pieza, pieza, unidad: "u" });

export const TIPOS_DE_INSUMO: TipoDeInsumo[] = [
  filtro("aceite_motor", PIEZA.filtroAceite),
  filtro("centrifugo", PIEZA.centrifugo),
  filtro("trampa_gasoil", PIEZA.trampaGasoil),
  filtro("cartucho_gasoil", PIEZA.cartuchoGasoil),
  filtro("aire_exterior", PIEZA.filtroAireExterior),
  filtro("aire_interior", PIEZA.filtroAireInterior),
  filtro("filtro_agua", PIEZA.filtroAgua),
  filtro("cabina", PIEZA.filtroCabina),
  filtro("caja", PIEZA.filtroCaja),
  filtro("diferencial", PIEZA.filtroDiferencial),
  filtro("aps", PIEZA.filtroAps),
  filtro("hidraulico", PIEZA.filtroHidraulico),
  // LEGADO: antes había un solo filtro de aire. Los modelos que quedaron acá se ven en Stock (para clasificarlos como exterior o interior).
  { ...filtro("aire_motor", PIEZA.filtroAire), legado: true, tituloEnStock: "Filtro de aire (falta decir si es exterior o interior)" },
  { id: "motor", clase: "aceite", nombre: "Aceite de motor", pieza: PIEZA.aceiteMotor, unidad: "L" },
  // Cada uno con su tipo, y con un id que no choca con el del filtro de caja / diferencial (`camion_insumos` es único por camión y tipo).
  { id: "aceite_caja", clase: "aceite", nombre: "Aceite de caja", pieza: PIEZA.liquidoCaja, unidad: "L" },
  { id: "aceite_diferencial", clase: "aceite", nombre: "Aceite de diferencial", pieza: PIEZA.liquidoDiferencial, unidad: "L" },
  { id: "agua", clase: "aceite", nombre: "Líquido refrigerante (agua del motor)", pieza: PIEZA.aguaMotor, unidad: "L" },
];

export const tipoDeInsumo = (id: string): TipoDeInsumo | undefined => TIPOS_DE_INSUMO.find((t) => t.id === id);
export const tiposDeLaClase = (clase: ClaseDeInsumo): TipoDeInsumo[] => TIPOS_DE_INSUMO.filter((t) => t.clase === clase);
/** Los tipos que se pueden elegir para un modelo nuevo: sin los legados. */
export const tiposParaElegir = (clase: ClaseDeInsumo): TipoDeInsumo[] => tiposDeLaClase(clase).filter((t) => !t.legado);

/** El tipo de insumo que gasta una pieza de un service; `undefined` si esa pieza no gasta insumo (una cubierta, una zapata). */
export const tipoDeLaPieza = (pieza: string): TipoDeInsumo | undefined => TIPOS_DE_INSUMO.find((t) => t.pieza === pieza);

/** Un insumo del depósito, como lo manda el servidor. */
export interface Insumo {
  id: number;
  clase: ClaseDeInsumo;
  tipo: string;
  marca: string;
  modelo: string;
  unidad: UnidadDeInsumo;
  activo: boolean;
  /** Lo que hay: la suma de sus movimientos. Puede ser negativa. */
  existencia: number;
  /** Los OTROS tipos para los que también sirve este modelo (migración 0074): el W9023/1 es de caja y sirve también para diferencial. */
  tipos_extra?: string[];
  /** El último precio en US$ por unidad (filtros) o por litro (aceites); `null` = sin precio. No lo ve el encargado (`precios.ts`). */
  precio_usd?: number | null;
}

/** Qué otros tipos puede servir un modelo de cada tipo. Raúl: sólo la caja y el diferencial se mezclan. */
export const TIPOS_QUE_SE_COMPARTEN: Readonly<Record<string, readonly string[]>> = { caja: ["diferencial"], diferencial: ["caja"] };

/** ¿Este modelo se puede elegir para ese tipo? Sí si es su tipo principal o uno de los que también sirve. */
export const sirvePara = (i: Pick<Insumo, "tipo" | "tipos_extra">, tipoId: string): boolean => i.tipo === tipoId || (i.tipos_extra ?? []).includes(tipoId);

/** "Mann W 962" / "LF3000": la marca (si hay) y el modelo. */
export const nombreDeInsumo = (i: Pick<Insumo, "marca" | "modelo">) => [i.marca.trim(), i.modelo.trim()].filter(Boolean).join(" ");

const redondear = (n: number) => Math.round(n * 100) / 100;

/** La existencia de un insumo a partir de sus movimientos (+ compra, − uso). */
export const existenciaDe = (cantidades: readonly number[]): number => redondear(cantidades.reduce((suma, n) => suma + n, 0));

/** "12 u" / "-3 L": la cantidad con su unidad, con coma decimal. */
export const fmtCantidad = (n: number, unidad: UnidadDeInsumo) => `${redondear(n).toLocaleString("es-UY")} ${unidad}`;

/** Un valor que el usuario escribió como cantidad (acepta coma). `undefined` si no es un número positivo. */
export function cantidadEscrita(x: unknown): number | undefined {
  const n = typeof x === "number" ? x : typeof x === "string" ? Number(x.trim().replace(",", ".")) : NaN;
  return Number.isFinite(n) && n > 0 ? redondear(n) : undefined;
}

/** Qué insumo usa cada camión para cada tipo: tipo → id del insumo. */
export type AsignacionDelCamion = Readonly<Record<string, number>>;

/**
 * El insumo que corresponde a una pieza de un service de un camión. Primero el que le asignaron a ese camión para ese tipo
 * (si sigue activo); si no tiene, y de ese tipo hay UN solo insumo activo en el depósito (como el aceite de motor, que usan
 * todos los motores), ese. Si hay varios y ninguno asignado no se adivina: queda sin elegir.
 */
export function insumoQueCorresponde(pieza: string, asignacion: AsignacionDelCamion, insumos: readonly Insumo[]): Insumo | undefined {
  const tipo = tipoDeLaPieza(pieza);
  if (!tipo) return undefined;
  const activos = insumos.filter((i) => i.clase === tipo.clase && sirvePara(i, tipo.id) && i.activo);
  const asignado = activos.find((i) => i.id === asignacion[tipo.id]);
  if (asignado) return asignado;
  return activos.length === 1 ? activos[0] : undefined;
}

/** Cuánto se descuenta por defecto al cambiar una pieza: un filtro es una unidad; los litros los dice quien carga. */
export const cantidadPorDefecto = (i: Pick<Insumo, "unidad">): number | undefined => (i.unidad === "u" ? 1 : undefined);
