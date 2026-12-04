import { useSyncExternalStore } from "react";
import { ACEITES_DE_EJEMPLO, FILTROS_DE_EJEMPLO } from "./datos-extra";
import { posiciones } from "@shared/taller/disposicion";
import { descontar, esItemDeStock, type ConsumoDeStock, type ItemDeStock } from "@shared/taller/stock-consumibles";
import { marcaNueva, marcasSegunTipos, type Marca, type Marcas, type SeccionDeService } from "@shared/taller/servicio";
import { PIEZA, SECCION, flujoDeCubiertas, itemsDeLosTipos } from "@shared/taller/tipos-de-service";
import type { AccionHecha, ItemHecho, Service, TipoService, Vehiculo } from "@shared/taller/tipos";
import { conLasCubiertasDeLaBase, instantaneaDeCubiertas, suscribirCubiertas } from "./cubiertas-api";
import { conLosServicesDeLaBase, instantaneaDeServices, suscribirServices } from "./services-api";

/**
 * Todo lo del "Nuevo service": qué se puede marcar (el catálogo, por sección), cómo se busca una pieza en el
 * historial y dónde se guardan, sólo mientras la maqueta está abierta, los services que se cargan.
 */

/** Un service ya armado de ejemplo para `?demo=1`: A + D + R, más un par de reparaciones sueltas. */
export const TIPOS_DEL_EJEMPLO: TipoService[] = ["A", "D", "R"];
export function marcasDeEjemplo(v: Vehiculo, secciones: SeccionDeService[]): Marcas {
  const m = marcasSegunTipos(secciones, [], TIPOS_DEL_EJEMPLO, {});
  const pon = (seccion: string, sujeto: string, pieza: string, parcial: Partial<Marca>) => {
    m[`${seccion}|${sujeto}|${pieza}`] = marcaNueva(parcial);
  };
  pon(SECCION.filtros, "", PIEZA.filtroAire, { accion: "nuevo", obs: "Estaba muy sucio." });
  pon("Motor", "", "Alternador", { accion: "reparado", obs: "Rebobinado en el taller de la calle." });
  pon("Frenos y rodaje, por rueda", "Rueda 4", "Zapatas / cintas", { accion: "nuevo", medida: "18" });
  if (v.disposicion) {
    // La R del ejemplo: la cubierta 3 pasa a la posición 4 (y la 4, a la 3).
    pon(SECCION.cubiertas, "Posición 3", `Cubierta 3 · ${posiciones(v.disposicion)[2]?.nombre ?? ""}`, { accion: "revisado", rotaA: "4" });
  }
  return m;
}


// ── Lo cargado en la maqueta: se guarda en este navegador (localStorage) y se puede borrar ──
// Las CUBIERTAS ya no están acá: viven en la base (ver `cubiertas-api.ts`). Lo que sigue en la maqueta son los services y el
// stock de aceites y filtros, hasta sus fases.
interface Guardado {
  services: Record<string, Service[]>;
  /** Cuántas cosas se tocaron en aceites y filtros (para el contador del botón de volver al ejemplo). */
  movimientos: number;
  /** Los aceites y líquidos del depósito, cada tipo con sus compras y usos. */
  aceites: ItemDeStock[];
  /** Los filtros del depósito, cada modelo con sus compras y usos. */
  filtros: ItemDeStock[];
  /** Los ids de los services de la maqueta que ya se pasaron al sistema (no se borran solos). */
  pasados: string[];
}
const VACIO: Guardado = {
  services: {},
  movimientos: 0,
  aceites: ACEITES_DE_EJEMPLO,
  filtros: FILTROS_DE_EJEMPLO,
  pasados: [],
};
// v5: aceites y filtros pasan a ser ítems con sus movimientos (compras y usos). Lo guardado con la forma de v4 no se lee.
const CLAVE = "tsm-taller-maqueta-v5";

/** Lo que la maqueta tenía guardado de cubiertas y que se descarta al pasar a la base (decisión 7 del plan). */
export interface DescarteDeLaMaqueta {
  cubiertas: number;
  stock: number;
  bajas: number;
}

/** Cuántas cubiertas de la maqueta había en un guardado viejo; `null` si no había nada de cubiertas. */
function loQueSeDescarta(j: Record<string, unknown>): DescarteDeLaMaqueta | null {
  const largo = (x: unknown) => (Array.isArray(x) ? x.length : 0);
  const cubiertas =
    j.cubiertas && typeof j.cubiertas === "object" ? Object.values(j.cubiertas as Record<string, unknown>).reduce<number>((n, l) => n + largo(l), 0) : 0;
  const stock = largo(j.stockUsadas) + largo(j.stockQuitadas);
  const bajas = largo(j.bajas);
  return cubiertas + stock + bajas > 0 ? { cubiertas, stock, bajas } : null;
}

/** Las claves de cubiertas de la maqueta vieja: se borran del navegador la primera vez. */
const CLAVES_DE_CUBIERTAS = ["cubiertas", "stockUsadas", "stockQuitadas", "bajas", "vacias", "tipos"] as const;

let avisoDeDescarte: DescarteDeLaMaqueta | null = null;

/** Lee lo guardado. Si no se puede (sin permiso, vacío o roto) la maqueta sigue con los datos de ejemplo. */
function leer(): Guardado {
  try {
    const raw = window.localStorage.getItem(CLAVE);
    if (!raw) return VACIO;
    const j = JSON.parse(raw) as Record<string, unknown> & Partial<Guardado>;
    const resultado: Guardado = {
      services: j.services && typeof j.services === "object" ? j.services : {},
      movimientos: typeof j.movimientos === "number" ? j.movimientos : 0,
      aceites: Array.isArray(j.aceites) ? j.aceites.filter(esItemDeStock) : ACEITES_DE_EJEMPLO,
      filtros: Array.isArray(j.filtros) ? j.filtros.filter(esItemDeStock) : FILTROS_DE_EJEMPLO,
      pasados: Array.isArray(j.pasados) ? j.pasados.filter((x): x is string => typeof x === "string") : [],
    };
    // Las cubiertas pasaron a la base: lo que la maqueta tenía guardado no se migra. Se avisa una vez y se borra del navegador.
    if (CLAVES_DE_CUBIERTAS.some((k) => k in j)) {
      avisoDeDescarte = loQueSeDescarta(j);
      try {
        window.localStorage.setItem(CLAVE, JSON.stringify(resultado));
      } catch {
        /* sin almacenamiento: el aviso se muestra igual y no queda nada que borrar */
      }
    }
    return resultado;
  } catch {
    return VACIO;
  }
}

let guardado: Guardado = leer();
const oyentes = new Set<() => void>();
const avisar = () => oyentes.forEach((f) => f());

/** Escribe sin romper nada si el navegador no deja (modo privado, cuota llena): lo cargado vive sólo en pantalla. */
function persistir(): void {
  try {
    window.localStorage.setItem(CLAVE, JSON.stringify(guardado));
  } catch {
    /* sin almacenamiento: la maqueta sigue andando, sólo no recuerda */
  }
}

const suscribir = (f: () => void) => {
  oyentes.add(f);
  return () => void oyentes.delete(f);
};
const instantanea = () => guardado;
const instantaneaDelAviso = () => avisoDeDescarte;

/** Lo que la maqueta descartó de las cubiertas, para avisarlo una sola vez (`null`: nada que avisar). */
export function useAvisoDeDescarte(): { descarte: DescarteDeLaMaqueta | null; entendido: () => void } {
  const descarte = useSyncExternalStore(suscribir, instantaneaDelAviso);
  return {
    descarte,
    entendido: () => {
      avisoDeDescarte = null;
      avisar();
    },
  };
}

const nuevoId = () => `c-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/**
 * Guarda un service en la maqueta. Los aceites y filtros que marcó salen del depósito: cada consumo queda como un uso con el
 * service, el vehículo y la fecha. NO mueve cubiertas: eso se hace desde la cubierta, en la base.
 */
export function guardarService(v: Vehiculo, s: Service, consumos: ConsumoDeStock[] = []): void {
  const uso = { patente: v.patente, servicio: s.id, fecha: s.fecha };
  guardado = {
    ...guardado,
    services: { ...guardado.services, [v.patente]: [s, ...(guardado.services[v.patente] ?? [])] },
    aceites: descontar(guardado.aceites, consumos.filter((c) => c.de === "aceite"), uso, nuevoId),
    filtros: descontar(guardado.filtros, consumos.filter((c) => c.de === "filtro"), uso, nuevoId),
  };
  persistir();
  avisar();
}

/** Cambia los aceites o los filtros del depósito (altas, compras, ediciones y eliminaciones salen de la pantalla de Stock). */
export function cambiarConsumibles(cambio: { aceites?: ItemDeStock[]; filtros?: ItemDeStock[] }): void {
  guardado = { ...guardado, ...cambio, movimientos: guardado.movimientos + 1 };
  persistir();
  avisar();
}

/** Los aceites y líquidos del depósito, con sus compras y usos. */
export function useAceites(): ItemDeStock[] {
  return useSyncExternalStore(suscribir, instantanea).aceites;
}

/** Los filtros del depósito, con sus compras y usos. */
export function useFiltros(): ItemDeStock[] {
  return useSyncExternalStore(suscribir, instantanea).filtros;
}

/** "Volver a los datos de ejemplo": borra lo cargado (services, aceites y filtros), también del navegador. */
export function volverALosDatosDeEjemplo(): void {
  guardado = VACIO;
  try {
    window.localStorage.removeItem(CLAVE);
  } catch {
    /* nada que borrar */
  }
  avisar();
}

/** Cuántas cosas se cargaron (para saber si hay algo que borrar). */
export const cuantoSeCargo = (g: Guardado) => Object.values(g.services).reduce((n, l) => n + l.length, 0) + g.movimientos;

// Los camiones de la base traen sus services de la base. Los vehículos de ejemplo (el montacargas) siguen con los de la maqueta.
const conServicios = (v: Vehiculo, g: Guardado): Vehiculo => {
  if (v.id != null) return conLosServicesDeLaBase(v);
  const nuevos = g.services[v.patente];
  return nuevos ? { ...v, services: [...nuevos, ...v.services] } : v;
};

/** Los services que la maqueta guardó en este navegador (por patente) y cuáles ya se pasaron al sistema. */
export function useServicesDeLaMaqueta(): { porPatente: Record<string, Service[]>; pasados: string[] } {
  const g = useSyncExternalStore(suscribir, instantanea);
  return { porPatente: g.services, pasados: g.pasados };
}

/** Marca un service de la maqueta como pasado al sistema. Cuando no queda ninguno por pasar, recién ahí se borra lo de la maqueta. */
export function marcarPasado(id: string): void {
  const pasados = [...guardado.pasados, id];
  const quedan = Object.values(guardado.services).flat().filter((s) => !pasados.includes(s.id));
  if (quedan.length === 0) {
    volverALosDatosDeEjemplo();
    return;
  }
  guardado = { ...guardado, pasados };
  persistir();
  avisar();
}

/** Los services que la maqueta guardó en ESTE navegador para una patente (para pasarlos al sistema). */
export const servicesDeLaMaqueta = (patente: string): Service[] => guardado.services[patente] ?? [];

/** El vehículo con lo que se cargó en este navegador (services) y las cubiertas que dice la base. */
export function useConServicios(v: Vehiculo): Vehiculo {
  const g = useSyncExternalStore(suscribir, instantanea);
  useSyncExternalStore(suscribirCubiertas, instantaneaDeCubiertas);
  useSyncExternalStore(suscribirServices, instantaneaDeServices);
  return conLasCubiertasDeLaBase(conServicios(v, g));
}

/** Toda la flota con lo cargado, para los listados. */
export function useFlotaConLoCargado(flota: Vehiculo[]): Vehiculo[] {
  const g = useSyncExternalStore(suscribir, instantanea);
  useSyncExternalStore(suscribirCubiertas, instantaneaDeCubiertas);
  useSyncExternalStore(suscribirServices, instantaneaDeServices);
  return flota.map((v) => conLasCubiertasDeLaBase(conServicios(v, g)));
}

export function useCuantoSeCargo(): number {
  return cuantoSeCargo(useSyncExternalStore(suscribir, instantanea));
}

/** Un id de service nuevo, que no choca con los de ejemplo. */
export const idDeService = (patente: string) => `${patente.replace(/\s+/g, "")}-${Date.now().toString(36)}`;
// ── Ítems de los services de ejemplo ──
const AZAR = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10_000) / 10_000;
};

const item = (seccion: string, sujeto: string, pieza: string, accion: AccionHecha, obs = "", medida?: string): ItemHecho => ({
  seccion,
  sujeto,
  pieza,
  accion,
  obs,
  medida,
});

/** Los tipos de los services de ejemplo, (datos de ejemplo: los tipos no tienen un orden fijo, los elige el mecánico en cada service). */
export const TIPOS_DE_LOS_EJEMPLOS: TipoService[][] = [["A"], ["B"], ["A", "R"], ["C"], ["A", "D"], ["BC", "RB"], ["B", "V"], ["A", "NB"]];

/** Lo que dejaron los tipos de un service de ejemplo, más un par de reparaciones sueltas. */
export function itemsDeService(v: Pick<Vehiculo, "patente" | "disposicion">, tipos: TipoService[], orden: number, fijos?: ItemHecho[]): ItemHecho[] {
  const hechos: ItemHecho[] = itemsDeLosTipos(tipos).map((i) => item(i.seccion, "", i.pieza, i.accion));
  const ruedas = v.disposicion ? posiciones(v.disposicion).length : 0;
  const f = flujoDeCubiertas(tipos);
  if (ruedas > 0 && (f.rotacion || f.nueva)) {
    const a = 1 + Math.floor(AZAR(`${v.patente}-c-${orden}`) * ruedas);
    const b = a === ruedas ? a - 1 : a + 1;
    const balanceo = (n: number) => item(SECCION.cubiertas, `Posición ${n}`, `Balanceo de la cubierta ${n}`, "hecho");
    if (f.rotacion) {
      hechos.push(item(SECCION.cubiertas, `Posición ${a}`, `Cubierta ${a}`, "revisado", `rotada a la posición ${b}`));
      hechos.push(item(SECCION.cubiertas, `Posición ${b}`, `Cubierta ${b}`, "revisado", `rotada a la posición ${a}`));
      if (f.balanceo) hechos.push(balanceo(a), balanceo(b));
    }
    if (f.nueva) {
      hechos.push(item(SECCION.cubiertas, `Posición ${a}`, `Cubierta ${a}`, "nuevo", "Cambio por desgaste."));
      if (f.balanceo) hechos.push(balanceo(a));
    }
  }
  if (fijos) return [...hechos, ...fijos];

  // Una reparación suelta de vez en cuando, para que la búsqueda tenga qué encontrar.
  const pool: ItemHecho[] = [
    item("Motor", "", "Alternador", "reparado", "Cambio de carbones."),
    item("Motor", "", "Correas", "nuevo"),
    item("Motor", "", "Radiadores", "reparado", "Tenía una pérdida."),
    item("Caja de cambios", "", "Prensa y disco", "nuevo"),
    item("Electricidad", "", "Instalación general", "reparado", "Falso contacto en las luces."),
    item("Chasis", "", "Barras de dirección", "nuevo"),
  ];
  if (ruedas > 0) {
    const r = 1 + Math.floor(AZAR(`${v.patente}-r-${orden}`) * ruedas);
    pool.push(
      item("Frenos y rodaje, por rueda", `Rueda ${r}`, "Zapatas / cintas", "nuevo", "", "18 mm"),
      item("Frenos y rodaje, por rueda", `Rueda ${r}`, "Rulemanes", "nuevo"),
    );
  }
  const extra = pool[Math.floor(AZAR(`${v.patente}-a-${orden}`) * pool.length)];
  return AZAR(`${v.patente}-c2-${orden}`) > 0.45 ? [...hechos, extra] : hechos;
}
