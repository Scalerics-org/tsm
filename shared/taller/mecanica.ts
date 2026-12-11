import { PLANTILLA_DE_COMPONENTES, SECCION_GENERAL, SUJETO_DE_TRABAJO, type IdDeComponente } from "./componentes";
import { esReparacion, type AccionHecha, type Service, type Vehiculo } from "./tipos";

/**
 * Mecánica: las reparaciones sueltas de un vehículo (services sin tipo), aparte de los services de mantenimiento. Lo puro: qué se
 * lista en cada solapa y cómo se arman los renglones de la reparación («2 barras: 1 reparada y 1 nueva» son 2 renglones).
 *
 * Un renglón es o una PIEZA de un componente (reparada, nueva o revisada) o un TRABAJO sin pieza (una soldadura, herrería): el
 * trabajo no cambia el estado de ninguna pieza; lleva una descripción y, si se quiere, el componente en que se hizo.
 */

/** Lo que se puede hacer en un renglón. «Revisada» deja constancia pero no cambia el estado de la pieza; «trabajo» no lleva pieza. */
export type AccionDeRenglon = Exclude<AccionHecha, "hecho"> | "trabajo";
export const ACCIONES_DE_REPARACION: { id: AccionDeRenglon; texto: string }[] = [
  { id: "reparado", texto: "Reparada" },
  { id: "nuevo", texto: "Nueva" },
  { id: "revisado", texto: "Revisada" },
  { id: "trabajo", texto: "Trabajo" },
];

/** Los trabajos más comunes, a un toque: prellenan la descripción (que se puede cambiar). */
export const TRABAJOS_COMUNES = ["Soldadura", "Herrería"] as const;

/** La pieza «Otros» de cada componente: ahí va lo que no está en la lista, con lo que se escribió en la observación. */
export const PIEZA_OTROS = "Otros";

const MAX_TEXTO = 80;

const masNuevoPrimero = (a: Service, b: Service) => b.fecha.localeCompare(a.fecha) || b.km - a.km;

/** Las reparaciones sueltas del vehículo, la más nueva primero. */
export const reparacionesDelVehiculo = (v: Pick<Vehiculo, "services">): Service[] => v.services.filter((s) => esReparacion(s.tipos)).sort(masNuevoPrimero);

/** Los services de mantenimiento (los de tipo y los controles): lo que va en la solapa Services. */
export const serviciosDeMantenimiento = (v: Pick<Vehiculo, "services">): Service[] => v.services.filter((s) => !esReparacion(s.tipos)).sort(masNuevoPrimero);

/** Un renglón de la pantalla: una pieza de un componente y qué se le hizo, o un trabajo sin pieza. */
export interface Renglon {
  /** Vacío: sin componente (sólo vale para un trabajo). */
  componente: IdDeComponente | "";
  /** Una pieza de la planilla del componente, o `PIEZA_OTROS` si es otra. No se usa en un trabajo. */
  pieza: string;
  /** Pieza «Otros»: cuál es. Trabajo: qué trabajo se hizo (obligatorio). */
  cual: string;
  accion: AccionDeRenglon;
  obs: string;
  /** Sólo con «Nueva»: el repuesto del stock que se usó (se descuenta al guardar, en el mismo paso) y cuántos. */
  repuestoId: number | null;
  repuestoCant: string;
}

export const renglonVacio = (componente: IdDeComponente | "" = ""): Renglon => ({ componente, pieza: "", cual: "", accion: "reparado", obs: "", repuestoId: null, repuestoCant: "1" });
export const renglonDeTrabajo = (descripcion: string, componente: IdDeComponente | "" = ""): Renglon => ({ componente, pieza: "", cual: descripcion, accion: "trabajo", obs: "", repuestoId: null, repuestoCant: "1" });

/** Un renglón sin nada cargado: se puede reemplazar al agregar un atajo. */
export const renglonEnBlanco = (r: Renglon) => !r.componente && !r.pieza && !r.cual.trim() && !r.obs.trim();

/** Las piezas que se pueden elegir de un componente (la planilla; «Otros» va al final, para lo que no esté). */
export const piezasParaElegir = (componente: IdDeComponente): string[] => {
  const piezas = PLANTILLA_DE_COMPONENTES[componente].piezas.filter((p) => p !== PIEZA_OTROS);
  return [...piezas, PIEZA_OTROS];
};

/** La cantidad escrita de repuestos: un entero de 1 a 99, o `null` si no es válida. */
export function cantidadDeRepuestos(texto: string): number | null {
  const n = Number(texto.trim());
  return Number.isInteger(n) && n >= 1 && n <= 99 ? n : null;
}

/** Qué le falta a un renglón para poder guardarse; `null` si está completo. */
export function faltaEnElRenglon(r: Renglon): string | null {
  if (r.accion === "trabajo") return r.cual.trim() ? null : "escribir qué trabajo se hizo";
  if (!r.componente) return "elegir el componente";
  if (!r.pieza) return "elegir la pieza";
  if (r.pieza === PIEZA_OTROS && !r.cual.trim()) return "escribir cuál es la pieza";
  if (r.accion === "nuevo" && r.repuestoId != null && cantidadDeRepuestos(r.repuestoCant) == null) return "poner cuántos repuestos se usaron (de 1 a 99)";
  return null;
}

/**
 * El ítem que se guarda por cada renglón. De pieza: la sección es el nombre del componente; «Otra» queda en «Otros» con el texto en la
 * observación. De trabajo: sin pieza (la descripción va en `pieza`), marcado con el sujeto «Trabajo» y acción «hecho»; sin componente cae
 * en la sección «General».
 */
export function itemsDeRenglones(renglones: readonly Renglon[]) {
  return renglones
    .filter((r) => faltaEnElRenglon(r) == null)
    .map((r) => {
      const seccion = r.componente ? PLANTILLA_DE_COMPONENTES[r.componente].nombre : SECCION_GENERAL;
      if (r.accion === "trabajo") return { seccion, sujeto: SUJETO_DE_TRABAJO, pieza: r.cual.trim().slice(0, MAX_TEXTO), accion: "hecho" as AccionHecha, obs: r.obs.trim() };
      const cual = r.pieza === PIEZA_OTROS ? r.cual.trim().slice(0, MAX_TEXTO) : "";
      const base = { seccion, sujeto: "", pieza: r.pieza, accion: r.accion as AccionHecha, obs: [cual, r.obs.trim()].filter(Boolean).join(" · ") };
      // Una pieza nueva que salió del stock de Repuestos: el servidor la descuenta en el mismo guardado que la reparación.
      return r.accion === "nuevo" && r.repuestoId != null ? { ...base, repuesto_id: r.repuestoId, repuesto_cantidad: cantidadDeRepuestos(r.repuestoCant) ?? 1 } : base;
    });
}
