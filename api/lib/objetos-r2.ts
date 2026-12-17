/**
 * Los objetos que se suben a R2 y la fila de la base que los usa se guardan en dos pasos (R2 no entra en el batch de D1): primero el
 * `put` y después el INSERT. Si el INSERT falla —o falla la segunda foto de un par—, el objeto queda en el bucket sin ninguna fila que
 * lo use, pagando espacio y sin que nadie lo vea. Estas dos funciones cierran ese hueco (SCAL-300).
 */

/**
 * Borra un objeto del bucket SIN tirar: se usa de limpieza, y una limpieza que falla no puede tapar el error de verdad. Pero tampoco
 * se traga: queda en el log con la clave, que es lo único que permite encontrar después el huérfano y sacarlo a mano.
 */
export async function borrarObjeto(bucket: R2Bucket | undefined, key: string | null | undefined, contexto: string): Promise<void> {
  if (!bucket || !key) return;
  try {
    await bucket.delete(key);
  } catch (e) {
    console.error(`R2: no se pudo borrar «${key}» (${contexto}); queda en el bucket sin fila que lo use`, e);
  }
}

/**
 * Corre `guardar` (el INSERT que referencia los objetos recién subidos). Si falla, borra esos objetos —así no quedan huérfanos— y
 * vuelve a tirar el mismo error.
 */
export async function guardarOLimpiar<T>(
  bucket: R2Bucket | undefined,
  claves: (string | null | undefined)[],
  contexto: string,
  guardar: () => Promise<T>,
): Promise<T> {
  try {
    return await guardar();
  } catch (e) {
    await Promise.all(claves.map((k) => borrarObjeto(bucket, k, `${contexto}: falló el guardado`)));
    throw e;
  }
}