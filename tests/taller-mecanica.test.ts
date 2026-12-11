import { describe, expect, it } from "vitest";
import { COMPONENTES_POR_TIPO, PLANTILLA_DE_COMPONENTES, componentesConHistoria, componentesSinHistoria } from "../shared/taller/componentes";
import { pestanaDeLaUrl, seccionesDelVehiculo } from "../src/features/taller/ubicacion";
import { ErrorDePlan } from "../shared/taller/cubiertas-plan";
import { planearService, type ContextoDeService } from "../shared/taller/services-plan";
import { seccionesDeService } from "../shared/taller/servicio";
import { PIEZA_OTROS, cantidadDeRepuestos, faltaEnElRenglon, itemsDeRenglones, piezasParaElegir, renglonDeTrabajo, renglonEnBlanco, renglonVacio, reparacionesDelVehiculo, serviciosDeMantenimiento } from "../shared/taller/mecanica";
import { cuentaParaElProximo, esReparacion, proximoService, ultimoService, type ItemHecho, type Service, type Vehiculo } from "../shared/taller/tipos";

/**
 * Mecánica (pedido de Raúl del 10/12): las reparaciones sueltas (services sin tipo) se ven aparte de los services de mantenimiento y
 * no cuentan como «último service». Dirección, Suspensión y Frenos son componentes; «Barras de dirección» pasó de Chasis a Dirección.
 */

const item = (seccion: string, pieza: string, accion: ItemHecho["accion"], extra: Partial<ItemHecho> = {}): ItemHecho => ({ seccion, sujeto: "", pieza, accion, obs: "", ...extra });
const service = (id: number, fecha: string, km: number, items: ItemHecho[], tipos: Service["tipos"]): Service => ({
  id: `db-${id}`,
  dbId: id,
  tipos,
  fecha,
  km,
  chofer: "",
  mecanico: "Miguel",
  obs: "",
  items,
});
const vehiculo = (services: Service[]) => ({ cadaService: 25_000, unidad: "km", km: 130_000, kmPorDia: 0, services }) as unknown as Vehiculo;

describe("una reparación suelta no es un service de mantenimiento", () => {
  it("sin tipos (o sólo «otro») es una reparación; con un tipo no", () => {
    expect(esReparacion([])).toBe(true);
    expect(esReparacion(["otro"])).toBe(true);
    expect(esReparacion(["A"])).toBe(false);
    expect(esReparacion(["A", "otro"])).toBe(false);
  });

  it("ni una reparación ni un control cuentan para el próximo service; los demás sí", () => {
    expect(cuentaParaElProximo([])).toBe(false);
    expect(cuentaParaElProximo(["CT"])).toBe(false);
    expect(cuentaParaElProximo(["A"])).toBe(true);
    expect(cuentaParaElProximo(["R"])).toBe(true);
  });

  it("una reparación más nueva y con más km no cambia el último service ni el próximo", () => {
    const v = vehiculo([service(1, "2026-06-01", 100_000, [], ["A"]), service(2, "2026-12-09", 129_000, [item("Dirección", "Barras de dirección", "reparado")], [])]);
    expect(ultimoService(v)?.km).toBe(100_000);
    expect(proximoService(v, "2026-12-10")?.km).toBe(125_000);
  });

  it("un service común después de la reparación sí lo mueve", () => {
    const v = vehiculo([service(1, "2026-06-01", 100_000, [], ["A"]), service(2, "2026-12-09", 129_000, [], []), service(3, "2026-12-10", 129_500, [], ["B"])]);
    expect(ultimoService(v)?.km).toBe(129_500);
    expect(proximoService(v, "2026-12-10")?.km).toBe(154_500);
  });

  it("un vehículo con SÓLO reparaciones no tiene último service", () => {
    const v = vehiculo([service(1, "2026-12-09", 129_000, [], [])]);
    expect(ultimoService(v)).toBeUndefined();
  });
});

describe("los componentes nuevos", () => {
  it("el camión suma Dirección, Suspensión y Frenos y mantiene los de hoy", () => {
    expect(COMPONENTES_POR_TIPO.camion).toEqual(["motor", "caja", "diferencial", "direccion", "suspension", "frenos", "chasis", "carroceria", "electricidad"]);
  });

  it("los remolques suman Suspensión; el montacargas queda igual", () => {
    expect(COMPONENTES_POR_TIPO.semirremolque).toEqual(["suspension", "chasis", "carroceria", "electricidad"]);
    expect(COMPONENTES_POR_TIPO.acoplado).toEqual(["suspension", "chasis", "carroceria", "electricidad"]);
    expect(COMPONENTES_POR_TIPO.montacargas).toEqual(["motor", "caja", "chasis", "electricidad"]);
  });

  it("las piezas de cada uno son las que pidió Raúl", () => {
    expect(PLANTILLA_DE_COMPONENTES.direccion.piezas).toEqual(["Barras de dirección", "Terminales", "Caja de dirección", "Otros"]);
    expect(PLANTILLA_DE_COMPONENTES.suspension.piezas).toEqual(["Vejigas / pulmones", "Amortiguadores", "Elásticos", "Otros"]);
    expect(PLANTILLA_DE_COMPONENTES.frenos.piezas).toEqual(["Cintas / pastillas", "Campanas / discos", "Pulmones", "Otros"]);
    expect(PLANTILLA_DE_COMPONENTES.chasis.piezas).not.toContain("Barras de dirección");
  });

  it("«Nuevo service» ofrece sus secciones en un camión", () => {
    const camion = { componentes: componentesSinHistoria("camion"), disposicion: undefined } as unknown as Vehiculo;
    const nombres = seccionesDeService(camion).map((s) => s.nombre);
    expect(nombres).toEqual(expect.arrayContaining(["Dirección", "Suspensión", "Frenos", "Chasis"]));
  });
});

describe("«Barras de dirección» pasó de Chasis a Dirección sin reescribir nada", () => {
  const vieja = service(1, "2026-10-01", 90_000, [item("Chasis", "Barras de dirección", "reparado", { obs: "Se enderezó" })], []);
  const nueva = service(2, "2026-12-09", 129_000, [item("Dirección", "Barras de dirección", "nuevo")], []);
  const piezas = (c: ReturnType<typeof componentesConHistoria>, id: string) => c.find((x) => x.id === id)!.piezas;

  it("lo ya cargado en Chasis se ve en Dirección (con su condición y su fecha) y ya no en Chasis", () => {
    const c = componentesConHistoria("camion", [vieja]);
    const barra = piezas(c, "direccion").find((p) => p.nombre === "Barras de dirección")!;
    expect(barra).toMatchObject({ condicion: "reparado", fecha: "2026-10-01", alKm: 90_000 });
    expect(piezas(c, "chasis").map((p) => p.nombre)).not.toContain("Barras de dirección");
    expect(c.find((x) => x.id === "chasis")!.historia ?? []).toHaveLength(0);
  });

  it("lo viejo y lo nuevo se juntan en la historia de la pieza, la más reciente manda", () => {
    const c = componentesConHistoria("camion", [vieja, nueva]);
    const barra = piezas(c, "direccion").find((p) => p.nombre === "Barras de dirección")!;
    expect(barra.condicion).toBe("nuevo");
    expect(barra.historia).toHaveLength(2);
  });

  it("en un remolque (sin Dirección) la pieza vieja se sigue viendo en Chasis", () => {
    const c = componentesConHistoria("semirremolque", [vieja]);
    expect(piezas(c, "chasis").map((p) => p.nombre)).toContain("Barras de dirección");
  });

  it("una reparación con dos renglones, uno reparado y otro nuevo, queda en la pieza", () => {
    const dos = service(3, "2026-12-09", 129_000, [item("Dirección", "Barras de dirección", "reparado"), item("Dirección", "Barras de dirección", "nuevo")], []);
    const barra = piezas(componentesConHistoria("camion", [dos]), "direccion").find((p) => p.nombre === "Barras de dirección")!;
    expect(barra.historia).toHaveLength(2);
    expect(barra.historia!.map((h) => h.accion).sort()).toEqual(["nuevo", "reparado"]);
  });

  it("un renglón «revisado» no cambia el estado de la pieza", () => {
    const rev = service(4, "2026-12-09", 129_000, [item("Suspensión", "Amortiguadores", "revisado")], []);
    const c = componentesConHistoria("camion", [rev]);
    const am = piezas(c, "suspension").find((p) => p.nombre === "Amortiguadores")!;
    expect(am.condicion).toBe("original");
    expect(am.ultimoControl).toBeDefined();
  });
});

describe("Mecánica: qué va en cada solapa y cómo se arman los renglones", () => {
  const v = vehiculo([
    service(1, "2026-06-01", 100_000, [], ["A"]),
    service(2, "2026-12-01", 128_000, [], ["CT"]),
    service(3, "2026-10-01", 110_000, [item("Chasis", "Barras de dirección", "reparado")], []),
    service(4, "2026-12-09", 129_000, [item("Dirección", "Barras de dirección", "nuevo")], ["otro"]),
  ]);

  it("Mecánica lista sólo las reparaciones, la más nueva primero; Services el resto (con los controles)", () => {
    expect(reparacionesDelVehiculo(v).map((s) => s.dbId)).toEqual([4, 3]);
    expect(serviciosDeMantenimiento(v).map((s) => s.dbId)).toEqual([2, 1]);
  });

  it("una reparación de antes de los componentes nuevos (Chasis) sigue apareciendo en Mecánica", () => {
    expect(reparacionesDelVehiculo(v).some((s) => s.items[0].seccion === "Chasis")).toBe(true);
  });

  it("«2 barras: 1 reparada y 1 nueva» son 2 renglones, con la sección del componente", () => {
    const base = { ...renglonVacio("direccion"), pieza: "Barras de dirección" };
    const items = itemsDeRenglones([
      { ...base, accion: "reparado", obs: "izquierda" },
      { ...base, accion: "nuevo", obs: "derecha" },
    ]);
    expect(items).toEqual([
      { seccion: "Dirección", sujeto: "", pieza: "Barras de dirección", accion: "reparado", obs: "izquierda" },
      { seccion: "Dirección", sujeto: "", pieza: "Barras de dirección", accion: "nuevo", obs: "derecha" },
    ]);
  });

  it("una pieza «Otra» queda en «Otros» con lo escrito en la observación", () => {
    const [it1] = itemsDeRenglones([{ ...renglonVacio("suspension"), pieza: PIEZA_OTROS, cual: "Barra estabilizadora", accion: "nuevo", obs: "la de adelante" }]);
    expect(it1).toMatchObject({ seccion: "Suspensión", pieza: "Otros", obs: "Barra estabilizadora · la de adelante" });
  });

  it("un renglón incompleto no se guarda y dice qué le falta", () => {
    expect(faltaEnElRenglon(renglonVacio())).toMatch(/componente/);
    expect(faltaEnElRenglon(renglonVacio("frenos"))).toMatch(/pieza/);
    expect(faltaEnElRenglon({ ...renglonVacio("frenos"), pieza: PIEZA_OTROS })).toMatch(/cuál/);
    expect(faltaEnElRenglon({ ...renglonVacio("frenos"), pieza: "Pulmones" })).toBeNull();
    expect(itemsDeRenglones([renglonVacio("frenos")])).toEqual([]);
  });

  it("las piezas para elegir terminan en «Otros»", () => {
    expect(piezasParaElegir("direccion")).toEqual(["Barras de dirección", "Terminales", "Caja de dirección", "Otros"]);
  });
});
describe("la ficha: solapa Mecánica y secciones de Mantenimiento", () => {
  it("tab=mecanica abre Mecánica", () => {
    expect(pestanaDeLaUrl(new URLSearchParams("tab=mecanica"))).toBe("mecanica");
  });

  it("un camión tiene las secciones de Dirección, Suspensión y Frenos, en orden de planilla", () => {
    expect(seccionesDelVehiculo(componentesSinHistoria("camion"))).toEqual(["ejes", "motor", "caja", "diferencial", "direccion", "suspension", "frenos", "chasis", "carroceria", "electricidad"]);
    expect(seccionesDelVehiculo(componentesSinHistoria("semirremolque"))).toEqual(["ejes", "suspension", "chasis", "carroceria", "electricidad"]);
  });
});
describe("un trabajo sin pieza (soldadura, herrería)", () => {
  it("sin componente cae en «General»; con componente, en su sección; lleva la descripción en la pieza y no cambia nada", () => {
    expect(itemsDeRenglones([renglonDeTrabajo("Soldadura de soporte de tanque")])).toEqual([
      { seccion: "General", sujeto: "Trabajo", pieza: "Soldadura de soporte de tanque", accion: "hecho", obs: "" },
    ]);
    expect(itemsDeRenglones([renglonDeTrabajo("Herrería en paragolpes", "carroceria")])[0]).toMatchObject({ seccion: "Carrocería", sujeto: "Trabajo", pieza: "Herrería en paragolpes" });
  });

  it("pide la descripción, pero no pide componente ni pieza", () => {
    expect(faltaEnElRenglon(renglonDeTrabajo(""))).toMatch(/qué trabajo/);
    expect(faltaEnElRenglon(renglonDeTrabajo("   "))).toMatch(/qué trabajo/);
    expect(faltaEnElRenglon(renglonDeTrabajo("Soldadura"))).toBeNull();
  });

  it("un renglón en blanco se reconoce (los atajos lo reemplazan)", () => {
    expect(renglonEnBlanco(renglonVacio())).toBe(true);
    expect(renglonEnBlanco(renglonDeTrabajo("Soldadura"))).toBe(false);
  });

  const trabajo = service(5, "2026-12-10", 129_500, [{ seccion: "Chasis", sujeto: "Trabajo", pieza: "Soldadura de soporte de tanque", accion: "hecho", obs: "" }], []);
  const general = service(6, "2026-12-10", 129_500, [{ seccion: "General", sujeto: "Trabajo", pieza: "Herrería", accion: "hecho", obs: "" }], []);
  const chasis = (c: ReturnType<typeof componentesConHistoria>) => c.find((x) => x.id === "chasis")!;

  it("con componente aparece en su historia como un renglón suelto, sin tocar el estado de ninguna pieza", () => {
    const c = chasis(componentesConHistoria("camion", [trabajo]));
    expect(c.historia).toHaveLength(1);
    expect(c.historia![0]).toMatchObject({ pieza: "Soldadura de soporte de tanque", trabajo: true });
    expect(c.piezas.map((p) => p.nombre)).toEqual(["Ejes", "Chasis", "Otros"]);
    expect(c.piezas.every((p) => p.condicion === "original")).toBe(true);
  });

  it("sin componente («General») no está en la historia de ninguno", () => {
    const todos = componentesConHistoria("camion", [general]);
    expect(todos.every((c) => (c.historia ?? []).length === 0)).toBe(true);
  });

  it("es una reparación: se lista en Mecánica y no mueve el próximo service", () => {
    const v = vehiculo([service(1, "2026-06-01", 100_000, [], ["A"]), trabajo, general]);
    expect(reparacionesDelVehiculo(v).map((s) => s.dbId)).toEqual([5, 6]);
    expect(ultimoService(v)?.km).toBe(100_000);
    expect(proximoService(v, "2026-12-11")?.km).toBe(125_000);
  });
});

describe("Carrocería", () => {
  it("camión y remolques la llevan, con paragolpes, guardabarros, cabina y otros", () => {
    expect(PLANTILLA_DE_COMPONENTES.carroceria.piezas).toEqual(["Paragolpes", "Guardabarros", "Cabina", "Otros"]);
    expect(COMPONENTES_POR_TIPO.montacargas).not.toContain("carroceria");
  });

  it("Cabina y Carrocería, que eran piezas de Chasis, se leen ahora en Carrocería", () => {
    const vieja = service(7, "2026-09-01", 80_000, [item("Chasis", "Cabina", "reparado")], []);
    const c = componentesConHistoria("camion", [vieja]);
    const cab = c.find((x) => x.id === "carroceria")!.piezas.find((p) => p.nombre === "Cabina")!;
    expect(cab).toMatchObject({ condicion: "reparado", fecha: "2026-09-01" });
    expect(c.find((x) => x.id === "chasis")!.piezas.map((p) => p.nombre)).not.toContain("Cabina");
  });
});
describe("repuestos que salen del stock en la reparación", () => {
  const barra = { ...renglonVacio("direccion"), pieza: "Barras de dirección", accion: "nuevo" as const };

  it("un renglón «nueva» con repuesto manda el repuesto y la cantidad; sin repuesto no manda nada", () => {
    expect(itemsDeRenglones([{ ...barra, repuestoId: 7, repuestoCant: "2" }])[0]).toMatchObject({ repuesto_id: 7, repuesto_cantidad: 2 });
    expect(itemsDeRenglones([barra])[0]).not.toHaveProperty("repuesto_id");
    // «Reparada» no saca repuestos aunque quedara uno elegido de antes.
    expect(itemsDeRenglones([{ ...barra, accion: "reparado", repuestoId: 7 }])[0]).not.toHaveProperty("repuesto_id");
  });

  it("la cantidad tiene que ser un entero de 1 a 99", () => {
    expect(cantidadDeRepuestos("3")).toBe(3);
    for (const mala of ["", "0", "1.5", "100", "abc", "-1"]) expect(cantidadDeRepuestos(mala)).toBeNull();
    expect(faltaEnElRenglon({ ...barra, repuestoId: 7, repuestoCant: "0" })).toMatch(/cuántos repuestos/);
    expect(faltaEnElRenglon({ ...barra, repuestoId: 7, repuestoCant: "2" })).toBeNull();
  });

  const ctx = (existencia: number): ContextoDeService => ({
    camion: { id: 1, odometro: 0 },
    insumos: new Map(),
    repuestos: new Map([[7, { id: 7, nombre: "Barra", existencia }]]),
    mecanicos: new Set(),
    choferes: new Set(),
    hoy: "2026-12-11",
  });
  const entrada = (items: unknown[], extra: Record<string, unknown> = {}) => ({ truck_id: 1, fecha: "2026-12-10", km: 1000, tipos: [], items, ...extra });
  const nueva = (n: number) => ({ seccion: "Dirección", pieza: "Barras de dirección", accion: "nuevo", repuesto_id: 7, repuesto_cantidad: n });

  it("el plan trae la salida en negativo, con la matrícula y de qué pieza fue", () => {
    const p = planearService(entrada([nueva(2)]), ctx(5));
    expect(p.repuestos).toEqual([{ repuesto_id: 7, cantidad: -2, fecha: "2026-12-10", obs: "Reparación · Barras de dirección", truck_id: 1 }]);
  });

  it("varias líneas del mismo repuesto se suman contra la existencia: si no alcanza, 409", () => {
    expect(() => planearService(entrada([nueva(2), nueva(2)]), ctx(3))).toThrowError(ErrorDePlan);
    expect(() => planearService(entrada([nueva(2), nueva(2)]), ctx(3))).toThrowError(/No alcanza el stock/);
    expect(planearService(entrada([nueva(2), nueva(2)]), ctx(4)).repuestos).toHaveLength(2);
  });

  it("una carga inicial no gasta repuestos", () => {
    expect(planearService(entrada([nueva(2)], { es_carga_inicial: true }), ctx(0)).repuestos).toEqual([]);
  });
});