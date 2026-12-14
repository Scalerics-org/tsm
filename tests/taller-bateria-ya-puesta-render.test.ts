import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { DatosDeBaterias } from "../src/features/taller/baterias-vista";
import { PonerBateria } from "../src/features/taller/BateriasDialogos";

// «Poner una batería»: sin baterías en stock viene elegido «Cargar una que ya está puesta» y no aparece el aviso que bloqueaba (Raúl, 14/12).
const rol = vi.hoisted(() => ({ edita: true }));
vi.mock("../src/lib/auth", () => ({ usePuedeEditarPrecios: () => rol.edita, usePuedeVerPrecios: () => rol.edita, usePuedeCargarTaller: () => true }));
vi.mock("../src/features/taller/Dialogo", () => ({ Dialogo: ({ children }: { children: ReactNode }) => createElement("div", null, children) }));
vi.mock("../src/features/taller/FlotaReal", () => ({ useFlotaSiHay: () => ({ choferesConId: [{ id: 3, name: "Pedro" }] }) }));
vi.mock("../src/features/taller/services-api", () => ({ useServices: () => ({ mecanicos: [{ id: 1, nombre: "Raúl", user_id: null, activo: 1 }] }) }));

const modelo = { id: 1, marca: "Moura", modelo: "M180", amperes: 180, garantia_meses: 18, activo: 1 };
const enStock = { id: 5, modelo_id: 1, codigo: null, fecha_compra: null, proveedor: "", precio_usd: null, estado: "stock", obs: "", version: 1 };
const datos = (baterias: unknown[]) => ({ modelos: [modelo], baterias, puestas: [], vehiculos: [] }) as unknown as DatosDeBaterias;
const dibujar = (d: DatosDeBaterias) => renderToStaticMarkup(createElement(PonerBateria, { datos: d, truckId: 1, posicion: 1, patente: "GTP 4413", onCerrar: () => {} }));

describe("Poner una batería", () => {
  it("sin stock: viene elegida «ya puesta», con sus campos, y no está el aviso rojo ni el botón deshabilitado", () => {
    const html = dibujar(datos([]));
    expect(html).toMatch(/data-modo="ya"[^>]*>/);
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain("data-ya-puesta");
    expect(html).toContain("data-fecha-compra");
    expect(html).not.toContain("data-sin-stock");
    expect(html).not.toMatch(/data-guardar-puesta[^>]*disabled/);
    expect(html).toContain("Cargar la batería");
  });

  it("con stock: sigue eligiendo del stock, y la otra opción está a un toque", () => {
    const html = dibujar(datos([enStock]));
    expect(html).toContain("data-bateria");
    expect(html).not.toContain("data-ya-puesta");
    expect(html).toContain("Cargar una que ya está puesta");
    expect(html).toContain("Poner la batería");
  });

  it("el precio sólo aparece para quien edita precios (el encargado no lo ve)", () => {
    expect(dibujar(datos([]))).toContain("data-precio");
    rol.edita = false;
    expect(dibujar(datos([]))).not.toContain("data-precio");
    rol.edita = true;
  });
});