import {
  FRACCION_AMBAR_SERVICE_HORAS,
  INTERVALO_GRANDE_KM,
  UMBRAL_AMBAR_SERVICE_KM,
  UMBRAL_ROJO_SERVICE_HORAS,
  UMBRAL_ROJO_SERVICE_KM,
  posiciones,
  type ClaseDeEje,
  type Disposicion,
  type Posicion,
} from "./disposicion";
import { estadoPorKm, pctDeUsoPorKm, type ColorDeVida } from "./vida-util";
import type { CostoDeService } from "./costo-de-service";

/** Los códigos de los tipos de service reales (qué incluye cada uno está en `tipos-de-service.ts`). */
export type CodigoDeService = "A" | "B" | "C" | "D" | "V" | "BC" | "R" | "N" | "RB" | "NB" | "CT";
/** El «service» que deja constancia de que se controló y estaba todo bien: no cambia nada ni cuenta para el próximo service. */
export const CODIGO_DE_CONTROL: CodigoDeService = "CT";
export const esControl = (tipos: readonly string[]) => tipos.includes(CODIGO_DE_CONTROL);
/**
 * Una reparación suelta («Mecánica»): un service sin ningún tipo de mantenimiento (o sólo «otro»). Es trabajo que se hizo, pero no es un
 * service: no es el «último service» del vehículo ni mueve cuándo toca el próximo, y se ve en la solapa Mecánica, no en Services.
 */
export const esReparacion = (tipos: readonly string[]) => tipos.every((t) => t === "otro");
/** ¿Este service cuenta para el último y el próximo service? Ni un control ni una reparación suelta lo hacen. */
export const cuentaParaElProximo = (tipos: readonly string[]) => !esControl(tipos) && !esReparacion(tipos);
/** Un service puede ser de varios tipos a la vez ("A + D + R"); "otro" es una reparación suelta. */
export type TipoService = CodigoDeService | "otro";

export interface Modelo {
  id: string;
  nombre: string;
  medida: string;
}

/** Una cubierta que estuvo antes en esa posición. */
export interface PuestaAnterior {
  codigo: string;
  modeloId: string;
  desde: string;
  hasta: string;
  /** `null`: la base no tiene los km de ese tramo (se muestra «Sin dato», no 0). */
  kmRecorridos: number | null;
  motivo: string;
}

/**
 * Un tramo CERRADO del recorrido de una cubierta: estuvo en un vehículo (con los km del tacógrafo de ese vehículo al
 * entrar y al salir) o en el stock. El tramo de hoy no se guarda: se deduce de dónde está.
 */
export type Tramo =
  | { tipo: "vehiculo"; patente: string; posicion: number; desde: string; kmDesde: number; hasta: string; kmHasta: number; service?: string; colorAlSalir?: Estado; kmSinDato?: boolean }
  | { tipo: "stock"; desde?: string; hasta: string; service?: string };

/** Un balanceo de una cubierta: cuándo, y a cuántos km del vehículo. */
export interface Balanceo {
  fecha: string;
  /** A cuántos km del vehículo; `null`: la base no lo tiene (se muestra «Sin dato», no 0). */
  km: number | null;
  /** El service donde se hizo («A+R del 04/12»), si fue desde un service. */
  service?: string;
}

export interface Cubierta {
  /** El id en la base (cubiertas guardadas). Las de la maqueta no lo tienen. */
  id?: number;
  /** La versión que se vio de la cubierta: se manda de vuelta al escribir, para que el servidor note si otro se adelantó. */
  version?: number;
  /** Los balanceos que se le hicieron (en services de tipo RB o NB). */
  balanceos?: Balanceo[];
  /** Id interno: sigue a la cubierta entre vehículos y stock aunque no tenga código. */
  uid?: string;
  /** Dónde estuvo antes de este tramo. */
  historial?: Tramo[];
  numero: number;
  /** Libre y opcional: están diseñando su propio código porque el grabado se borra. */
  codigo?: string;
  /** Lo que costó, en dólares (opcional). */
  precioUsd?: number;
  modeloId: string;
  /** Día en que se colocó (AAAA-MM-DD). */
  fecha: string;
  /** El odómetro del vehículo cuando se la colocó. */
  kmInicial: number;
  /** La base no sabe a cuántos km se la colocó: los km del tramo de hoy no se pueden calcular (no se toman como 0). */
  kmInicialSinDato?: boolean;
  /** Los km que ya traía al entrar al sistema (una usada): se suman a los del recorrido. */
  kmPrevios?: number;
  obs: string;
  anteriores: PuestaAnterior[];
}

/** Una cosa que se hizo en un service: sólo lo que Raúl marcó. */
export type AccionHecha = "reparado" | "nuevo" | "revisado" | "hecho";
export interface ItemHecho {
  /** La sección: Motor, Frenos y rodaje, Cubiertas… */
  seccion: string;
  /** Sobre qué: "Rueda 4", "Posición 7", o vacío si es del vehículo en general. */
  sujeto: string;
  pieza: string;
  accion: AccionHecha;
  medida?: string;
  obs: string;
  /** El insumo de la base que se usó (un modelo de filtro o un tipo de aceite) y cuánto. */
  insumoId?: number;
  cantidad?: number;
  /** Se cargó suelto: no es de los que trae el tipo de service elegido (un filtro de cabina fuera de service). */
  fueraDelTipo?: boolean;
}

export interface Service {
  id: string;
  /** El id en la base y la versión que se vio (services guardados). Los de la maqueta no los tienen. */
  dbId?: number;
  version?: number;
  /** Se cargó para dejar el último service que tenía el camión antes del sistema: no descontó stock. */
  cargaInicial?: boolean;
  /** Uno o varios: "A + D + R". */
  tipos: TipoService[];
  fecha: string;
  km: number;
  chofer: string;
  /** Lo que se muestra: "Miguel", o "Miguel y Chelo" si fueron varios. */
  mecanico: string;
  /** Los mecánicos de a uno (de la lista o escritos a mano), en el orden en que se cargaron. Vacío: no se anotó ninguno. */
  mecanicos?: string[];
  obs: string;
  items: ItemHecho[];
  /** Lo que costó (filtros y aceites a los precios guardados). Sólo lo reciben quienes ven precios. */
  costo?: CostoDeService;
}

export type TipoVehiculo = "camion" | "semirremolque" | "acoplado" | "montacargas";

/** Una pieza de un componente (alternador, correas, cabina…) y cómo está. */
export type CondicionPieza = "original" | "reparado" | "nuevo";
export interface PiezaDeComponente {
  nombre: string;
  condicion: CondicionPieza;
  /** Km (u horas) del vehículo cuando se la repuso o reparó. */
  alKm: number;
  fecha: string;
  obs: string;
  /** El último control («revisado», sin cambios): NO cambia la condición, sólo deja constancia. */
  ultimoControl?: { fecha: string; alKm: number; obs: string };
  /** Todo lo que se le hizo, el más reciente primero. */
  historia?: EntradaDeHistoria[];
}
/** Una línea de la historia de una pieza o componente: de qué service salió. */
export interface EntradaDeHistoria {
  fecha: string;
  km: number;
  accion: AccionHecha;
  pieza: string;
  obs: string;
  mecanico: string;
  /** El service (en la base) del que salió. */
  serviceDbId?: number;
  /** Un trabajo sin pieza (una soldadura, herrería): se ve en la historia del componente pero no cambia el estado de ninguna pieza. */
  trabajo?: boolean;
}
export interface Componente {
  id: string;
  nombre: string;
  piezas: PiezaDeComponente[];
  obs: string;
  /** El último control de todo el componente o de alguna de sus piezas. */
  ultimoControl?: { fecha: string; alKm: number; obs: string };
  /** Lo que se le hizo al componente (reparaciones, cambios y controles), el más reciente primero. */
  historia?: EntradaDeHistoria[];
}

export interface Vehiculo {
  /** El id del camión en la base. Los vehículos de ejemplo (el montacargas) no lo tienen. */
  id?: number;
  patente: string;
  tipo: TipoVehiculo;
  descripcion: string;
  /** El tipo de vehículo (sus ejes): de ahí sale el dibujo. Sin tipo no hay cubiertas (el montacargas). */
  disposicion: Disposicion | null;
  /** De cuándo es la última lectura del tacógrafo de la que salen los km (AAAA-MM-DD). */
  lectura: string;
  /** El chofer que anda hoy en el camión: es el que se sugiere al cargar un service. */
  choferAsignado: string;
  /** Lo que mide el vehículo: km en el odómetro, horas en el montacargas. */
  unidad: "km" | "h";
  /** Km del tacógrafo (o horas del horímetro): contra esto se cuentan los km de cada cubierta. */
  km: number;
  /** El vehículo no tiene lectura (un remolque sin contador de equipo, un camión sin odómetro): `km` vale 0 pero NO es un dato. Se muestra «Sin dato» y no entra en ninguna cuenta. */
  kmSinDato?: boolean;
  /** Cada cuánto toca un service, en esa unidad. `null`: no tiene service por km (semirremolques y acoplados). */
  cadaService: number | null;
  /** Cuánto usa por día, para estimar la fecha del próximo service. */
  kmPorDia: number;
  cubiertas: Cubierta[];
  /** El historial de las posiciones que quedaron sin cubierta (después de sacar una sin poner otra). */
  vacias?: Record<number, PuestaAnterior[]>;
  services: Service[];
  componentes: Componente[];
}

export type Estado = ColorDeVida;

/** Los km que hizo una cubierta en los vehículos donde ya estuvo (tramos cerrados, cada uno contra su tacógrafo). */
export const kmEnTramos = (historial?: Tramo[]) =>
  (historial ?? []).reduce((suma, t) => (t.tipo === "vehiculo" && !t.kmSinDato ? suma + Math.max(0, Math.round(t.kmHasta - t.kmDesde)) : suma), 0);

/**
 * Los km que lleva una cubierta: los de este tramo (el tacógrafo de hoy menos los km al colocarla) más los de los tramos
 * anteriores en otros vehículos o posiciones. Una cubierta que se mueve no vuelve a cero: el desgaste la sigue.
 */
export const kmRecorridos = (v: Vehiculo, c: Cubierta) => Math.max(0, v.km - c.kmInicial) + kmEnTramos(c.historial) + (c.kmPrevios ?? 0);
/**
 * El % de uso: los km totales sobre el límite rojo de la posición (170.000 en tracción, 140.000 en el resto). Es EL número: el
 * dibujo, la lista y el panel lo usan. El color y los límites están en `vida-util.ts`.
 */
export const pctDeUso = (km: number, clase: ClaseDeEje) => pctDeUsoPorKm(km, clase);
/** El color de una cubierta con `km` totales en una posición de esa clase. */
export const estadoDe = (km: number, clase: ClaseDeEje): Estado => estadoPorKm(km, clase);

export const ESTADO_TEXTO: Record<Estado, string> = {
  verde: "En buen estado",
  ambar: "Para ir mirando",
  rojo: "Para cambiar",
};

export interface PosicionConCubierta {
  /** Su `clase` dice con qué límites se pinta la cubierta que lleva. */
  posicion: Posicion;
  cubierta: Cubierta | undefined;
  km: number;
  /** Los km de la cubierta de hoy no se pueden calcular (el vehículo o la colocación no tienen dato): sin color ni % inventados. */
  kmSinDato: boolean;
  estado: Estado | null;
}

export function cubiertasPorPosicion(v: Vehiculo): PosicionConCubierta[] {
  if (!v.disposicion) return [];
  return posiciones(v.disposicion).map((posicion) => {
    const cubierta = v.cubiertas.find((c) => c.numero === posicion.numero);
    const km = cubierta ? kmRecorridos(v, cubierta) : 0;
    const kmSinDato = cubierta != null && !!(v.kmSinDato || cubierta.kmInicialSinDato);
    return { posicion, cubierta, km, kmSinDato, estado: cubierta && !kmSinDato ? estadoDe(km, posicion.clase) : null };
  });
}

// ── Services ──

export interface ProximoService {
  km: number;
  faltan: number;
  /** Cuántos días faltan según lo que viene haciendo; `null` si no se sabe cuánto anda por día (un vehículo recién cargado). */
  dias: number | null;
  fechaEstimada: string | null;
  /** Verde, ámbar o rojo según cuánto falta (ver `estadoDelProximo`). */
  estado: Estado;
  /** Ya se pasó: `faltan` es cero o negativo. */
  pasado: boolean;
}

/**
 * El color de lo que falta para el próximo service: ver las constantes de `disposicion.ts`. Por km son cortes fijos; el
 * montacargas (horas) sigue midiendo contra su intervalo.
 */
export function estadoDelProximo(faltan: number, intervalo: number, unidad: "km" | "h"): Estado {
  if (unidad === "h") {
    if (faltan < UMBRAL_ROJO_SERVICE_HORAS) return "rojo";
    return faltan <= intervalo * FRACCION_AMBAR_SERVICE_HORAS ? "ambar" : "verde";
  }
  if (faltan < UMBRAL_ROJO_SERVICE_KM) return "rojo";
  return faltan <= UMBRAL_AMBAR_SERVICE_KM ? "ambar" : "verde";
}

/** "cada 25.000 km · camión grande": el criterio del próximo service, para mostrarlo en pantalla. */
export function textoDelIntervalo(v: Pick<Vehiculo, "cadaService" | "unidad" | "tipo">): string {
  if (v.cadaService == null) return "sin service por km: no hay próximo estimado";
  const base = `cada ${v.cadaService.toLocaleString("es-UY")} ${v.unidad}`;
  if (v.tipo !== "camion") return base;
  return `${base} · camión ${v.cadaService >= INTERVALO_GRANDE_KM ? "grande" : "chico"}`;
}

/** Un service con su fecha y km: lo mínimo para decir cuál es el último. */
export interface ServiceConFecha {
  fecha: string;
  km: number;
}

/**
 * El último service: el de fecha más reciente y, si empatan, el de más km. NO se ordena por km: el odómetro no es monótono (se
 * cambia el tacógrafo, se corrige una lectura) y lo que cuenta es el trabajo que se hizo último.
 */
export function ultimoPorFecha<T extends ServiceConFecha>(services: readonly T[]): T | undefined {
  return services.reduce<T | undefined>((mejor, s) => (!mejor || s.fecha > mejor.fecha || (s.fecha === mejor.fecha && s.km > mejor.km) ? s : mejor), undefined);
}

/**
 * El último service de mantenimiento: un control («todo bien») deja constancia y una reparación suelta (Mecánica) es trabajo hecho,
 * pero ninguno de los dos cambia cuándo toca el próximo.
 */
export const ultimoService = (v: Vehiculo): Service | undefined => ultimoPorFecha(v.services.filter((s) => cuentaParaElProximo(s.tipos)));

/**
 * Cuándo toca el próximo service, sólo por km: no dice qué letra toca. Los tipos no tienen orden ni intervalo propio; el
 * mecánico elige cuáles hacer en cada service.
 */
export function proximoService(v: Vehiculo, hoy: string): ProximoService | null {
  if (v.cadaService == null) return null;
  // Sin lectura del vehículo no se puede decir cuánto falta: no se resta contra un 0 inventado.
  if (v.kmSinDato) return null;
  const base = ultimoService(v)?.km ?? 0;
  const km = base + v.cadaService;
  const faltan = km - v.km;
  // Sin km por día (vehículo cargado desde la base, todavía sin historia) no se inventa una fecha.
  const dias = v.kmPorDia > 0 ? Math.max(0, Math.round(faltan / v.kmPorDia)) : null;
  const fecha = new Date(`${hoy}T12:00:00Z`);
  if (dias != null) fecha.setUTCDate(fecha.getUTCDate() + dias);
  return {
    km,
    faltan,
    dias,
    fechaEstimada: dias != null ? fecha.toISOString().slice(0, 10) : null,
    estado: estadoDelProximo(faltan, v.cadaService, v.unidad),
    pasado: faltan <= 0,
  };
}

/** Lo que mide el vehículo hoy, o «Sin dato» si no hay lectura (nunca un 0 inventado). */
export const fmtUsoDelVehiculo = (v: Pick<Vehiculo, "unidad" | "km" | "kmSinDato">) => (v.kmSinDato ? "Sin dato" : fmtUso(v, v.km));
export const fmtKm = (km: number) => `${Math.round(km).toLocaleString("es-UY")} km`;
/** Km u horas, según lo que mida el vehículo. */
export const fmtUso = (v: Pick<Vehiculo, "unidad">, n: number) =>
  `${Math.round(n).toLocaleString("es-UY")} ${v.unidad}`;

// ── Stock de cubiertas ──
export interface CubiertaEnStock {
  /** El id en la base y la versión que se vio (ver `Cubierta`). */
  id?: number;
  version?: number;
  /** Id interno (las de ejemplo usan su código). */
  uid?: string;
  /** Puede quedar vacío: una cubierta sin código igual está en el stock y tiene su historial. */
  codigo: string;
  modeloId: string;
  estado: "nueva" | "usada";
  obs: string;
  /** Desde cuándo está en el stock (la fecha de compra, si se cargó desde el alta). */
  desde?: string;
  /** A quién se compró, si se anotó. */
  proveedor?: string;
  /** Lo que costó, en dólares (opcional). */
  precioUsd?: number;
  /** Los km que ya traía al entrar al sistema (una usada). */
  kmPrevios?: number;
  /** El color con el que salió de su último tramo en un vehículo (sin tramos, verde). */
  color?: Estado;
  /** Dónde estuvo antes. */
  historial?: Tramo[];
  /** Los balanceos que se le hicieron. */
  balanceos?: Balanceo[];
}
