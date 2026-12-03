import { esFechaDeDia } from "./cubiertas-db";
import { ErrorDePlan } from "./cubiertas-plan";
import { cantidadEscrita, tipoDeLaPieza, type ClaseDeInsumo, type UnidadDeInsumo } from "./insumos";
import { TIPOS_DE_SERVICE } from "./tipos-de-service";
import { fmtKm, type AccionHecha, type CodigoDeService } from "./tipos";

export { ultimoPorFecha } from "./tipos";

/**
 * Qué hay que escribir en la base para guardar un service, como cuentas puras (sin D1 ni pantallas). Igual que las cubiertas
 * (`cubiertas-plan.ts`): el celular manda la INTENCIÓN (tipos, ítems, fecha, km, quién lo hizo) y el servidor valida contra lo
 * que sabe de la base y arma todo lo demás: la fila del service, sus ítems y lo que sale del stock de insumos. El repo lo
 * escribe en UN solo `db.batch`.
 */

export const ACCIONES_DE_ITEM: readonly AccionHecha[] = ["reparado", "nuevo", "revisado", "hecho"];
const CODIGOS: readonly string[] = TIPOS_DE_SERVICE.map((t) => t.codigo);

const MAX_ITEMS = 300;
const MAX_TEXTO = 500;
const MAX_NOMBRE = 80;

/** Un ítem tal como llega del celular. */
export interface ItemDeEntrada {
  seccion?: unknown;
  sujeto?: unknown;
  pieza?: unknown;
  accion?: unknown;
  medida?: unknown;
  obs?: unknown;
  insumo_id?: unknown;
  cantidad?: unknown;
  fuera_del_tipo?: unknown;
}

export interface EntradaDeService {
  truck_id?: unknown;
  fecha?: unknown;
  km?: unknown;
  tipos?: unknown;
  mecanico_id?: unknown;
  mecanico_texto?: unknown;
  driver_id?: unknown;
  chofer_texto?: unknown;
  obs?: unknown;
  es_carga_inicial?: unknown;
  items?: unknown;
}

/** Lo que la base sabe y hace falta para validar. */
export interface ContextoDeService {
  /** El camión, o `undefined` si no existe. */
  camion?: { id: number; odometro: number | null };
  insumos: ReadonlyMap<number, { id: number; clase: ClaseDeInsumo; unidad: UnidadDeInsumo }>;
  mecanicos: ReadonlySet<number>;
  choferes: ReadonlySet<number>;
  /** El último service del camión (por fecha y, si empatan, por km), sin contar el que se está editando. */
  ultimo?: { fecha: string; km: number };
  /** Hoy en Uruguay (AAAA-MM-DD), para avisar de una fecha futura. */
  hoy: string;
}

export interface FilaDeService {
  truck_id: number;
  fecha: string;
  km: number;
  /** Los códigos separados por coma, en el orden de `TIPOS_DE_SERVICE`; vacío = arreglo suelto. */
  tipos: string;
  mecanico_id: number | null;
  mecanico_texto: string | null;
  driver_id: number | null;
  chofer_texto: string | null;
  obs: string;
  es_carga_inicial: 0 | 1;
}

export interface FilaDeItem {
  seccion: string;
  sujeto: string;
  pieza: string;
  accion: AccionHecha;
  posicion: number | null;
  medida: string | null;
  obs: string;
  insumo_id: number | null;
  cantidad: number | null;
  fuera_del_tipo: 0 | 1;
}

/** Un uso de stock: la cantidad va NEGATIVA. */
export interface UsoDeInsumo {
  insumo_id: number;
  cantidad: number;
  fecha: string;
  obs: string;
  truck_id: number;
}

export interface ServicioPlaneado {
  fila: FilaDeService;
  items: FilaDeItem[];
  usos: UsoDeInsumo[];
  /** Cosas dudosas que se le dicen al usuario pero no frenan el guardado (el odómetro no es monótono). */
  avisos: string[];
}

/** Un día que existe en el calendario: "2026-02-30" no (el JS lo corre a marzo en vez de rechazarlo). */
const esDiaReal = (x: unknown): x is string => esFechaDeDia(x) && new Date(`${x}T12:00:00Z`).toISOString().slice(0, 10) === x;

const texto = (x: unknown, max: number, que: string): string => {
  if (x == null) return "";
  if (typeof x !== "string") throw new ErrorDePlan(400, `${que} tiene que ser un texto.`);
  const t = x.trim();
  if (t.length > max) throw new ErrorDePlan(400, `${que} es demasiado largo (hasta ${max} letras).`);
  return t;
};

const idOpcional = (x: unknown, que: string): number | null => {
  if (x == null || x === "") return null;
  if (typeof x !== "number" || !Number.isInteger(x) || x <= 0) throw new ErrorDePlan(400, `${que} no es válido.`);
  return x;
};

/** Los tipos elegidos: sin repetir, en el orden del catálogo. "otro" (la maqueta) no es un tipo: un arreglo suelto no lleva ninguno. */
export function tiposValidos(x: unknown): CodigoDeService[] {
  if (x == null) return [];
  if (!Array.isArray(x)) throw new ErrorDePlan(400, "Los tipos de service tienen que ser una lista.");
  const pedidos = new Set<string>();
  for (const t of x) {
    if (t === "otro") continue;
    if (typeof t !== "string" || !CODIGOS.includes(t)) throw new ErrorDePlan(400, `No existe el tipo de service «${String(t)}».`);
    pedidos.add(t);
  }
  return CODIGOS.filter((c) => pedidos.has(c)) as CodigoDeService[];
}

/** "Rueda 4" / "Posición 7" → 4 / 7; sin número, null. */
const posicionDe = (sujeto: string): number | null => {
  const n = sujeto.match(/\d+/)?.[0];
  return n ? Number(n) : null;
};

function itemValido(x: ItemDeEntrada, ctx: ContextoDeService, fecha: string, truckId: number, usos: UsoDeInsumo[]): FilaDeItem {
  if (!x || typeof x !== "object") throw new ErrorDePlan(400, "Hay un ítem del service que no se entiende.");
  const seccion = texto(x.seccion, MAX_NOMBRE, "La sección de un ítem");
  const pieza = texto(x.pieza, MAX_NOMBRE * 2, "La pieza de un ítem");
  if (!seccion || !pieza) throw new ErrorDePlan(400, "Cada ítem del service necesita su sección y su pieza.");
  if (typeof x.accion !== "string" || !ACCIONES_DE_ITEM.includes(x.accion as AccionHecha)) {
    throw new ErrorDePlan(400, `Falta decir qué se hizo en «${pieza}» (reparado, nuevo, revisado o hecho).`);
  }
  const sujeto = texto(x.sujeto, MAX_NOMBRE, "El lugar de un ítem");
  const medida = texto(x.medida, MAX_NOMBRE, "La medida de un ítem");
  const obs = texto(x.obs, MAX_TEXTO, "La observación de un ítem");

  const insumoId = idOpcional(x.insumo_id, "El insumo de un ítem");
  let cantidad: number | null = null;
  if (insumoId != null) {
    const insumo = ctx.insumos.get(insumoId);
    if (!insumo) throw new ErrorDePlan(400, `El insumo elegido para «${pieza}» no existe.`);
    const tipo = tipoDeLaPieza(pieza);
    if (tipo && tipo.clase !== insumo.clase) throw new ErrorDePlan(400, `«${pieza}» no se hace con ese insumo.`);
    const escrita = cantidadEscrita(x.cantidad);
    if (x.cantidad != null && x.cantidad !== "" && escrita === undefined) {
      throw new ErrorDePlan(400, `La cantidad de «${pieza}» tiene que ser un número mayor que cero.`);
    }
    cantidad = escrita ?? (insumo.unidad === "u" ? 1 : null);
    if (cantidad == null) throw new ErrorDePlan(400, `Falta cuántos litros se usaron en «${pieza}».`);
    usos.push({ insumo_id: insumoId, cantidad: -cantidad, fecha, obs: `${pieza}${sujeto ? ` · ${sujeto}` : ""}`, truck_id: truckId });
  }

  return {
    seccion,
    sujeto,
    pieza,
    accion: x.accion as AccionHecha,
    posicion: posicionDe(sujeto),
    medida: medida || null,
    obs,
    insumo_id: insumoId,
    cantidad,
    fuera_del_tipo: x.fuera_del_tipo === true || x.fuera_del_tipo === 1 ? 1 : 0,
  };
}

/** El mecánico o chofer de un service: el de la lista (si existe) o el nombre escrito a mano; los dos pueden quedar en blanco. */
function quienLoHizo(id: unknown, textoLibre: unknown, existentes: ReadonlySet<number>, que: string): { id: number | null; texto: string | null } {
  const elegido = idOpcional(id, `El ${que}`);
  if (elegido != null) {
    if (!existentes.has(elegido)) throw new ErrorDePlan(400, `El ${que} elegido no está en la lista.`);
    return { id: elegido, texto: null };
  }
  const t = texto(textoLibre, MAX_NOMBRE, `El nombre del ${que}`);
  return { id: null, texto: t || null };
}

/**
 * Valida lo que llegó del celular y arma lo que hay que escribir. Los errores son `ErrorDePlan` (400/404) con un mensaje que se
 * le puede decir al usuario. Una carga inicial (el último service de un camión, con fecha y km viejos) no descuenta stock.
 */
export function planearService(entrada: EntradaDeService, ctx: ContextoDeService): ServicioPlaneado {
  const truckId = idOpcional(entrada.truck_id, "El camión");
  if (truckId == null) throw new ErrorDePlan(400, "Falta elegir el camión.");
  if (!ctx.camion || ctx.camion.id !== truckId) throw new ErrorDePlan(404, "No se encontró el camión.");

  if (!esDiaReal(entrada.fecha)) {
    throw new ErrorDePlan(400, "La fecha del service tiene que ser un día (AAAA-MM-DD).");
  }
  const fecha = entrada.fecha;
  // El km lo pone el usuario (el del tacógrafo llega lejos de cuando se hizo el trabajo): se guarda el que se escribe.
  if (typeof entrada.km !== "number" || !Number.isFinite(entrada.km) || entrada.km < 0) {
    throw new ErrorDePlan(400, "El km del service tiene que ser un número, cero o más.");
  }
  const km = Math.round(entrada.km);

  const tipos = tiposValidos(entrada.tipos);
  if (entrada.items != null && !Array.isArray(entrada.items)) throw new ErrorDePlan(400, "Los ítems del service tienen que ser una lista.");
  const itemsCrudos = (entrada.items ?? []) as ItemDeEntrada[];
  if (itemsCrudos.length > MAX_ITEMS) throw new ErrorDePlan(400, `Un service no puede tener más de ${MAX_ITEMS} ítems.`);
  if (tipos.length === 0 && itemsCrudos.length === 0) {
    throw new ErrorDePlan(400, "Elegí al menos un tipo de service o agregá lo que se hizo.");
  }

  const mecanico = quienLoHizo(entrada.mecanico_id, entrada.mecanico_texto, ctx.mecanicos, "mecánico");
  const chofer = quienLoHizo(entrada.driver_id, entrada.chofer_texto, ctx.choferes, "chofer");
  const cargaInicial = entrada.es_carga_inicial === true || entrada.es_carga_inicial === 1;

  const usos: UsoDeInsumo[] = [];
  const items = itemsCrudos.map((i) => itemValido(i, ctx, fecha, truckId, usos));

  const avisos: string[] = [];
  const u = ctx.ultimo;
  if (u && fecha >= u.fecha && km < u.km) {
    avisos.push(`El km (${fmtKm(km)}) es menor que el del último service (${fmtKm(u.km)}, ${u.fecha}). Se guardó igual: revisá que esté bien.`);
  }
  if (fecha > ctx.hoy) avisos.push(`La fecha (${fecha}) es posterior a hoy. Se guardó igual: revisá que esté bien.`);

  return {
    fila: {
      truck_id: truckId,
      fecha,
      km,
      tipos: tipos.join(","),
      mecanico_id: mecanico.id,
      mecanico_texto: mecanico.texto,
      driver_id: chofer.id,
      chofer_texto: chofer.texto,
      obs: texto(entrada.obs, 1000, "La observación"),
      es_carga_inicial: cargaInicial ? 1 : 0,
    },
    items,
    usos: cargaInicial ? [] : usos,
    avisos,
  };
}
