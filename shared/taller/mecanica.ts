import { PLANTILLA_DE_COMPONENTES, type IdDeComponente } from "./componentes";
import { esReparacion, type AccionHecha, type Service, type Vehiculo } from "./tipos";

/**
 * Mecánica: las reparaciones sueltas de un vehículo (services sin tipo), aparte de los services de mantenimiento. Lo puro: qué se
 * lista en cada solapa y cómo se arman los renglones de la reparación («2 barras: 1 reparada y 1 nueva» son 2 renglones).
 */

/** Lo que se puede hacer con una pieza en una reparación. «Revisada» deja constancia pero no cambia su estado. */
export const ACCIONES_DE_REPARACION: { id: AccionHecha; texto: string }[] = [
  { id: "reparado", texto: "Reparada" },
  { id: "nuevo", texto: "Nueva" },
  { id: "revisado", texto: "Revisada" },
];

/** La pieza «Otros» de cada componente: ahí va lo que no está en la lista, con lo que se escribió en la observación. */
export const PIEZA_OTROS = "Otros";

const MAX_TEXTO_OTRA = 80;

const masNuevoPrimero = (a: Service, b: Service) => b.fecha.localeCompare(a.fecha) || b.km - a.km;

/** Las reparaciones sueltas del vehículo, la más nueva primero. */
export const reparacionesDelVehiculo = (v: Pick<Vehiculo, "services">): Service[] => v.services.filter((s) => esReparacion(s.tipos)).sort(masNuevoPrimero);

/** Los services de mantenimiento (los de tipo y los controles): lo que va en la solapa Services. */
export const serviciosDeMantenimiento = (v: Pick<Vehiculo, "services">): Service[] => v.services.filter((s) => !esReparacion(s.tipos)).sort(masNuevoPrimero);

/** Un renglón de la pantalla: una pieza de un componente y qué se le hizo. */
export interface Renglon {
  componente: IdDeComponente | "";
  /** Una pieza de la planilla del componente, o `PIEZA_OTROS` si es otra. */
  pieza: string;
  /** Cuando la pieza es «Otros»: cuál es. */
  cual: string;
  accion: AccionHecha;
  obs: string;
}

export const renglonVacio = (componente: IdDeComponente | "" = ""): Renglon => ({ componente, pieza: "", cual: "", accion: "reparado", obs: "" });

/** Las piezas que se pueden elegir de un componente (la planilla; «Otros» va al final, para lo que no esté). */
export const piezasParaElegir = (componente: IdDeComponente): string[] => {
  const piezas = PLANTILLA_DE_COMPONENTES[componente].piezas.filter((p) => p !== PIEZA_OTROS);
  return [...piezas, PIEZA_OTROS];
};

/** Qué le falta a un renglón para poder guardarse; `null` si está completo. */
export function faltaEnElRenglon(r: Renglon): string | null {
  if (!r.componente) return "elegir el componente";
  if (!r.pieza) return "elegir la pieza";
  if (r.pieza === PIEZA_OTROS && !r.cual.trim()) return "escribir cuál es la pieza";
  return null;
}

/** El ítem que se guarda por cada renglón: la sección es el nombre del componente; «Otra» queda en «Otros» con el texto en la observación. */
export function itemsDeRenglones(renglones: readonly Renglon[]) {
  return renglones
    .filter((r) => faltaEnElRenglon(r) == null)
    .map((r) => {
      const componente = PLANTILLA_DE_COMPONENTES[r.componente as IdDeComponente];
      const cual = r.pieza === PIEZA_OTROS ? r.cual.trim().slice(0, MAX_TEXTO_OTRA) : "";
      return { seccion: componente.nombre, sujeto: "", pieza: r.pieza, accion: r.accion, obs: [cual, r.obs.trim()].filter(Boolean).join(" · ") };
    });
}
