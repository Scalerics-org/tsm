/**
 * El alta, la validación y la edición de las cubiertas del stock. Una compra puede traer varias iguales, cada una con su código
 * (opcional). Es una cuenta pura: la pantalla le pasa lo que escribieron y guarda lo que devuelve.
 */
import { formaDelCodigo } from "./codigo-cubierta";
import { MODELOS } from "./modelos";
import type { CubiertaEnStock } from "./tipos";

export interface DatosDeCompraDeCubiertas {
  modeloId: string;
  estado: "nueva" | "usada";
  fecha: string;
  proveedor: string;
  obs: string;
}

import { MAXIMO_POR_COMPRA } from "./cubiertas-plan";

/**
 * Los códigos de un rango correlativo: "desde 1001 hasta 1040" son 40 códigos. Con un prefijo ("TSM") queda "TSM 1001"… (siempre en la forma de mostrar: ver `formaDelCodigo`).
 * Si el primer número tiene ceros adelante ("0098" a "0103") se conserva el ancho. Devuelve el error en texto si el rango no
 * sirve, para mostrarlo tal cual.
 */
export function codigosDeRango(desde: string, hasta: string, prefijo = ""): { codigos: string[] } | { error: string } {
  const a = desde.trim();
  const b = hasta.trim();
  if (!/^\d+$/.test(a) || !/^\d+$/.test(b)) return { error: "El rango se arma con números: «desde 1001 hasta 1040»." };
  const primero = Number(a);
  const ultimo = Number(b);
  if (ultimo < primero) return { error: "El «hasta» no puede ser menor que el «desde»." };
  const cantidad = ultimo - primero + 1;
  if (cantidad > MAXIMO_POR_COMPRA) return { error: `Como mucho ${MAXIMO_POR_COMPRA} cubiertas por compra: el rango trae ${cantidad}.` };
  const ancho = a.length > 1 && a.startsWith("0") ? a.length : 0;
  return {
    codigos: Array.from({ length: cantidad }, (_, i) => formaDelCodigo(`${prefijo}${String(primero + i).padStart(ancho, "0")}`).mostrar),
  };
}

/** Una cubierta por cada código (uno vacío si no tiene): todas de la misma compra. */
export function altaDeCubiertas(datos: DatosDeCompraDeCubiertas, codigos: string[], nuevoUid: () => string): CubiertaEnStock[] {
  const proveedor = datos.proveedor.trim();
  return codigos.map((codigo) => ({
    uid: nuevoUid(),
    codigo: formaDelCodigo(codigo).mostrar,
    modeloId: datos.modeloId,
    estado: datos.estado,
    obs: datos.obs.trim(),
    desde: datos.fecha,
    ...(proveedor ? { proveedor } : {}),
  }));
}

/** Lo que hay que corregir antes de dar de alta la compra. `existentes` son los códigos que ya están en el stock. */
export function erroresDeCubiertas(
  datos: DatosDeCompraDeCubiertas,
  codigos: string[],
  existentes: string[],
  /** Los modelos que existen (los de la base). Sin pasarlos, son los de la maqueta. */
  modelosValidos: string[] = Object.keys(MODELOS),
): string[] {
  const errores: string[] = [];
  if (!modelosValidos.includes(datos.modeloId)) errores.push("Elegí el modelo.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datos.fecha)) errores.push("Falta la fecha.");
  if (codigos.length < 1) errores.push("Tiene que ser al menos una cubierta.");
  if (codigos.length > MAXIMO_POR_COMPRA) errores.push(`Como mucho ${MAXIMO_POR_COMPRA} cubiertas por compra.`);

  const vistos = new Map<string, string>();
  const ocupados = new Set(existentes.map((c) => formaDelCodigo(c).clave).filter(Boolean));
  for (const codigo of codigos.map((c) => formaDelCodigo(c).mostrar).filter(Boolean)) {
    const clave = formaDelCodigo(codigo).clave;
    if (vistos.has(clave)) errores.push(`El código ${vistos.get(clave)} está repetido.`);
    else if (ocupados.has(clave)) errores.push(`Ya hay una cubierta con el código ${codigo}.`);
    else vistos.set(clave, codigo);
  }
  return errores;
}

/** Cambia los datos de una cubierta del stock. El uid no cambia: así el recorrido sigue a la misma cubierta. */
export function editarCubiertaStock(
  c: CubiertaEnStock,
  cambios: Partial<Pick<CubiertaEnStock, "codigo" | "modeloId" | "estado" | "desde" | "proveedor" | "obs">>,
): CubiertaEnStock {
  return { ...c, ...cambios, codigo: formaDelCodigo(cambios.codigo ?? c.codigo).mostrar, obs: (cambios.obs ?? c.obs).trim() };
}
