import { ErrorDePlan, MENSAJE_DE_CONCURRENCIA, planearMovimiento, planearPoner, planearRotacion, type EstadoParaPlanear, type Plan, type Visto } from "./cubiertas-plan";
import { MOTIVOS_DE_BAJA, TEXTO_DE_BAJA, type MotivoDeBaja } from "./movimientos";
import type { Disposicion } from "./disposicion";
import { posiciones } from "./disposicion";

/**
 * El service de cubiertas desde el dibujo (SCAL-75): en el mismo service, Raúl toca cada posición del dibujo del camión y marca qué
 * se le hizo. Acá están las cuentas puras: de lo que marcó sale UN plan de cubiertas (que el repo escribe junto con el service, en un
 * solo batch con candado) y un ítem del service por cada posición tocada. Reusa los planificadores de cubiertas: no los duplica.
 */

export const SECCION_CUBIERTAS = "Cubiertas";

/** Qué se le hizo a una posición. */
export type QueSeHizo = "revisada" | "rotar" | "cambiar" | "agregar" | "sacar" | "baja";
export const QUE_SE_HIZO: QueSeHizo[] = ["revisada", "rotar", "cambiar", "agregar", "sacar", "baja"];

/** Dónde va la cubierta que sale de la posición cuando entra otra. */
export type SaleDeLaPosicion = "stock" | { baja: MotivoDeBaja };

export interface NuevaDelService {
  modelo_id: number;
  codigo?: string | null;
  precio_usd?: number | string | null;
  obs?: string;
}

export interface AccionDePosicion {
  posicion: number;
  /** La cubierta que el usuario vio en esa posición (con su versión), o `null` si la vio vacía. */
  actual: Visto | null;
  accion: QueSeHizo;
  /** Rotar: con qué posición. La otra posición tiene que marcar la rotación con ésta. */
  con?: number;
  /** Cambiar: la cubierta del stock que se pone. */
  cubierta?: Visto;
  /** Agregar: la cubierta nueva que se da de alta en el momento y se pone ahí. */
  nueva?: NuevaDelService;
  /** Cambiar o agregar sobre una posición ocupada: adónde va la que sale. Por defecto, a stock usada. */
  sale?: SaleDeLaPosicion;
  /** Dar de baja: el motivo. */
  motivo?: MotivoDeBaja;
  /** Balancear (sólo el eje delantero). */
  balancear?: boolean;
  obs?: string;
}

export interface EntradaDeCubiertasDelService {
  truck_id: number;
  fecha: string;
  km: number;
  /** Cómo se nombra el service en el recorrido de la cubierta: "A+R del 04/12". */
  etiqueta: string;
  acciones: AccionDePosicion[];
}

/** Un ítem del service por posición tocada (en la forma que recibe `planearService`). */
export interface ItemDeCubiertaDelService {
  seccion: string;
  sujeto: string;
  pieza: string;
  accion: "revisado" | "nuevo" | "hecho";
  obs: string;
}

export interface CubiertasDelServicePlaneadas {
  plan: Plan;
  items: ItemDeCubiertaDelService[];
}

/** Las posiciones del eje delantero (el de dirección): son las únicas que se balancean; los demás ejes llevan ruedas dobles. */
/** Cómo se nombra un service en el recorrido de una cubierta: «A+R del 04/12». */
export function etiquetaDeService(tipos: readonly string[], fecha: string): string {
  const [, mes, dia] = fecha.split("-");
  return `${tipos.join("+") || "Service"} del ${dia}/${mes}`;
}

/**
 * Cómo se dice el service en el recorrido de una cubierta («en el service A+R del 04/12»). Si el service no tiene tipos, sólo
 * «del 04/12» (antes salía «en el service un service»).
 */
export function etiquetaParaElRecorrido(tipos: readonly string[], fecha: string): string {
  const [, mes, dia] = fecha.split("-");
  return tipos.length > 0 ? etiquetaDeService(tipos, fecha) : `del ${dia}/${mes}`;
}

export function posicionesDelanteras(d: Disposicion): number[] {
  return posiciones(d)
    .filter((p) => p.eje.id === "dir")
    .map((p) => p.numero);
}

/** "Todas revisadas": marca como revisada cada posición ocupada que todavía no tiene ninguna acción. */
export function conTodasRevisadas(ocupadas: ReadonlyMap<number, Visto>, acciones: readonly AccionDePosicion[]): AccionDePosicion[] {
  const hechas = new Set(acciones.map((a) => a.posicion));
  const faltan = [...ocupadas].filter(([n]) => !hechas.has(n)).map(([posicion, actual]): AccionDePosicion => ({ posicion, actual, accion: "revisada" }));
  return [...acciones, ...faltan].sort((a, b) => a.posicion - b.posicion);
}

const mismo = (a: Visto | null | undefined, b: Visto | null | undefined) => (a == null || b == null ? a == b : a.id === b.id && a.version === b.version);

/**
 * Valida lo que se marcó contra el estado de la base y arma el plan de cubiertas y los ítems del service. Cada posición lleva lo
 * que el usuario vio en ella: si ya no es lo mismo, 409 y no se guarda nada.
 */
export function planearCubiertasDelService(
  estado: EstadoParaPlanear,
  entrada: EntradaDeCubiertasDelService,
  delanteras: readonly number[],
): CubiertasDelServicePlaneadas {
  const camion = estado.camion(entrada.truck_id);
  if (!camion) throw new ErrorDePlan(404, "El vehículo no existe.");
  if (camion.posiciones === 0) throw new ErrorDePlan(400, "Este vehículo no lleva cubiertas.");
  const { fecha, km } = entrada;
  const porPosicion = new Map<number, AccionDePosicion>();
  for (const a of entrada.acciones) {
    if (!Number.isInteger(a.posicion) || a.posicion < 1 || a.posicion > camion.posiciones) {
      throw new ErrorDePlan(400, `La posición tiene que ser un número entre 1 y ${camion.posiciones} para este vehículo.`);
    }
    if (porPosicion.has(a.posicion)) throw new ErrorDePlan(400, `La posición ${a.posicion} está marcada dos veces.`);
    if (!QUE_SE_HIZO.includes(a.accion)) throw new ErrorDePlan(400, `No se entiende qué se le hizo a la posición ${a.posicion}.`);
    porPosicion.set(a.posicion, a);
  }

  const cambios: Plan["cambios"] = [];
  const vacias: Plan["vacias"] = [];
  const avisos: string[] = [];
  const balanceos: NonNullable<Plan["balanceos"]> = [];
  const items: ItemDeCubiertaDelService[] = [];
  const rotadas = new Set<number>();
  const codigoDe = (v: Visto | undefined | null) => (v ? (estado.cubierta(v.id)?.codigo ?? null) : null);
  const juntar = (p: Plan) => {
    cambios.push(...p.cambios);
    vacias.push(...p.vacias);
    avisos.push(...p.avisos);
  };

  for (const a of [...porPosicion.values()].sort((x, y) => x.posicion - y.posicion)) {
    const n = a.posicion;
    const ocupante = estado.ocupante(entrada.truck_id, n);
    // Lo que el usuario vio en la posición tiene que ser lo que hay ahora (la misma cubierta, en la misma versión).
    if (ocupante ? !mismo(a.actual, { id: ocupante.id, version: ocupante.version }) : a.actual != null) throw new ErrorDePlan(409, MENSAJE_DE_CONCURRENCIA);
    const sujeto = `Posición ${n}`;
    const pieza = `Cubierta ${n}`;
    const item = (accion: ItemDeCubiertaDelService["accion"], texto: string) =>
      items.push({ seccion: SECCION_CUBIERTAS, sujeto, pieza, accion, obs: [texto, (a.obs ?? "").trim()].filter(Boolean).join(" · ") });
    const exigirOcupada = (que: string) => {
      if (!ocupante) throw new ErrorDePlan(400, `La posición ${n} está vacía: no hay nada que ${que}.`);
    };
    const salida = a.sale ?? "stock";
    const destinoDeLaQueSale = salida === "stock" ? ({ tipo: "stock" } as const) : ({ tipo: "baja", motivo: salida.baja } as const);
    if (typeof salida === "object" && !MOTIVOS_DE_BAJA.includes(salida.baja)) throw new ErrorDePlan(400, "Falta el motivo de la baja.");

    switch (a.accion) {
      case "revisada":
        exigirOcupada("revisar");
        item("revisado", "revisada, sin cambios");
        break;
      case "rotar": {
        exigirOcupada("rotar");
        const q = a.con;
        const otra = q != null ? porPosicion.get(q) : undefined;
        if (q == null || q === n || !otra || otra.accion !== "rotar" || otra.con !== n) {
          throw new ErrorDePlan(400, `La rotación de la posición ${n} tiene que ser con otra posición que también marque la rotación con la ${n}.`);
        }
        if (!rotadas.has(n) && !rotadas.has(q)) {
          const b = estado.ocupante(entrada.truck_id, q);
          if (!b || !mismo(otra.actual, { id: b.id, version: b.version }) || !ocupante) throw new ErrorDePlan(409, MENSAJE_DE_CONCURRENCIA);
          juntar(planearRotacion(estado, { truck_id: entrada.truck_id, a: a.actual as Visto, b: otra.actual as Visto, fecha, km, obs: entrada.etiqueta }));
          rotadas.add(n);
          rotadas.add(q);
        }
        item("revisado", `rotada con la ${q}`);
        break;
      }
      case "cambiar":
      case "agregar": {
        const queEntra = a.accion === "cambiar" ? { tipo: "stock" as const, cubierta: a.cubierta as Visto } : null;
        if (a.accion === "cambiar" && !a.cubierta) throw new ErrorDePlan(400, `Elegí la cubierta del stock que va en la posición ${n}.`);
        if (a.accion === "agregar" && (!a.nueva || !Number.isInteger(a.nueva.modelo_id))) throw new ErrorDePlan(400, `Elegí el modelo de la cubierta nueva de la posición ${n}.`);
        const reemplazo = queEntra ?? { tipo: "manual" as const, modelo_id: a.nueva!.modelo_id, codigo: a.nueva!.codigo ?? null, precio_usd: a.nueva!.precio_usd, obs: a.nueva!.obs };
        const nombre = a.accion === "cambiar" ? (codigoDe(a.cubierta) ?? "del stock") : (a.nueva?.codigo?.trim() || "sin código");
        if (ocupante) {
          juntar(planearMovimiento(estado, { cubierta: a.actual as Visto, km, fecha, obs: entrada.etiqueta, destino: destinoDeLaQueSale, reemplazo }));
          item("nuevo", `${a.accion === "cambiar" ? "cambiada por" : "nueva"} ${nombre}${salida === "stock" ? " (la que estaba, a stock usada)" : " (la que estaba, de baja)"}`);
        } else {
          juntar(planearPoner(estado, { truck_id: entrada.truck_id, posicion: n, fecha, km, ...(queEntra ? { cubierta: queEntra.cubierta } : { nueva: a.nueva }) }));
          item("nuevo", `${a.accion === "cambiar" ? "puesta" : "nueva"} ${nombre} (la posición estaba vacía)`);
        }
        break;
      }
      case "sacar":
        exigirOcupada("sacar");
        juntar(planearMovimiento(estado, { cubierta: a.actual as Visto, km, fecha, obs: entrada.etiqueta, destino: { tipo: "stock" }, reemplazo: { tipo: "vacia" } }));
        item("hecho", "sacada a stock usada; la posición queda vacía");
        break;
      case "baja":
        exigirOcupada("dar de baja");
        if (!a.motivo || !MOTIVOS_DE_BAJA.includes(a.motivo)) throw new ErrorDePlan(400, `Falta el motivo de la baja de la posición ${n}.`);
        juntar(planearMovimiento(estado, { cubierta: a.actual as Visto, km, fecha, obs: entrada.etiqueta, destino: { tipo: "baja", motivo: a.motivo }, reemplazo: { tipo: "vacia" } }));
        item("hecho", `dada de baja (${TEXTO_DE_BAJA[a.motivo].toLowerCase()}); la posición queda vacía`);
        break;
    }

    if (a.balancear) {
      if (!delanteras.includes(n)) throw new ErrorDePlan(400, `Sólo se balancean las cubiertas delanteras: la posición ${n} lleva ruedas dobles.`);
      if (a.accion === "sacar" || a.accion === "baja") throw new ErrorDePlan(400, `La posición ${n} queda vacía: no hay nada que balancear.`);
      balanceos.push({ truck_id: entrada.truck_id, posicion: n, fecha, km });
      items.push({ seccion: SECCION_CUBIERTAS, sujeto, pieza: `Balanceo de la cubierta ${n}`, accion: "hecho", obs: "" });
    }
  }

  // Una cubierta no puede estar en dos movimientos del mismo service (por ejemplo, la misma del stock puesta en dos posiciones).
  const ids = cambios.map((c) => c.id).filter((id): id is number => id != null);
  if (new Set(ids).size !== ids.length) throw new ErrorDePlan(400, "Una misma cubierta está en dos movimientos: revisá lo marcado.");
  return { plan: { cambios, vacias, avisos, balanceos }, items };
}
