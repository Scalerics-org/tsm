import { describe, expect, it } from "vitest";
import { COMPONENTES_POR_TIPO, PLANTILLA_DE_COMPONENTES, componentesConHistoria, componentesSinHistoria } from "../shared/taller/componentes";
import { seccionesDeService } from "../shared/taller/servicio";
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
    expect(COMPONENTES_POR_TIPO.camion).toEqual(["motor", "caja", "diferencial", "direccion", "suspension", "frenos", "chasis", "electricidad"]);
  });

  it("los remolques suman Suspensión; el montacargas queda igual", () => {
    expect(COMPONENTES_POR_TIPO.semirremolque).toEqual(["suspension", "chasis", "electricidad"]);
    expect(COMPONENTES_POR_TIPO.acoplado).toEqual(["suspension", "chasis", "electricidad"]);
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
