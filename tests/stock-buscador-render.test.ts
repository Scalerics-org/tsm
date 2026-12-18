import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Insumo } from "../shared/taller/insumos";
import { StockConsumibles } from "../src/features/taller/StockConsumibles";

/** El buscador de Stock → Filtros y Aceites (SCAL-313): por código, por matrícula, sin precios para quien no los ve. */

const rol = vi.hoisted(() => ({ escribe: true, ve: true }));
vi.mock("../src/lib/auth", () => ({ usePuedeCargarTaller: () => rol.escribe, usePuedeVerPrecios: () => rol.ve, usePuedeEditarPrecios: () => rol.ve && rol.escribe }));
vi.mock("../src/features/taller/FlotaReal", () => ({
  useFlota: () => ({ choferes: [], choferesConId: [], flota: [{ id: 1, patente: "GTP 4413" }, { id: 2, patente: "GTP 4325" }, { id: 3, patente: "STZ 4821" }] }),
}));

const insumo = (id: number, o: Partial<Insumo>): Insumo => ({ id, clase: "filtro", tipo: "aceite_motor", marca: "Mann", modelo: "W 962", unidad: "u", activo: true, existencia: 5, precio_usd: 12.5, ...o });
const datos = vi.hoisted(() => ({ insumos: [] as Insumo[], asignaciones: [] as { truck_id: number; tipo: string; insumo_id: number }[] }));
vi.mock("../src/features/taller/services-api", async (importarOriginal) => {
  const original = await importarOriginal<typeof import("../src/features/taller/services-api")>();
  return { ...original, useServices: () => ({ listo: true, error: null, services: [], insumos: datos.insumos, mecanicos: [], asignaciones: datos.asignaciones }) };
});

const pantalla = (clase: "filtro" | "aceite", q = "") =>
  renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [`/panel/taller/stock${q ? `?q=${encodeURIComponent(q)}` : ""}`] }, createElement(StockConsumibles, { clase })));

beforeEach(() => {
  rol.escribe = true;
  rol.ve = true;
  datos.insumos = [
    insumo(1, { modelo: "B 9532 / 953250" }),
    insumo(2, { modelo: "W 962" }),
    insumo(3, { tipo: "aire_motor", modelo: "AF 25550", existencia: 0 }),
    insumo(4, { tipo: "trampa_gasoil", modelo: "Viejo 7", activo: false, existencia: -2 }),
    insumo(5, { clase: "aceite", tipo: "motor", marca: "Shell", modelo: "15W40", unidad: "L", existencia: 40 }),
  ];
  datos.asignaciones = [
    { truck_id: 1, tipo: "aceite_motor", insumo_id: 1 },
    { truck_id: 1, tipo: "aire_motor", insumo_id: 3 },
    { truck_id: 1, tipo: "trampa_gasoil", insumo_id: 4 },
    { truck_id: 1, tipo: "motor", insumo_id: 5 },
  ];
});

describe("buscador de insumos", () => {
  it("tiene el campo «Buscar por código o por matrícula»", () => {
    expect(pantalla("filtro")).toContain("Buscar por código o por matrícula");
  });

  it("«b 9532» deja sólo el filtro B 9532 / 953250", () => {
    const html = pantalla("filtro", "b 9532");
    expect(html).toContain('data-insumo="1"');
    expect(html).not.toContain('data-insumo="2"');
    expect(html).not.toContain("data-lo-que-lleva");
  });

  it("encuentra por el equivalente después de la barra", () => {
    expect(pantalla("filtro", "953250")).toContain('data-insumo="1"');
  });

  it("un modelo de baja aparece al buscarlo, marcado", () => {
    const html = pantalla("filtro", "viejo 7");
    expect(html).toContain('data-insumo="4"');
    expect(html).toContain("(de baja)");
  });

  it("si nada coincide, lo dice", () => {
    expect(pantalla("filtro", "zzzz")).toContain("data-sin-coincidencias");
  });

  it("con una matrícula muestra «Lo que lleva el GTP 4413» con su stock y los avisos", () => {
    const html = pantalla("filtro", "4413");
    expect(html).toContain("Lo que lleva el GTP 4413");
    expect(html).toContain('data-linea-de-tipo="aceite_motor"');
    expect(html).toContain('data-aviso="sin_stock"');
    expect(html).toContain('data-aviso="negativo"');
    expect(html).not.toContain("15W40");
  });

  it("lo mismo en Aceites", () => {
    const html = pantalla("aceite", "gtp 4413");
    expect(html).toContain("Lo que lleva el GTP 4413");
    expect(html).toContain("15W40");
    expect(html).toContain("40 L");
  });

  it("un camión sin nada asignado lo dice y explica cómo asignar", () => {
    const html = pantalla("filtro", "4325");
    expect(html).toContain("Lo que lleva el GTP 4325");
    expect(html).toContain("todavía no tiene filtros asignados");
    expect(html).toContain("Matrículas");
  });

  it("con una matrícula no se ven los grupos que no tienen ningún modelo", () => {
    const html = pantalla("filtro", "4413");
    expect(html).toContain('data-insumo="2"');
    expect(html).not.toContain("Todavía no hay modelos cargados");
  });

  it("sin buscar, los grupos vacíos sí se ven", () => {
    expect(pantalla("filtro")).toContain("Todavía no hay modelos cargados");
  });

  it("los botones de cada modelo se escriben igual: mayúscula sólo al empezar", () => {
    const html = pantalla("filtro");
    for (const rotulo of ["Compra", "Corregir cantidad", "Historial", "Matrículas", "Editar nombre", "Dar de baja"]) expect(html).toContain(`>${rotulo}</button>`);
    expect(html).not.toMatch(/<button[^>]*capitalize/);
  });

  it("el encargado (sin precios) no ve ninguno, ni en el bloque del camión", () => {
    rol.ve = false;
    for (const q of ["", "4413", "b9532"]) {
      const html = pantalla("filtro", q);
      expect(html).not.toMatch(/US\$|12,5|data-precio/);
    }
  });
});
