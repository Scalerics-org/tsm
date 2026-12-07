-- 0067 · Equipos: qué tractor lleva a qué remolque, con historia (pedido de Raúl, 5/12). Aditiva: dos tablas nuevas.
--
-- Los semirremolques y los acoplados no tienen tacógrafo propio (odometer_km 0): los km de sus cubiertas salen del tacógrafo del
-- tractor que los lleva. Cada fila es un enganche: el tractor, el remolque, desde cuándo y a qué km del tractor, y hasta cuándo.
-- El "km de equipo" del remolque es un contador que no se corta al cambiar de tractor:
--   · el primer enganche arranca con km_equipo_desde = km_tractor_desde;
--   · el enganche abierto avanza lo que avanza el tacógrafo del tractor (nunca resta si el odómetro se corrige para abajo);
--   · el enganche siguiente arranca donde quedó el anterior al cerrarse.
-- Sin clave foránea a users (created_by es sólo el rastro de quién lo hizo).
CREATE TABLE IF NOT EXISTS enganches (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  remolque_id       INTEGER NOT NULL,
  tractor_id        INTEGER NOT NULL,
  desde             TEXT    NOT NULL,
  km_tractor_desde  REAL    NOT NULL CHECK (km_tractor_desde >= 0),
  km_equipo_desde   REAL    NOT NULL CHECK (km_equipo_desde >= 0),
  hasta             TEXT,
  km_tractor_hasta  REAL    CHECK (km_tractor_hasta IS NULL OR km_tractor_hasta >= 0),
  created_by        INTEGER,
  created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
  CHECK (remolque_id <> tractor_id),
  CHECK ((hasta IS NULL) = (km_tractor_hasta IS NULL))
);

-- Un remolque lleva un tractor por vez, y un tractor lleva un remolque por vez: a lo sumo un enganche ABIERTO de cada uno.
CREATE UNIQUE INDEX IF NOT EXISTS uq_enganche_abierto_remolque ON enganches(remolque_id) WHERE hasta IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_enganche_abierto_tractor ON enganches(tractor_id) WHERE hasta IS NULL;
CREATE INDEX IF NOT EXISTS idx_enganches_remolque ON enganches(remolque_id, desde);

-- Los tramos de cubiertas cuyo km conviene que Raúl revise (los marca el script de la carga inicial de equipos: km 0, mayor al
-- odómetro del tractor, o lejos del que tenía ese día). Se saca solo cuando se corrige el tramo desde la pantalla.
CREATE TABLE IF NOT EXISTS tramos_a_revisar (
  tramo_id     INTEGER PRIMARY KEY,
  km_sugerido  REAL,
  motivo       TEXT NOT NULL,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
