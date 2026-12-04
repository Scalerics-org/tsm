import { describe, expect, it } from "vitest";
import { comparable } from "../src/features/taller/patentes";
import { resumenDeMatriculas } from "../src/features/taller/MatriculasDelModelo";

describe("buscar una matrícula", () => {
  it("«4325», «GTP 4325» y «gtp-4325» son iguales", () => {
    expect(comparable("GTP 4325").includes(comparable("4325"))).toBe(true);
    expect(comparable("gtp-4325")).toBe(comparable("GTP 4325"));
  });
});

describe("las matrículas de un modelo en la tarjeta", () => {
  it("lista hasta el tope y cuenta el resto", () => {
    expect(resumenDeMatriculas(["A 1", "B 2"])).toBe("A 1, B 2");
    expect(resumenDeMatriculas(["1", "2", "3", "4"], 2)).toBe("1, 2 y 2 más");
  });
});
