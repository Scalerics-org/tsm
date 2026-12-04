import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MecanicosPage } from "../src/features/taller/MecanicosPage";

// Quién mira: el lector ("solo mirar": no puede cargar en el Taller) o Raúl. Se controla desde cada prueba.
const rol = vi.hoisted(() => ({ puede: true }));
vi.mock("../src/lib/auth", () => ({ usePuedeCargarTaller: () => rol.puede, usePuedeVerPrecios: () => true, usePuedeEditarPrecios: () => rol.puede }));
vi.mock("../src/features/taller/services-api", async (importarOriginal) => {
  const original = await importarOriginal<typeof import("../src/features/taller/services-api")>();
  return { ...original, useServices: () => ({ listo: true, services: [], insumos: [], asignaciones: [], mecanicos: [{ id: 1, nombre: "Raúl", activo: true }] }) };
});

beforeEach(() => {
  rol.puede = true;
});

describe("Mecánicos: el lector ve la lista y no la modifica", () => {
  it("quien carga ve el campo para agregar y el botón de dar de baja", () => {
    const html = renderToStaticMarkup(createElement(MecanicosPage));
    expect(html).toContain("data-agregar-mecanico");
    expect(html).toContain("Dar de baja");
  });

  it("el lector ve a los mecánicos pero ni el campo, ni Agregar, ni Dar de baja", () => {
    rol.puede = false;
    const html = renderToStaticMarkup(createElement(MecanicosPage));
    expect(html).toContain("Raúl");
    expect(html).not.toContain("data-agregar-mecanico");
    expect(html).not.toContain("data-nombre-mecanico");
    expect(html).not.toContain("Dar de baja");
    expect(html).not.toContain("Reactivar");
  });
});
