import { ESTADO_CUBIERTA, claveDelCodigo, esFechaDeDia, estaEnStock, normalizarCodigo, type EstadoCubierta, type FilaDeCubierta } from "./cubiertas-db";
import { precioEscrito } from "./costo-por-km";
import { MOTIVOS_DE_BAJA, TEXTO_DE_BAJA, type MotivoDeBaja } from "./movimientos";

/**
 * Qué hay que escribir en la base para cada cosa que se hace con una cubierta, como cuentas puras (sin D1 ni pantallas).
 *
 * El celular manda la INTENCIÓN ("mover la cubierta 12 de la posición 3 a la 5 de otro camión", con la versión que vio de
 * cada cubierta) y nunca el resultado: este módulo lo valida contra el estado de la base y devuelve un `Plan` con las
 * cubiertas que cambian, los tramos que se cierran y se abren, y las posiciones que tienen que seguir vacías. El repo lo
 * ejecuta en UN solo `db.batch`, con un candado al principio que lo deshace si algo cambió mientras tanto.
 */

/** Un error que se le puede decir tal cual al usuario. 409: "otra persona se adelantó, recargá". */
export class ErrorDePlan extends Error {
  constructor(
    readonly estado: 400 | 404 | 409,
    mensaje: string,
  ) {
    super(mensaje);
  }
}

export const MENSAJE_DE_CONCURRENCIA = "Otra persona movió esta cubierta; recargá y probá de nuevo.";

/** Lo que el usuario vio de una cubierta: cuál y en qué versión. Si ya cambió, nadie pisa lo de nadie. */
export interface Visto {
  id: number;
  version: number;
}

/** Lo que la base sabe de un camión y hace falta para validar: su odómetro y cuántas posiciones tiene su disposición. */
export interface CamionParaPlanear {
  id: number;
  odometro: number;
  /** 0: no lleva cubiertas (montacargas). */
  posiciones: number;
  /** Para escribir "Movida a la posición 5 de GTP 4321" en el recorrido. */
  patente?: string;
}

export interface EstadoParaPlanear {
  cubierta(id: number): FilaDeCubierta | undefined;
  ocupante(truckId: number, posicion: number): FilaDeCubierta | undefined;
  camion(id: number): CamionParaPlanear | undefined;
}

/** Arma el estado desde las filas que leyó el repo. */
export function estadoDesdeFilas(cubiertas: FilaDeCubierta[], camiones: CamionParaPlanear[]): EstadoParaPlanear {
  const porId = new Map(cubiertas.map((c) => [c.id, c]));
  const camionesPorId = new Map(camiones.map((c) => [c.id, c]));
  return {
    cubierta: (id) => porId.get(id),
    ocupante: (truckId, posicion) =>
      cubiertas.find((c) => c.estado === ESTADO_CUBIERTA.enUso && c.truck_id === truckId && c.posicion === posicion),
    camion: (id) => camionesPorId.get(id),
  };
}

/** Cómo queda una cubierta después del cambio. */
export interface FinalDeCubierta {
  estado: EstadoCubierta;
  truck_id: number | null;
  posicion: number | null;
  km_inicial: number | null;
  fecha_colocacion: string | null;
  motivo_baja: MotivoDeBaja | null;
  fecha_baja: string | null;
}

/** Los km que ya traía una cubierta: vacío o ausente es 0; si hay algo, un entero de cero o más. */
export function kmPreviosValido(x: unknown): number {
  if (x == null || x === "") return 0;
  if (typeof x !== "number" || !Number.isInteger(x) || x < 0) throw new ErrorDePlan(400, "Los km que ya traía tienen que ser un número entero, cero o más.");
  return x;
}

export interface CambioDeCubierta {
  /** `null`: una cubierta nueva que se crea con este cambio (carga a mano). */
  id: number | null;
  /** La versión que se espera encontrar (la que vio el usuario). `null` si la cubierta es nueva. */
  version: number | null;
  nueva?: { modelo_id: number; codigo: string | null; obs: string; precio_usd: number | null; km_previos?: number };
  final: FinalDeCubierta;
  /** Cierra el tramo abierto de la cubierta (donde estaba). */
  cerrar: { hasta: string; km_hasta: number | null; motivo: string } | null;
  /** Abre el tramo nuevo: un camión en una posición, o el stock (`truck_id` null). */
  abrir: { truck_id: number | null; posicion: number | null; desde: string; km_desde: number | null } | null;
}

export interface Plan {
  cambios: CambioDeCubierta[];
  /** Posiciones que tienen que estar vacías al escribir (el destino libre al que se mueve o se pone una cubierta). */
  vacias: { truck_id: number; posicion: number }[];
  /** Cosas dudosas que NO frenan: el servidor las devuelve junto con el resultado. */
  avisos: string[];
  /** Balanceos a anotar a la cubierta que queda en esa posición (los del service de cubiertas). */
  balanceos?: { truck_id: number; posicion: number; fecha: string; km: number }[];
}

// ── Validaciones comunes ──

function kmValido(km: unknown, que = "El km"): number {
  if (typeof km !== "number" || !Number.isFinite(km) || km < 0) throw new ErrorDePlan(400, `${que} tiene que ser un número, cero o más.`);
  return km;
}

function fechaValida(fecha: unknown): string {
  if (!esFechaDeDia(fecha)) throw new ErrorDePlan(400, "La fecha tiene que ser un día válido (AAAA-MM-DD).");
  return fecha;
}

function verCubierta(estado: EstadoParaPlanear, visto: Visto | undefined | null, que = "La cubierta"): FilaDeCubierta {
  if (!visto || !Number.isInteger(visto.id)) throw new ErrorDePlan(400, `Falta decir cuál es ${que.toLowerCase()}.`);
  const c = estado.cubierta(visto.id);
  if (!c) throw new ErrorDePlan(404, `${que} no existe: recargá la pantalla.`);
  if (c.version !== visto.version) throw new ErrorDePlan(409, MENSAJE_DE_CONCURRENCIA);
  return c;
}

export function posicionValida(estado: EstadoParaPlanear, truckId: unknown, posicion: unknown): CamionParaPlanear {
  const camion = typeof truckId === "number" ? estado.camion(truckId) : undefined;
  if (!camion) throw new ErrorDePlan(404, "El vehículo no existe.");
  if (camion.posiciones === 0) throw new ErrorDePlan(400, "Este vehículo no lleva cubiertas.");
  if (typeof posicion !== "number" || !Number.isInteger(posicion) || posicion < 1 || posicion > camion.posiciones) {
    throw new ErrorDePlan(400, `La posición tiene que ser un número entre 1 y ${camion.posiciones} para este vehículo.`);
  }
  return camion;
}

function avisoDeKm(c: FilaDeCubierta, km: number): string[] {
  if (c.km_inicial != null && km < c.km_inicial) {
    return [
      `El km (${Math.round(km).toLocaleString("es-UY")}) es menor al que tenía al colocarla (${Math.round(c.km_inicial).toLocaleString("es-UY")}): se guardó igual, el odómetro se puede haber corregido.`,
    ];
  }
  return [];
}

/** " en GTP 4321, posición 5" (o sólo la posición si no se sabe la patente). */
const lugarDe = (estado: EstadoParaPlanear, truckId: number, posicion: number) => {
  const patente = estado.camion(truckId)?.patente;
  return patente ? ` en ${patente}, posición ${posicion}` : ` en la posición ${posicion}`;
};

/** " de GTP 4321" (vacío si no se sabe la patente). */
const dePatente = (estado: EstadoParaPlanear, truckId: number) => {
  const patente = estado.camion(truckId)?.patente;
  return patente ? ` de ${patente}` : "";
};

/** El texto con el que queda cerrado un tramo: lo que pasó, y lo que anotó el usuario. */
const conNota = (texto: string, nota: string | undefined) => [texto, (nota ?? "").trim()].filter(Boolean).join(" · ");

const enUso = (truck_id: number, posicion: number, fecha: string, km: number): FinalDeCubierta => ({
  estado: ESTADO_CUBIERTA.enUso,
  truck_id,
  posicion,
  km_inicial: km,
  fecha_colocacion: fecha,
  motivo_baja: null,
  fecha_baja: null,
});
const aStock = (): FinalDeCubierta => ({
  estado: ESTADO_CUBIERTA.stockUsada,
  truck_id: null,
  posicion: null,
  km_inicial: null,
  fecha_colocacion: null,
  motivo_baja: null,
  fecha_baja: null,
});
const aBaja = (motivo: MotivoDeBaja, fecha: string): FinalDeCubierta => ({
  estado: ESTADO_CUBIERTA.baja,
  truck_id: null,
  posicion: null,
  km_inicial: null,
  fecha_colocacion: null,
  motivo_baja: motivo,
  fecha_baja: fecha,
});

function motivoValido(m: unknown): MotivoDeBaja {
  if (!MOTIVOS_DE_BAJA.includes(m as MotivoDeBaja)) throw new ErrorDePlan(400, "Falta el motivo de la baja.");
  return m as MotivoDeBaja;
}

// ── Mover, sacar y dar de baja ──

export type QueHacerConLaOcupante = "intercambio" | "stock" | { baja: MotivoDeBaja };

export type DestinoDeMovimiento =
  | { tipo: "baja"; motivo: MotivoDeBaja }
  | { tipo: "stock" }
  | { tipo: "mover"; truck_id: number; posicion: number; ocupante: Visto | null; ocupada?: QueHacerConLaOcupante };

/** Qué se pone en el lugar que quedó libre. */
export type ReemplazoDeMovimiento =
  | { tipo: "vacia" }
  | { tipo: "stock"; cubierta: Visto }
  | { tipo: "manual"; modelo_id: number; codigo?: string | null; precio_usd?: number | string | null; obs?: string };

export interface IntencionDeMovimiento {
  cubierta: Visto;
  /** Km del tacógrafo del camión de origen en ese momento (el que escribió el usuario). */
  km: number;
  fecha: string;
  obs?: string;
  destino: DestinoDeMovimiento;
  reemplazo?: ReemplazoDeMovimiento;
}

/**
 * Mover una cubierta (a otra posición del mismo camión o de otro), sacarla a stock usada o darla de baja. Si el destino está
 * ocupado: intercambio, o la que estaba va a stock o a baja; nunca se pisa en silencio. Lo que queda libre del origen puede
 * recibir otra cubierta (del stock o cargada a mano) o quedar vacío.
 */
export function planearMovimiento(estado: EstadoParaPlanear, m: IntencionDeMovimiento): Plan {
  const fecha = fechaValida(m.fecha);
  const km = kmValido(m.km);
  const t = verCubierta(estado, m.cubierta);
  const cambios: CambioDeCubierta[] = [];
  const vacias: Plan["vacias"] = [];
  const avisos: string[] = [];

  if (t.estado === ESTADO_CUBIERTA.baja) throw new ErrorDePlan(409, "Esta cubierta ya está dada de baja.");
  const deVehiculo = t.estado === ESTADO_CUBIERTA.enUso && t.truck_id != null && t.posicion != null;
  if (!deVehiculo && m.destino.tipo !== "baja") throw new ErrorDePlan(400, "Esa cubierta no está colocada en un vehículo: se pone desde el stock.");
  if (m.destino.tipo === "stock" && !deVehiculo) throw new ErrorDePlan(400, "Esa cubierta ya está en el stock.");

  const origenTruck = t.truck_id;
  const origenPos = t.posicion;
  // Km con los que sale del lugar donde está: los del tacógrafo si está en un camión; en el stock no hay km.
  const kmSale = deVehiculo ? km : null;
  if (deVehiculo) avisos.push(...avisoDeKm(t, km));
  const nota = m.obs;
  const cierre = (motivo: string) => ({ hasta: fecha, km_hasta: kmSale, motivo: conNota(motivo, nota) });
  let origenQuedaLibre = deVehiculo;

  if (m.destino.tipo === "baja") {
    cambios.push({ id: t.id, version: t.version, final: aBaja(motivoValido(m.destino.motivo), fecha), cerrar: cierre(TEXTO_DE_BAJA[m.destino.motivo]), abrir: null });
  } else if (m.destino.tipo === "stock") {
    cambios.push({ id: t.id, version: t.version, final: aStock(), cerrar: cierre("Cambio para guardarla en el stock de usadas"), abrir: { truck_id: null, posicion: null, desde: fecha, km_desde: null } });
  } else {
    const d = m.destino;
    const camionDestino = posicionValida(estado, d.truck_id, d.posicion);
    if (d.truck_id === origenTruck && d.posicion === origenPos) throw new ErrorDePlan(400, "Esa cubierta ya está en esa posición.");
    const mismo = d.truck_id === origenTruck;
    // En el mismo camión corre el mismo tacógrafo; en otro, el odómetro de ese camión.
    const kmDestino = mismo ? km : camionDestino.odometro;
    const quien = estado.ocupante(d.truck_id, d.posicion);

    if (quien) {
      if (!d.ocupante || d.ocupante.id !== quien.id || d.ocupante.version !== quien.version) throw new ErrorDePlan(409, MENSAJE_DE_CONCURRENCIA);
      const queHacer = d.ocupada ?? "intercambio";
      const cierreD = (motivo: string) => ({ hasta: fecha, km_hasta: kmDestino, motivo: conNota(motivo, nota) });
      avisos.push(...avisoDeKm(quien, kmDestino));
      if (queHacer === "intercambio") {
        if (!deVehiculo || origenTruck == null || origenPos == null) throw new ErrorDePlan(400, "Sólo se puede intercambiar con una cubierta colocada.");
        cambios.push({
          id: quien.id,
          version: quien.version,
          final: enUso(origenTruck, origenPos, fecha, km),
          cerrar: cierreD(`Pasó a la posición ${origenPos}${mismo ? "" : dePatente(estado, origenTruck)}`),
          abrir: { truck_id: origenTruck, posicion: origenPos, desde: fecha, km_desde: km },
        });
        origenQuedaLibre = false;
      } else if (queHacer === "stock") {
        cambios.push({ id: quien.id, version: quien.version, final: aStock(), cerrar: cierreD("Cambio para guardarla en el stock de usadas"), abrir: { truck_id: null, posicion: null, desde: fecha, km_desde: null } });
      } else {
        cambios.push({ id: quien.id, version: quien.version, final: aBaja(motivoValido(queHacer.baja), fecha), cerrar: cierreD(TEXTO_DE_BAJA[queHacer.baja]), abrir: null });
      }
    } else {
      if (d.ocupante) throw new ErrorDePlan(409, MENSAJE_DE_CONCURRENCIA);
      vacias.push({ truck_id: d.truck_id, posicion: d.posicion });
    }
    cambios.push({
      id: t.id,
      version: t.version,
      final: enUso(d.truck_id, d.posicion, fecha, kmDestino),
      cerrar: cierre(`Movida a la posición ${d.posicion}${mismo ? "" : dePatente(estado, d.truck_id)}`),
      abrir: { truck_id: d.truck_id, posicion: d.posicion, desde: fecha, km_desde: kmDestino },
    });
  }

  if (origenQuedaLibre && origenTruck != null && origenPos != null && m.reemplazo && m.reemplazo.tipo !== "vacia") {
    cambios.push(cambioParaPoner(estado, m.reemplazo.tipo === "stock" ? { cubierta: m.reemplazo.cubierta } : { nueva: { modelo_id: m.reemplazo.modelo_id, codigo: m.reemplazo.codigo, precio_usd: m.reemplazo.precio_usd, obs: m.reemplazo.obs } }, origenTruck, origenPos, fecha, km));
  }
  return { cambios, vacias, avisos };
}

// ── Poner ──

export interface IntencionDePoner {
  truck_id: number;
  posicion: number;
  fecha: string;
  /** Km del tacógrafo del camión al colocarla. */
  km: number;
  /** Una del stock, o una cubierta que no está cargada (la carga inicial de lo que el camión tiene puesto hoy). */
  cubierta?: Visto;
  nueva?: NuevaParaPoner;
}

/** Una cubierta que no estaba cargada y se pone directo. El precio es opcional (dólares). */
export interface NuevaParaPoner {
  modelo_id: number;
  codigo?: string | null;
  obs?: string;
  precio_usd?: number | string | null;
  /** Los km que ya traía (una usada que se carga puesta). */
  km_previos?: number | null;
}

/** El precio listo para guardar (`null` si no hay); si lo escrito no es un monto, 400. */
export function precioValido(x: unknown): number | null {
  const precio = precioEscrito(x);
  if (precio === undefined) throw new ErrorDePlan(400, "El precio tiene que ser un monto en dólares, mayor o igual a 0.");
  return precio;
}

export function cambioParaPoner(
  estado: EstadoParaPlanear,
  que: { cubierta?: Visto; nueva?: NuevaParaPoner },
  truckId: number,
  posicion: number,
  fecha: string,
  km: number,
): CambioDeCubierta {
  const abrir = { truck_id: truckId, posicion, desde: fecha, km_desde: km };
  if (que.cubierta) {
    const c = verCubierta(estado, que.cubierta);
    if (!estaEnStock(c.estado)) throw new ErrorDePlan(409, "Esa cubierta ya no está en el stock: recargá.");
    return {
      id: c.id,
      version: c.version,
      final: enUso(truckId, posicion, fecha, km),
      cerrar: { hasta: fecha, km_hasta: null, motivo: `Colocada${lugarDe(estado, truckId, posicion)}` },
      abrir,
    };
  }
  if (!que.nueva || !Number.isInteger(que.nueva.modelo_id)) throw new ErrorDePlan(400, "Elegí el modelo de la cubierta.");
  return {
    id: null,
    version: null,
    nueva: { modelo_id: que.nueva.modelo_id, codigo: normalizarCodigo(que.nueva.codigo), obs: (que.nueva.obs ?? "").trim(), precio_usd: precioValido(que.nueva.precio_usd), km_previos: kmPreviosValido(que.nueva.km_previos) },
    final: enUso(truckId, posicion, fecha, km),
    cerrar: null,
    abrir,
  };
}

/** Pone una cubierta (del stock, o una nueva) en una posición que está vacía. */
export function planearPoner(estado: EstadoParaPlanear, p: IntencionDePoner): Plan {
  const fecha = fechaValida(p.fecha);
  const km = kmValido(p.km);
  posicionValida(estado, p.truck_id, p.posicion);
  if (estado.ocupante(p.truck_id, p.posicion)) throw new ErrorDePlan(409, "Esa posición ya tiene una cubierta: recargá la pantalla.");
  if (!p.cubierta && !p.nueva) throw new ErrorDePlan(400, "Falta decir qué cubierta se pone.");
  return {
    cambios: [cambioParaPoner(estado, p, p.truck_id, p.posicion, fecha, km)],
    vacias: [{ truck_id: p.truck_id, posicion: p.posicion }],
    avisos: [],
  };
}

// ── Rotar ──

export interface IntencionDeRotar {
  truck_id: number;
  a: Visto;
  b: Visto;
  fecha: string;
  km: number;
  obs?: string;
}

/** Intercambia dos cubiertas colocadas en el mismo camión. */
export function planearRotacion(estado: EstadoParaPlanear, r: IntencionDeRotar): Plan {
  const a = verCubierta(estado, r.a);
  const b = verCubierta(estado, r.b);
  if (a.id === b.id) throw new ErrorDePlan(400, "Elegí dos cubiertas distintas.");
  const del = (c: FilaDeCubierta) => c.estado === ESTADO_CUBIERTA.enUso && c.truck_id === r.truck_id && c.posicion != null;
  if (!del(a) || !del(b)) throw new ErrorDePlan(409, MENSAJE_DE_CONCURRENCIA);
  return planearMovimiento(estado, {
    cubierta: r.a,
    km: r.km,
    fecha: r.fecha,
    obs: r.obs,
    destino: { tipo: "mover", truck_id: r.truck_id, posicion: b.posicion as number, ocupante: r.b, ocupada: "intercambio" },
  });
}

// ── La compra ──

export interface IntencionDeCompra {
  modelo_id: number;
  fecha: string;
  proveedor?: string;
  estado?: "nueva" | "usada";
  obs?: string;
  /** Un código por cubierta (vacío o `null` si no tiene): la cantidad es la longitud. */
  codigos: (string | null | undefined)[];
  /** Lo que costó CADA cubierta de esta compra, en dólares (opcional). */
  precio_usd?: number | string | null;
  /** Los km que ya traía CADA cubierta (sólo si es usada; en las nuevas se ignora). */
  km_previos?: number | null;
}

export const MAXIMO_POR_COMPRA = 200;

export interface CubiertaDeCompra {
  codigo: string | null;
  modelo_id: number;
  estado: EstadoCubierta;
  obs: string;
  proveedor: string | null;
  comprada_el: string;
  precio_usd: number | null;
  km_previos: number;
}

/** Valida una compra y devuelve las cubiertas a crear. Los códigos repetidos adentro de la compra se rechazan acá. */
export function planearCompra(c: IntencionDeCompra): CubiertaDeCompra[] {
  const fecha = fechaValida(c.fecha);
  if (!Number.isInteger(c.modelo_id)) throw new ErrorDePlan(400, "Elegí el modelo.");
  if (!Array.isArray(c.codigos) || c.codigos.length < 1) throw new ErrorDePlan(400, "Tiene que ser al menos una cubierta.");
  if (c.codigos.length > MAXIMO_POR_COMPRA) throw new ErrorDePlan(400, `Como mucho ${MAXIMO_POR_COMPRA} cubiertas por compra.`);
  const codigos = c.codigos.map(normalizarCodigo);
  const vistos = new Set<string>();
  for (const codigo of codigos) {
    if (codigo == null) continue;
    const clave = claveDelCodigo(codigo) as string;
    if (vistos.has(clave)) throw new ErrorDePlan(400, `El código ${codigo} está repetido en la compra.`);
    vistos.add(clave);
  }
  const proveedor = (c.proveedor ?? "").trim();
  const precio_usd = precioValido(c.precio_usd);
  const km_previos = c.estado === "usada" ? kmPreviosValido(c.km_previos) : 0;
  return codigos.map((codigo) => ({
    codigo,
    modelo_id: c.modelo_id,
    estado: c.estado === "usada" ? ESTADO_CUBIERTA.stockUsada : ESTADO_CUBIERTA.stockNueva,
    obs: (c.obs ?? "").trim(),
    proveedor: proveedor || null,
    comprada_el: fecha,
    precio_usd,
    km_previos,
  }));
}
