/**
 * Que la app se recargue sola cuando cambió la versión (SCAL-286, SCAL-298).
 *
 * Si alguien tiene la app abierta durante un deploy, el código que ya cargó apunta a pantallas
 * (`/assets/xxx-HASH.js`) que ya no existen. Como el hosting devuelve index.html con 200 para
 * cualquier ruta, el import falla con un error de MIME y la pantalla queda en blanco.
 *
 * La salida es recargar UNA vez por versión: la marca de sessionStorage guarda QUÉ versión estaba corriendo cuando se recargó, no
 * cuándo. Antes era una ventana de 10 s, y con poca señal (la recarga y el fallo siguiente tardaban más) se recargaba otra vez, sin
 * fin. Ahora, si la misma versión vuelve a fallar después de recargar, no se recarga de nuevo; si salió una versión nueva, sí, una vez.
 * Sin señal tampoco se recarga: recargar sin red sólo cambia la pantalla por la de "sin señal".
 */
import { lazy, type ComponentType, type LazyExoticComponent } from "react";
import { versionPropia } from "./version-app";

export const CLAVE_RECARGA = "tsm_recarga_por_version";

export interface EntornoDeRecarga {
  leer: (clave: string) => string | null;
  guardar: (clave: string, valor: string) => void;
  recargar: () => void;
  /** Hay red (según el navegador). */
  enLinea: () => boolean;
  /** La versión que está corriendo (el archivo de entrada, `index-HASH.js`), o null en desarrollo. */
  version: () => string | null;
}

function entornoDelNavegador(): EntornoDeRecarga {
  return {
    // sessionStorage puede estar bloqueado: sin marca no se puede garantizar "una sola vez", así que no se recarga.
    leer: (c) => sessionStorage.getItem(c),
    guardar: (c, v) => sessionStorage.setItem(c, v),
    recargar: () => window.location.reload(),
    enLinea: () => navigator.onLine !== false,
    version: () => versionPropia(),
  };
}

/** En desarrollo no hay hash: todo es "la misma versión". */
const SIN_VERSION = "sin-version";

/**
 * Recarga si todavía no lo hizo por esta versión y hay señal. Devuelve true si disparó la recarga, false si hay que dejar pasar
 * el error (la pantalla muestra su aviso con el botón para recargar a mano).
 */
export function recargarUnaVez(entorno: EntornoDeRecarga = entornoDelNavegador()): boolean {
  try {
    if (!entorno.enLinea()) return false;
    const version = entorno.version() ?? SIN_VERSION;
    if (entorno.leer(CLAVE_RECARGA) === version) return false;
    entorno.guardar(CLAVE_RECARGA, version);
  } catch {
    return false;
  }
  entorno.recargar();
  return true;
}

/**
 * Envuelve un import dinámico: si falla, recarga una vez. Mientras la página se recarga la promesa
 * queda pendiente (el Suspense muestra el spinner en vez de un error que parpadea).
 */
export function importarConRecarga<T>(importar: () => Promise<T>, entorno?: EntornoDeRecarga): Promise<T> {
  return importar().catch((error: unknown) => {
    if (recargarUnaVez(entorno)) return new Promise<T>(() => {});
    throw error;
  });
}

export function lazyConRecarga<T extends ComponentType<any>>(
  importar: () => Promise<{ default: T }>,
): LazyExoticComponent<T> {
  return lazy(() => importarConRecarga(importar));
}

/** Vite avisa con este evento cuando falla un preload de chunk: misma salida, recargar una vez por versión. */
export function instalarRecargaPorPreload(destino: Pick<Window, "addEventListener"> = window): void {
  destino.addEventListener("vite:preloadError", (evento) => {
    if (recargarUnaVez()) evento.preventDefault();
  });
}
