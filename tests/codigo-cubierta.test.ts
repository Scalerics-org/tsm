import { describe, expect, it } from "vitest";
import { codigoCoincideConLaBusqueda, formaDelCodigo } from "../shared/taller/codigo-cubierta";

describe("formaDelCodigo", () => {
  it.each([
    ["TSM 01", "TSM 01", "1"],
    ["tsm01", "TSM 01", "1"],
    ["TSM-01", "TSM 01", "1"],
    [" tsm  01 ", "TSM 01", "1"],
    ["TSM 1", "TSM 1", "1"],
    ["TSM1", "TSM 1", "1"],
    ["tsm-001", "TSM 001", "1"],
    ["TSM - 12", "TSM 12", "12"],
    ["TSM 0", "TSM 0", "0"],
    ["TSM 00", "TSM 00", "0"],
    // El TSM está implícito: un número solo es "TSM <número>".
    ["82", "TSM 82", "82"],
    ["082", "TSM 082", "82"],
    ["TSM 82", "TSM 82", "82"],
    ["tsm-82", "TSM 82", "82"],
    ["TSM 082", "TSM 082", "82"],
    ["1001", "TSM 1001", "1001"],
    ["0098", "TSM 0098", "98"],
    ["0", "TSM 0", "0"],
    // Otras letras o mezclas: como estaban.
    ["N-5", "N 5", "N5"],
    ["tsmx 5", "TSMX 5", "TSMX5"],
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
    const claves = ["TSM 01", "TSM1", "tsm-001", "Tsm 1", "1", "001"].map((c) => formaDelCodigo(c).clave);
    expect(new Set(claves).size).toBe(1);
    expect(formaDelCodigo("TSM 10").clave).not.toBe(claves[0]);
  });

  it("«82», «TSM 82», «tsm-82» y «TSM 082» son la misma cubierta; «N 82» no", () => {
    const claves = ["82", "TSM 82", "tsm-82", "TSM 082"].map((c) => formaDelCodigo(c).clave);
    expect(new Set(claves).size).toBe(1);
    expect(formaDelCodigo("N 82").clave).not.toBe(claves[0]);
  });

  it("es idempotente: la forma de mostrar da la misma forma", () => {
    for (const c of ["tsm01", "A1B2", "0098", "x - y", "TSM-001", "82"]) {
      const { mostrar } = formaDelCodigo(c);
      expect(formaDelCodigo(mostrar)).toEqual(formaDelCodigo(c));
    }
  });
});

describe("codigoCoincideConLaBusqueda", () => {
  it("«82», «tsm82» y «TSM 082» encuentran TSM 82", () => {
    for (const q of ["82", "tsm82", "TSM 082", "tsm-82"]) expect(codigoCoincideConLaBusqueda("TSM 82", q)).toBe(true);
    expect(codigoCoincideConLaBusqueda("TSM 82", "83")).toBe(false);
  });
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
