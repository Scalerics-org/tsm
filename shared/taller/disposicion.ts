/**
 * La disposición de un vehículo: qué ejes tiene y si cada uno es simple o dual. De acá salen las posiciones
 * de cubierta (con su número y su nombre) y el dibujo: sumar un acoplado o cualquier otra configuración es
 * escribir su lista de ejes, no dibujar nada a mano.
 */

export type TipoEje = "simple" | "dual";
export type Carroceria = "rigido" | "tractor" | "semirremolque" | "acoplado";

/**
 * Qué clase de desgaste tiene un eje (de ahí salen los límites de color de sus cubiertas, ver `vida-util.ts`):
 * `traccion` es el eje que empuja; `resto` es todo lo demás (dirección, levante, semirremolques y acoplados).
 */
export type ClaseDeEje = "traccion" | "resto";

export interface EjeDef {
  id: string;
  nombre: string;
  tipo: TipoEje;
  /** Dónde cae el eje en el dibujo (unidades del viewBox, de arriba hacia abajo). */
  y: number;
  /** Es el eje de tracción. Se marca en UN solo lugar: `ejesDe`. */
  traccion: boolean;
}

/**
 * Un tipo de vehículo: la configuración de ejes que se registra una vez y de la que sale el dibujo.
 * El `nombre` es como se muestra: Rodrigo va a pasar los nombres como los usan ellos y se cambian acá, en
 * `TIPOS_DE_VEHICULO`, y en ningún otro lugar.
 */
export interface Disposicion {
  id: string;
  nombre: string;
  carroceria: Carroceria;
  ejes: EjeDef[];
  /** Cada cuántos km toca un service. `null`: este tipo (remolque, sorra) no tiene service por km. */
  intervaloServiceKm: number | null;
  /** Lo que se asumió y falta confirmar con Rodrigo sobre este tipo (una línea): se muestra en pantalla. */
  aConfirmar?: string;
}

/** El montacargas no tiene ejes que dibujar (cuenta horas): su tipo se muestra sólo por el nombre. */
export const NOMBRE_MONTACARGAS = "Montacargas";

/**
 * Los intervalos de service (dato de Rodrigo): 25.000 km los camiones grandes y 15.000 los chicos. Qué es grande y qué
 * es chico no está definido todavía; se asume que grande = camión tractor, tractor sencillo y doble eje, y chico =
 * rígido de 2 ejes.
 */
export const INTERVALO_GRANDE_KM = 25_000;
export const INTERVALO_CHICO_KM = 15_000;

/**
 * Cómo se pinta lo que falta para el próximo service por km: cortes FIJOS en km, iguales para camiones grandes y chicos. Rojo con
 * menos de 1.000 km o ya pasado (el aviso 1.000 km antes que Raúl lleva hoy en la libreta), ámbar hasta 3.000, verde con más.
 * Eran 3.000 y 10.000 (Rodrigo) hasta el 3/12/2026. Son constantes con nombre para cambiarlas en un solo lugar.
 */
export const UMBRAL_ROJO_SERVICE_KM = 1_000;
export const UMBRAL_AMBAR_SERVICE_KM = 3_000;

/** El montacargas mide en horas y conserva su criterio: ámbar si falta un tercio del intervalo o menos, rojo bajo 25 horas. */
export const FRACCION_AMBAR_SERVICE_HORAS = 1 / 3;
export const UMBRAL_ROJO_SERVICE_HORAS = 25;

export type Lado = "izquierda" | "derecha";
export type Lugar = "unica" | "exterior" | "interior";

export interface Posicion {
  /** El número que lleva la cubierta en el dibujo: 1, 2, 3… */
  numero: number;
  eje: EjeDef;
  lado: Lado;
  lugar: Lugar;
  /** "Eje trasero 1 · izquierda exterior" */
  nombre: string;
  /** La clase de su eje: con ella se eligen los límites de color de la cubierta que lleva. */
  clase: ClaseDeEje;
}

type Plano = {
  simples?: number;
  duales: number;
  nombres?: string[];
  ys?: number[];
  /**
   * Cuáles de los ejes (sin contar la dirección, de adelante hacia atrás, desde 0) son de tracción. Por defecto, en los camiones con
   * dirección (tractores y rígidos) sólo el PRIMER eje trasero: el segundo de los dobles es el levante y no tracciona. Si Raúl dice que
   * algún camión es distinto, se anota acá en su tipo.
   */
  traccion?: number[];
};

/** Los ejes (de los que no son la dirección) que tracciona un tipo con dirección, si el plano no dice otra cosa. */
const EJES_DE_TRACCION_POR_DEFECTO = [0];

/** Los ejes de una configuración: la dirección (si la lleva) y los demás, de adelante hacia atrás. */
function ejesDe(c: Carroceria, plano: Plano): EjeDef[] {
  const ejes: EjeDef[] = [];
  const conDireccion = c === "rigido" || c === "tractor";
  if (conDireccion) ejes.push({ id: "dir", nombre: "Dirección", tipo: "simple", y: 112, traccion: false });
  const traccionan = conDireccion ? (plano.traccion ?? EJES_DE_TRACCION_POR_DEFECTO) : (plano.traccion ?? []);
  const resto: TipoEje[] = [
    ...Array<TipoEje>(plano.simples ?? 0).fill("simple"),
    ...Array<TipoEje>(plano.duales).fill("dual"),
  ];
  const primero = conDireccion ? (resto.length > 1 ? 330 : 372) : c === "acoplado" ? 292 : 344;
  const paso = c === "acoplado" ? 92 : conDireccion ? 90 : 84;
  resto.forEach((tipo, i) => {
    const n = plano.nombres?.[i] ?? (conDireccion ? (resto.length > 1 ? `Eje trasero ${i + 1}` : "Eje trasero") : `Eje ${i + 1}`);
    ejes.push({ id: `e${i + 1}`, nombre: n, tipo, y: plano.ys?.[i] ?? primero + i * paso, traccion: traccionan.includes(i) });
  });
  return ejes;
}

const tipo = (id: string, nombre: string, carroceria: Carroceria, plano: Plano, intervaloServiceKm: number | null, aConfirmar?: string): Disposicion => ({
  id,
  nombre,
  carroceria,
  ejes: ejesDe(carroceria, plano),
  intervaloServiceKm,
  aConfirmar,
});

const EJES_DUALES = "Se asumieron ejes duales: en las fotos de Rodrigo se ven de costado y no se distingue. A confirmar.";
const EJES_SIMPLES = "Se asumieron ejes simples: en las fotos de Rodrigo se ven de costado y no se distingue. A confirmar.";

/**
 * Los tipos de vehículo, con los nombres como los usa Rodrigo (se cambian acá y en ningún otro lugar), en este orden.
 * Cada uno dice sus ejes, simples o duales: de ahí salen el dibujo, las posiciones y el intervalo de service.
 * El camión tractor y el tractor sencillo llevan quinta rueda; el doble eje y el camión chico, caja de carga.
 */
export const TIPOS_DE_VEHICULO: Disposicion[] = [
  tipo("tractor", "Camión tractor", "tractor", { duales: 2 }, INTERVALO_GRANDE_KM),
  tipo("tractor-sencillo", "Camión tractor sencillo", "tractor", { duales: 1 }, INTERVALO_GRANDE_KM, "Se asumió que es un camión grande (service cada 25.000 km). A confirmar."),
  tipo("doble-eje", "Camión doble eje", "rigido", { duales: 2 }, INTERVALO_GRANDE_KM),
  tipo("camion-chico", "Camión chico", "rigido", { duales: 1 }, INTERVALO_CHICO_KM),
  tipo("remolque-3", "Remolque tres ejes", "semirremolque", { duales: 3 }, null, EJES_DUALES),
  tipo("remolque-2", "Remolque dos ejes", "semirremolque", { duales: 2 }, null, EJES_DUALES),
  tipo("sorra-sencilla", "Sorra sencilla", "acoplado", { simples: 2, duales: 0, nombres: ["Eje delantero", "Eje trasero"], ys: [292, 384] }, null, EJES_SIMPLES),
  tipo(
    "sorra-doble",
    "Sorra doble eje",
    "acoplado",
    { simples: 3, duales: 0, nombres: ["Eje delantero", "Eje trasero 1", "Eje trasero 2"], ys: [262, 380, 464] },
    null,
    EJES_SIMPLES,
  ),
];

export const claseDeEje = (eje: Pick<EjeDef, "traccion">): ClaseDeEje => (eje.traccion ? "traccion" : "resto");

export const tipoDeVehiculo = (id: string): Disposicion => TIPOS_DE_VEHICULO.find((t) => t.id === id) ?? TIPOS_DE_VEHICULO[0];

/**
 * Las posiciones, numeradas de adelante hacia atrás y, en cada eje, de izquierda a derecha:
 * izquierda exterior, izquierda interior, derecha interior, derecha exterior (como el dibujo de Rodrigo).
 */
export function posiciones(d: Disposicion): Posicion[] {
  const lista: Omit<Posicion, "numero" | "clase">[] = [];
  for (const eje of d.ejes) {
    if (eje.tipo === "simple") {
      lista.push({ eje, lado: "izquierda", lugar: "unica", nombre: `${eje.nombre} · izquierda` });
      lista.push({ eje, lado: "derecha", lugar: "unica", nombre: `${eje.nombre} · derecha` });
    } else {
      lista.push({ eje, lado: "izquierda", lugar: "exterior", nombre: `${eje.nombre} · izquierda exterior` });
      lista.push({ eje, lado: "izquierda", lugar: "interior", nombre: `${eje.nombre} · izquierda interior` });
      lista.push({ eje, lado: "derecha", lugar: "interior", nombre: `${eje.nombre} · derecha interior` });
      lista.push({ eje, lado: "derecha", lugar: "exterior", nombre: `${eje.nombre} · derecha exterior` });
    }
  }
  return lista.map((p, i) => ({ ...p, numero: i + 1, clase: claseDeEje(p.eje) }));
}

/**
 * Lo que hay que avisar de las cubiertas guardadas de un vehículo según el dibujo actual. Las posiciones son de la
 * disposición: si el tipo cambió, una cubierta puede quedar en un eje que no es el suyo, o en una posición que el dibujo
 * nuevo no tiene (y entonces no se dibuja). Las cubiertas guardadas antes de anotar el tipo (`tipoGuardado` vacío) sólo
 * se pueden mirar por lugar: si no entran, se avisa sin nombrar el tipo viejo, que no se sabe. No se borra nada.
 */
export function avisoDeCambioDeTipo(d: Disposicion, tipoGuardado: string | undefined, cubiertas: { numero: number }[]): string | undefined {
  if (cubiertas.length === 0) return undefined;
  const quedanFuera = cubiertas.filter((c) => c.numero > posiciones(d).length).length;
  const textoFuera = quedanFuera
    ? `${quedanFuera} ${quedanFuera === 1 ? "cubierta no tiene" : "cubiertas no tienen"} lugar en este dibujo y no se muestran (siguen guardadas). `
    : "";
  if (!tipoGuardado) return quedanFuera ? `${textoFuera}Revisá cada posición.` : undefined;
  if (tipoGuardado === d.id) return undefined;
  const viejo = TIPOS_DE_VEHICULO.find((t) => t.id === tipoGuardado)?.nombre ?? tipoGuardado;
  return `Las cubiertas se cargaron cuando el tipo era «${viejo}» y ahora es «${d.nombre}». ${textoFuera}Revisá cada posición.`;
}
