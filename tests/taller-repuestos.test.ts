import { describe, expect, it } from "vitest";
import { ErrorDePlan } from "../shared/taller/cubiertas-plan";
import {
  claveDeRepuesto,
  coincideConLaBusqueda,
  existenciaDeRepuesto,
  planearAlta,
  planearEdicion,
  planearMovimiento,
} from "../shared/taller/repuestos";

const HOY = "2026-12-10";
const estado = (f: () => unknown): number | undefined => {
  try {
    f();
  } catch (e) {
    return e instanceof ErrorDePlan ? e.estado : -1;
  }
  return undefined;
};

describe("la clave del nombre", () => {
  it("no distingue mayúsculas ni espacios de más", () => {
    expect(claveDeRepuesto("  Bomba   de AGUA ")).toBe("bomba de agua");
    expect(claveDeRepuesto("bomba de agua")).toBe("bomba de agua");
  });
  it("sí distingue lo que cambia las letras", () => {
    expect(claveDeRepuesto("Filtro 12 3")).not.toBe(claveDeRepuesto("Filtro 123"));
  });
});

describe("el alta", () => {
  const ok = { nombre: " Bomba de agua ", condicion: "usada", cantidad: 2 };
  it("arma el alta con la fecha de hoy y la clave", () => {
    expect(planearAlta(ok, HOY)).toEqual({ nombre: "Bomba de agua", clave: "bomba de agua", condicion: "usada", cantidad: 2, fecha: HOY, obs: "" });
  });
  it("pide nombre, condición válida y una cantidad entera positiva", () => {
    expect(estado(() => planearAlta({ ...ok, nombre: "  " }, HOY))).toBe(400);
    expect(estado(() => planearAlta({ ...ok, condicion: "rota" }, HOY))).toBe(400);
    expect(estado(() => planearAlta({ ...ok, cantidad: 0 }, HOY))).toBe(400);
    expect(estado(() => planearAlta({ ...ok, cantidad: 1.5 }, HOY))).toBe(400);
    expect(estado(() => planearAlta({ ...ok, cantidad: "3" }, HOY))).toBe(400);
  });
  it("la fecha no puede ser futura ni inventada", () => {
    expect(estado(() => planearAlta({ ...ok, fecha: "2026-12-11" }, HOY))).toBe(400);
    expect(estado(() => planearAlta({ ...ok, fecha: "2026-02-31" }, HOY))).toBe(400);
    expect(planearAlta({ ...ok, fecha: "2026-12-01" }, HOY).fecha).toBe("2026-12-01");
  });
  it("limita el largo del nombre y de la observación", () => {
    expect(estado(() => planearAlta({ ...ok, nombre: "x".repeat(81) }, HOY))).toBe(400);
    expect(estado(() => planearAlta({ ...ok, obs: "x".repeat(201) }, HOY))).toBe(400);
  });
});

describe("los movimientos", () => {
  it("una entrada suma y una salida resta", () => {
    expect(planearMovimiento({ repuesto_id: 1, tipo: "entra", cantidad: 3 }, HOY, 0).cantidad).toBe(3);
    expect(planearMovimiento({ repuesto_id: 1, tipo: "sale", cantidad: 2 }, HOY, 5).cantidad).toBe(-2);
  });
  it("no se puede sacar más de lo que hay (409), ni de un repuesto que no existe (404)", () => {
    expect(estado(() => planearMovimiento({ repuesto_id: 1, tipo: "sale", cantidad: 6 }, HOY, 5))).toBe(409);
    expect(estado(() => planearMovimiento({ repuesto_id: 1, tipo: "sale", cantidad: 1 }, HOY, 0))).toBe(409);
    expect(planearMovimiento({ repuesto_id: 1, tipo: "sale", cantidad: 5 }, HOY, 5).cantidad).toBe(-5);
    expect(estado(() => planearMovimiento({ repuesto_id: 9, tipo: "sale", cantidad: 1 }, HOY, undefined))).toBe(404);
  });
  it("la matrícula y la observación de una salida son opcionales; la matrícula no va en una entrada", () => {
    const m = planearMovimiento({ repuesto_id: 1, tipo: "sale", cantidad: 1, truck_id: 7, obs: "salió para GTP 4325" }, HOY, 3);
    expect(m).toMatchObject({ truck_id: 7, obs: "salió para GTP 4325" });
    expect(planearMovimiento({ repuesto_id: 1, tipo: "sale", cantidad: 1 }, HOY, 3)).toMatchObject({ truck_id: null, obs: "" });
    expect(estado(() => planearMovimiento({ repuesto_id: 1, tipo: "entra", cantidad: 1, truck_id: 7 }, HOY, 3))).toBe(400);
  });
  it("pide el tipo y el repuesto", () => {
    expect(estado(() => planearMovimiento({ repuesto_id: 1, tipo: "otro", cantidad: 1 }, HOY, 3))).toBe(400);
    expect(estado(() => planearMovimiento({ tipo: "entra", cantidad: 1 }, HOY, 3))).toBe(400);
  });
});

describe("la edición", () => {
  it("corrige nombre y observación", () => {
    expect(planearEdicion({ id: 4, nombre: " Bomba de Agua ", obs: " del 4325 " })).toEqual({ id: 4, nombre: "Bomba de Agua", clave: "bomba de agua", obs: "del 4325" });
    expect(estado(() => planearEdicion({ id: 4, nombre: "" }))).toBe(400);
    expect(estado(() => planearEdicion({ nombre: "x" }))).toBe(400);
  });
});

describe("la existencia y la búsqueda", () => {
  it("la existencia es la suma de los movimientos", () => {
    expect(existenciaDeRepuesto([5, -2, 1])).toBe(4);
    expect(existenciaDeRepuesto([])).toBe(0);
  });
  it("busca en el nombre y en la observación, sin mayúsculas", () => {
    const r = { nombre: "Bomba de agua", obs: "para Volvo FH" };
    expect(coincideConLaBusqueda(r, "BOMBA")).toBe(true);
    expect(coincideConLaBusqueda(r, "volvo")).toBe(true);
    expect(coincideConLaBusqueda(r, "")).toBe(true);
    expect(coincideConLaBusqueda(r, "turbo")).toBe(false);
  });
});
