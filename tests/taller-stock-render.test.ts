import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StockPage } from "../src/features/taller/StockPage";

// El rol del usuario: el lector ("solo mirar") no ve los botones de escribir. Se controla desde cada prueba.
const rol = vi.hoisted(() => ({ soloMirar: false }));
vi.mock("../src/lib/auth", () => ({ usePuedeCargarTaller: () => !rol.soloMirar, usePuedeVerPrecios: () => true, usePuedeEditarPrecios: () => true }));

// Los hooks del store usan useSyncExternalStore (y la base): acá se leen insumos de ejemplo fijos. Las cubiertas, un stock de ejemplo.
vi.mock("../src/features/taller/services-api", async (importarOriginal) => {
  const original = await importarOriginal<typeof import("../src/features/taller/services-api")>();
  const insumos = [
    { id: 1, clase: "filtro", tipo: "aceite_motor", marca: "Mann", modelo: "LF3000", unidad: "u", activo: true, existencia: 7 },
    { id: 2, clase: "filtro", tipo: "cabina", marca: "", modelo: "CU 2442", unidad: "u", activo: true, existencia: -1 },
    { id: 3, clase: "aceite", tipo: "motor", marca: "Shell", modelo: "15W40", unidad: "L", activo: true, existencia: 120 },
    { id: 4, clase: "aceite", tipo: "aceite_caja", marca: "", modelo: "80W90", unidad: "L", activo: true, existencia: 30 },
    { id: 5, clase: "aceite", tipo: "aceite_diferencial", marca: "", modelo: "85W140", unidad: "L", activo: true, existencia: 18 },
  ];
  return { ...original, useServices: () => ({ listo: true, error: null, services: [], insumos, mecanicos: [], asignaciones: [] }) };
});
// La flota (las matrículas que usan cada modelo) llega de la base: acá, una flota de ejemplo.
vi.mock("../src/features/taller/FlotaReal", async (importarOriginal) => {
  const original = await importarOriginal<typeof import("../src/features/taller/FlotaReal")>();
  return { ...original, useFlota: () => ({ flota: [], choferes: [], choferesConId: [] }) };
});
vi.mock("../src/features/taller/cubiertas-api", async (importarOriginal) => {
  const original = await importarOriginal<typeof import("../src/features/taller/cubiertas-api")>();
  const { CUBIERTAS_EN_STOCK } = await import("../src/features/taller/datos-extra");
  return {
    ...original,
    useStock: () => CUBIERTAS_EN_STOCK,
    useBajas: () => [],
  };
});

/** La página de Stock con la URL dada (el router en memoria lee la query igual que el de la app). */
function renderizar(query: string): string {
  return renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [`/panel/taller/stock${query}`] }, createElement(StockPage)));
}

beforeEach(() => {
  rol.soloMirar = false;
});

describe("Stock: una pestaña por vez", () => {
  it("sin tab abre Cubiertas y no muestra aceites ni filtros", () => {
    const html = renderizar("");
    expect(html).toContain("Cubiertas");
    expect(html).toContain("+ Agregar");
    expect(html).not.toContain("LF3000");
    expect(html).not.toContain("Líquido de caja y diferencial");
  });

  it("tab=aceites muestra cada tipo de aceite con sus movimientos, y no los filtros", () => {
    const html = renderizar("?tab=aceites");
    expect(html).toContain("Aceite de motor");
    expect(html).toContain("Aceite de caja");
    expect(html).toContain("Aceite de diferencial");
    expect(html).not.toContain("Aceite de caja y diferencial");
    expect(html).toContain("80W90");
    expect(html).toContain("85W140");
    expect(html).toContain("15W40");
    expect(html).toContain(">Historial<");
    expect(html).not.toContain("LF3000");
  });

  it("tab=filtros muestra cada modelo con su tipo, y no los aceites", () => {
    const html = renderizar("?tab=filtros");
    expect(html).toContain("LF3000");
    expect(html).toContain("Filtro de aceite");
    expect(html).toContain("En negativo");
    expect(html).not.toContain("80W90");
  });

  it("un tab que no existe abre Cubiertas", () => {
    expect(renderizar("?tab=otra-cosa")).toContain("+ Agregar");
  });
});

describe("Stock: el lector sólo mira", () => {
  it("no ve los botones de agregar, comprar, editar ni eliminar, en ninguna pestaña", () => {
    rol.soloMirar = true;
    for (const query of ["", "?tab=aceites", "?tab=filtros"]) {
      const html = renderizar(query);
      expect(html).not.toContain("+ Agregar");
      expect(html).not.toContain('data-accion="compra"');
      expect(html).not.toContain("Corregir cantidad");
      expect(html).not.toContain("Editar nombre");
      expect(html).not.toContain("Dar de baja");
    }
  });

  it("el que escribe sí los ve", () => {
    const html = renderizar("?tab=filtros");
    expect(html).toContain("+ Agregar");
    expect(html).toContain(">Compra<");
    expect(html).toContain("Corregir cantidad");
    expect(html).toContain("Editar nombre");
    expect(html).toContain("Dar de baja");
  });
});
