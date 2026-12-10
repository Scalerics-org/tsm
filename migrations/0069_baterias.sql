-- 0069 · Baterías (SCAL-235, pedido de Raúl): modelos, baterías individuales y dónde estuvo puesta cada una. Aditiva: tres tablas nuevas y
-- una columna nueva en trucks (NULL = el valor por defecto de su clase). Sin clave foránea a users (created_by es sólo el rastro).
--
-- Lo que dijo Raúl: «las baterías de los camiones grandes tienen 1 año y medio de garantía y siempre parece que al año y medio más un
-- día se rompen». La garantía corre desde la fecha de compra o, si no hay, desde la de colocación; el aviso (verde / ámbar a 2 meses /
-- rojo vencida) se calcula en `shared/taller/baterias.ts`, no se guarda.

CREATE TABLE IF NOT EXISTS bateria_modelos (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  marca           TEXT    NOT NULL,
  modelo          TEXT    NOT NULL DEFAULT '',
  amperes         INTEGER NOT NULL CHECK (amperes > 0),
  garantia_meses  INTEGER NOT NULL DEFAULT 18 CHECK (garantia_meses BETWEEN 1 AND 120),
  activo          INTEGER NOT NULL DEFAULT 1,
  created_at      TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_bateria_modelos ON bateria_modelos(lower(marca), lower(modelo), amperes);

-- Cada batería física. `estado`: stock (en el depósito), puesta (en un vehículo) o baja. El precio es opcional y NO lo ve el encargado
-- (mismo criterio que el de las cubiertas: `shared/taller/precios.ts`). `version` sube con cada cambio, para detectar a quien se adelantó.
CREATE TABLE IF NOT EXISTS baterias (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  modelo_id     INTEGER NOT NULL REFERENCES bateria_modelos(id),
  codigo        TEXT,
  codigo_clave  TEXT,
  fecha_compra  TEXT,
  proveedor     TEXT    NOT NULL DEFAULT '',
  precio_usd    REAL    CHECK (precio_usd IS NULL OR precio_usd >= 0),
  estado        TEXT    NOT NULL DEFAULT 'stock' CHECK (estado IN ('stock', 'puesta', 'baja')),
  obs           TEXT    NOT NULL DEFAULT '',
  version       INTEGER NOT NULL DEFAULT 1,
  created_by    INTEGER,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_baterias_codigo ON baterias(codigo_clave) WHERE codigo_clave IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_baterias_estado ON baterias(estado, modelo_id);

-- La historia: cada fila es un período en que una batería estuvo puesta en una posición de un vehículo (como el recorrido de una
-- cubierta). Abierta (`hasta` NULL) = puesta ahora. Al sacarla se cierra con su destino (stock o baja) y el motivo.
-- Quién la puso y el chofer son de la lista o texto libre; `donde` es el taller o un texto («vendedor Montevideo»).
CREATE TABLE IF NOT EXISTS bateria_puestas (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  bateria_id      INTEGER NOT NULL REFERENCES baterias(id),
  truck_id        INTEGER NOT NULL,
  posicion        INTEGER NOT NULL CHECK (posicion BETWEEN 1 AND 4),
  desde           TEXT    NOT NULL,
  hasta           TEXT,
  donde           TEXT    NOT NULL DEFAULT '',
  mecanico_id     INTEGER REFERENCES mecanicos(id),
  mecanico_texto  TEXT,
  driver_id       INTEGER,
  chofer_texto    TEXT,
  destino_salida  TEXT    CHECK (destino_salida IS NULL OR destino_salida IN ('stock', 'baja')),
  motivo          TEXT    NOT NULL DEFAULT '',
  created_by      INTEGER,
  created_at      TEXT    NOT NULL DEFAULT (datetime('now')),
  CHECK ((hasta IS NULL) = (destino_salida IS NULL)),
  CHECK (hasta IS NULL OR hasta >= desde)
);
-- A lo sumo UNA batería abierta por posición de un vehículo, y cada batería está abierta en un solo lugar.
CREATE UNIQUE INDEX IF NOT EXISTS uq_bateria_puesta_abierta_posicion ON bateria_puestas(truck_id, posicion) WHERE hasta IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_bateria_puesta_abierta_bateria ON bateria_puestas(bateria_id) WHERE hasta IS NULL;
CREATE INDEX IF NOT EXISTS idx_bateria_puestas_truck ON bateria_puestas(truck_id, desde);
CREATE INDEX IF NOT EXISTS idx_bateria_puestas_bateria ON bateria_puestas(bateria_id, desde);

-- Cuántas baterías lleva el vehículo (0 a 4). NULL = el valor por defecto de su clase: 2 los camiones, 0 los remolques
-- (sólo los frigoríficos llevan; Raúl los pone en 1).
ALTER TABLE trucks ADD COLUMN baterias_cantidad INTEGER CHECK (baterias_cantidad IS NULL OR baterias_cantidad BETWEEN 0 AND 4);
