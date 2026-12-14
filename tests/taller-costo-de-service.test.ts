import { describe, expect, it } from "vitest";
import { costoCompleto, costoDeService, textoDelCosto, type UsoConPrecio } from "../shared/taller/costo-de-service";

/** El costo de un service con números a mano: cantidad × precio guardado, y qué se dice cuando falta alguno. */

const uso = (tipo: string, cantidad: number, precio_usd: number | null, insumo_id = 1): UsoConPrecio => ({ service_id: 1, insumo_id, cantidad, precio_usd, tipo });

describe("costoDeService", () => {
  it("suma cantidad × precio: un filtro de aceite de 18,40 y 38,5 litros a 4,20", () => {
    const c = costoDeService([uso("aceite_motor", 1, 18.4), uso("motor", 38.5, 4.2, 2)]);
    expect(c).toEqual({ usd: 180.1, faltan: [], usos: 2 });
  });

  it("redondea a centavos sólo el total, no cada renglón", () => {
    // 3 × 0,333 = 0,999 → 1,00
    expect(costoDeService([uso("aceite_motor", 3, 0.333)]).usd).toBe(1);
  });

  it("si a uno le falta el precio: suma lo demás y nombra el que falta, sin repetirlo", () => {
    const c = costoDeService([uso("aceite_motor", 1, 20), uso("aire_motor", 1, null, 2), uso("aire_motor", 1, null, 3)]);
    expect(c).toEqual({ usd: 20, faltan: ["Filtro de aire del motor"], usos: 3 });
  });

  it("si ninguno tiene precio el costo es null (no cero)", () => {
    expect(costoDeService([uso("aire_motor", 1, null)]).usd).toBeNull();
  });

  it("un service sin usos no tiene costo que contar", () => {
    expect(costoDeService([])).toEqual({ usd: null, faltan: [], usos: 0 });
  });

  it("un precio en cero es un precio (no es «sin precio»)", () => {
    expect(costoDeService([uso("aceite_motor", 2, 0)])).toEqual({ usd: 0, faltan: [], usos: 1 });
  });
});

describe("costoCompleto y textoDelCosto", () => {
  it("completo = gastó insumos y a todos se les conoce el precio", () => {
    expect(costoCompleto(costoDeService([uso("aceite_motor", 1, 5)]))).toBe(true);
    expect(costoCompleto(costoDeService([uso("aceite_motor", 1, 5), uso("aire_motor", 1, null, 2)]))).toBe(false);
    expect(costoCompleto(costoDeService([]))).toBe(false);
    expect(costoCompleto(undefined)).toBe(false);
  });

  it("se lee como «Costo US$ 182,40» o con lo que falta", () => {
    expect(textoDelCosto({ usd: 182.4, faltan: [], usos: 3 })).toMatch(/^Costo US\$\s?182,40$/);
    expect(textoDelCosto({ usd: 120, faltan: ["Filtro de aire del motor"], usos: 2 })).toMatch(/Costo US\$\s?120,00 · faltan precios de: Filtro de aire del motor/);
    expect(textoDelCosto({ usd: null, faltan: ["Filtro de aire del motor"], usos: 1 })).toBe("Sin precio · faltan precios de: Filtro de aire del motor");
    expect(textoDelCosto({ usd: null, faltan: [], usos: 0 })).toBeNull();
    expect(textoDelCosto(undefined)).toBeNull();
  });
});
