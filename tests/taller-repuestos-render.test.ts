import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { StockPage } from "../src/features/taller/StockPage";

// El rol del usuario: el lector ("solo mirar") no ve los botones de escribir.
const rol = vi.hoisted(() => ({ soloMirar: false }));
vi.mock("../src/lib/auth", () => ({ usePuedeCargarTaller: () => !rol.soloMirar, usePuedeVerPrecios: () => true, usePuedeEditarPrecios: () => true }));

// Aceites y Filtros leen la flota (el buscador por matrícula): acá no hace falta el proveedor.
vi.mock("../src/features/taller/FlotaReal", () => ({ useFlota: () => ({ choferes: [], choferesConId: [], flota: [] }) }));

// Los repuestos de ejemplo: uno con stock, uno agotado y uno de otra condición.
vi.mock("../src/features/taller/repuestos-api", async (importarOriginal) => {
  const original = await importarOriginal<typeof import("../src/features/taller/repuestos-api")>();
  const datos = {
    listo: true,
    error: false,
    repuestos: [
      { id: 1, nombre: "Bomba de agua", condicion: "nueva", obs: "Volvo FH", existencia: 3 },
      { id: 2, nombre: "Bomba de agua", condicion: "usada", obs: "", existencia: 0 },
      { id: 3, nombre: "Turbo", condicion: "reparada", obs: "", existencia: 1 },
    ],
    movimientos: [],
    vehiculos: [{ id: 7, plate: "GTP 4325" }],
  };
  return { ...original, useRepuestos: () => datos };
});

const renderizar = (query: string) => renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [`/panel/taller/stock${query}`] }, createElement(StockPage)));

beforeEach(() => {
  rol.soloMirar = false;
});

describe("Stock · pestaña Repuestos", () => {
  it("lista lo que hay con su condición y su cantidad, y esconde lo agotado", () => {
    const html = renderizar("?tab=repuestos");
    expect(html).toContain("Repuestos");
    expect(html).toContain("Bomba de agua");
    expect(html).toContain("Volvo FH");
    expect(html).toContain("Turbo");
    expect(html).toContain('data-condicion="nueva"');
    expect(html).toContain('data-condicion="reparada"');
    expect(html).not.toContain('data-condicion="usada"');
    expect(html).toContain("Ver los 1 sin existencias");
  });

  it("el que escribe ve agregar, entra, sale y corregir; el lector no ve ninguno", () => {
    const conPermiso = renderizar("?tab=repuestos");
    for (const clave of ["data-agregar-repuesto", "data-entra", "data-sale", "data-editar"]) expect(conPermiso).toContain(clave);
    rol.soloMirar = true;
    const sinPermiso = renderizar("?tab=repuestos");
    for (const clave of ["data-agregar-repuesto", "data-entra", "data-sale", "data-editar"]) expect(sinPermiso).not.toContain(clave);
    expect(sinPermiso).toContain("Bomba de agua");
  });

  it("las otras pestañas no muestran repuestos", () => {
    expect(renderizar("?tab=aceites")).not.toContain("Turbo");
  });
});
