/**
 * Un id que llega del cliente en un cuerpo JSON: entero positivo y seguro. Todo lo demás (texto, null, objeto, decimal, negativo,
 * 1e30, que falte) es una entrada mal armada y tiene que ser un 400, no un 500 por un bind que D1 no acepta.
 */
export const esId = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;