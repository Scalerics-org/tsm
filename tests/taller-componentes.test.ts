import { describe, expect, it } from "vitest";
import { ErrorDePlan } from "../shared/taller/cubiertas-plan";
import {
  TODO_EL_COMPONENTE,
  SECCION_DE_RUEDAS,
  componentesConHistoria,
  componentesSinHistoria,
  conHistoria,
  esDelComponente,
  numeroDeMedida,
  piezasDeRuedaDeLaBase,
} from "../shared/taller/componentes";
import { mecanicosDelServicio, planearService, type ContextoDeService } from "../shared/taller/services-plan";
import { nombresDeMecanicos } from "../shared/taller/services-db";
import { PIEZA, SECCION, contenidoDeTipo, tipoDeService, tiposDisponibles } from "../shared/taller/tipos-de-service";
import { esControl, proximoService, ultimoService, type ItemHecho, type Service, type Vehiculo } from "../shared/taller/tipos";

/**
 * SCAL-236: los componentes con sus piezas salen de los services (una reparación suelta ES un service). Acá se prueba lo puro:
 * el estado de cada pieza, que un control no lo cambie, frenos y rodaje de la base, el tipo «control» y los varios mecánicos.
 */

const item = (seccion: string, pieza: string, accion: ItemHecho["accion"], extra: Partial<ItemHecho> = {}): ItemHecho => ({ seccion, sujeto: "", pieza, accion, obs: "", ...extra });
const service = (id: number, fecha: string, km: number, items: ItemHecho[], extra: Partial<Service> = {}): Service => ({
  id: `db-${id}`,
  dbId: id,
  tipos: [],
  fecha,
  km,
  chofer: "",
  mecanico: "Miguel",
  obs: "",
  items,
  ...extra,
});

describe("conHistoria: el estado de cada pieza sale de los services", () => {
  const caja = (c: ReturnType<typeof componentesConHistoria>) => c.find((x) => x.id === "caja")!;

  it("una reparación de caja con líquido nuevo queda en la pieza y en el líquido, con fecha, km y observación", () => {
    const reparacion = service(
      1,
      "2026-12-04",
      182_400,
      [item("Caja de cambios", "Prensa y disco", "reparado", { obs: "Se desarmó y se rearmó." }), item(SECCION.liquidos, PIEZA.liquidoCajaDiferencial, "nuevo", { insumoId: 2, cantidad: 12 })],
      { mecanico: "Miguel y Chelo" },
    );
    const c = caja(componentesConHistoria("camion", [reparacion]));
    const prensa = c.piezas.find((p) => p.nombre === "Prensa y disco")!;
    expect(prensa).toMatchObject({ condicion: "reparado", alKm: 182_400, fecha: "2026-12-04", obs: "Se desarmó y se rearmó." });
    // El líquido no está en la planilla de la caja: se suma como pieza porque un service lo cargó.
    expect(c.piezas.map((p) => p.nombre)).toEqual(["Prensa y disco", "Otros", PIEZA.liquidoCajaDiferencial]);
    expect(c.piezas.at(-1)).toMatchObject({ condicion: "nuevo", fecha: "2026-12-04" });
    // y la historia dice quién lo hizo
    expect(c.historia?.[0]).toMatchObject({ fecha: "2026-12-04", mecanico: "Miguel y Chelo", serviceDbId: 1 });
  });

  it("la observación de una reparación suelta se ve en sus piezas; la de un service común no se repite en cada una", () => {
    const suelta = service(7, "2026-12-04", 182_400, [item("Caja de cambios", "Prensa y disco", "reparado")], { obs: "Se rearmó la caja." });
    const comun = service(8, "2026-12-05", 182_500, [item("Motor", "Alternador", "reparado")], { tipos: ["A"], obs: "Service A completo." });
    const c = componentesConHistoria("camion", [suelta, comun]);
    expect(c.find((x) => x.id === "caja")!.piezas.find((p) => p.nombre === "Prensa y disco")!.obs).toBe("Se rearmó la caja.");
    expect(c.find((x) => x.id === "motor")!.piezas.find((p) => p.nombre === "Alternador")!.obs).toBe("");
  });

  it("el líquido de caja y diferencial aparece en los DOS componentes; un filtro de caja sólo en la caja", () => {
    const s = service(2, "2026-11-01", 170_000, [item(SECCION.liquidos, PIEZA.liquidoCajaDiferencial, "nuevo"), item(SECCION.filtros, PIEZA.filtroCaja, "nuevo")], { tipos: ["C"] });
    const comps = componentesConHistoria("camion", [s]);
    expect(comps.find((c) => c.id === "caja")!.piezas.map((p) => p.nombre)).toEqual(expect.arrayContaining([PIEZA.liquidoCajaDiferencial, PIEZA.filtroCaja]));
    expect(comps.find((c) => c.id === "diferencial")!.piezas.map((p) => p.nombre)).toEqual(expect.arrayContaining([PIEZA.liquidoCajaDiferencial]));
    expect(comps.find((c) => c.id === "diferencial")!.piezas.map((p) => p.nombre)).not.toContain(PIEZA.filtroCaja);
    expect(comps.find((c) => c.id === "motor")!.piezas.map((p) => p.nombre)).not.toContain(PIEZA.liquidoCajaDiferencial);
  });

  it("los líquidos nuevos van cada uno a su componente: el de caja sólo a la caja y el de diferencial sólo al diferencial", () => {
    const s = service(3, "2026-12-01", 180_000, [item(SECCION.liquidos, PIEZA.liquidoCaja, "nuevo"), item(SECCION.liquidos, PIEZA.liquidoDiferencial, "nuevo")], { tipos: ["C"] });
    const comps = componentesConHistoria("camion", [s]);
    const piezas = (id: string) => comps.find((c) => c.id === id)!.piezas.map((p) => p.nombre);
    expect(piezas("caja")).toContain(PIEZA.liquidoCaja);
    expect(piezas("caja")).not.toContain(PIEZA.liquidoDiferencial);
    expect(piezas("diferencial")).toContain(PIEZA.liquidoDiferencial);
    expect(piezas("diferencial")).not.toContain(PIEZA.liquidoCaja);
    expect(piezas("motor")).not.toContain(PIEZA.liquidoCaja);
  });

  it("los services viejos de motor (A, B, C) ya cargados aparecen solos en Motor por el mapa", () => {
    const a = service(3, "2026-10-01", 150_000, [item(SECCION.filtros, PIEZA.filtroAceite, "nuevo"), item(SECCION.liquidos, PIEZA.aceiteMotor, "nuevo")], { tipos: ["A"] });
    const motor = componentesConHistoria("camion", [a]).find((c) => c.id === "motor")!;
    expect(motor.piezas.find((p) => p.nombre === PIEZA.filtroAceite)).toMatchObject({ condicion: "nuevo", alKm: 150_000 });
    expect(motor.piezas.find((p) => p.nombre === "Alternador")?.condicion).toBe("original");
  });

  it("un «revisado» (control) NO cambia el estado de la pieza: sigue original, reparada o nueva, y suma el último control", () => {
    const antes = service(4, "2026-06-01", 120_000, [item("Caja de cambios", "Prensa y disco", "reparado")]);
    const control = service(5, "2026-12-05", 183_000, [item("Caja de cambios", "Prensa y disco", "revisado", { obs: "Sin juego." })], { tipos: ["CT"], obs: "Todo bien" });
    const prensa = caja(componentesConHistoria("camion", [antes, control])).piezas.find((p) => p.nombre === "Prensa y disco")!;
    expect(prensa.condicion).toBe("reparado");
    expect(prensa.alKm).toBe(120_000);
    expect(prensa.fecha).toBe("2026-06-01");
    expect(prensa.ultimoControl).toEqual({ fecha: "2026-12-05", alKm: 183_000, obs: "Sin juego." });
    // una pieza original controlada sigue original
    const otra = caja(componentesConHistoria("camion", [control])).piezas.find((p) => p.nombre === "Prensa y disco")!;
    expect(otra.condicion).toBe("original");
    expect(otra.fecha).toBe("");
    expect(otra.ultimoControl?.fecha).toBe("2026-12-05");
  });

  it("un control de todo el componente deja el último control del componente sin crear una pieza; la observación sale del service si el ítem no la trae", () => {
    const control = service(6, "2026-12-05", 183_000, [item("Diferencial", TODO_EL_COMPONENTE, "revisado")], { tipos: ["CT"], obs: "Sin pérdidas." });
    const dif = componentesConHistoria("camion", [control]).find((c) => c.id === "diferencial")!;
    expect(dif.piezas.map((p) => p.nombre)).toEqual(["Otros"]);
    expect(dif.ultimoControl).toEqual({ fecha: "2026-12-05", alKm: 183_000, obs: "Sin pérdidas." });
    expect(dif.historia).toHaveLength(1);
  });

  it("lo más reciente manda, por fecha y no por km (el odómetro no es monótono)", () => {
    const viejo = service(7, "2026-01-10", 300_000, [item("Chasis", "Cabina", "reparado")]);
    const nuevo = service(8, "2026-08-10", 150_000, [item("Chasis", "Cabina", "nuevo")]);
    const cabina = componentesConHistoria("camion", [viejo, nuevo]).find((c) => c.id === "carroceria")!.piezas.find((p) => p.nombre === "Cabina")!;
    expect(cabina).toMatchObject({ condicion: "nuevo", fecha: "2026-08-10" });
  });

  it("sin services todo queda original y los componentes son los mismos objetos", () => {
    const base = componentesSinHistoria("semirremolque");
    expect(base.map((c) => c.id)).toEqual(["suspension", "chasis", "carroceria", "electricidad"]);
    expect(conHistoria(base, [])).toEqual(base);
    expect(base.every((c) => c.piezas.every((p) => p.condicion === "original"))).toBe(true);
  });

  it("un ítem de otra sección no se cuela en el componente", () => {
    expect(esDelComponente(item("Motor", "Alternador", "nuevo"), { id: "caja", nombre: "Caja de cambios" })).toBe(false);
    expect(esDelComponente(item("Cubiertas", "Cubierta 1", "nuevo"), { id: "motor", nombre: "Motor" })).toBe(false);
  });
});

describe("frenos y rodaje de la base", () => {
  const rueda = (n: number, pieza: string, accion: ItemHecho["accion"], extra: Partial<ItemHecho> = {}) => item(SECCION_DE_RUEDAS, pieza, accion, { sujeto: `Rueda ${n}`, ...extra });

  it("una pieza que nunca se tocó queda «sin registro» (no se inventa un estado)", () => {
    const p = piezasDeRuedaDeLaBase({ km: 200_000, services: [] }, 4);
    expect(p.every((x) => x.sinRegistro && x.fecha === null)).toBe(true);
    expect(p.find((x) => x.id === "zapatas")?.medida).toBeUndefined();
  });

  it("toma el último cambio de esa rueda: fecha, hace cuántos km y el color según la medida", () => {
    const services = [
      service(1, "2026-03-01", 100_000, [rueda(4, "Zapatas / cintas", "nuevo", { medida: "18 mm" })]),
      service(2, "2026-11-01", 190_000, [rueda(4, "Zapatas / cintas", "revisado", { medida: "6,5 mm" }), rueda(5, "Zapatas / cintas", "nuevo", { medida: "18 mm" })]),
    ];
    const z = piezasDeRuedaDeLaBase({ km: 200_000, services }, 4).find((x) => x.id === "zapatas")!;
    expect(z).toMatchObject({ sinRegistro: false, fecha: "2026-03-01", kmDesde: 100_000, estado: "ambar" });
    expect(z.medida).toMatchObject({ valor: 6.5, limite: 5, sentido: "min" });
    // la otra rueda tiene su propia historia
    expect(piezasDeRuedaDeLaBase({ km: 200_000, services }, 5).find((x) => x.id === "zapatas")).toMatchObject({ fecha: "2026-11-01", estado: "verde" });
    // las zapatas por debajo del mínimo: rojo
    const gastadas = [service(3, "2026-11-01", 190_000, [rueda(4, "Zapatas / cintas", "revisado", { medida: "4 mm" })])];
    expect(piezasDeRuedaDeLaBase({ km: 200_000, services: gastadas }, 4).find((x) => x.id === "zapatas")?.estado).toBe("rojo");
  });

  it("sin medida, el color sale de cuánto de su vida útil lleva desde el cambio", () => {
    const services = [service(1, "2026-03-01", 10_000, [rueda(2, "Rulemanes", "nuevo")])];
    expect(piezasDeRuedaDeLaBase({ km: 20_000, services }, 2).find((x) => x.id === "rulemanes")?.estado).toBe("verde");
    expect(piezasDeRuedaDeLaBase({ km: 10_000 + 240_000, services }, 2).find((x) => x.id === "rulemanes")?.estado).toBe("rojo");
  });

  it("numeroDeMedida entiende «6,5 mm», «18» y nada", () => {
    expect([numeroDeMedida("6,5 mm"), numeroDeMedida("18"), numeroDeMedida(""), numeroDeMedida(undefined)]).toEqual([6.5, 18, null, null]);
  });
});

describe("el tipo «Control: revisado, todo bien»", () => {
  const ctx = (extra: Partial<ContextoDeService> = {}): ContextoDeService => ({
    camion: { id: 7, odometro: 200_000 },
    insumos: new Map([[2, { id: 2, clase: "aceite", unidad: "L" }]]),
    mecanicos: new Set([5, 6]),
    choferes: new Set(),
    hoy: "2026-12-10",
    ...extra,
  });
  const entrada = { truck_id: 7, fecha: "2026-12-05", km: 199_000, tipos: ["CT"] };

  it("existe, es de un grupo propio, se ofrece a todo vehículo y se describe como constancia", () => {
    expect(tipoDeService("CT")).toMatchObject({ codigo: "CT", grupo: "control" });
    expect(esControl(["CT"])).toBe(true);
    expect(esControl(["A", "R"])).toBe(false);
    const sinMotorNiCubiertas = { componentes: [], disposicion: null };
    expect(tiposDisponibles(sinMotorNiCubiertas).map((t) => t.codigo)).toEqual(["CT"]);
    expect(contenidoDeTipo(tipoDeService("CT"))).toMatch(/constancia/i);
  });

  it("se guarda sin ítems y sin observación (no se obliga a escribir), sin tocar stock", () => {
    const p = planearService(entrada, ctx());
    expect(p.fila.tipos).toBe("CT");
    expect(p.items).toEqual([]);
    expect(p.usos).toEqual([]);
  });

  it("con componentes revisados guarda un ítem «revisado» por cada uno", () => {
    const p = planearService({ ...entrada, obs: "Todo bien", items: [{ seccion: "Caja de cambios", pieza: TODO_EL_COMPONENTE, accion: "revisado" }] }, ctx());
    expect(p.items).toHaveLength(1);
    expect(p.items[0]).toMatchObject({ seccion: "Caja de cambios", pieza: TODO_EL_COMPONENTE, accion: "revisado" });
    expect(p.fila.obs).toBe("Todo bien");
  });

  it("no se mezcla con otro tipo ni lleva cambios o insumos", () => {
    const e1 = (() => { try { planearService({ ...entrada, tipos: ["A", "CT"] }, ctx()); } catch (e) { return e; } })();
    expect(e1).toBeInstanceOf(ErrorDePlan);
    const e2 = (() => { try { planearService({ ...entrada, items: [{ seccion: "Motor", pieza: "Alternador", accion: "reparado" }] }, ctx()); } catch (e) { return e; } })();
    expect(e2).toBeInstanceOf(ErrorDePlan);
    const e3 = (() => { try { planearService({ ...entrada, items: [{ seccion: SECCION.liquidos, pieza: PIEZA.aceiteMotor, accion: "revisado", insumo_id: 2, cantidad: 3 }] }, ctx()); } catch (e) { return e; } })();
    expect(e3).toBeInstanceOf(ErrorDePlan);
  });

  it("no cuenta para el próximo service: el último service sigue siendo el que hizo trabajo", () => {
    const v = {
      cadaService: 25_000,
      unidad: "km",
      km: 130_000,
      kmPorDia: 0,
      services: [service(1, "2026-06-01", 100_000, [], { tipos: ["A"] }), service(2, "2026-12-01", 128_000, [], { tipos: ["CT"] })],
    } as unknown as Vehiculo;
    expect(ultimoService(v)?.km).toBe(100_000);
    expect(proximoService(v, "2026-12-10")?.km).toBe(125_000);
  });

  it("el aviso de km menor compara con el último service que le pasa el repo (que no cuenta los controles)", () => {
    const p = planearService(entrada, ctx({ ultimo: { fecha: "2026-06-01", km: 100_000 } }));
    expect(p.avisos).toEqual([]);
  });
});

describe("varios mecánicos por service", () => {
  const existentes = new Set([5, 6]);

  it("sin lista usa los campos de siempre: uno, o ninguno", () => {
    expect(mecanicosDelServicio({ mecanico_id: 5 }, existentes)).toEqual([{ mecanico_id: 5, texto: null }]);
    expect(mecanicosDelServicio({ mecanico_texto: " Chelo " }, existentes)).toEqual([{ mecanico_id: null, texto: "Chelo" }]);
    expect(mecanicosDelServicio({}, existentes)).toEqual([]);
  });

  it("con lista: de la lista y escritos a mano, en orden y sin repetir", () => {
    expect(mecanicosDelServicio({ mecanicos: [{ id: 5 }, { texto: "Chelo" }, { id: 5 }, { texto: "chelo" }, {}] }, existentes)).toEqual([
      { mecanico_id: 5, texto: null },
      { mecanico_id: null, texto: "Chelo" },
    ]);
  });

  it("un mecánico que no está en la lista, una lista que no es lista o demasiados: error claro", () => {
    expect(() => mecanicosDelServicio({ mecanicos: [{ id: 99 }] }, existentes)).toThrow(ErrorDePlan);
    expect(() => mecanicosDelServicio({ mecanicos: "Miguel" }, existentes)).toThrow(ErrorDePlan);
    expect(() => mecanicosDelServicio({ mecanicos: Array.from({ length: 7 }, (_, i) => ({ texto: `M${i}` })) }, existentes)).toThrow(ErrorDePlan);
  });

  it("el service guarda el primero en las columnas viejas y la lista completa aparte", () => {
    const ctx: ContextoDeService = { camion: { id: 7, odometro: 1 }, insumos: new Map(), mecanicos: existentes, choferes: new Set(), hoy: "2026-12-10" };
    const p = planearService({ truck_id: 7, fecha: "2026-12-05", km: 10, tipos: ["A"], mecanicos: [{ texto: "Miguel" }, { id: 6 }] }, ctx);
    expect(p.fila).toMatchObject({ mecanico_id: null, mecanico_texto: "Miguel" });
    expect(p.mecanicos).toEqual([{ mecanico_id: null, texto: "Miguel" }, { mecanico_id: 6, texto: null }]);
    // lo viejo: un solo mecánico por los campos de siempre
    const viejo = planearService({ truck_id: 7, fecha: "2026-12-05", km: 10, tipos: ["A"], mecanico_id: 5 }, ctx);
    expect(viejo.fila.mecanico_id).toBe(5);
    expect(viejo.mecanicos).toEqual([{ mecanico_id: 5, texto: null }]);
  });

  it("los nombres se leen como Raúl los dice: «Miguel y Chelo»", () => {
    expect(nombresDeMecanicos([])).toBe("");
    expect(nombresDeMecanicos(["Miguel"])).toBe("Miguel");
    expect(nombresDeMecanicos(["Miguel", "Chelo"])).toBe("Miguel y Chelo");
    expect(nombresDeMecanicos(["Miguel", "Chelo", "Ana"])).toBe("Miguel, Chelo y Ana");
  });
});
