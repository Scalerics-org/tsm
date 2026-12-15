import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * public/arranque.js (SCAL-291): la red de seguridad del arranque. Se ejecuta el archivo de verdad contra una ventana de mentira:
 * primer fallo de /assets/ recarga (después de la espera), el segundo dentro de la ventana deja el aviso, y lo que no es de /assets/
 * no hace nada.
 */

const CODIGO = readFileSync(new URL("../public/arranque.js", import.meta.url), "utf8");
const CLAVE = "tsm_recarga_por_version";

type Oyente = (e: unknown) => void;
interface Raiz {
  childNodes: unknown[];
  innerHTML: string;
}

function ventanaFalsa(opciones: { almacenRoto?: boolean; marca?: string; raizOcupada?: boolean } = {}) {
  const datos = new Map<string, string>(opciones.marca ? [[CLAVE, opciones.marca]] : []);
  const oyentes: { tipo: string; f: Oyente; captura: unknown }[] = [];
  const raiz: Raiz = { childNodes: opciones.raizOcupada ? [{}] : [], innerHTML: "" };
  const boton = { onclick: null as null | (() => void) };
  const reload = vi.fn();
  const ventana = {
    document: { getElementById: (id: string) => (id === "root" ? raiz : id === "tsm-recargar" ? boton : null) },
    sessionStorage: {
      getItem: (k: string) => {
        if (opciones.almacenRoto) throw new Error("bloqueado");
        return datos.get(k) ?? null;
      },
      setItem: (k: string, v: string) => {
        if (opciones.almacenRoto) throw new Error("bloqueado");
        datos.set(k, v);
      },
    },
    location: { reload },
    addEventListener: (tipo: string, f: Oyente, captura: unknown) => void oyentes.push({ tipo, f, captura }),
    setTimeout: (f: () => void, ms: number) => setTimeout(f, ms),
  };
  new Function("window", CODIGO)(ventana);
  const fallo = (target: unknown) => oyentes.filter((o) => o.tipo === "error").forEach((o) => o.f({ target }));
  return { ventana, oyentes, raiz, boton, reload, datos, fallo };
}

const script = (src: string) => ({ tagName: "SCRIPT", src });
const modulepreload = (href: string) => ({ tagName: "LINK", rel: "modulepreload", href });

beforeEach(() => {
  vi.useFakeTimers();
});

describe("arranque.js", () => {
  it("escucha los errores en captura (los de recursos no burbujean)", () => {
    const { oyentes } = ventanaFalsa();
    expect(oyentes).toHaveLength(1);
    expect(oyentes[0]).toMatchObject({ tipo: "error", captura: true });
  });

  it("el primer fallo del script de entrada deja la marca y recarga recién pasada la espera", () => {
    const w = ventanaFalsa();
    w.fallo(script("https://tsm.test/assets/index-abc123.js"));
    expect(w.datos.has(CLAVE)).toBe(true);
    expect(w.reload).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1499);
    expect(w.reload).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(w.reload).toHaveBeenCalledTimes(1);
    expect(w.raiz.innerHTML).toBe("");
  });

  it("un modulepreload de /assets/ que falla también cuenta", () => {
    const w = ventanaFalsa();
    w.fallo(modulepreload("https://tsm.test/assets/TallerMaqueta-xyz.js"));
    vi.advanceTimersByTime(2000);
    expect(w.reload).toHaveBeenCalledTimes(1);
  });

  it("el segundo fallo dentro de la ventana no recarga y deja el aviso con su botón", () => {
    const w = ventanaFalsa({ marca: String(Date.now() - 3000) });
    w.fallo(script("/assets/index-abc123.js"));
    vi.advanceTimersByTime(5000);
    expect(w.reload).not.toHaveBeenCalled();
    expect(w.raiz.innerHTML).toContain("No se pudo abrir la app.");
    expect(w.raiz.innerHTML).toContain("Tocá para recargar");
    w.boton.onclick?.();
    expect(w.reload).toHaveBeenCalledTimes(1);
  });

  it("pasada la ventana de 10 s vuelve a poder recargar", () => {
    const w = ventanaFalsa({ marca: String(Date.now() - 10_000) });
    w.fallo(script("/assets/index-abc123.js"));
    vi.advanceTimersByTime(2000);
    expect(w.reload).toHaveBeenCalledTimes(1);
  });

  it("no pisa una pantalla que ya está pintada", () => {
    const w = ventanaFalsa({ marca: String(Date.now() - 1000), raizOcupada: true });
    w.fallo(script("/assets/index-abc123.js"));
    expect(w.raiz.innerHTML).toBe("");
  });

  it("un error de algo que no es de /assets/ no hace nada", () => {
    const w = ventanaFalsa();
    w.fallo(script("https://static.cloudflareinsights.com/beacon.min.js"));
    w.fallo({ tagName: "IMG", src: "/assets/foto.png" });
    w.fallo(modulepreload("/otra-cosa/x.js"));
    w.fallo(null);
    w.fallo({});
    vi.advanceTimersByTime(5000);
    expect(w.reload).not.toHaveBeenCalled();
    expect(w.datos.size).toBe(0);
    expect(w.raiz.innerHTML).toBe("");
  });

  it("sin sessionStorage no recarga (no se podría garantizar una sola vez)", () => {
    const w = ventanaFalsa({ almacenRoto: true });
    w.fallo(script("/assets/index-abc123.js"));
    vi.advanceTimersByTime(5000);
    expect(w.reload).not.toHaveBeenCalled();
  });

  it("comparte la marca con SCAL-286: la misma clave y el mismo formato (milisegundos)", () => {
    const w = ventanaFalsa();
    w.fallo(script("/assets/index-abc123.js"));
    expect(Number(w.datos.get(CLAVE))).toBeGreaterThan(0);
  });
});
