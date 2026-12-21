import { MODELOS } from "./base";
import { PIEZAS_DE_RUEDA, type GrupoDePieza, type MedidaDePieza } from "@shared/taller/piezas-de-rueda";
import type { ItemDeStock } from "@shared/taller/stock-consumibles";
import { COMPONENTES_POR_TIPO as COMPONENTES_DE, PLANTILLA_DE_COMPONENTES as PLANTILLA, componentesSinHistoria, piezasDeRuedaDeLaBase } from "@shared/taller/componentes";
import type { Componente, CondicionPieza, CubiertaEnStock, Estado, PiezaDeComponente, Service, Vehiculo } from "@shared/taller/tipos";

export { componentesSinHistoria };

/**
 * DATOS DE MENTIRA, segunda parte: los componentes (motor, caja…), las piezas de cada rueda (frenos y rodaje) y
 * el stock. Todo sale de cuentas determinísticas sobre los km del vehículo, así no cambia entre una carga y otra.
 */

/** Un número entre 0 y 1 que depende sólo del texto: el mismo texto da siempre el mismo número. */
function azar(semilla: string): number {
  let h = 2166136261;
  for (let i = 0; i < semilla.length; i++) {
    h ^= semilla.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10_000) / 10_000;
}

function sumarDias(dia: string, dias: number): string {
  const f = new Date(`${dia}T12:00:00Z`);
  f.setUTCDate(f.getUTCDate() + Math.round(dias));
  return f.toISOString().slice(0, 10);
}

/**
 * El día en que, a ese ritmo, el vehículo tenía `km` menos, o `null` si no se puede saber. Un camión que viene de la base
 * no sabe cuánto anda por día (`kmPorDia = 0`): dividir por ese cero daba Infinity, una fecha inválida, y `toISOString`
 * tiraba RangeError al abrir la ficha de una cubierta. Igual que `proximoService`: sin km por día no se inventa una fecha.
 */
function fechaHaceKm(hoy: string, km: number, kmPorDia: number): string | null {
  if (!(kmPorDia > 0) || !Number.isFinite(km)) return null;
  return sumarDias(hoy, -km / kmPorDia);
}

// ── Componentes ──
// La plantilla de componentes vive en shared (`shared/taller/componentes.ts`): acá sólo se inventa la historia de los ejemplos.
const OBS_PIEZA = [
  "",
  "",
  "Se cambió por desgaste.",
  "Reparado en el taller de la calle.",
  "Repuesto original.",
  "",
  "Quedó pendiente revisar.",
];

export function componentesDe(v: Pick<Vehiculo, "patente" | "tipo" | "km" | "kmPorDia">, hoy: string): Componente[] {
  return COMPONENTES_DE[v.tipo].map((id) => {
    const molde = PLANTILLA[id];
    const piezas: PiezaDeComponente[] = molde.piezas.map((nombre, i) => {
      const r = azar(`${v.patente}-${id}-${i}`);
      const condicion: CondicionPieza = r < 0.4 ? "original" : r < 0.72 ? "reparado" : "nuevo";
      const alKm = condicion === "original" ? 0 : Math.round((v.km * (0.25 + 0.7 * azar(`${v.patente}-${id}-${i}-km`))) / 100) * 100;
      return {
        nombre,
        condicion,
        alKm,
        fecha: condicion === "original" ? "" : (fechaHaceKm(hoy, v.km - alKm, v.kmPorDia) ?? ""),
        obs: condicion === "original" ? "" : OBS_PIEZA[Math.floor(azar(`${v.patente}-${id}-${i}-o`) * OBS_PIEZA.length)],
      };
    });
    return {
      id,
      nombre: molde.nombre,
      piezas,
      obs: id === "electricidad" ? "Luces traseras con falso contacto, se revisa en el próximo service." : "",
    };
  });
}

// ── Piezas de cada rueda: frenos y rodaje ──
export type { GrupoDePieza } from "@shared/taller/piezas-de-rueda";

export interface PiezaDeRueda {
  id: string;
  grupo: GrupoDePieza;
  nombre: string;
  estado: Estado;
  /** Una medida que se controla con calibre, si la pieza la tiene. */
  medida?: MedidaDePieza;
  /** Hace cuántos km (o horas) se la cambió o revisó. */
  kmDesde: number;
  /** El día aproximado; `null` si no se sabe cuánto anda por día el vehículo (los camiones reales). */
  fecha: string | null;
  obs: string;
  /** Nunca se le cargó nada (sólo en los vehículos de la base): no hay de dónde sacar su estado. */
  sinRegistro?: boolean;
}

const OBS_RUEDA: Record<string, string> = {
  reten: "Transpira un poco de grasa.",
  rulemanes: "Con juego, mirar en el próximo service.",
  zapatas: "",
  tambor: "Rayado, se rectificó.",
};

/** El estado de una pieza según cuánto de su vida útil (de ejemplo) lleva. */
const estadoPorUso = (uso: number): Estado => (uso >= 0.9 ? "rojo" : uso >= 0.7 ? "ambar" : "verde");

/**
 * Las piezas de una rueda. Un vehículo de la base (con `id`) las saca de sus services de verdad; sin nada cargado, una pieza queda
 * «sin registro» en vez de verde inventado. Los vehículos de ejemplo siguen con la cuenta de mentira.
 */
export function piezasDeRueda(v: Pick<Vehiculo, "patente" | "km" | "kmSinDato" | "kmPorDia"> & { id?: number; services?: readonly Service[] }, numero: number, hoy: string): PiezaDeRueda[] {
  if (v.id != null) return piezasDeRuedaDeLaBase({ km: v.km, kmSinDato: v.kmSinDato, services: v.services ?? [] }, numero);
  return PIEZAS_DE_RUEDA.map((p) => {
    const uso = 0.12 + 0.95 * azar(`${v.patente}-${numero}-${p.id}`);
    const kmDesde = Math.min(v.km, Math.round((p.vida * uso) / 100) * 100);
    let medida: PiezaDeRueda["medida"];
    let estado = estadoPorUso(uso);
    if (p.medida) {
      // Zapatas: 18 mm nuevas, 5 de mínimo. Tambor: 420 mm nominal, 422 de máximo.
      const valor =
        p.medida.sentido === "min" ? Math.round((18 - 13.4 * Math.min(1, uso)) * 10) / 10 : Math.round((420 + 2.4 * Math.min(1, uso)) * 10) / 10;
      medida = { ...p.medida, valor };
      const pasado = p.medida.sentido === "min" ? valor <= p.medida.limite : valor >= p.medida.limite;
      const cerca = p.medida.sentido === "min" ? valor <= p.medida.limite + 3 : valor >= p.medida.limite - 0.6;
      estado = pasado ? "rojo" : cerca ? "ambar" : "verde";
    }
    return {
      id: p.id,
      grupo: p.grupo,
      nombre: p.nombre,
      estado,
      medida,
      kmDesde,
      fecha: fechaHaceKm(hoy, kmDesde, v.kmPorDia),
      obs: estado === "verde" ? "" : (OBS_RUEDA[p.id] ?? ""),
    };
  });
}

// ── Stock ──

export const CUBIERTAS_EN_STOCK: CubiertaEnStock[] = [
  { codigo: "N-0101", modeloId: "r269", estado: "nueva", obs: "" },
  { codigo: "N-0102", modeloId: "r269", estado: "nueva", obs: "" },
  { codigo: "N-0103", modeloId: "multi", estado: "nueva", obs: "" },
  { codigo: "N-0104", modeloId: "multi", estado: "nueva", obs: "" },
  { codigo: "N-0105", modeloId: "multi", estado: "nueva", obs: "Llegó con un golpe en el costado, reclamar." },
  { codigo: "N-0106", modeloId: "fr85", estado: "nueva", obs: "" },
  { codigo: "N-0107", modeloId: "kmax", estado: "nueva", obs: "" },
  { codigo: "N-0108", modeloId: "kmax", estado: "nueva", obs: "" },
  { codigo: "U-0211", modeloId: "multi", estado: "usada", obs: "Salió de GTP 4383 con 71.000 km. Sirve para acoplado." },
  { codigo: "U-0212", modeloId: "multi", estado: "usada", obs: "Salió de GTP 4383 con 69.500 km." },
  { codigo: "U-0213", modeloId: "r269", estado: "usada", obs: "Para reencauchar." },
  { codigo: "U-0214", modeloId: "fr85", estado: "usada", obs: "Con 38.000 km, se sacó por un pinchazo." },
  { codigo: "U-0215", modeloId: "kmax", estado: "usada", obs: "Para reencauchar." },
  { codigo: "U-0216", modeloId: "r269", estado: "usada", obs: "Con 52.000 km, de auxilio." },
];

/** Los aceites y líquidos del depósito de ejemplo: cada tipo con la compra con la que entró. */
export const ACEITES_DE_EJEMPLO: ItemDeStock[] = [
  { id: "ac-aceite-motor", nombre: "Aceite de motor", tipo: "", unidad: "L", movimientos: [{ id: "ac-aceite-motor-1", fecha: "2026-09-01", cantidad: 200, obs: "Tambor" }] },
  { id: "ac-liquido-caja", nombre: "Líquido de caja y diferencial", tipo: "", unidad: "L", movimientos: [{ id: "ac-liquido-caja-1", fecha: "2026-09-01", cantidad: 20, obs: "" }] },
  { id: "ac-agua-motor", nombre: "Agua del motor", tipo: "", unidad: "L", movimientos: [{ id: "ac-agua-motor-1", fecha: "2026-09-01", cantidad: 15, obs: "" }] },
];

/** Los filtros del depósito de ejemplo: cada modelo, con su tipo y las unidades que hay. */
export const FILTROS_DE_EJEMPLO: ItemDeStock[] = [
  { id: "fi-HF607", nombre: "HF607", tipo: "hidráulico", unidad: "u", movimientos: [{ id: "fi-HF607-1", fecha: "2026-09-15", cantidad: 5, obs: "" }] },
  { id: "fi-LF3000", nombre: "LF3000", tipo: "aceite de motor", unidad: "u", movimientos: [{ id: "fi-LF3000-1", fecha: "2026-09-15", cantidad: 3, obs: "" }] },
  { id: "fi-FF5052", nombre: "FF5052", tipo: "combustible", unidad: "u", movimientos: [{ id: "fi-FF5052-1", fecha: "2026-09-15", cantidad: 6, obs: "" }] },
  { id: "fi-AF25550", nombre: "AF25550", tipo: "aire", unidad: "u", movimientos: [{ id: "fi-AF25550-1", fecha: "2026-09-15", cantidad: 2, obs: "" }] },
];

export const nombreDelModelo = (id: string) => MODELOS[id]?.nombre ?? id;

/** "Modelo · medida", y sólo "Modelo" si el modelo no tiene medida cargada (nada de un "·" suelto). */
export const nombreYMedida = (nombre: string, medida?: string | null) => (medida ? `${nombre} · ${medida}` : nombre);
