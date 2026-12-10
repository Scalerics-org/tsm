-- 0071 · Repuestos del Taller (pedido de Raúl del 10/12): piezas sueltas con nombre libre, cantidad, condición y observación.
--
-- Aditiva: sólo tablas nuevas. Sin FK a users (created_by es el id a secas). Sin precio y sin vínculo a services (v1).
--
-- `repuestos`: lo que se guarda en el depósito. Un mismo nombre puede estar en más de una condición (una bomba nueva y otra usada son
--   dos renglones). `nombre_clave` es el nombre sin mayúsculas y con los espacios colapsados: con la condición es único, así dar de
--   alta «Bomba de agua» dos veces suma a la que ya está en vez de duplicarla.
-- `repuesto_movimientos`: lo que entra (+) y lo que sale (−). La existencia es la suma. En una salida, `truck_id` (de la lista) y/o
--   `obs` dicen para dónde fue («salió para GTP 4325»); los dos son opcionales.
CREATE TABLE repuestos (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre       TEXT NOT NULL,
  nombre_clave TEXT NOT NULL,
  condicion    TEXT NOT NULL CHECK (condicion IN ('nueva', 'usada', 'reparada')),
  obs          TEXT NOT NULL DEFAULT '',
  created_by   INTEGER,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE UNIQUE INDEX uq_repuestos_nombre_condicion ON repuestos (nombre_clave, condicion);

CREATE TABLE repuesto_movimientos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  repuesto_id INTEGER NOT NULL REFERENCES repuestos(id),
  fecha       TEXT NOT NULL,
  cantidad    INTEGER NOT NULL CHECK (cantidad != 0),
  truck_id    INTEGER REFERENCES trucks(id),
  obs         TEXT NOT NULL DEFAULT '',
  created_by  INTEGER,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_repuesto_movimientos_repuesto ON repuesto_movimientos (repuesto_id, fecha, id);
