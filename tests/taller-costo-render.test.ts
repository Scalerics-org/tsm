import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { componentesSinHistoria } from "../shared/taller/componentes";
import type { Insumo } from "../shared/taller/insumos";
import type { Service, Vehiculo } from "../shared/taller/tipos";
import { StockConsumibles } from "../src/features/taller/StockConsumibles";
import { StockCostos } from "../src/features/taller/StockCostos";
import { TabServices } from "../src/features/taller/TabServices";
import { TextoDelEstimado, TextoDelReal } from "../src/features/taller/CostoPorKmDeMantenimiento";

/**
 * Lo que muestra la pantalla del costo de mantenimiento: el precio de cada modelo en Stock, el costo de cada service, el real y el
 * estimado rotulados, y que quien no ve precios (el encargado) no ve nada de dinero.
 */

const rol = vi.hoisted(() => ({ ve: true, edita: true }));
vi.mock("../src/lib/auth", () => ({ usePuedeCargarTaller: () => true, usePuedeVerPrecios: () => rol.ve, usePuedeEditarPrecios: () => rol.edita }));
vi.mock("../src/features/taller/FlotaReal", () => ({ useFlota: () => ({ choferes: [], choferesConId: [], flota: [] }) }));

const insumos = vi.hoisted(() => [] as Insumo[]);
vi.mock("../src/features/taller/services-api", async (importarOriginal) => {
  const original = await importarOriginal<typeof import("../src/features/taller/services-api")>();
  return { ...original, useServices: () => ({ listo: true, error: null, services: [], insumos, mecanicos: [], asignaciones: [] }) };
});

const flota = vi.hoisted(() => ({
  datos: null as null | import("../src/features/taller/costo-api").CostoDeLaFlota,
}));
vi.mock("../src/features/taller/costo-api", () => ({ useCostoMantenimiento: () => ({ datos: flota.datos, error: null }) }));
vi.mock("../src/features/taller/cubiertas-api", () => ({
  useCubiertas: () => ({
    modelos: [],
    cubiertas: [
      { modelo_id: 1, estado: "baja", precio_usd: 400, km_recorridos: 100_000 },
      { modelo_id: 2, estado: "baja", precio_usd: 600, km_recorridos: 100_000 },
    ],
  }),
}));

const dentro = (ui: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ["/panel/taller"] }, ui));

const service = (dbId: number, fecha: string, km: number, costo: Service["costo"]): Service => ({ id: `db-${dbId}`, dbId, tipos: ["A"], fecha, km, chofer: "Pedro", mecanico: "Raúl", mecanicos: ["Raúl"], obs: "", items: [], costo });
const vehiculo = {
  id: 1,
  patente: "GTP 4238",
  tipo: "camion",
  unidad: "km",
  km: 150_000,
  kmPorDia: 0,
  cadaService: 25_000,
  lectura: "2026-12-01",
  choferAsignado: "Pedro",
  componentes: componentesSinHistoria("camion"),
  services: [
    service(1, "2026-04-10", 125_000, { usd: 182.4, faltan: [], usos: 3 }),
    service(2, "2026-07-10", 150_000, { usd: 120, faltan: ["Filtro de aire del motor"], usos: 2 }),
    service(3, "2026-01-10", 100_000, { usd: null, faltan: [], usos: 0 }),
  ],
} as unknown as Vehiculo;

const insumo = (id: number, extra: Partial<Insumo> = {}): Insumo => ({ id, clase: "filtro", tipo: "aceite_motor", marca: "Mann", modelo: `W ${id}`, unidad: "u", activo: true, existencia: 4, precio_usd: null, ...extra });

beforeEach(() => {
  rol.ve = true;
  rol.edita = true;
  insumos.length = 0;
  flota.datos = null;
});

describe("el costo de cada service", () => {
  it("quien ve precios lo ve en cada service: «Costo US$ 182,40» y «faltan precios de: …»", () => {
    const html = dentro(createElement(TabServices, { vehiculo }));
    expect(html).toMatch(/Costo US\$\s?182,40/);
    expect(html).toContain("faltan precios de: Filtro de aire del motor");
    expect(html).toContain("data-costo-de-mantenimiento");
  });

  it("el encargado no ve costos ni el recuadro de costo por km", () => {
    rol.ve = false;
    const html = dentro(createElement(TabServices, { vehiculo }));
    expect(html).not.toContain("data-costo-del-service");
    expect(html).not.toContain("data-costo-de-mantenimiento");
    expect(html).not.toMatch(/US\$/);
  });
});

describe("real y estimado, bien rotulados", () => {
  const real = { usd_por_km: 382 / 60_000, usd: 382, km: 60_000, desde: "2026-01-10", hasta: "2026-07-10", services: 2, sin_precio: 1, motivo: null };

  it("el real dice de qué período sale y cuántos services no entraron", () => {
    const html = renderToStaticMarkup(createElement(TextoDelReal, { real }));
    expect(html).toMatch(/US\$\s?0,0064/);
    expect(html).toContain("real, del 10/01 al 10/07");
    expect(html).toContain("1 sin precio completo no entra");
  });

  it("sin datos suficientes lo dice, no inventa un número", () => {
    const html = renderToStaticMarkup(createElement(TextoDelReal, { real: { ...real, usd_por_km: null, usd: null, km: null, desde: null, hasta: null, services: 0, sin_precio: 0, motivo: "todavía no hay datos suficientes" } }));
    expect(html).toContain("todavía no hay datos suficientes");
    expect(html).not.toMatch(/US\$/);
  });

  it("el estimado dice «estimado con precios de hoy» y de qué service sale", () => {
    const html = renderToStaticMarkup(createElement(TextoDelEstimado, { estimado: { usd_por_km: 0.00848, usd: 212, intervalo_km: 25_000, service_fecha: "2026-07-10", faltan: [], motivo: null } }));
    expect(html).toContain("estimado con precios de hoy");
    expect(html).toContain("25.000 km");
  });

  it("si faltan precios, el estimado no se muestra y dice cuáles", () => {
    const html = renderToStaticMarkup(createElement(TextoDelEstimado, { estimado: { usd_por_km: null, usd: null, intervalo_km: 25_000, service_fecha: "2026-07-10", faltan: ["Filtro de aire del motor"], motivo: "faltan precios de: Filtro de aire del motor" } }));
    expect(html).toContain("faltan precios de: Filtro de aire del motor");
    expect(html).not.toMatch(/US\$/);
  });
});

describe("Stock: el precio de cada modelo", () => {
  it("quien ve precios lo ve junto al modelo, por unidad o por litro; sin precio dice «Sin precio»", () => {
    insumos.push(insumo(1, { precio_usd: 18.4 }), insumo(2), insumo(3, { clase: "aceite", tipo: "motor", unidad: "L", precio_usd: 4.2 }));
    const filtros = dentro(createElement(StockConsumibles, { clase: "filtro" }));
    expect(filtros).toMatch(/Último precio:.*US\$\s?18,40.*por unidad/);
    expect(filtros).toContain("Sin precio");
    expect(dentro(createElement(StockConsumibles, { clase: "aceite" }))).toMatch(/US\$\s?4,20.*por litro/);
  });

  it("el que edita precios tiene el botón «Precio»; el lector, no", () => {
    insumos.push(insumo(1, { precio_usd: 18.4 }));
    expect(dentro(createElement(StockConsumibles, { clase: "filtro" }))).toContain('data-accion="precio"');
    rol.edita = false;
    const html = dentro(createElement(StockConsumibles, { clase: "filtro" }));
    expect(html).not.toContain('data-accion="precio"');
    expect(html).toMatch(/US\$\s?18,40/);
  });

  it("el encargado no ve ningún precio ni puede editarlo", () => {
    rol.ve = false;
    rol.edita = false;
    insumos.push(insumo(1));
    const html = dentro(createElement(StockConsumibles, { clase: "filtro" }));
    expect(html).not.toContain("data-precio-del-insumo=");
    expect(html).not.toContain('data-accion="precio"');
    expect(html).not.toMatch(/US\$/);
  });
});

describe("Stock → Costo por km (la flota)", () => {
  const fila = (truck_id: number, patente: string, real: number | null, estimado: number | null) => ({
    truck_id,
    patente,
    real: { usd_por_km: real, usd: real, km: real == null ? null : 50_000, desde: real == null ? null : "2026-01-10", hasta: real == null ? null : "2026-07-10", services: real == null ? 0 : 2, sin_precio: 0, motivo: real == null ? "todavía no hay datos suficientes" : null },
    estimado: { usd_por_km: estimado, usd: estimado, intervalo_km: 25_000, service_fecha: "2026-07-10", faltan: [], motivo: estimado == null ? "sin estimado" : null },
  });

  it("muestra el promedio de mantenimiento, el de cubiertas por modelo y la suma rotulada", () => {
    flota.datos = { camiones: [fila(1, "GTP 4238", 0.006, 0.008), fila(2, "RMQ 1", null, null)], promedio_real: 0.006, promedio_estimado: 0.008 };
    const html = dentro(createElement(StockCostos));
    // Cubiertas: modelos a 400 / 100.000 = 0,004 y 600 / 100.000 = 0,006 → promedio 0,005.
    expect(html).toMatch(/Cubiertas \(promedio de los modelos\).*US\$\s?0,0050/);
    // Mantenimiento + cubiertas, sólo a nivel flota: real 0,006 + 0,005 = 0,011; estimado 0,008 + 0,005 = 0,013.
    expect(html).toContain("data-mantenimiento-mas-cubiertas");
    expect(html).toMatch(/real <b[^>]*>US\$\s?0,0110/);
    expect(html).toMatch(/estimado <b[^>]*>US\$\s?0,0130/);
    expect(html).toContain("GTP 4238");
    expect(html).not.toContain("RMQ 1");
    expect(html).toContain("1 vehículo sin");
  });

  it("sin promedio de mantenimiento no inventa la suma", () => {
    flota.datos = { camiones: [], promedio_real: null, promedio_estimado: null };
    const html = dentro(createElement(StockCostos));
    expect(html).toMatch(/real <b[^>]*>—/);
    expect(html).toContain("Todavía no hay ningún vehículo con precios suficientes");
  });
});
