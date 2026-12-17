import { BLOQUEO_MIN, VENTANA_MIN, aTextoUtc, minutosDeBloqueo, type RegistroIntentos } from "../lib/intentos-login";

/**
 * Los contadores del login en la base.
 *
 * FALLA ABIERTO, A PROPÓSITO: si la tabla no existe —el código se desplegó antes que la
 * migración— o la base no responde, se registra en el log y el login sigue como antes. Un
 * error acá no puede dejar a todos los choferes sin poder entrar: el límite de intentos es una
 * defensa de más, no la puerta.
 */

type Clave = [clave: string, maximo: number];

async function leer(db: D1Database, claves: string[]): Promise<Map<string, RegistroIntentos>> {
  if (!claves.length) return new Map();
  const { results } = await db
    .prepare(
      `SELECT clave, fallos, bloqueado_hasta, actualizado FROM intentos_login
        WHERE clave IN (${claves.map(() => "?").join(",")})`,
    )
    .bind(...claves)
    .all<RegistroIntentos & { clave: string }>();
  return new Map((results ?? []).map((r) => [r.clave, r]));
}

/** Los minutos que faltan si alguna de las claves está bloqueada, o `null`. */
export async function minutosBloqueado(db: D1Database, claves: Clave[], ahora: Date): Promise<number | null> {
  try {
    const registros = await leer(db, claves.map(([k]) => k));
    const minutos = claves
      .map(([k]) => minutosDeBloqueo(registros.get(k), ahora))
      .filter((m): m is number => m != null);
    return minutos.length ? Math.max(...minutos) : null;
  } catch (e) {
    console.error("intentos_login: no se pudo leer, el login sigue sin límite", e);
    return null;
  }
}

/** Los fallos que pasaron hace más de esto (en minutos) ya no cuentan: es `VENTANA_MIN`, pasada al SQL como una fecha. */
const haceMinutos = (ahora: Date, min: number) => aTextoUtc(new Date(ahora.getTime() - min * 60_000));

/**
 * Suma un fallo a cada clave, con el máximo de cada una.
 *
 * LA CUENTA VA EN SQL, en un solo UPSERT por clave: leer el registro, sumar uno en JS y escribir el valor absoluto perdía fallos
 * cuando llegaban varios pedidos a la vez (todos leían el mismo número y todos escribían el mismo +1), y así se podían probar muchos
 * más PINs que el máximo. Acá la base suma sobre lo que hay en el momento de escribir. Es la misma regla que `conFallo`
 * (`api/lib/intentos-login.ts`, que sigue siendo la referencia y tiene sus tests): arranca de cero si el último fallo es más viejo
 * que la ventana o si venía de un bloqueo ya vencido, y bloquea cuando llega al máximo.
 */
export async function anotarFallo(db: D1Database, claves: Clave[], ahora: Date): Promise<void> {
  try {
    const ahoraTexto = aTextoUtc(ahora);
    const desde = haceMinutos(ahora, VENTANA_MIN);
    const bloqueo = aTextoUtc(new Date(ahora.getTime() + BLOQUEO_MIN * 60_000));
    // Seguimos contando sólo si el último fallo está en la ventana y el bloqueo anterior (si hubo) no venció.
    const vigente = `(intentos_login.actualizado > ?4 AND NOT (intentos_login.bloqueado_hasta IS NOT NULL AND intentos_login.bloqueado_hasta <= ?3))`;
    const nuevosFallos = `(CASE WHEN ${vigente} THEN intentos_login.fallos + 1 ELSE 1 END)`;
    await db.batch(
      claves.map(([k, maximo]) =>
        db
          .prepare(
            `INSERT INTO intentos_login (clave, fallos, bloqueado_hasta, actualizado)
             VALUES (?1, 1, CASE WHEN 1 >= ?2 THEN ?5 END, ?3)
             ON CONFLICT(clave) DO UPDATE SET
               fallos = ${nuevosFallos},
               bloqueado_hasta = CASE WHEN ${nuevosFallos} >= ?2 THEN ?5 END,
               actualizado = ?3
             RETURNING fallos`,
          )
          .bind(k, maximo, ahoraTexto, desde, bloqueo),
      ),
    );
  } catch (e) {
    console.error("intentos_login: no se pudo anotar el fallo", e);
  }
}
/** Entró bien: se olvidan sus fallos. Los de la IP no, que pueden ser de otras cuentas. */
export async function olvidarFallos(db: D1Database, clave: string): Promise<void> {
  try {
    await db.prepare("DELETE FROM intentos_login WHERE clave = ?").bind(clave).run();
  } catch (e) {
    console.error("intentos_login: no se pudo limpiar", e);
  }
}
