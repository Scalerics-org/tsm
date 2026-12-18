import { describe, expect, it } from "vitest";
import { camionBuscado, loQueLleva, modeloCoincide, modelosVisibles } from "../src/features/taller/buscar-insumos";
import type { Insumo } from "@shared/taller/insumos";

const insumo = (id: number, o: Partial<Insumo>): Insumo => ({ id, clase: "filtro", tipo: "aceite_motor", marca: "", modelo: "X", unidad: "u", activo: true, existencia: 5, ...o });
const FLOTA = [
  { id: 1, patente: "GTP 4413" },
  { id: 2, patente: "GTP 4325" },
  { id: 3, patente: "STZ 4821" },
  { id: undefined, patente: "SIN 1234" },
];

describe("modeloCoincide", () => {
  const b9532 = { marca: "Mann", modelo: "B 9532 / 953250" };
  it("sin búsqueda coinciden todos", () => expect(modeloCoincide(b9532, "  ")).toBe(true));
  it.each(["b 9532", "B9532", "b-9532", "953250", "9532", "mann b9532", "MANN 953250"])("«%s» encuentra «B 9532 / 953250»", (q) => expect(modeloCoincide(b9532, q)).toBe(true));
  it("busca por cada parte: no cruza de una parte a la otra", () => {
    expect(modeloCoincide({ marca: "", modelo: "B9532 / 953250" }, "2953")).toBe(false);
  });
  it("lo que no está no coincide", () => expect(modeloCoincide(b9532, "w962")).toBe(false));
  it("sin barra se busca por marca y modelo juntos", () => {
    expect(modeloCoincide({ marca: "Mann", modelo: "W 962" }, "mannw962")).toBe(true);
    expect(modeloCoincide({ marca: "Mann", modelo: "W 962" }, "mann")).toBe(true);
  });
});

describe("camionBuscado", () => {
  it("la matrícula escrita de cualquier forma", () => {
    for (const q of ["GTP 4413", "gtp4413", "gtp-4413", " GTP  4413 "]) expect(camionBuscado(q, FLOTA)?.id).toBe(1);
  });
  it("sólo los números si en la flota los tiene un solo camión", () => expect(camionBuscado("4413", FLOTA)?.id).toBe(1));
  it("si la parte la tienen dos camiones, no se adivina", () => expect(camionBuscado("gtp", FLOTA)).toBeNull());
  it("menos de tres caracteres no es una matrícula", () => expect(camionBuscado("44", FLOTA)).toBeNull());
  it("un camión sin id no cuenta; un código que no es matrícula tampoco", () => {
    expect(camionBuscado("SIN 1234", FLOTA)).toBeNull();
    expect(camionBuscado("b 9532", FLOTA)).toBeNull();
  });
});

describe("modelosVisibles", () => {
  const lista = [insumo(1, { modelo: "B9532 / 953250" }), insumo(2, { modelo: "W 962" }), insumo(3, { modelo: "Viejo 1", activo: false })];
  it("filtra por texto, y los de baja aparecen si coinciden", () => {
    expect(modelosVisibles(lista, "b9532", false).map((i) => i.id)).toEqual([1]);
    expect(modelosVisibles(lista, "viejo", false).map((i) => i.id)).toEqual([3]);
  });
  it("con una matrícula no se filtra", () => expect(modelosVisibles(lista, "4413", true)).toHaveLength(3));
});

describe("loQueLleva", () => {
  const insumos = [
    insumo(10, { tipo: "aceite_motor", modelo: "A", existencia: 4 }),
    insumo(11, { tipo: "aire_motor", modelo: "B", existencia: 0 }),
    insumo(12, { tipo: "trampa_gasoil", modelo: "C", existencia: -2, activo: false }),
    insumo(13, { tipo: "aceite_motor", modelo: "D", existencia: 9 }),
  ];
  const asig = [
    { truck_id: 1, tipo: "aceite_motor", insumo_id: 10 },
    { truck_id: 1, tipo: "aire_motor", insumo_id: 11 },
    { truck_id: 1, tipo: "trampa_gasoil", insumo_id: 12 },
    { truck_id: 2, tipo: "aceite_motor", insumo_id: 13 },
  ];
  it("un renglón por tipo asignado, con el aviso de stock", () => {
    const l = loQueLleva(1, "filtro", insumos, asig);
    expect(l.map((x) => [x.tipo, x.insumo.id, x.aviso])).toEqual([
      ["aceite_motor", 10, null],
      ["trampa_gasoil", 12, "negativo"],
      ["aire_motor", 11, "sin_stock"],
    ]);
  });
  it("lo de otro camión no aparece, y un camión sin nada da una lista vacía", () => {
    expect(loQueLleva(2, "filtro", insumos, asig).map((x) => x.insumo.id)).toEqual([13]);
    expect(loQueLleva(3, "filtro", insumos, asig)).toEqual([]);
  });
});
