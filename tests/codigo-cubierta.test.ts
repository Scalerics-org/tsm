import { describe, expect, it } from "vitest";
import { codigoCoincideConLaBusqueda, formaDelCodigo } from "../shared/taller/codigo-cubierta";

describe("formaDelCodigo", () => {
  it.each([
    ["TSM 01", "TSM 01", "TSM1"],
    ["tsm01", "TSM 01", "TSM1"],
    ["TSM-01", "TSM 01", "TSM1"],
    [" tsm  01 ", "TSM 01", "TSM1"],
    ["TSM 1", "TSM 1", "TSM1"],
    ["TSM1", "TSM 1", "TSM1"],
    ["tsm-001", "TSM 001", "TSM1"],
    ["TSM 001", "TSM 001", "TSM1"],
    ["TSM - 12", "TSM 12", "TSM12"],
    ["TSM 0", "TSM 0", "TSM0"],
    ["TSM 00", "TSM 00", "TSM0"],
    ["1001", "1001", "1001"],
    ["0098", "0098", "98"],
    ["A1B2", "A1B2", "A1B2"],
    ["a1b2", "A1B2", "A1B2"],
    ["prueba-carrera-153615", "PRUEBA-CARRERA-153615", "PRUEBACARRERA153615"],
    ["tsm   01   b", "TSM 01 B", "TSM01B"],
    ["", "", ""],
    ["   ", "", ""],
  ])("%j → mostrar %j, clave %j", (entrada, mostrar, clave) => {
    expect(formaDelCodigo(entrada)).toEqual({ mostrar, clave });
  });

  it("las formas de escribir TSM 01 tienen la misma clave; TSM 10 no", () => {
    const claves = ["TSM 01", "TSM1", "tsm-001", "Tsm 1"].map((c) => formaDelCodigo(c).clave);
    expect(new Set(claves).size).toBe(1);
    expect(formaDelCodigo("TSM 10").clave).not.toBe(claves[0]);
  });

  it("es idempotente: la forma de mostrar da la misma forma", () => {
    for (const c of ["tsm01", "A1B2", "0098", "x - y", "TSM-001"]) {
      const { mostrar } = formaDelCodigo(c);
      expect(formaDelCodigo(mostrar)).toEqual(formaDelCodigo(c));
    }
  });
});

describe("codigoCoincideConLaBusqueda", () => {
  it("«tsm1» y «TSM-01» encuentran TSM 01; «tsm2» no", () => {
    expect(codigoCoincideConLaBusqueda("TSM 01", "tsm1")).toBe(true);
    expect(codigoCoincideConLaBusqueda("TSM 01", "TSM-01")).toBe(true);
    expect(codigoCoincideConLaBusqueda("TSM 01", "tsm 1")).toBe(true);
    expect(codigoCoincideConLaBusqueda("TSM 01", "tsm2")).toBe(false);
  });
  it("una búsqueda parcial sirve, una vacía encuentra todo y un código vacío no encuentra nada buscado", () => {
    expect(codigoCoincideConLaBusqueda("TSM 12", "ts")).toBe(true);
    expect(codigoCoincideConLaBusqueda("TSM 12", "  ")).toBe(true);
    expect(codigoCoincideConLaBusqueda(null, "tsm")).toBe(false);
  });
});
