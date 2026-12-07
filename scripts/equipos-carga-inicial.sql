-- Carga inicial de los equipos (tractor + remolque) del Taller. Pedido de Raúl del 5/12/2026, con las correcciones de Gonzalo del 7/12.
--
-- NO ES UNA MIGRACIÓN. Vive en scripts/ y se corre A MANO contra la base que corresponda, DESPUÉS de aplicar la 0067:
--     Prueba:      npx wrangler d1 execute logistica_db_prueba --env prueba --remote --file=scripts/equipos-carga-inicial.sql
--     Producción:  el mismo archivo contra logistica_db, cuando se haya visto en prueba.
-- Se puede correr dos veces: un remolque que ya tiene enganche no se toca (ni sus cubiertas), y no se vuelve a marcar nada.
--
-- Qué hace, por cada equipo de la lista de abajo:
--   1. `desde` = la fecha de la cubierta MÁS VIEJA que Raúl ya cargó en el remolque (si no tiene ninguna, hoy).
--   2. `km_tractor_desde` = el tacógrafo REAL del tractor ese día: la última surtida o lectura de ese día o anterior; si no hay una
--      tan vieja, la más cercana POSTERIOR (y lo avisa en el informe); si no hay nada, el odómetro de hoy (también lo avisa).
--      NO usa el km_inicial de ninguna cubierta: algunas se cargaron con km 0 y el contador arrancaría en cero.
--   3. `km_equipo_desde` = `km_tractor_desde`: lo que ya está cargado con el km del tractor queda bien, sin tocar ninguna cubierta.
--   4. Las cubiertas del remolque cuyo km de entrada es 0, mayor al odómetro actual del tractor, o a más de 5.000 km del tacógrafo
--      del tractor ese día, NO se tocan: quedan en `tramos_a_revisar` (la pantalla del remolque muestra "revisar km" y la marca se
--      va sola cuando Raúl corrige el km con la edición que ya existe).
--
-- La SALIDA son tres tablas, en este orden: EQUIPOS CARGADOS, EQUIPOS QUE NO SE CARGARON y PARA REVISAR CON RAÚL (matrícula,
-- posición, código, km cargado y km sugerido: se la podés pasar tal cual).
--
-- Fuera de la lista, a propósito: GBA 8469 (hasta que Raúl diga si es del GTP 4413 o del GTP 4267).
-- Las matrículas se comparan sin espacios, sin guiones y en mayúsculas.

-- La primera sentencia falla si falta la 0067: así no queda nada a medias.
SELECT remolque_id, tractor_id FROM enganches LIMIT 0;
SELECT tramo_id FROM tramos_a_revisar LIMIT 0;

DROP TABLE IF EXISTS _equipos_pares;
DROP TABLE IF EXISTS _equipos_carga;

CREATE TABLE _equipos_pares (tractor TEXT NOT NULL, remolque TEXT NOT NULL);
INSERT INTO _equipos_pares (tractor, remolque) VALUES
  ('GTP4382', 'GBA5365'),
  ('GTP4383', 'GBA8757'),
  ('GTP4384', 'GBA6633'),
  ('GTP4238', 'GBA4668'),
  ('GTP4325', 'GBA5708'),
  ('GTP4326', 'GBA5926');

CREATE TABLE _equipos_carga (
  remolque_id INTEGER NOT NULL, tractor_id INTEGER NOT NULL,
  remolque TEXT NOT NULL, tractor TEXT NOT NULL,
  desde TEXT NOT NULL, km_tractor_desde REAL NOT NULL,
  lectura_dia TEXT, fuente TEXT NOT NULL
);

-- Los equipos que se cargan en esta corrida, con la fecha y el tacógrafo de ese día.
WITH lect AS (
  SELECT truck_id, odometer_km AS km, date(logged_at) AS dia FROM fuel_logs WHERE odometer_km > 0
  UNION ALL
  SELECT truck_id, kilometraje, date(tomada_at) FROM lecturas_odometro WHERE kilometraje > 0
),
base AS (
  SELECT t.id AS tractor_id, t.plate AS tractor, t.odometer_km AS odometro_hoy, r.id AS remolque_id, r.plate AS remolque,
         COALESCE((SELECT MIN(ct.desde) FROM cubierta_tramos ct WHERE ct.truck_id = r.id), date('now')) AS desde
    FROM _equipos_pares p
    JOIN trucks t ON REPLACE(REPLACE(UPPER(t.plate), ' ', ''), '-', '') = p.tractor
    JOIN trucks r ON REPLACE(REPLACE(UPPER(r.plate), ' ', ''), '-', '') = p.remolque
   WHERE NOT EXISTS (SELECT 1 FROM enganches e WHERE e.remolque_id = r.id OR (e.tractor_id = t.id AND e.hasta IS NULL))
),
antes AS (
  SELECT b.remolque_id, (SELECT l.km FROM lect l WHERE l.truck_id = b.tractor_id AND l.dia <= b.desde ORDER BY l.dia DESC, l.km DESC LIMIT 1) AS km,
         (SELECT l.dia FROM lect l WHERE l.truck_id = b.tractor_id AND l.dia <= b.desde ORDER BY l.dia DESC, l.km DESC LIMIT 1) AS dia
    FROM base b
),
despues AS (
  SELECT b.remolque_id, (SELECT l.km FROM lect l WHERE l.truck_id = b.tractor_id AND l.dia > b.desde ORDER BY l.dia ASC, l.km ASC LIMIT 1) AS km,
         (SELECT l.dia FROM lect l WHERE l.truck_id = b.tractor_id AND l.dia > b.desde ORDER BY l.dia ASC, l.km ASC LIMIT 1) AS dia
    FROM base b
)
INSERT INTO _equipos_carga (remolque_id, tractor_id, remolque, tractor, desde, km_tractor_desde, lectura_dia, fuente)
SELECT b.remolque_id, b.tractor_id, b.remolque, b.tractor, b.desde,
       COALESCE(a.km, d.km, b.odometro_hoy, 0),
       CASE WHEN a.km IS NOT NULL THEN a.dia WHEN d.km IS NOT NULL THEN d.dia END,
       CASE WHEN a.km IS NOT NULL THEN 'ok: lectura de ese día o anterior'
            WHEN d.km IS NOT NULL THEN 'AVISO: no hay lectura tan vieja, se usó la más cercana POSTERIOR'
            ELSE 'AVISO: el tractor no tiene ninguna lectura, se usó su odómetro de hoy' END
  FROM base b JOIN antes a ON a.remolque_id = b.remolque_id JOIN despues d ON d.remolque_id = b.remolque_id;

-- Los enganches abiertos. Todavía sin tocar ninguna cubierta.
INSERT INTO enganches (remolque_id, tractor_id, desde, km_tractor_desde, km_equipo_desde)
SELECT remolque_id, tractor_id, desde, km_tractor_desde, km_tractor_desde FROM _equipos_carga;

-- Los tramos del remolque para revisar: km 0 (o sin km), mayor al odómetro actual del tractor, o a más de 5.000 km del tacógrafo del tractor
-- ese día. El km sugerido es ese tacógrafo (el más cercano anterior a la fecha del tramo, o el posterior si no hay).
WITH lect AS (
  SELECT truck_id, odometer_km AS km, date(logged_at) AS dia FROM fuel_logs WHERE odometer_km > 0
  UNION ALL
  SELECT truck_id, kilometraje, date(tomada_at) FROM lecturas_odometro WHERE kilometraje > 0
),
tramos AS (
  SELECT ct.id AS tramo_id, ct.km_desde, c.tractor_id, (SELECT odometer_km FROM trucks WHERE id = c.tractor_id) AS hoy,
         COALESCE((SELECT l.km FROM lect l WHERE l.truck_id = c.tractor_id AND l.dia <= ct.desde ORDER BY l.dia DESC, l.km DESC LIMIT 1),
                  (SELECT l.km FROM lect l WHERE l.truck_id = c.tractor_id AND l.dia > ct.desde ORDER BY l.dia ASC, l.km ASC LIMIT 1)) AS sugerido
    FROM cubierta_tramos ct JOIN _equipos_carga c ON c.remolque_id = ct.truck_id
)
INSERT OR IGNORE INTO tramos_a_revisar (tramo_id, km_sugerido, motivo)
SELECT tramo_id, sugerido,
       CASE WHEN km_desde IS NULL OR km_desde = 0 THEN 'Cargada con km 0'
            WHEN hoy IS NOT NULL AND km_desde > hoy THEN 'El km de entrada es mayor al odómetro actual del tractor'
            ELSE 'El km de entrada está a más de 5.000 km del tacógrafo del tractor ese día' END
  FROM tramos
 WHERE km_desde IS NULL OR km_desde = 0 OR (hoy IS NOT NULL AND km_desde > hoy) OR (sugerido IS NOT NULL AND ABS(km_desde - sugerido) > 5000);

-- ── EL INFORME ──

SELECT 'EQUIPOS CARGADOS' AS informe, remolque, tractor, desde, km_tractor_desde AS km_del_tractor_ese_dia, lectura_dia, fuente FROM _equipos_carga ORDER BY remolque;

SELECT 'EQUIPOS QUE NO SE CARGARON' AS informe, p.remolque, p.tractor,
       CASE WHEN NOT EXISTS (SELECT 1 FROM trucks WHERE REPLACE(REPLACE(UPPER(plate), ' ', ''), '-', '') = p.remolque) THEN 'no existe el remolque en la base'
            WHEN NOT EXISTS (SELECT 1 FROM trucks WHERE REPLACE(REPLACE(UPPER(plate), ' ', ''), '-', '') = p.tractor) THEN 'no existe el tractor en la base'
            ELSE 'ya tenía enganche (o el tractor ya lleva otro remolque): no se tocó' END AS motivo
  FROM _equipos_pares p
 WHERE NOT EXISTS (SELECT 1 FROM _equipos_carga c WHERE REPLACE(REPLACE(UPPER(c.remolque), ' ', ''), '-', '') = p.remolque)
 ORDER BY p.remolque;

SELECT 'PARA REVISAR CON RAÚL' AS informe, r.plate AS matricula, ct.posicion, c.codigo, ct.km_desde AS km_cargado, v.km_sugerido, v.motivo
  FROM tramos_a_revisar v
  JOIN cubierta_tramos ct ON ct.id = v.tramo_id
  JOIN cubiertas c ON c.id = ct.cubierta_id
  JOIN trucks r ON r.id = ct.truck_id
 WHERE REPLACE(REPLACE(UPPER(r.plate), ' ', ''), '-', '') IN (SELECT remolque FROM _equipos_pares)
 ORDER BY r.plate, ct.posicion, c.codigo;

DROP TABLE _equipos_carga;
DROP TABLE _equipos_pares;
