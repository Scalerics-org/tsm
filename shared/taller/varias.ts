import { ESTADO_CUBIERTA, claveDelCodigo, normalizarCodigo } from "./cubiertas-db";
import {
  ErrorDePlan,
  MENSAJE_DE_CONCURRENCIA,
  cambioParaPoner,
  posicionValida,
  planearMovimiento,
  type NuevaParaPoner,
  type EstadoParaPlanear,
  type Plan,
  type Visto,
} from "./cubiertas-plan";
import type { MotivoDeBaja } from "./movimientos";

/**
 * "Varias a la vez" (pedido de Raúl del 5/12): sacar varias cubiertas de un vehículo (a stock usada o de baja, con el mismo motivo,
 * fecha y km) y poner otras en las posiciones elegidas, todo en UN solo plan → un solo `db.batch` con el candado de las versiones
 * que se vieron. Si UNA sola cubierta cambió mientras tanto, no se guarda ninguna.
 */

export const MAXIMO_DE_VARIAS = 24;

export interface IntencionDeVarias {
  truck_id: number;
  fecha: string;
  /** Km del tacógrafo del vehículo: el mismo para todas. */
  km: number;
  obs?: string;
  /** Qué se saca: cada cubierta como la vio el usuario, y adónde va (el mismo destino para todas). */
  sacar?: { cubiertas: Visto[]; destino: { tipo: "stock" } | { tipo: "baja"; motivo: MotivoDeBaja } };
  /** Qué se pone y dónde: una del stock (con su versión) o una nueva por posición. */
  poner?: { posicion: number; cubierta?: Visto; nueva?: NuevaParaPoner }[];
}

export function planearVarias(estado: EstadoParaPlanear, v: IntencionDeVarias): Plan {
  const sacar = v.sacar?.cubiertas ?? [];
  const poner = v.poner ?? [];
  if (sacar.length === 0 && poner.length === 0) throw new ErrorDePlan(400, "Marcá al menos una posición.");
  if (sacar.length > MAXIMO_DE_VARIAS || poner.length > MAXIMO_DE_VARIAS) throw new ErrorDePlan(400, `Como mucho ${MAXIMO_DE_VARIAS} posiciones por vez.`);
  const camion = estado.camion(v.truck_id);
  if (!camion) throw new ErrorDePlan(404, "El vehículo no existe.");

  const cambios: Plan["cambios"] = [];
  const vacias: Plan["vacias"] = [];
  const avisos: string[] = [];
  const quedanLibres = new Set<number>();

  const idsSacados = new Set<number>();
  for (const visto of sacar) {
    if (idsSacados.has(visto.id)) throw new ErrorDePlan(400, "Hay una cubierta repetida entre las que se sacan.");
    idsSacados.add(visto.id);
    const fila = estado.cubierta(visto.id);
    if (fila && (fila.estado !== ESTADO_CUBIERTA.enUso || fila.truck_id !== v.truck_id || fila.posicion == null)) throw new ErrorDePlan(409, MENSAJE_DE_CONCURRENCIA);
    const plan = planearMovimiento(estado, { cubierta: visto, km: v.km, fecha: v.fecha, obs: v.obs, destino: (v.sacar as NonNullable<IntencionDeVarias["sacar"]>).destino });
    cambios.push(...plan.cambios);
    avisos.push(...plan.avisos);
    quedanLibres.add(fila?.posicion as number);
  }

  const posicionesUsadas = new Set<number>();
  const stockUsado = new Set<number>();
  const codigos = new Set<string>();
  for (const p of poner) {
    if (posicionesUsadas.has(p.posicion)) throw new ErrorDePlan(400, `La posición ${p.posicion} está repetida.`);
    posicionesUsadas.add(p.posicion);
    if (p.cubierta) {
      if (stockUsado.has(p.cubierta.id)) throw new ErrorDePlan(400, "Hay una cubierta del stock repetida.");
      stockUsado.add(p.cubierta.id);
    }
    const clave = claveDelCodigo(normalizarCodigo(p.nueva?.codigo));
    if (clave != null) {
      if (codigos.has(clave)) throw new ErrorDePlan(400, `El código ${normalizarCodigo(p.nueva?.codigo)} está repetido.`);
      codigos.add(clave);
    }
    posicionValida(estado, v.truck_id, p.posicion);
    const quien = estado.ocupante(v.truck_id, p.posicion);
    if (quien && !quedanLibres.has(p.posicion)) throw new ErrorDePlan(409, `La posición ${p.posicion} ya tiene una cubierta: sacala en el mismo paso o recargá.`);
    if (!quien) vacias.push({ truck_id: v.truck_id, posicion: p.posicion });
    cambios.push(cambioParaPoner(estado, p, v.truck_id, p.posicion, v.fecha, v.km));
  }
  return { cambios, vacias, avisos };
}
