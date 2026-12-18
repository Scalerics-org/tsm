import { describe, expect, it } from "vitest";
import { cantidadDeLaCorreccion, cantidadFirmada, destinosPosibles, quedaran, soloDigitos } from "../src/features/taller/corregir-cantidad";
import type { Insumo } from "@shared/taller/insumos";

const insumo = (id: number, o: Partial<Insumo> = {}): Insumo => ({ id, clase: "filtro", tipo: "aire_motor", marca: "", modelo: `M${id}`, unidad: "u", activo: true, existencia: 0, ...o });

describe("corregir cantidad", () => {
  it("el signo lo pone el botón, la cantidad siempre es positiva", () => {
    expect(cantidadFirmada("sumar", 3)).toBe(3);
    expect(cantidadFirmada("restar", 3)).toBe(-3);
  });

  it("«Quedan 4 (antes 5)»: restar 1 a 5", () => expect(quedaran(5, "restar", 1)).toBe(4));
  it("restar hasta cero y por debajo de cero se permite", () => {
    expect(quedaran(5, "restar", 5)).toBe(0);
    expect(quedaran(5, "restar", 7)).toBe(-2);
  });
  it("redondea los litros a dos decimales", () => expect(quedaran(0.1, "sumar", 0.2)).toBe(0.3));

  it("la cantidad acepta coma y rechaza cero, negativos y texto", () => {
    expect(cantidadDeLaCorreccion("2,5")).toBe(2.5);
    expect(cantidadDeLaCorreccion(" 1 ")).toBe(1);
    for (const mala of ["", "0", "-1", "abc"]) expect(cantidadDeLaCorreccion(mala)).toBeUndefined();
  });

  it("el campo de la cantidad nunca deja escribir el menos", () => expect(soloDigitos("-1,5x")).toBe("1,5"));

  it("los destinos de «pasar»: activos, del mismo tipo y clase, sin el de origen", () => {
    const todos = [insumo(1), insumo(2), insumo(3, { activo: false }), insumo(4, { tipo: "cabina" }), insumo(5, { clase: "aceite" })];
    expect(destinosPosibles(todos[0], todos).map((i) => i.id)).toEqual([2]);
  });
});
