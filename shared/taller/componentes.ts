import { PIEZAS_DE_RUEDA, type GrupoDePieza, type MedidaDePieza } from "./piezas-de-rueda";
import { PIEZA, SECCION } from "./tipos-de-service";
import { esControl, type AccionHecha, type Componente, type CondicionPieza, type EntradaDeHistoria, type ItemHecho, type PiezaDeComponente, type Service, type TipoVehiculo } from "./tipos";
import type { ColorDeVida } from "./vida-util";

/**
 * Los componentes de un vehículo (motor, caja, diferencial, chasis, electricidad) y SUS PIEZAS, con la historia que sale de los
 * services (SCAL-236). No hay tablas de piezas: una reparación suelta ES un service («Otro / reparación suelta») con ítems en la
 * sección de su componente, y el estado de cada pieza se calcula de esos ítems. Todo puro: sin D1 ni pantallas.
 *
 *   · «nuevo» o «reparado» (o «hecho», p. ej. la regulación de válvulas) cambian la condición de la pieza.
 *   · «revisado» NO la cambia: sólo suma el «último control» (la pieza sigue original, reparada o nueva).
 */

export type IdDeComponente = "motor" | "caja" | "diferencial" | "direccion" | "suspension" | "frenos" | "chasis" | "carroceria" | "electricidad";

export const PLANTILLA_DE_COMPONENTES: Record<IdDeComponente, { nombre: string; piezas: string[] }> = {
  motor: { nombre: "Motor", piezas: ["Alternador", "Arranque", "Correas", "Radiadores", "Otros"] },
  caja: { nombre: "Caja de cambios", piezas: ["Prensa y disco", "Otros"] },
  diferencial: { nombre: "Diferencial", piezas: ["Otros"] },
  direccion: { nombre: "Dirección", piezas: ["Barras de dirección", "Terminales", "Caja de dirección", "Otros"] },
  suspension: { nombre: "Suspensión", piezas: ["Vejigas / pulmones", "Amortiguadores", "Elásticos", "Otros"] },
  // No es «Frenos y rodaje, por rueda» (esa sección sigue siendo por rueda): son las reparaciones sueltas de los frenos del camión.
  frenos: { nombre: "Frenos", piezas: ["Cintas / pastillas", "Campanas / discos", "Pulmones", "Otros"] },
  chasis: { nombre: "Chasis", piezas: ["Ejes", "Chasis", "Otros"] },
  carroceria: { nombre: "Carrocería", piezas: ["Paragolpes", "Guardabarros", "Cabina", "Otros"] },
  electricidad: { nombre: "Electricidad", piezas: ["Instalación general"] },
};

/** Qué componentes lleva cada tipo de vehículo. */
export const COMPONENTES_POR_TIPO: Record<TipoVehiculo, IdDeComponente[]> = {
  camion: ["motor", "caja", "diferencial", "direccion", "suspension", "frenos", "chasis", "carroceria", "electricidad"],
  semirremolque: ["suspension", "chasis", "carroceria", "electricidad"],
  acoplado: ["suspension", "chasis", "carroceria", "electricidad"],
  montacargas: ["motor", "caja", "chasis", "electricidad"],
};

/**
 * Lo que se cargó ANTES de que existieran Dirección, Suspensión y Frenos: «Barras de dirección» era una pieza de Chasis. Los ítems ya
 * guardados quedan como están (sección «Chasis») y se leen como de Dirección: no se reescribe ningún dato.
 */
const PIEZAS_QUE_CAMBIARON_DE_COMPONENTE: Readonly<Record<string, IdDeComponente>> = {
  "Chasis|Barras de dirección": "direccion",
  // Cabina y Carrocería eran piezas de Chasis: ahora son del componente Carrocería.
  "Chasis|Cabina": "carroceria",
  "Chasis|Carrocería": "carroceria",
};

/** El «sujeto» que marca un ítem como TRABAJO sin pieza (soldadura, herrería): la descripción va en la pieza y la acción guardada es «hecho». */
export const SUJETO_DE_TRABAJO = "Trabajo";
/** La sección de un trabajo que no es de ningún componente. */
export const SECCION_GENERAL = "General";
export const esTrabajo = (item: Pick<ItemHecho, "sujeto">) => item.sujeto === SUJETO_DE_TRABAJO;

/** La «pieza» de un ítem que se refiere a todo el componente (un control general: «revisé la caja y está bien»). */
export const TODO_EL_COMPONENTE = "Todo el componente";
/** La sección donde caen los ítems de frenos y rodaje de cada rueda (ver `seccionesDeService`). */
export const SECCION_DE_RUEDAS = "Frenos y rodaje, por rueda";

/** Los componentes de un vehículo real, sin historia: todo original hasta que el taller cargue lo contrario. */
export function componentesSinHistoria(tipo: TipoVehiculo): Componente[] {
  return COMPONENTES_POR_TIPO[tipo].map((id) => ({
    id,
    nombre: PLANTILLA_DE_COMPONENTES[id].nombre,
    piezas: PLANTILLA_DE_COMPONENTES[id].piezas.map((nombre) => ({ nombre, condicion: "original" as CondicionPieza, alKm: 0, fecha: "", obs: "" })),
    obs: "",
  }));
}

/**
 * El mapa de las piezas que se marcan en las secciones «Filtros» y «Líquidos» de un service (A, B, C, BC, D) al componente al que
 * pertenecen: así un service común ya cargado aparece solo en la pieza que corresponde. Cambiar este mapa cambia dónde se ven.
 */
export const COMPONENTES_DE_LA_PIEZA: Readonly<Record<string, readonly IdDeComponente[]>> = {
  [PIEZA.filtroAceite]: ["motor"],
  [PIEZA.centrifugo]: ["motor"],
  [PIEZA.trampaGasoil]: ["motor"],
  [PIEZA.cartuchoGasoil]: ["motor"],
  [PIEZA.filtroAire]: ["motor"], // lo viejo: un solo filtro de aire
  [PIEZA.filtroAireExterior]: ["motor"],
  [PIEZA.filtroAireInterior]: ["motor"],
  [PIEZA.filtroAgua]: ["motor"],
  [PIEZA.aceiteMotor]: ["motor"],
  [PIEZA.aguaMotor]: ["motor"],
  [PIEZA.filtroCaja]: ["caja"],
  [PIEZA.filtroDiferencial]: ["diferencial"],
  [PIEZA.liquidoCaja]: ["caja"],
  [PIEZA.liquidoDiferencial]: ["diferencial"],
  // La pieza vieja (los services guardados antes de separar los dos aceites) cuenta para los dos.
  [PIEZA.liquidoCajaDiferencial]: ["caja", "diferencial"],
  [PIEZA.filtroCabina]: ["chasis"],
  [PIEZA.filtroAps]: ["chasis"],
  [PIEZA.filtroHidraulico]: ["chasis"],
};

const CAMBIA_LA_CONDICION: readonly AccionHecha[] = ["nuevo", "reparado", "hecho"];

/** ¿Este ítem es de este componente? Por su sección (el nombre del componente) o, en Filtros y Líquidos, por el mapa de piezas. */
export function esDelComponente(item: Pick<ItemHecho, "seccion" | "pieza">, componente: Pick<Componente, "id" | "nombre">, delVehiculo?: readonly Pick<Componente, "id">[]): boolean {
  const queCambio = PIEZAS_QUE_CAMBIARON_DE_COMPONENTE[`${item.seccion}|${item.pieza}`];
  // Sólo si el vehículo tiene el componente nuevo (un remolque no lleva Dirección: ahí la pieza sigue viéndose en Chasis).
  if (queCambio && (!delVehiculo || delVehiculo.some((c) => c.id === queCambio))) return componente.id === queCambio;
  if (item.seccion === SECCION.filtros || item.seccion === SECCION.liquidos) return (COMPONENTES_DE_LA_PIEZA[item.pieza] ?? []).includes(componente.id as IdDeComponente);
  return item.seccion === componente.nombre;
}

interface Entrada extends EntradaDeHistoria {
  /** Lo que se escribió en el ítem; el control suma la observación del service. */
  deControl: boolean;
}

const masReciente = (a: Pick<EntradaDeHistoria, "fecha" | "km">, b: Pick<EntradaDeHistoria, "fecha" | "km">) => b.fecha.localeCompare(a.fecha) || b.km - a.km;

/** Las líneas de historia de un componente, el más reciente primero. */
function entradasDelComponente(componente: Componente, services: readonly Service[], delVehiculo: readonly Componente[]): Entrada[] {
  const entradas: Entrada[] = [];
  for (const s of services) {
    const control = esControl(s.tipos);
    for (const it of s.items) {
      if (!esDelComponente(it, componente, delVehiculo)) continue;
      entradas.push({
        fecha: s.fecha,
        km: s.km,
        accion: it.accion,
        pieza: it.pieza,
        // Lo que se contó del ítem; si no, la observación del service cuando ES la constancia (un control) o la descripción de
        // la reparación suelta (sin tipo, u «otro»). En un service común no se repite en cada pieza.
        obs: it.obs || (control || s.tipos.every((t) => t === "otro") ? s.obs : ""),
        mecanico: s.mecanico,
        serviceDbId: s.dbId,
        deControl: control,
        ...(esTrabajo(it) ? { trabajo: true } : {}),
      });
    }
  }
  return entradas.sort(masReciente);
}

/**
 * Los componentes con lo que dicen los services: cada pieza con su última condición (original, reparada, nueva) y su último
 * control, y cada componente con su historia. Las piezas que no están en la planilla pero sí en algún service (el líquido de la caja,
 * la regulación de válvulas) se suman al componente. Sin services devuelve los mismos componentes (todo original).
 */
export function conHistoria(componentes: readonly Componente[], services: readonly Service[]): Componente[] {
  return componentes.map((c) => {
    const entradas = entradasDelComponente(c, services, componentes);
    if (entradas.length === 0) return c;
    const delControl = (e: Entrada) => ({ fecha: e.fecha, alKm: e.km, obs: e.obs });
    const nombres = [...c.piezas.map((p) => p.nombre)];
    // Las piezas que sólo existen en los services, en el orden en que se hicieron por primera vez.
    // (Un trabajo sin pieza no es una pieza: queda sólo en la historia del componente.)
    for (const e of [...entradas].reverse()) if (!e.trabajo && e.pieza !== TODO_EL_COMPONENTE && !nombres.includes(e.pieza)) nombres.push(e.pieza);

    const piezas: PiezaDeComponente[] = nombres.map((nombre) => {
      const base = c.piezas.find((p) => p.nombre === nombre) ?? { nombre, condicion: "original" as CondicionPieza, alKm: 0, fecha: "", obs: "" };
      const propias = entradas.filter((e) => !e.trabajo && e.pieza === nombre);
      const cambio = propias.find((e) => CAMBIA_LA_CONDICION.includes(e.accion));
      const control = propias.find((e) => e.accion === "revisado");
      return {
        ...base,
        ...(cambio ? { condicion: (cambio.accion === "nuevo" ? "nuevo" : "reparado") as CondicionPieza, alKm: cambio.km, fecha: cambio.fecha, obs: cambio.obs } : {}),
        ...(control ? { ultimoControl: delControl(control) } : {}),
        ...(propias.length > 0 ? { historia: propias } : {}),
      };
    });
    const ultimoControl = entradas.find((e) => e.accion === "revisado");
    return { ...c, piezas, historia: entradas, ...(ultimoControl ? { ultimoControl: delControl(ultimoControl) } : {}) };
  });
}

/** Los componentes de un vehículo con su historia: la plantilla de su tipo más lo que dicen sus services. */
export const componentesConHistoria = (tipo: TipoVehiculo, services: readonly Service[]): Componente[] => conHistoria(componentesSinHistoria(tipo), services);

// ── Frenos y rodaje, rueda por rueda ──

export interface PiezaDeRuedaDeLaBase {
  id: string;
  grupo: GrupoDePieza;
  nombre: string;
  estado: ColorDeVida;
  medida?: MedidaDePieza;
  /** Hace cuántos km (u horas) se la cambió o revisó por última vez. */
  kmDesde: number;
  fecha: string | null;
  obs: string;
  /** Nunca se le cargó nada: no hay de dónde sacar su estado (no se inventa). */
  sinRegistro: boolean;
}

/** "11 mm" / "11,5" → 11 / 11.5; sin número, null. */
export function numeroDeMedida(texto: string | null | undefined): number | null {
  const m = String(texto ?? "").match(/\d+(?:[.,]\d+)?/)?.[0];
  return m ? Number(m.replace(",", ".")) : null;
}

/** El color de una pieza con medida contra su límite (zapatas: mínimo; tambor: máximo), con el mismo margen que la maqueta. */
export function estadoDeMedida(valor: number, limite: number, sentido: "min" | "max"): ColorDeVida {
  const pasado = sentido === "min" ? valor <= limite : valor >= limite;
  const cerca = sentido === "min" ? valor <= limite + 3 : valor >= limite - 0.6;
  return pasado ? "rojo" : cerca ? "ambar" : "verde";
}

/** El color de una pieza sin medida según cuánto de su vida útil lleva desde el último cambio. */
export const estadoPorUsoDeLaPieza = (uso: number): ColorDeVida => (uso >= 0.9 ? "rojo" : uso >= 0.7 ? "ambar" : "verde");

/**
 * Las piezas de una rueda (frenos y rodaje) según los services de VERDAD: el último cambio o arreglo de cada pieza (con su km y su
 * fecha), la última medida cargada y qué tan gastada está. Una pieza que nunca se tocó queda «sin registro», no verde inventado.
 */
export function piezasDeRuedaDeLaBase(v: { km: number; kmSinDato?: boolean; services: readonly Service[] }, numero: number): PiezaDeRuedaDeLaBase[] {
  const sujeto = `Rueda ${numero}`;
  const ordenados = [...v.services].sort(masReciente);
  return PIEZAS_DE_RUEDA.map((p) => {
    const propios: { s: Service; it: ItemHecho }[] = [];
    for (const s of ordenados) for (const it of s.items) if (it.seccion === SECCION_DE_RUEDAS && it.sujeto === sujeto && it.pieza === p.nombre) propios.push({ s, it });
    if (propios.length === 0) return { id: p.id, grupo: p.grupo, nombre: p.nombre, estado: "verde", medida: undefined, kmDesde: 0, fecha: null, obs: "", sinRegistro: true };

    const cambio = propios.find(({ it }) => CAMBIA_LA_CONDICION.includes(it.accion));
    const ultimo = cambio ?? propios[0];
    const kmDesde = Math.max(0, Math.round(v.km - ultimo.s.km));
    const conMedida = p.medida ? propios.find(({ it }) => numeroDeMedida(it.medida) != null) : undefined;
    const valor = conMedida ? numeroDeMedida(conMedida.it.medida) : null;
    // Sin lectura del vehículo no se sabe cuánto anduvo la pieza: si tampoco hay medida, queda «sin registro» (no un verde inventado).
    if (v.kmSinDato && !(p.medida && valor != null)) return { id: p.id, grupo: p.grupo, nombre: p.nombre, estado: "verde", medida: undefined, kmDesde: 0, fecha: ultimo.s.fecha, obs: ultimo.it.obs, sinRegistro: true };
    const medida = p.medida && valor != null ? { ...p.medida, valor } : undefined;
    const estado: ColorDeVida =
      p.medida && valor != null ? estadoDeMedida(valor, p.medida.limite, p.medida.sentido) : cambio ? estadoPorUsoDeLaPieza(kmDesde / p.vida) : "verde";
    return { id: p.id, grupo: p.grupo, nombre: p.nombre, estado, medida, kmDesde, fecha: ultimo.s.fecha, obs: ultimo.it.obs, sinRegistro: false };
  });
}
