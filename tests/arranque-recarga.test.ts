import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * public/arranque.js (SCAL-291, SCAL-298): la red de seguridad del arranque. Se ejecuta el archivo de verdad contra una ventana de
 * mentira: el primer fallo de un archivo de /assets/ recarga (después de la espera), el segundo del MISMO archivo —pase el tiempo
 * que pase— deja el aviso, un archivo nuevo (otro deploy) vuelve a recargar una vez, y con la app ya pintada no hace nada.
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
  const pintar = () => raiz.childNodes.push({});
  return { ventana, oyentes, raiz, boton, reload, datos, fallo, pintar };
}

const script = (src: string) => ({ tagName: "SCRIPT", src });
const modulepreload = (href: string) => ({ tagName: "LINK", rel: "modulepreload", href });
const ENTRADA = "https://tsm.test/assets/index-abc123.js";

beforeEach(() => {
  vi.useFakeTimers();
});

describe("arranque.js", () => {
  it("escucha los errores en captura (los de recursos no burbujean)", () => {
    const { oyentes } = ventanaFalsa();
    expect(oyentes).toHaveLength(1);
    expect(oyentes[0]).toMatchObject({ tipo: "error", captura: true });
  });

  it("el primer fallo del script de entrada deja el archivo en la marca y recarga recién pasada la espera", () => {
    const w = ventanaFalsa();
    w.fallo(script(ENTRADA));
    expect(w.datos.get(CLAVE)).toBe("index-abc123.js");
    expect(w.reload).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1499);
    expect(w.reload).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(w.reload).toHaveBeenCalledTimes(1);
    expect(w.raiz.innerHTML).toBe("");
  });

  it("un modulepreload de /assets/ que falla antes de que la app pinte también cuenta", () => {
    const w = ventanaFalsa();
    w.fallo(modulepreload("https://tsm.test/assets/TallerMaqueta-xyz.js"));
    vi.advanceTimersByTime(2000);
    expect(w.reload).toHaveBeenCalledTimes(1);
  });

  it("el segundo fallo del MISMO archivo no recarga y deja el aviso con su botón, pase el tiempo que pase", () => {
    const w = ventanaFalsa({ marca: "index-abc123.js" });
    vi.advanceTimersByTime(3_600_000);
    w.fallo(script(`${ENTRADA}?v=2`));
    vi.advanceTimersByTime(5000);
    expect(w.reload).not.toHaveBeenCalled();
    expect(w.raiz.innerHTML).toContain("No se pudo abrir la app.");
    expect(w.raiz.innerHTML).toContain("Tocá para recargar");
    w.boton.onclick?.();
    expect(w.reload).toHaveBeenCalledTimes(1);
  });

  it("más de 10 s entre dos fallos del mismo archivo no entra en bucle (antes la ventana vencía y recargaba otra vez)", () => {
    const w = ventanaFalsa();
    w.fallo(script(ENTRADA));
    vi.advanceTimersByTime(1500);
    expect(w.reload).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_000);
    w.fallo(script(ENTRADA));
    vi.advanceTimersByTime(60_000);
    expect(w.reload).toHaveBeenCalledTimes(1);
    expect(w.raiz.innerHTML).toContain("No se pudo abrir la app.");
  });

  it("un archivo nuevo, de otro deploy, sí recarga una vez", () => {
    const w = ventanaFalsa({ marca: "index-abc123.js" });
    w.fallo(script("https://tsm.test/assets/index-zzz999.js"));
    vi.advanceTimersByTime(2000);
    expect(w.reload).toHaveBeenCalledTimes(1);
    expect(w.datos.get(CLAVE)).toBe("index-zzz999.js");
    w.fallo(script("https://tsm.test/assets/index-zzz999.js"));
    vi.advanceTimersByTime(2000);
    expect(w.reload).toHaveBeenCalledTimes(1);
  });

  it("con la app ya pintada (#root con contenido) un recurso que falla no recarga ni tapa nada", () => {
    const w = ventanaFalsa({ raizOcupada: true });
    w.fallo(modulepreload("https://tsm.test/assets/TallerMaqueta-xyz.js"));
    w.fallo(script(ENTRADA));
    vi.advanceTimersByTime(5000);
    expect(w.reload).not.toHaveBeenCalled();
    expect(w.datos.size).toBe(0);
    expect(w.raiz.innerHTML).toBe("");
  });

  it("si la app pinta durante la espera, cancela la recarga", () => {
    const w = ventanaFalsa();
    w.fallo(modulepreload("https://tsm.test/assets/TallerMaqueta-xyz.js"));
    w.pintar();
    vi.advanceTimersByTime(5000);
    expect(w.reload).not.toHaveBeenCalled();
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
    w.fallo(script(ENTRADA));
    vi.advanceTimersByTime(5000);
    expect(w.reload).not.toHaveBeenCalled();
  });

  it("comparte la clave con SCAL-286 (misma marca, y para el archivo de entrada el mismo valor que su versión)", () => {
    const w = ventanaFalsa();
    w.fallo(script(ENTRADA));
    expect(w.datos.get(CLAVE)).toBe("index-abc123.js");
  });
});
