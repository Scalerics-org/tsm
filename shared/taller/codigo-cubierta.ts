/**
 * El código de una cubierta. TSM las marca a fuego con "TSM XX" (TSM + número), pero a mano se escribe de mil formas:
 * "TSM 01", "TSM01", "TSM-01", "tsm 1", o sólo "1". Todas son la misma cubierta: el "TSM" está implícito (decisión del 3/12), así
 * que un número solo es "TSM <número>". Se guarda y se muestra UNA forma prolija (`mostrar`) y se compara por otra (`clave`), así
 * dos formas de escribir lo mismo nunca son dos cubiertas. Cuenta pura: sin base ni pantalla.
 */

export interface FormaDelCodigo {
  /** Cómo se guarda y se ve: mayúsculas y un solo espacio entre las letras y los números ("TSM 01"). Un número solo es "TSM <número>". */
  mostrar: string;
  /** Para comparar: de las de TSM, el número sin ceros a la izquierda ("1"); del resto, mayúsculas y sin espacios ni guiones. */
  clave: string;
}

const LETRAS_Y_NUMEROS = /^(\p{L}+)[\s-]*(\d+)$/u;
const SOLO_NUMEROS = /^\d+$/;
const PREFIJO_DE_TSM = "TSM";

/** Los ceros de adelante no cuentan para comparar, pero "0" o "00" siguen siendo el número cero. */
const sinCerosAdelante = (numeros: string) => numeros.replace(/^0+(?=\d)/, "");

export function formaDelCodigo(texto: string): FormaDelCodigo {
  const t = texto.trim().toUpperCase();
  if (t === "") return { mostrar: "", clave: "" };
  const partido = LETRAS_Y_NUMEROS.exec(t);
  // Una cubierta de TSM: sólo el número, o "TSM" y el número. Es lo que se marca a fuego.
  if (SOLO_NUMEROS.test(t) || partido?.[1] === PREFIJO_DE_TSM) {
    const numero = partido ? partido[2] : t;
    return { mostrar: `${PREFIJO_DE_TSM} ${numero}`, clave: sinCerosAdelante(numero) };
  }
  if (partido) {
    const [, letras, numeros] = partido;
    return { mostrar: `${letras} ${numeros}`, clave: `${letras}${sinCerosAdelante(numeros)}` };
  }
  // No encaja en letras + números ("A1B2"): se guarda tal cual, sólo con los espacios y los guiones repetidos colapsados.
  return { mostrar: t.replace(/\s+/g, " ").replace(/-+/g, "-"), clave: t.replace(/[\s-]+/g, "") };
}

/**
 * ¿El texto buscado aparece en el código? Se compara por clave: "tsm1", "1" y "TSM 001" encuentran "TSM 01". Como a las de TSM se les
 * saca el "TSM" para comparar, también se prueba contra "TSM" + la clave, así que "ts" o "tsm" encuentran todas las de TSM.
 * Una búsqueda vacía encuentra todo.
 */
export function codigoCoincideConLaBusqueda(codigo: string | null | undefined, busqueda: string): boolean {
  const buscada = formaDelCodigo(busqueda).clave;
  if (buscada === "") return true;
  const del = formaDelCodigo(codigo ?? "");
  if (del.clave === "") return false;
  const esDeTsm = /^TSM \d+$/.test(del.mostrar);
  return del.clave.includes(buscada) || (esDeTsm && `${PREFIJO_DE_TSM}${del.clave}`.includes(buscada));
}
