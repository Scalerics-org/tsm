import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Truck } from "../shared/domain";
import { recorridoDeCubierta } from "../shared/taller/movimientos";
import { costoPorKm } from "../shared/taller/costo-por-km";
import { conRecorrido } from "../shared/taller/cubiertas-db";
import { cubiertasPorPosicion, fmtUsoDelVehiculo, proximoService, type Cubierta, type Vehiculo } from "../shared/taller/tipos";
import { flotaDeLaBase } from "../src/features/taller/flota-real";

/**
 * Un km que la base no tiene se ve como «Sin dato», no como 0, y NO entra en ninguna cuenta (SCAL-324, hallazgos 13 y 14).
 */

vi.mock("../src/lib/auth", async (importarOriginal) => ({ ...(await importarOriginal<typeof import("../src/lib/auth")>()), useAuth: () => ({ user: { id: 10, role: "mecanico" } }), usePuedeVerPrecios: () => true, usePuedeEditarPrecios: () => true, usePuedeCargarTaller: () => true }));

const camion = (o: Partial<Truck>): Truck =>
  ({ id: 1, plate: "GTP 1000", brand: "Scania", model: "R450", year: 2020, type: "TRACTOR DOBLE EJE", capacity_kg: 0, odometer_km: 100000, avg_consumption_l100: 0, status: "disponible", clase: "camion", ...o }) as unknown as Truck;

const remolque = camion({ id: 2, plate: "GTP 2000", type: "03-SEMIREMOLQUE 2 EJES", odometer_km: 0 });

describe("la flota del Taller sale sólo de la base", () => {
  it("no trae ningún vehículo de ejemplo (el montacargas)", () => {
    const flota = flotaDeLaBase([camion({}), remolque], new Map(), {});
    expect(flota.map((v) => v.patente)).toEqual(["GTP 1000", "GTP 2000"]);
    expect(flota.some((v) => v.tipo === "montacargas")).toBe(false);
  });

  it("un camión de clase montacargas de la base se muestra como cualquier otro", () => {
    const flota = flotaDeLaBase([camion({ id: 3, plate: "MNT 0001", type: "MONTACARGAS", clase: "montacargas" })], new Map(), {});
    expect(flota.map((v) => v.patente)).toEqual(["MNT 0001"]);
  });

  it("un remolque sin contador de equipo queda «Sin dato»; con contador, su km", () => {
    const [sin] = flotaDeLaBase([remolque], new Map(), {});
    expect(sin.tipo).toBe("semirremolque");
    expect(sin.kmSinDato).toBe(true);
    expect(fmtUsoDelVehiculo(sin)).toBe("Sin dato");
    const [con] = flotaDeLaBase([remolque], new Map(), { 2: 54321 });
    expect(con.kmSinDato).toBeUndefined();
    expect(con.km).toBe(54321);
    expect(fmtUsoDelVehiculo(con)).toContain("54.321");
  });

  it("un camión sin odómetro (null) queda «Sin dato»; con 0 km explícitos no", () => {
    const [sinOdometro] = flotaDeLaBase([camion({ odometer_km: null as unknown as number })], new Map(), {});
    expect(sinOdometro.kmSinDato).toBe(true);
    const [concero] = flotaDeLaBase([camion({ odometer_km: 0 })], new Map(), {});
    expect(concero.kmSinDato).toBeUndefined();
  });
});

describe("un km desconocido no entra en las cuentas", () => {
  const sinDato = (): Vehiculo => ({ ...flotaDeLaBase([camion({ odometer_km: null as unknown as number })], new Map(), {})[0], cadaService: 25000 });
  const cubierta: Cubierta = { numero: 1, modeloId: "1", fecha: "2026-01-01", kmInicial: 50000, obs: "", anteriores: [], codigo: "A" };

  it("el próximo service no se calcula contra un 0 inventado", () => {
    const v = { ...sinDato(), services: [{ fecha: "2026-06-01", km: 90000, tipos: ["A"], items: [] } as never] };
    expect(proximoService(v, "2026-12-21")).toBeNull();
    // con dato, sí se calcula
    expect(proximoService({ ...v, kmSinDato: undefined, km: 100000 }, "2026-12-21")?.faltan).toBe(15000);
  });

  it("una cubierta en un vehículo sin dato no tiene color ni km inventados", () => {
    const v = { ...sinDato(), cubiertas: [cubierta] };
    const item = cubiertasPorPosicion(v).find((i) => i.cubierta);
    expect(item?.kmSinDato).toBe(true);
    expect(item?.estado).toBeNull();
  });

  it("una cubierta sin km al colocarla tampoco: el tramo de hoy no se puede calcular", () => {
    const base = flotaDeLaBase([camion({})], new Map(), {})[0];
    const item = cubiertasPorPosicion({ ...base, cubiertas: [{ ...cubierta, kmInicialSinDato: true }] }).find((i) => i.cubierta);
    expect(item?.kmSinDato).toBe(true);
    expect(item?.estado).toBeNull();
  });

  it("con dato todo sigue igual", () => {
    const base = flotaDeLaBase([camion({})], new Map(), {})[0];
    const item = cubiertasPorPosicion({ ...base, cubiertas: [cubierta] }).find((i) => i.cubierta);
    expect(item?.kmSinDato).toBe(false);
    expect(item?.km).toBe(50000);
    expect(item?.estado).not.toBeNull();
  });

  it("el recorrido de una cubierta no pone 0 km en un tramo sin dato ni lo suma", () => {
    const r = recorridoDeCubierta(
      [{ tipo: "vehiculo", patente: "A 1", posicion: 1, desde: "2026-01-01", kmDesde: 0, hasta: "2026-03-01", kmHasta: 7000, kmSinDato: true }],
      { tipo: "vehiculo", patente: "A 1", posicion: 1, desde: "2026-03-01", kmDesde: 0, kmActual: 0, kmSinDato: true },
      (d) => d,
    );
    expect(r.lineas.map((l) => l.km)).toEqual([undefined, undefined]);
    expect(r.totalKm).toBe(0);
  });

  it("el costo por km no da un número inventado cuando los km no se saben", () => {
    expect(costoPorKm(500, 0)).toBeNull();
    expect(costoPorKm(500, null)).toBeNull();
    // un tramo abierto en un camión sin odómetro no suma: la cubierta queda con 0 km y su costo por km es null
    const fila = { id: 1, estado: "en_uso", km_previos: 0 } as never;
    const tramo = { id: 1, cubierta_id: 1, truck_id: 1, posicion: 1, desde: "2026-01-01", hasta: null, km_desde: 1000, km_hasta: null } as never;
    const c = conRecorrido(fila, [tramo], [], () => undefined);
    expect(c.km_recorridos).toBe(0);
    expect(costoPorKm(500, c.km_recorridos)).toBeNull();
  });
});

describe("la lista de la flota", () => {
  beforeEach(() => vi.resetModules());

  it("un remolque sin contador muestra «Sin dato» y no «0 km»", async () => {
    vi.doMock("../src/features/taller/FlotaReal", () => ({ useFlota: () => ({ flota: flotaDeLaBase([camion({}), remolque], new Map(), {}), choferes: [], choferesConId: [] }), useFlotaSiHay: () => null }));
    // La lista lee varios almacenes (useSyncExternalStore sin snapshot de servidor): acá se le da la flota tal cual.
    vi.doMock("../src/features/taller/servicio", async (importarOriginal) => ({ ...(await importarOriginal<typeof import("../src/features/taller/servicio")>()), useFlotaConLoCargado: (f: unknown) => f }));
    const { FlotaPage: Pagina } = await import("../src/features/taller/FlotaPage");
    const html = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ["/panel/taller"] }, createElement(Pagina)));
    expect(html).toContain("data-km-sin-dato");
    expect(html).toContain("Sin dato");
    expect(html).toContain("GTP 2000");
    expect(html).not.toContain("Elevador");
    vi.doUnmock("../src/features/taller/FlotaReal");
    vi.doUnmock("../src/features/taller/servicio");
  });
});
