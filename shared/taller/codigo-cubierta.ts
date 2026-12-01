/**
 * El código de una cubierta. TSM las marca a fuego con "TSM XX" (TSM + número), pero a mano se escribe de mil formas:
 * "TSM 01", "TSM01", "TSM-01", "tsm 1". Todas son la misma cubierta. Se guarda y se muestra UNA forma prolija (`mostrar`) y se
 * compara por otra (`clave`), así dos formas de escribir lo mismo nunca son dos cubiertas. Cuenta pura: sin base ni pantalla.
 */

export interface FormaDelCodigo {
  /** Cómo se guarda y se ve: mayúsculas y un solo espacio entre las letras y los números ("TSM 01"). */
  mostrar: string;
  /** Para comparar: mayúsculas, sin espacios ni guiones y sin ceros a la izquierda en el número ("TSM1"). */
  clave: string;
}

const LETRAS_Y_NUMEROS = /^(\p{L}+)[\s-]*(\d+)$/u;
const SOLO_NUMEROS = /^\d+$/;

/** Los ceros de adelante no cuentan para comparar, pero "0" o "00" siguen siendo el número cero. */
const sinCerosAdelante = (numeros: string) => numeros.replace(/^0+(?=\d)/, "");

export function formaDelCodigo(texto: string): FormaDelCodigo {
  const t = texto.trim().toUpperCase();
  if (t === "") return { mostrar: "", clave: "" };
  const partido = LETRAS_Y_NUMEROS.exec(t);
  if (partido) {
    const [, letras, numeros] = partido;
    return { mostrar: `${letras} ${numeros}`, clave: `${letras}${sinCerosAdelante(numeros)}` };
  }
  if (SOLO_NUMEROS.test(t)) return { mostrar: t, clave: sinCerosAdelante(t) };
  // No encaja en letras + números ("A1B2"): se guarda tal cual, sólo con los espacios y los guiones repetidos colapsados.
  return { mostrar: t.replace(/\s+/g, " ").replace(/-+/g, "-"), clave: t.replace(/[\s-]+/g, "") };
}

/** ¿El texto buscado aparece en el código? Se compara por clave: "tsm1" encuentra "TSM 01". Una búsqueda vacía encuentra todo. */
export function codigoCoincideConLaBusqueda(codigo: string | null | undefined, busqueda: string): boolean {
  const buscada = formaDelCodigo(busqueda).clave;
  if (buscada === "") return true;
  return formaDelCodigo(codigo ?? "").clave.includes(buscada);
}
