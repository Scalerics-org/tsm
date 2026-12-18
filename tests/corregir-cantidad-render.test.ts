import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Insumo } from "../shared/taller/insumos";
import { CorregirCantidad } from "../src/features/taller/CorregirCantidad";

/** «Corregir cantidad» (SCAL-313): Sumar y Restar como botones grandes, y el atajo «Pasar a otro modelo». */

const insumo = (id: number, o: Partial<Insumo> = {}): Insumo => ({ id, clase: "filtro", tipo: "aire_motor", marca: "Mann", modelo: `M${id}`, unidad: "u", activo: true, existencia: 5, ...o });
const datos = vi.hoisted(() => ({ insumos: [] as Insumo[] }));
vi.mock("../src/features/taller/services-api", async (importarOriginal) => {
  const original = await importarOriginal<typeof import("../src/features/taller/services-api")>();
  return { ...original, useServices: () => ({ listo: true, error: null, services: [], insumos: datos.insumos, mecanicos: [], asignaciones: [] }) };
});

const pantalla = (i: Insumo) => renderToStaticMarkup(createElement(CorregirCantidad, { insumo: i, onListo: () => {} }));

describe("Corregir cantidad", () => {
  it("ofrece Sumar, Restar y Pasar a otro modelo, y no pide escribir ningún signo", () => {
    datos.insumos = [insumo(1), insumo(2)];
    const html = pantalla(datos.insumos[0]);
    expect(html).toContain('data-modo="sumar"');
    expect(html).toContain('data-modo="restar"');
    expect(html).toContain("Pasar a otro modelo");
    expect(html).not.toMatch(/negativo|\(-\)/i);
    expect(html).not.toContain("data-guardar-correccion");
  });
});
