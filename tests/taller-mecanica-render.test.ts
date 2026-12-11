import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { componentesSinHistoria } from "../shared/taller/componentes";
import type { ItemHecho, Service, Vehiculo } from "../shared/taller/tipos";
import { NuevaReparacion } from "../src/features/taller/NuevaReparacion";
import { SeccionDeComponente } from "../src/features/taller/SeccionDeComponente";
import { TabMecanica } from "../src/features/taller/TabMecanica";
import { TabServices } from "../src/features/taller/TabServices";

// El rol del usuario: el lector ("solo mirar") ve las reparaciones pero no carga ninguna.
const rol = vi.hoisted(() => ({ soloMirar: false }));
vi.mock("../src/lib/auth", () => ({ usePuedeCargarTaller: () => !rol.soloMirar, usePuedeVerPrecios: () => true, usePuedeEditarPrecios: () => true }));
vi.mock("../src/features/taller/FlotaReal", () => ({ useFlota: () => ({ choferes: ["Pedro"], choferesConId: [{ id: 3, name: "Pedro" }], flota: [] }) }));
vi.mock("../src/features/taller/services-api", async (importarOriginal) => {
  const original = await importarOriginal<typeof import("../src/features/taller/services-api")>();
  return { ...original, useServices: () => ({ listo: true, error: null, services: [], insumos: [], mecanicos: [{ id: 1, nombre: "Raúl", user_id: null, activo: 1 }], asignaciones: [] }) };
});

const item = (seccion: string, pieza: string, accion: ItemHecho["accion"], obs = ""): ItemHecho => ({ seccion, sujeto: "", pieza, accion, obs });
const service = (dbId: number, fecha: string, km: number, tipos: Service["tipos"], items: ItemHecho[]): Service => ({
  id: `db-${dbId}`,
  dbId,
  tipos,
  fecha,
  km,
  chofer: "Pedro",
  mecanico: "Raúl",
  mecanicos: ["Raúl"],
  obs: "",
  items,
});

const vehiculo = {
  id: 1,
  patente: "GTP 4238",
  tipo: "camion",
  unidad: "km",
  km: 150_000,
  kmPorDia: 0,
  cadaService: 25_000,
  lectura: "2026-12-01",
  choferAsignado: "Pedro",
  componentes: componentesSinHistoria("camion"),
  services: [
    service(1, "2026-06-01", 100_000, ["A"], []),
    service(2, "2026-10-01", 110_000, [], [item("Chasis", "Barras de dirección", "reparado", "la vieja")]),
    service(3, "2026-12-09", 129_000, [], [item("Dirección", "Barras de dirección", "reparado", "la izquierda"), item("Dirección", "Barras de dirección", "nuevo", "la derecha")]),
    service(4, "2026-12-10", 129_500, [], [{ seccion: "Chasis", sujeto: "Trabajo", pieza: "Soldadura de soporte de tanque", accion: "hecho", obs: "" }]),
  ],
} as unknown as Vehiculo;

const dentro = (ui: ReturnType<typeof createElement>, ruta = "/panel/taller/GTP-4238") => renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [ruta] }, ui));

beforeEach(() => {
  rol.soloMirar = false;
});

describe("solapa Mecánica", () => {
  it("lista las reparaciones, la más nueva primero, con sus dos renglones (reparada y nueva)", () => {
    const html = dentro(createElement(TabMecanica, { vehiculo }));
    expect(html.match(/data-reparacion/g)).toHaveLength(3);
    expect(html.indexOf("la izquierda")).toBeLessThan(html.indexOf("la vieja"));
    expect(html.match(/data-renglon-guardado/g)).toHaveLength(4);
    // El trabajo sin pieza se ve como un renglón más: «Trabajo · descripción · componente».
    expect(html).toContain("Soldadura de soporte de tanque");
    expect(html).toContain("Trabajo");
    expect(html).toContain("Reparada");
    expect(html).toContain("Nueva");
    expect(html).not.toContain("service/db-1");
  });

  it("el que escribe ve «Nueva reparación»; el lector mira y no ve el botón", () => {
    expect(dentro(createElement(TabMecanica, { vehiculo }))).toContain("data-nueva-reparacion-boton");
    rol.soloMirar = true;
    const html = dentro(createElement(TabMecanica, { vehiculo }));
    expect(html).not.toContain("data-nueva-reparacion-boton");
    expect(html).toContain("la izquierda");
  });
});

describe("solapa Services", () => {
  it("lista sólo los services de mantenimiento: la reparación ya no aparece", () => {
    const html = dentro(createElement(TabServices, { vehiculo }));
    expect(html).toContain("service/db-1");
    expect(html).not.toContain("service/db-2");
    expect(html).not.toContain("service/db-3");
    expect(html).not.toContain("service/db-4");
  });
});

describe("«Nueva reparación»", () => {
  it("desde un componente llega con ese componente elegido y sus piezas para elegir", () => {
    const html = dentro(createElement(NuevaReparacion, { vehiculo }), "/panel/taller/GTP-4238/nueva-reparacion?comp=direccion");
    expect(html).toContain('<option value="direccion" selected');
    expect(html).toContain("Barras de dirección");
    expect(html).toContain("Caja de dirección");
    expect(html).toContain("Guardar reparación");
    // No hay paso de tipos de service.
    expect(html).not.toContain("Tipos de service");
  });

  it("tiene los atajos de un toque para Soldadura y Herrería, y la opción «Trabajo»", () => {
    const html = dentro(createElement(NuevaReparacion, { vehiculo }), "/panel/taller/GTP-4238/nueva-reparacion");
    expect(html).toContain('data-atajo-trabajo="Soldadura"');
    expect(html).toContain('data-atajo-trabajo="Herrería"');
    expect(html).toContain('data-accion="trabajo"');
  });

  it("sin componente pedido arranca vacío y no se puede guardar", () => {
    const html = dentro(createElement(NuevaReparacion, { vehiculo }), "/panel/taller/GTP-4238/nueva-reparacion");
    expect(html).not.toMatch(/<option value="[a-z]+" selected/);
    expect(html).toMatch(/data-guardar-reparacion[^>]*disabled/);
  });

  it("«Cargar reparación» de un componente abre la reparación con ese componente", () => {
    const direccion = vehiculo.componentes.find((c) => c.id === "direccion")!;
    const html = dentro(createElement(SeccionDeComponente, { vehiculo, componente: direccion }));
    expect(html).toContain("nueva-reparacion?comp=direccion");
    expect(html).not.toContain("nuevo-service");
  });
});
