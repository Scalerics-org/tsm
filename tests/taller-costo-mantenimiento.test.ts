import { describe, expect, it } from "vitest";
import { MIN_KM_PARA_EL_REAL, SIN_DATOS_SUFICIENTES, costoEstimado, costoReal, promedio, textoDelPeriodo, type InsumoVigente, type ServicioParaElCosto } from "../shared/taller/costo-mantenimiento";
import type { CostoDeService } from "../shared/taller/costo-de-service";

/** El costo por km de mantenimiento con números a mano: el real (services con precio completo, sin contar el último) y el estimado a precios de hoy. */

const completo = (usd: number): CostoDeService => ({ usd, faltan: [], usos: 2 });
const incompleto: CostoDeService = { usd: 100, faltan: ["Filtro de aire del motor"], usos: 2 };
const sinUsos: CostoDeService = { usd: null, faltan: [], usos: 0 };

const svc = (fecha: string, km: number, costo: CostoDeService | undefined, extra: Partial<ServicioParaElCosto> = {}): ServicioParaElCosto => ({
  fecha,
  km,
  tipos: "A",
  costo,
  items: [],
  ...extra,
});

describe("costo REAL", () => {
  it("(300 + 330) ÷ (150.000 − 100.000) km: el último service (360) no cuenta, sus km recién empiezan", () => {
    const r = costoReal([svc("2026-01-10", 100_000, completo(300)), svc("2026-04-10", 125_000, completo(330)), svc("2026-07-10", 150_000, completo(360))]);
    expect(r.usd).toBe(630);
    expect(r.km).toBe(50_000);
    expect(r.usd_por_km).toBeCloseTo(0.0126, 6);
    expect(r).toMatchObject({ desde: "2026-01-10", hasta: "2026-07-10", services: 2, sin_precio: 0, motivo: null });
  });

  it("no depende del orden en que vengan los services", () => {
    const r = costoReal([svc("2026-07-10", 150_000, completo(360)), svc("2026-01-10", 100_000, completo(300)), svc("2026-04-10", 125_000, completo(330))]);
    expect(r.usd_por_km).toBeCloseTo(0.0126, 6);
  });

  it("un service del medio sin precio completo no entra (y lo avisa), pero sus km no se le atribuyen al anterior de más", () => {
    const r = costoReal([svc("2026-01-10", 100_000, completo(300)), svc("2026-04-10", 125_000, incompleto), svc("2026-07-10", 150_000, completo(360))]);
    // Sólo el primero tiene siguiente y precio completo: 300 sobre los 25.000 km hasta el siguiente service.
    expect(r.usd).toBe(300);
    expect(r.km).toBe(25_000);
    expect(r.usd_por_km).toBeCloseTo(0.012, 6);
    expect(r).toMatchObject({ services: 1, sin_precio: 1, desde: "2026-01-10", hasta: "2026-04-10" });
  });

  it("hacen falta al menos dos services con precio completo", () => {
    const r = costoReal([svc("2026-01-10", 100_000, completo(300)), svc("2026-04-10", 125_000, incompleto), svc("2026-07-10", 150_000, undefined)]);
    expect(r).toMatchObject({ usd_por_km: null, motivo: SIN_DATOS_SUFICIENTES, sin_precio: 2 });
    expect(costoReal([svc("2026-01-10", 100_000, completo(300))]).motivo).toBe(SIN_DATOS_SUFICIENTES);
    expect(costoReal([]).motivo).toBe(SIN_DATOS_SUFICIENTES);
  });

  it("hacen falta al menos 5.000 km entre el primero y el último", () => {
    const poco = costoReal([svc("2026-01-10", 100_000, completo(300)), svc("2026-02-10", 100_000 + MIN_KM_PARA_EL_REAL - 1, completo(300))]);
    expect(poco).toMatchObject({ usd_por_km: null, motivo: SIN_DATOS_SUFICIENTES });
    const justo = costoReal([svc("2026-01-10", 100_000, completo(300)), svc("2026-02-10", 100_000 + MIN_KM_PARA_EL_REAL, completo(300)), svc("2026-03-10", 110_000, completo(1))]);
    expect(justo.motivo).toBeNull();
  });

  it("un control y una reparación suelta no son services de mantenimiento: no entran ni cortan el tramo", () => {
    const r = costoReal([
      svc("2026-01-10", 100_000, completo(300)),
      svc("2026-02-10", 110_000, completo(999), { tipos: "" }),
      svc("2026-03-10", 112_000, completo(999), { tipos: "A,CT" }),
      svc("2026-04-10", 125_000, completo(330)),
      svc("2026-07-10", 150_000, completo(360)),
    ]);
    expect(r.usd).toBe(630);
    expect(r.km).toBe(50_000);
  });

  it("una carga inicial fija un límite de km pero no aporta costo", () => {
    const r = costoReal([svc("2026-01-10", 100_000, sinUsos, { es_carga_inicial: 1 }), svc("2026-04-10", 125_000, completo(330)), svc("2026-07-10", 150_000, completo(360)), svc("2026-10-10", 175_000, completo(1))]);
    expect(r.usd).toBe(690);
    expect(r.km).toBe(50_000);
    expect(r.services).toBe(2);
  });

  it("un tramo con km que no avanzan (tacógrafo cambiado) no se cuenta", () => {
    const r = costoReal([svc("2026-01-10", 100_000, completo(300)), svc("2026-04-10", 90_000, completo(330)), svc("2026-07-10", 120_000, completo(360)), svc("2026-10-10", 150_000, completo(1))]);
    // El primer tramo retrocede (se salta); queda el de 90.000 → 120.000 (330) y el de 120.000 → 150.000 (360).
    expect(r.usd).toBe(690);
    expect(r.km).toBe(60_000);
  });
});

describe("costo ESTIMADO con precios de hoy", () => {
  const vigentes: InsumoVigente[] = [
    { id: 1, tipo: "aceite_motor", precio_usd: 20 },
    { id: 2, tipo: "motor", precio_usd: 4 },
    { id: 3, tipo: "aire_motor", precio_usd: null },
  ];
  const ultimo = (items: ServicioParaElCosto["items"]) => svc("2026-07-10", 150_000, undefined, { items });

  it("filtro de aceite (20) + 38,5 L de aceite (a 4) = 174 ÷ 25.000 km del intervalo", () => {
    const e = costoEstimado([ultimo([{ insumo_id: 1, cantidad: 1, pieza: "Filtro de aceite de motor" }, { insumo_id: 2, cantidad: 38.5, pieza: "Aceite de motor" }])], 25_000, vigentes);
    expect(e.usd).toBe(174);
    expect(e.usd_por_km).toBeCloseTo(0.00696, 6);
    expect(e).toMatchObject({ intervalo_km: 25_000, service_fecha: "2026-07-10", faltan: [], motivo: null });
  });

  it("valúa el ÚLTIMO service normal, no un control ni una reparación posteriores", () => {
    const e = costoEstimado(
      [
        ultimo([{ insumo_id: 1, cantidad: 1, pieza: "x" }]),
        svc("2026-09-10", 160_000, undefined, { tipos: "", items: [{ insumo_id: 2, cantidad: 100, pieza: "y" }] }),
        svc("2026-10-10", 161_000, undefined, { tipos: "CT", items: [{ insumo_id: 2, cantidad: 100, pieza: "y" }] }),
      ],
      25_000,
      vigentes,
    );
    expect(e.usd).toBe(20);
    expect(e.service_fecha).toBe("2026-07-10");
  });

  it("si a algún ítem le falta el precio: no hay número y dice cuál falta", () => {
    const e = costoEstimado([ultimo([{ insumo_id: 1, cantidad: 1, pieza: "a" }, { insumo_id: 3, cantidad: 1, pieza: "Filtro de aire" }])], 25_000, vigentes);
    expect(e).toMatchObject({ usd: null, usd_por_km: null, faltan: ["Filtro de aire del motor"], motivo: "faltan precios de: Filtro de aire del motor" });
  });

  it("sin intervalo por km (un remolque), sin services o sin insumos en el último: no hay número", () => {
    expect(costoEstimado([ultimo([{ insumo_id: 1, cantidad: 1, pieza: "a" }])], null, vigentes).usd_por_km).toBeNull();
    expect(costoEstimado([], 25_000, vigentes).motivo).toMatch(/ningún service/);
    expect(costoEstimado([ultimo([{ insumo_id: null, cantidad: null, pieza: "Correa" }])], 25_000, vigentes).motivo).toMatch(/no gastó filtros ni aceites/);
  });

  it("el estimado usa el precio de hoy y el real el guardado: son cuentas distintas", () => {
    const services = [svc("2026-01-10", 100_000, completo(300)), svc("2026-04-10", 125_000, completo(330)), svc("2026-07-10", 150_000, completo(360), { items: [{ insumo_id: 1, cantidad: 1, pieza: "a" }] })];
    expect(costoReal(services).usd_por_km).toBeCloseTo(0.0126, 6);
    expect(costoEstimado(services, 25_000, [{ id: 1, tipo: "aceite_motor", precio_usd: 500 }]).usd_por_km).toBeCloseTo(0.02, 6);
    expect(costoReal(services).usd_por_km).toBeCloseTo(0.0126, 6);
  });
});

describe("promedio y período", () => {
  it("el promedio es simple, entre los que tienen valor; sin ninguno, null", () => {
    expect(promedio([0.01, 0.03, null, undefined])).toBeCloseTo(0.02, 10);
    expect(promedio([null, undefined])).toBeNull();
    expect(promedio([])).toBeNull();
  });

  it("«del 10/01 al 10/07»", () => {
    expect(textoDelPeriodo("2026-01-10", "2026-07-10")).toBe("del 10/01 al 10/07");
  });
});
