import { esFechaDeDia } from "./cubiertas-db";
import { ErrorDePlan } from "./cubiertas-plan";
import { cantidadEscrita, tipoDeLaPieza, type ClaseDeInsumo, type UnidadDeInsumo } from "./insumos";
import { TIPOS_DE_SERVICE } from "./tipos-de-service";
import { CODIGO_DE_CONTROL, fmtKm, type AccionHecha, type CodigoDeService } from "./tipos";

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
/** Cuántos mecánicos puede tener un service (Miguel y Chelo son dos; seis ya es mucho). */
export const MAX_MECANICOS = 6;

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
  /** Una pieza nueva que sale del stock de Repuestos (sólo con acción «nuevo») y cuántas (por defecto 1). */
  repuesto_id?: unknown;
  repuesto_cantidad?: unknown;
}

export interface EntradaDeService {
  truck_id?: unknown;
  fecha?: unknown;
  km?: unknown;
  tipos?: unknown;
  mecanico_id?: unknown;
  mecanico_texto?: unknown;
  /** Varios mecánicos: una lista de `{ id }` (de la lista de mecánicos) o `{ texto }` (escrito a mano). Si viene, manda sobre `mecanico_id` / `mecanico_texto`. */
  mecanicos?: unknown;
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
  /** Los repuestos del stock con su existencia, para validar los que salen en el mismo service. */
  repuestos?: ReadonlyMap<number, { id: number; nombre: string; existencia: number }>;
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

/** Una salida de Repuestos hecha por el service: la cantidad va NEGATIVA. */
export interface UsoDeRepuesto {
  repuesto_id: number;
  cantidad: number;
  fecha: string;
  obs: string;
  truck_id: number;
}

/** Un mecánico de un service: de la lista o escrito a mano (uno de los dos). */
export interface MecanicoDelService {
  mecanico_id: number | null;
  texto: string | null;
}

export interface ServicioPlaneado {
  fila: FilaDeService;
  /** Todos los mecánicos, en orden. `fila.mecanico_id` / `fila.mecanico_texto` guardan el primero (compatibilidad con lo viejo). */
  mecanicos: MecanicoDelService[];
  items: FilaDeItem[];
  usos: UsoDeInsumo[];
  /** Lo que sale del stock de Repuestos: en el mismo batch que el service (si falta stock, no se guarda nada). */
  repuestos: UsoDeRepuesto[];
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

const MAX_REPUESTOS_POR_ITEM = 99;

/** Una pieza nueva que sale del stock: `{ repuesto_id, repuesto_cantidad }` en un ítem «nuevo». Devuelve la salida, o null si el ítem no lleva repuesto. */
function repuestoDelItem(x: ItemDeEntrada, accion: AccionHecha, pieza: string, sujeto: string, ctx: ContextoDeService, fecha: string, truckId: number): UsoDeRepuesto | null {
  const id = idOpcional(x.repuesto_id, "El repuesto de un ítem");
  if (id == null) return null;
  if (accion !== "nuevo") throw new ErrorDePlan(400, `El repuesto sólo se descuenta de una pieza nueva: «${pieza}» no está marcada como nueva.`);
  if (!ctx.repuestos?.has(id)) throw new ErrorDePlan(400, `El repuesto elegido para «${pieza}» no existe.`);
  const c = x.repuesto_cantidad == null || x.repuesto_cantidad === "" ? 1 : x.repuesto_cantidad;
  if (typeof c !== "number" || !Number.isInteger(c) || c < 1 || c > MAX_REPUESTOS_POR_ITEM) {
    throw new ErrorDePlan(400, `La cantidad de repuestos de «${pieza}» tiene que ser un número entero, de 1 a ${MAX_REPUESTOS_POR_ITEM}.`);
  }
  return { repuesto_id: id, cantidad: -c, fecha, obs: `Reparación · ${pieza}${sujeto ? ` · ${sujeto}` : ""}`, truck_id: truckId };
}

function itemValido(x: ItemDeEntrada, ctx: ContextoDeService, fecha: string, truckId: number, usos: UsoDeInsumo[], repuestos: UsoDeRepuesto[]): FilaDeItem {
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

  const repuesto = repuestoDelItem(x, x.accion as AccionHecha, pieza, sujeto, ctx, fecha, truckId);
  if (repuesto) repuestos.push(repuesto);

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
 * Los mecánicos del service. Si llega `mecanicos` (una lista), se usa esa: cada uno `{ id }` de la lista o `{ texto }` escrito a mano,
 * sin repetir. Si no, los campos de siempre (`mecanico_id` / `mecanico_texto`): un solo mecánico, o ninguno.
 */
export function mecanicosDelServicio(entrada: Pick<EntradaDeService, "mecanicos" | "mecanico_id" | "mecanico_texto">, existentes: ReadonlySet<number>): MecanicoDelService[] {
  if (entrada.mecanicos == null) {
    const uno = quienLoHizo(entrada.mecanico_id, entrada.mecanico_texto, existentes, "mecánico");
    return uno.id == null && uno.texto == null ? [] : [{ mecanico_id: uno.id, texto: uno.texto }];
  }
  if (!Array.isArray(entrada.mecanicos)) throw new ErrorDePlan(400, "Los mecánicos del service tienen que ser una lista.");
  if (entrada.mecanicos.length > MAX_MECANICOS) throw new ErrorDePlan(400, `Un service no puede tener más de ${MAX_MECANICOS} mecánicos.`);
  const lista: MecanicoDelService[] = [];
  const vistos = new Set<string>();
  for (const m of entrada.mecanicos as unknown[]) {
    const crudo = (m && typeof m === "object" ? m : {}) as { id?: unknown; texto?: unknown };
    const uno = quienLoHizo(crudo.id, crudo.texto, existentes, "mecánico");
    if (uno.id == null && uno.texto == null) continue;
    const clave = uno.id != null ? `id:${uno.id}` : `t:${(uno.texto as string).toLowerCase()}`;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    lista.push({ mecanico_id: uno.id, texto: uno.texto });
  }
  return lista;
}

/** Lo que el service pide de cada repuesto no puede superar lo que hay: si no alcanza, 409 y no se guarda el service. */
function validarExistenciaDeRepuestos(repuestos: readonly UsoDeRepuesto[], ctx: ContextoDeService): void {
  const pedido = new Map<number, number>();
  for (const r of repuestos) pedido.set(r.repuesto_id, (pedido.get(r.repuesto_id) ?? 0) - r.cantidad);
  for (const [id, n] of pedido) {
    const r = ctx.repuestos?.get(id);
    if (r && n > r.existencia) throw new ErrorDePlan(409, `No alcanza el stock de «${r.nombre}»: hay ${r.existencia} y la reparación usa ${n}. No se guardó nada.`);
  }
}

/** Un control («todo bien») no cambia nada: va solo, sin cambios ni reparaciones, y no gasta stock. */
function validarControl(tipos: CodigoDeService[], items: FilaDeItem[]): void {
  if (!tipos.includes(CODIGO_DE_CONTROL)) return;
  if (tipos.length > 1) throw new ErrorDePlan(400, "Un control («revisado, todo bien») no se mezcla con otro tipo de service: cargalo aparte.");
  const cambio = items.find((i) => i.accion !== "revisado" || i.insumo_id != null);
  if (cambio) throw new ErrorDePlan(400, `Un control sólo deja constancia de lo revisado: «${cambio.pieza}» no puede llevar cambios ni insumos.`);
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

  const mecanicos = mecanicosDelServicio(entrada, ctx.mecanicos);
  const chofer = quienLoHizo(entrada.driver_id, entrada.chofer_texto, ctx.choferes, "chofer");
  const cargaInicial = entrada.es_carga_inicial === true || entrada.es_carga_inicial === 1;

  const usos: UsoDeInsumo[] = [];
  const repuestos: UsoDeRepuesto[] = [];
  const items = itemsCrudos.map((i) => itemValido(i, ctx, fecha, truckId, usos, repuestos));
  validarControl(tipos, items);
  // Una carga inicial (lo que el camión ya traía) no gasta stock; el resto sí, y si no alcanza no se guarda nada (409).
  if (!cargaInicial) validarExistenciaDeRepuestos(repuestos, ctx);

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
      mecanico_id: mecanicos[0]?.mecanico_id ?? null,
      mecanico_texto: mecanicos[0]?.texto ?? null,
      driver_id: chofer.id,
      chofer_texto: chofer.texto,
      obs: texto(entrada.obs, 1000, "La observación"),
      es_carga_inicial: cargaInicial ? 1 : 0,
    },
    mecanicos,
    items,
    usos: cargaInicial ? [] : usos,
    repuestos: cargaInicial ? [] : repuestos,
    avisos,
  };
}
