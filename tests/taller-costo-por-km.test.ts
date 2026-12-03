import { describe, expect, it } from "vitest";
import { costoPorKm, costoPorModelo, fmtCostoPorKm, precioEscrito } from "../shared/taller/costo-por-km";

describe("costoPorKm", () => {
  it("el ejemplo de Raúl: 300 dólares y 150.000 km (100.000 en dirección + 50.000 atrás) son 0,002 el km", () => {
    expect(costoPorKm(300, 100_000 + 50_000)).toBeCloseTo(0.002, 10);
    expect(fmtCostoPorKm(costoPorKm(300, 150_000) as number)).toBe("US$ 0,0020");
  });
  it("sin precio, o sin km, es null (no 0 ni infinito)", () => {
    expect(costoPorKm(null, 1000)).toBeNull();
    expect(costoPorKm(undefined, 1000)).toBeNull();
    expect(costoPorKm(300, 0)).toBeNull();
    expect(costoPorKm(300, null)).toBeNull();
    expect(costoPorKm(-5, 1000)).toBeNull();
  });
  it("un precio de 0 es un precio (regalada): costo 0", () => {
    expect(costoPorKm(0, 1000)).toBe(0);
  });
});

describe("precioEscrito", () => {
  it("vacío es sin precio; acepta números, texto con punto o coma; rechaza lo que no es un monto", () => {
    expect(precioEscrito("")).toBeNull();
    expect(precioEscrito("  ")).toBeNull();
    expect(precioEscrito(null)).toBeNull();
    expect(precioEscrito(300)).toBe(300);
    expect(precioEscrito("300")).toBe(300);
    expect(precioEscrito("300,50")).toBe(300.5);
    expect(precioEscrito("300.5")).toBe(300.5);
    expect(precioEscrito("abc")).toBeUndefined();
    expect(precioEscrito("-5")).toBeUndefined();
    expect(precioEscrito(-5)).toBeUndefined();
    expect(precioEscrito(Number.NaN)).toBeUndefined();
  });
});

describe("costoPorModelo", () => {
  const baja = (modelo_id: number, precio_usd: number | null, km_recorridos: number) => ({ modelo_id, estado: "baja", precio_usd, km_recorridos });
  it("promedia sólo las dadas de baja con precio y km; cuenta cuántas entran; ignora las que siguen en uso o sin precio", () => {
    const r = costoPorModelo([
      baja(1, 300, 150_000), // 0,002
      baja(1, 400, 100_000), // 0,004
      baja(1, null, 90_000), // sin precio
      baja(1, 300, 0), // sin km
      { modelo_id: 1, estado: "en_uso", precio_usd: 300, km_recorridos: 10_000 },
      { modelo_id: 1, estado: "stock_nueva", precio_usd: 300, km_recorridos: 0 },
      baja(2, null, 50_000),
    ]);
    expect(r.get(1)?.cubiertas).toBe(2);
    expect(r.get(1)?.promedio).toBeCloseTo(0.003, 10);
    expect(r.has(2)).toBe(false);
  });
});
