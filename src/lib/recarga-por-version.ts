/**
 * Que la app se recargue sola cuando cambió la versión (SCAL-286).
 *
 * Si alguien tiene la app abierta durante un deploy, el código que ya cargó apunta a pantallas
 * (`/assets/xxx-HASH.js`) que ya no existen. Como el hosting devuelve index.html con 200 para
 * cualquier ruta, el import falla con un error de MIME y la pantalla queda en blanco.
 *
 * La salida es recargar UNA vez: la marca va en sessionStorage con la hora, así que si el archivo
 * realmente no existe no queda en bucle. Dentro de la ventana, el segundo fallo se propaga.
 */
import { lazy, type ComponentType, type LazyExoticComponent } from "react";

export const CLAVE_RECARGA = "tsm_recarga_por_version";
/** Si ya recargó hace menos que esto y vuelve a fallar, no recarga de nuevo. */
export const VENTANA_RECARGA_MS = 10_000;

export interface EntornoDeRecarga {
  ahora: () => number;
  leer: (clave: string) => string | null;
  guardar: (clave: string, valor: string) => void;
  borrar: (clave: string) => void;
  recargar: () => void;
}

function entornoDelNavegador(): EntornoDeRecarga {
  return {
    ahora: () => Date.now(),
    // sessionStorage puede estar bloqueado: sin marca no se puede garantizar "una sola vez", así que no se recarga.
    leer: (c) => sessionStorage.getItem(c),
    guardar: (c, v) => sessionStorage.setItem(c, v),
    borrar: (c) => sessionStorage.removeItem(c),
    recargar: () => window.location.reload(),
  };
}

/** Recarga si no lo hizo hace poco. Devuelve true si disparó la recarga, false si hay que dejar pasar el error. */
export function recargarUnaVez(entorno: EntornoDeRecarga = entornoDelNavegador()): boolean {
  try {
    const marca = Number(entorno.leer(CLAVE_RECARGA));
    if (Number.isFinite(marca) && marca > 0 && entorno.ahora() - marca < VENTANA_RECARGA_MS) return false;
    entorno.guardar(CLAVE_RECARGA, String(entorno.ahora()));
  } catch {
    return false;
  }
  entorno.recargar();
  return true;
}

/** Algo cargó bien: la marca ya no hace falta. */
export function limpiarMarcaDeRecarga(entorno: EntornoDeRecarga = entornoDelNavegador()): void {
  try {
    entorno.borrar(CLAVE_RECARGA);
  } catch {
    /* sin almacenamiento: nada que limpiar */
  }
}

/**
 * Envuelve un import dinámico: si falla, recarga una vez. Mientras la página se recarga la promesa
 * queda pendiente (el Suspense muestra el spinner en vez de un error que parpadea).
 */
export function importarConRecarga<T>(importar: () => Promise<T>, entorno?: EntornoDeRecarga): Promise<T> {
  return importar().then(
    (modulo) => {
      limpiarMarcaDeRecarga(entorno);
      return modulo;
    },
    (error: unknown) => {
      if (recargarUnaVez(entorno)) return new Promise<T>(() => {});
      throw error;
    },
  );
}

export function lazyConRecarga<T extends ComponentType<any>>(
  importar: () => Promise<{ default: T }>,
): LazyExoticComponent<T> {
  return lazy(() => importarConRecarga(importar));
}

/** Vite avisa con este evento cuando falla un preload de chunk: misma salida, recargar una vez. */
export function instalarRecargaPorPreload(destino: Pick<Window, "addEventListener"> = window): void {
  destino.addEventListener("vite:preloadError", (evento) => {
    if (recargarUnaVez()) evento.preventDefault();
  });
}
