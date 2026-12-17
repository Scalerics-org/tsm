import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../api/app";
import { hashPassword } from "../api/lib/crypto";
import { BLOQUEO_MIN, MAX_FALLOS_CUENTA, VENTANA_MIN, aTextoUtc, clavePatente, conFallo, type RegistroIntentos } from "../api/lib/intentos-login";
import { anotarFallo } from "../api/repos/intentos-login";
import { baseReal } from "./helpers/d1-real";

/**
 * El contador de fallos del login se suma EN SQL (un UPSERT por clave), contra una D1 de verdad. Antes se leía, se sumaba en JS y se
 * escribía el valor absoluto: con pedidos en paralelo todos escribían el mismo +1 y se perdían fallos.
 */

const SECRET = "test-secret-tsm";
let base: Awaited<ReturnType<typeof baseReal>>;

beforeAll(async () => {
  base = await baseReal();
}, 180_000);
afterAll(async () => {
  await base?.cerrar();
});

const T0 = new Date("2026-12-17T12:00:00Z");
const mas = (min: number) => new Date(T0.getTime() + min * 60_000);
const registro = async (clave: string) =>
  (await base.db.prepare("SELECT fallos, bloqueado_hasta, actualizado FROM intentos_login WHERE clave = ?").bind(clave).first<RegistroIntentos>()) ?? null;

describe("el SQL hace lo mismo que la regla pura (conFallo)", () => {
  it("una secuencia de fallos con pausas, ventana vencida y bloqueo vencido da el mismo registro paso a paso", async () => {
    const clave = "equivalencia:1";
    let esperado: RegistroIntentos | null = null;
    // minutos desde T0 de cada fallo: 4 seguidos, el 5º bloquea; uno dentro del bloqueo; otro con el bloqueo vencido;
    // uno suelto; y uno después de la ventana (arranca de cero).
    const instantes = [0, 0, 1, 2, 3, 5, BLOQUEO_MIN + 4, BLOQUEO_MIN + 6, BLOQUEO_MIN + 6 + VENTANA_MIN + 1];
    for (const min of instantes) {
      esperado = conFallo(esperado, mas(min), MAX_FALLOS_CUENTA);
      await anotarFallo(base.db, [[clave, MAX_FALLOS_CUENTA]], mas(min));
      expect(await registro(clave), `en el minuto ${min}`).toEqual(esperado);
    }
  });

  it("el máximo de cada clave se respeta (la IP tolera más que la cuenta)", async () => {
    await anotarFallo(base.db, [["maximo:a", 2], ["maximo:b", 20]], T0);
    await anotarFallo(base.db, [["maximo:a", 2], ["maximo:b", 20]], T0);
    expect((await registro("maximo:a"))?.bloqueado_hasta).toBe(aTextoUtc(mas(BLOQUEO_MIN)));
    expect((await registro("maximo:b"))?.bloqueado_hasta).toBeNull();
  });
});

describe("pedidos en paralelo", () => {
  it("20 anotaciones simultáneas suman 20 fallos (no 1) y bloquean", async () => {
    const clave = "paralelo:1";
    await Promise.all(Array.from({ length: 20 }, () => anotarFallo(base.db, [[clave, MAX_FALLOS_CUENTA]], T0)));
    const r = await registro(clave);
    expect(r?.fallos).toBe(20);
    expect(r?.bloqueado_hasta).toBe(aTextoUtc(mas(BLOQUEO_MIN)));
  });

  it("20 POST a /api/auth/driver-login en paralelo con el PIN mal dejan la patente bloqueada", async () => {
    const plate = "ZZZ 9999";
    const pin = "1234";
    await base.db.prepare("INSERT INTO trucks (plate, brand, model, year, type, capacity_kg, odometer_km, avg_km_litro, status, clase) VALUES (?, '', '', 0, 'CAMION TRACTOR', 0, 1, 0, 'disponible', 'camion')").bind(plate).run();
    const hash = await hashPassword(pin);
    const camion = (await base.db.prepare("SELECT id FROM trucks WHERE plate = ?").bind(plate).first<{ id: number }>())!.id;
    await base.db.prepare("INSERT INTO drivers (name, document, pin_hash, default_truck_id, status) VALUES ('Chofer Paralelo', 'PAR-1', ?, ?, 'activo')").bind(hash, camion).run();

    const entrar = (p: string) =>
      app.request(
        "/api/auth/driver-login",
        { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ plate, pin: p }) },
        { DB: base.db, JWT_SECRET: SECRET } as never,
      );
    const respuestas = await Promise.all(Array.from({ length: 20 }, () => entrar("0000")));
    // Todas llegaron antes de que hubiera fallos anotados, así que todas pasaron el chequeo de bloqueo: 401 cada una.
    expect(respuestas.every((r) => r.status === 401)).toBe(true);

    const r = await registro(clavePatente(plate));
    expect(r?.fallos).toBe(20);
    expect(r?.bloqueado_hasta).not.toBeNull();
    // Y ahora la patente está bloqueada: ni el PIN correcto entra.
    expect((await entrar("0000")).status).toBe(429);
    expect((await entrar(pin)).status).toBe(429);
  });
});
