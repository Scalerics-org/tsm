import { useSyncExternalStore } from "react";
import { ApiError, api } from "../../lib/api";
import { MODELOS } from "./base";
import { instantaneaDeServices } from "./services-api";
import { etiquetaParaElRecorrido } from "@shared/taller/service-cubiertas";
import type { CubiertaConRecorrido, FilaDeTramo } from "@shared/taller/cubiertas-db";
import { TEXTO_DE_BAJA, type CubiertaBaja, type MotivoDeBaja } from "@shared/taller/movimientos";
import type { Cubierta, CubiertaEnStock, PuestaAnterior, Tramo, Vehiculo } from "@shared/taller/tipos";

/**
 * Las cubiertas del Taller, que viven en la base (migración 0062). Esto es el almacén del navegador: trae los modelos y las
 * cubiertas con su recorrido, las pasa a la forma que dibujan las pantallas, y manda cada cambio como una INTENCIÓN al
 * servidor (nunca el resultado: el servidor recalcula todo y, si otra persona se adelantó, contesta 409).
 */

export interface ModeloDeLaBase {
  id: number;
  nombre: string;
  medida: string;
  activo: number;
  /** El último precio de compra del modelo (US$), de referencia. */
  precio_usd: number | null;
}

export interface EstadoDeCubiertas {
  /** Ya llegó lo de la base (aunque no haya ninguna cubierta). */
  listo: boolean;
  error: string | null;
  modelos: ModeloDeLaBase[];
  cubiertas: CubiertaConRecorrido[];
  /** La patente de cada camión, para nombrar los lugares del recorrido. */
  patentes: ReadonlyMap<number, string>;
}

let estado: EstadoDeCubiertas = { listo: false, error: null, modelos: [], cubiertas: [], patentes: new Map() };
const oyentes = new Set<() => void>();

function poner(nuevo: Partial<EstadoDeCubiertas>): void {
  estado = { ...estado, ...nuevo };
  if (nuevo.modelos) {
    for (const k of Object.keys(MODELOS)) delete MODELOS[k];
    for (const m of estado.modelos) MODELOS[String(m.id)] = { id: String(m.id), nombre: m.nombre, medida: m.medida };
  }
  oyentes.forEach((f) => f());
}

export const suscribirCubiertas = (f: () => void) => {
  oyentes.add(f);
  return () => void oyentes.delete(f);
};
export const instantaneaDeCubiertas = () => estado;

/** Lo que cargó el almacén, en un componente. */
export function useCubiertas(): EstadoDeCubiertas {
  // El tercer argumento permite dibujar en el servidor (los tests renderizan a texto): ahí no hay base y se usa lo que haya.
  return useSyncExternalStore(suscribirCubiertas, instantaneaDeCubiertas, instantaneaDeCubiertas);
}

/** Los modelos que se pueden elegir (los dados de baja no). */
export function useModelosActivos(): ModeloDeLaBase[] {
  return useCubiertas().modelos.filter((m) => m.activo === 1);
}

/** El precio de referencia de un modelo, como se escribe en un casillero ("300" o "300,5"); vacío si no tiene. */
export const precioDeReferencia = (modeloId: string | number, modelos: readonly ModeloDeLaBase[] = estado.modelos): string => {
  const p = modelos.find((m) => String(m.id) === String(modeloId))?.precio_usd;
  return p == null ? "" : String(p).replace(".", ",");
};

/** El id (en texto) del primer modelo que se puede elegir: con lo que arrancan los selectores. */
export const primerModeloActivo = (): string => String(estado.modelos.find((m) => m.activo === 1)?.id ?? "");

/** La patente de cada camión, que llega con la flota. */
export function registrarPatentes(flota: readonly Pick<Vehiculo, "id" | "patente">[]): void {
  const mapa = new Map<number, string>();
  for (const v of flota) if (v.id != null) mapa.set(v.id, v.patente);
  poner({ patentes: mapa });
}

/** Trae los modelos y las cubiertas. Si falla, lo dice sin borrar lo que ya había. */
export async function recargarCubiertas(): Promise<void> {
  try {
    const [modelos, cubiertas] = await Promise.all([api.get<ModeloDeLaBase[]>("/taller/modelos"), api.get<CubiertaConRecorrido[]>("/taller/cubiertas")]);
    poner({ listo: true, error: null, modelos, cubiertas });
  } catch (e) {
    poner({ error: e instanceof ApiError ? e.message : "No se pudieron cargar las cubiertas.", listo: estado.listo });
  }
}

// ── De la base a lo que dibujan las pantallas ──

const patenteDe = (e: EstadoDeCubiertas, truckId: number | null) => (truckId == null ? "" : (e.patentes.get(truckId) ?? `vehículo ${truckId}`));

/**
 * «A+R del 04/12» para el service con ese id; sin tipos, «del 04/12». Si la lista de services todavía no llegó (o ese service ya no
 * está), se usa la fecha del propio movimiento, que es la del service: «del 04/12».
 */
function nombreDelService(id: number | null | undefined, fechaDelMovimiento?: string): string | undefined {
  if (id == null) return undefined;
  const s = instantaneaDeServices().services.find((x) => x.id === id);
  if (s) return etiquetaParaElRecorrido(s.tipos ? s.tipos.split(",") : [], s.fecha);
  return fechaDelMovimiento ? etiquetaParaElRecorrido([], fechaDelMovimiento) : "un service";
}

function tramoDePantalla(e: EstadoDeCubiertas, t: FilaDeTramo): Tramo {
  const service = nombreDelService(t.service_cierra_id, t.hasta ?? undefined);
  if (t.truck_id == null) return { tipo: "stock", desde: t.desde, hasta: t.hasta ?? "", service };
  return {
    tipo: "vehiculo",
    patente: patenteDe(e, t.truck_id),
    posicion: t.posicion ?? 0,
    desde: t.desde,
    // Un km que la base no tiene NO es 0: el tramo queda marcado y no suma ni se muestra con número.
    kmDesde: t.km_desde ?? 0,
    hasta: t.hasta ?? "",
    kmHasta: t.km_hasta ?? 0,
    ...(t.km_desde == null || t.km_hasta == null ? { kmSinDato: true } : {}),
    service,
    colorAlSalir: t.color_al_salir ?? undefined,
  };
}

const cerrados = (c: CubiertaConRecorrido) => c.tramos.filter((t) => t.hasta != null);

/** Las puestas anteriores en un lugar (camión y posición): otras cubiertas que estuvieron ahí, la más reciente primero. */
function puestasAnteriores(e: EstadoDeCubiertas, truckId: number, posicion: number, salvo?: number): PuestaAnterior[] {
  const lista: (PuestaAnterior & { orden: string })[] = [];
  for (const c of e.cubiertas) {
    if (c.id === salvo) continue;
    for (const t of cerrados(c)) {
      if (t.truck_id !== truckId || t.posicion !== posicion) continue;
      lista.push({
        codigo: c.codigo ?? "Sin código",
        modeloId: String(c.modelo_id),
        desde: t.desde,
        hasta: t.hasta as string,
        kmRecorridos: t.km_desde != null && t.km_hasta != null ? Math.max(0, Math.round(t.km_hasta - t.km_desde)) : null,
        motivo: t.motivo ?? "",
        orden: `${t.hasta}-${String(t.id).padStart(9, "0")}`,
      });
    }
  }
  return lista.sort((a, b) => b.orden.localeCompare(a.orden)).map(({ orden: _o, ...resto }) => resto);
}

const balanceosDePantalla = (c: CubiertaConRecorrido) => c.balanceos.map((b) => ({ fecha: b.fecha, km: b.km ?? null, service: nombreDelService(b.service_id, b.fecha) }));

/** El vehículo con las cubiertas que la base dice que tiene colocadas (y el historial de las posiciones vacías). */
export function conLasCubiertasDeLaBase(v: Vehiculo, e: EstadoDeCubiertas = estado): Vehiculo {
  if (v.id == null || !v.disposicion) return v;
  const camionId = v.id;
  const colocadas: Cubierta[] = e.cubiertas
    .filter((c) => c.estado === "en_uso" && c.truck_id === camionId && c.posicion != null)
    .map((c) => ({
      id: c.id,
      version: c.version,
      uid: String(c.id),
      numero: c.posicion as number,
      codigo: c.codigo ?? undefined,
      precioUsd: c.precio_usd ?? undefined,
      kmPrevios: c.km_previos ?? 0,
      modeloId: String(c.modelo_id),
      fecha: c.fecha_colocacion ?? "",
      kmInicial: c.km_inicial ?? 0,
      ...(c.km_inicial == null ? { kmInicialSinDato: true } : {}),
      obs: c.obs,
      anteriores: puestasAnteriores(e, camionId, c.posicion as number, c.id),
      // Los tramos que ya terminaron: el de hoy se deduce de dónde está.
      historial: cerrados(c).map((t) => tramoDePantalla(e, t)),
      balanceos: balanceosDePantalla(c),
    }))
    .sort((a, b) => a.numero - b.numero);
  const vacias: Record<number, PuestaAnterior[]> = {};
  const ocupadas = new Set(colocadas.map((c) => c.numero));
  const posicionesConHistoria = new Set(
    e.cubiertas.flatMap((c) => cerrados(c).filter((t) => t.truck_id === camionId && t.posicion != null).map((t) => t.posicion as number)),
  );
  for (const n of posicionesConHistoria) if (!ocupadas.has(n)) vacias[n] = puestasAnteriores(e, camionId, n);
  return { ...v, cubiertas: colocadas, vacias };
}

/** Las cubiertas que están en el stock (nuevas y usadas). */
export function stockDePantalla(e: EstadoDeCubiertas): CubiertaEnStock[] {
  return e.cubiertas
    .filter((c) => c.estado === "stock_nueva" || c.estado === "stock_usada")
    .map((c) => ({
      id: c.id,
      version: c.version,
      uid: String(c.id),
      codigo: c.codigo ?? "",
      precioUsd: c.precio_usd ?? undefined,
      kmPrevios: c.km_previos ?? 0,
      color: c.color,
      modeloId: String(c.modelo_id),
      estado: c.estado === "stock_nueva" ? ("nueva" as const) : ("usada" as const),
      obs: c.obs,
      desde: c.comprada_el ?? cerrados(c).at(-1)?.hasta ?? c.tramos.at(-1)?.desde ?? undefined,
      proveedor: c.proveedor ?? undefined,
      historial: cerrados(c).map((t) => tramoDePantalla(e, t)),
      balanceos: balanceosDePantalla(c),
    }));
}

/** Las cubiertas dadas de baja, la más reciente primero. */
export function bajasDePantalla(e: EstadoDeCubiertas): CubiertaBaja[] {
  return e.cubiertas
    .filter((c) => c.estado === "baja")
    .map((c) => {
      const ultimaEnVehiculo = [...c.tramos].reverse().find((t) => t.truck_id != null);
      const motivo = TEXTO_DE_BAJA[c.motivo_baja as MotivoDeBaja] ?? c.motivo_baja ?? "";
      // El tramo guarda "Motivo · nota": en pantalla el motivo ya va aparte, acá queda sólo lo que anotó el usuario.
      const nota = (ultimaEnVehiculo?.motivo ?? "").replace(motivo, "").replace(/^\s*·\s*/, "").trim();
      return {
        id: c.id,
        version: c.version,
        uid: String(c.id),
        codigo: c.codigo ?? undefined,
        precioUsd: c.precio_usd ?? undefined,
        kmPrevios: c.km_previos ?? 0,
        modeloId: String(c.modelo_id),
        fecha: c.fecha_baja ?? "",
        patente: patenteDe(e, ultimaEnVehiculo?.truck_id ?? null) || "—",
        posicion: ultimaEnVehiculo?.posicion ?? 0,
        km: c.km_recorridos,
        motivo,
        obs: nota,
        historial: c.tramos.map((t) => tramoDePantalla(e, t)),
        balanceos: balanceosDePantalla(c),
      };
    })
    .sort((a, b) => b.fecha.localeCompare(a.fecha));
}

export const useStock = (): CubiertaEnStock[] => stockDePantalla(useCubiertas());
export const useBajas = (): CubiertaBaja[] => bajasDePantalla(useCubiertas());

// ── De la pantalla a la base: cada cambio es una intención ──

export interface Visto {
  id: number;
  version: number;
}

/** Lo que contestan las escrituras: las cosas dudosas que no frenaron nada. */
interface RespuestaDeEscritura {
  avisos?: string[];
}

/** Manda un cambio y recarga. Si otra persona se adelantó (409), recarga igual para que la pantalla muestre lo nuevo. */
async function escribir(hacer: () => Promise<RespuestaDeEscritura | undefined>): Promise<string[]> {
  try {
    const r = await hacer();
    await recargarCubiertas();
    return r?.avisos ?? [];
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) await recargarCubiertas();
    throw e;
  }
}

export type Reemplazo = { tipo: "vacia" } | { tipo: "stock"; cubierta: Visto } | { tipo: "manual"; modelo_id: number; codigo?: string };

export type DestinoDelMovimiento =
  | { tipo: "stock" }
  | { tipo: "baja"; motivo: MotivoDeBaja }
  | {
      tipo: "mover";
      truck_id: number;
      posicion: number;
      ocupante: Visto | null;
      ocupada?: "intercambio" | "stock" | { baja: MotivoDeBaja };
    };

export const moverCubierta = (p: { cubierta: Visto; fecha: string; km: number; obs: string; destino: DestinoDelMovimiento; reemplazo?: Reemplazo }) =>
  escribir(() => {
    const { destino, ...resto } = p;
    if (destino.tipo === "stock") return api.post("/taller/cubiertas/sacar", resto);
    if (destino.tipo === "baja") return api.post("/taller/cubiertas/baja", { ...resto, motivo: destino.motivo });
    return api.post("/taller/cubiertas/mover", { ...resto, destino });
  });

export const ponerCubierta = (p: { truck_id: number; posicion: number; fecha: string; km: number; cubierta?: Visto; nueva?: { modelo_id: number; codigo?: string; obs?: string; precio_usd?: number | null; km_previos?: number } }) =>
  escribir(() => api.post("/taller/cubiertas/poner", p));

/** Sacar varias de un vehículo y poner otras en las posiciones elegidas: un solo pedido, un solo paso en el servidor (o no se guarda nada). */
export const variasALaVez = (p: {
  truck_id: number;
  fecha: string;
  km: number;
  obs?: string;
  sacar?: { cubiertas: Visto[]; destino: { tipo: "stock" } | { tipo: "baja"; motivo: MotivoDeBaja } };
  poner?: { posicion: number; cubierta?: Visto; nueva?: { modelo_id: number; codigo?: string; obs?: string; precio_usd?: number | null; km_previos?: number } }[];
}) => escribir(() => api.post("/taller/cubiertas/varias", p));

export const rotarCubiertas = (p: { truck_id: number; a: Visto; b: Visto; fecha: string; km: number }) => escribir(() => api.post("/taller/cubiertas/rotar", p));

export const registrarBalanceo = (cubiertaId: number, fecha: string) => escribir(() => api.post(`/taller/cubiertas/${cubiertaId}/balanceos`, { fecha }));

export const comprarCubiertas = (p: { modelo_id: number; fecha: string; proveedor: string; estado: "nueva" | "usada"; obs: string; codigos: (string | null)[]; precio_usd?: number | null; km_previos?: number }) =>
  escribir(() => api.post("/taller/cubiertas/compras", p));

export const editarCubierta = (id: number, cambios: { version: number; codigo?: string; modelo_id?: number; obs?: string; proveedor?: string; comprada_el?: string; precio_usd?: number | null; km_previos?: number; estado?: "stock_nueva" | "stock_usada" }) =>
  escribir(() => api.patch(`/taller/cubiertas/${id}`, cambios));

/** Corrige la fecha y el km de un tramo del recorrido. Devuelve los avisos del servidor (cosas dudosas que no frenaron nada). */
export const corregirTramo = (cubiertaId: number, tramoId: number, cambios: { version: number; desde: string; km_desde?: number; hasta?: string; km_hasta?: number }) =>
  escribir(() => api.patch(`/taller/cubiertas/${cubiertaId}/tramos/${tramoId}`, cambios));

/** Deshace una carga que no tuvo más historia que su puesta: la cubierta se borra, o vuelve al stock. */
export const deshacerCarga = (v: Visto) => escribir(() => api.del(`/taller/cubiertas/${v.id}/carga?version=${v.version}`));

export const eliminarCubiertaDeStock = (v: Visto) => escribir(() => api.del(`/taller/cubiertas/${v.id}?version=${v.version}`));

export const crearModelo = (nombre: string, medida: string, precio_usd: number | null = null) => escribir(() => api.post("/taller/modelos", { nombre, medida, precio_usd }));
export const editarModelo = (id: number, cambios: { nombre?: string; medida?: string; activo?: boolean; precio_usd?: number | null }) => escribir(() => api.patch(`/taller/modelos/${id}`, cambios));

/** El `Visto` de una cubierta de pantalla (ya cargada desde la base). */
export const vistoDe = (c: Pick<Cubierta, "id" | "version">): Visto | null => (c.id != null && c.version != null ? { id: c.id, version: c.version } : null);
