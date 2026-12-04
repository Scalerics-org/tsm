import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
// Quién mira: Raúl (ve el precio y el costo por km) o el encargado (no ve nada de dinero). Se controla desde cada prueba.
const quien = vi.hoisted(() => ({ vePrecios: true }));
vi.mock("../src/lib/auth", () => ({ usePuedeVerPrecios: () => quien.vePrecios }));
import { ListaDeRecorrido } from "../src/features/taller/RecorridoDeCubierta";
import type { RecorridoDeCubierta } from "../shared/taller/movimientos";

const recorrido = (totalKm: number): RecorridoDeCubierta => ({
  lineas: [{ donde: "GTP 4321 pos. 1", cuando: "del 01/01/2026 al 01/06/2026", km: 100_000 }, { donde: "GTP 4321 pos. 5", cuando: "del 01/06/2026 al 01/12/2026", km: 50_000 }],
  balanceos: [],
  totalKm,
});

describe("el recorrido de una cubierta con precio", () => {
  it("el ejemplo de Raúl: US$ 300 y 150.000 km dan US$ 0,0020 por km «al darse de baja»", () => {
    const html = renderToStaticMarkup(createElement(ListaDeRecorrido, { recorrido: recorrido(150_000), precioUsd: 300, terminada: true }));
    expect(html).toContain("data-costo-por-km");
    expect(html).toContain("US$ 300,00");
    expect(html).toContain("US$ 0,0020");
    expect(html).toContain("al darse de baja");
  });
  it("si todavía está en uso dice «hasta ahora»; sin km no inventa un costo; sin precio no muestra el bloque", () => {
    expect(renderToStaticMarkup(createElement(ListaDeRecorrido, { recorrido: recorrido(150_000), precioUsd: 300 }))).toContain("hasta ahora");
    expect(renderToStaticMarkup(createElement(ListaDeRecorrido, { recorrido: recorrido(0), precioUsd: 300 }))).toContain("Sin km todavía");
    expect(renderToStaticMarkup(createElement(ListaDeRecorrido, { recorrido: recorrido(150_000), precioUsd: null }))).not.toContain("data-costo-por-km");
  });
});

describe("el encargado no ve el precio ni el costo por km", () => {
  it("aunque llegue un precio, no dibuja el bloque; los km del recorrido sí se ven", () => {
    quien.vePrecios = false;
    try {
      const html = renderToStaticMarkup(createElement(ListaDeRecorrido, { recorrido: recorrido(150_000), precioUsd: 300, terminada: true }));
      expect(html).not.toContain("data-costo-por-km");
      expect(html).not.toContain("US$");
      expect(html).not.toContain("Precio de compra");
      expect(html).toContain("GTP 4321 pos. 1");
      expect(html).toContain("150.000");
    } finally {
      quien.vePrecios = true;
    }
  });
});
