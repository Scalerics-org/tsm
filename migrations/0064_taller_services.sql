-- Taller real, fase de services: los services, el stock de aceites y filtros y los mecánicos pasan de la maqueta
-- (localStorage del navegador) a la base.
--
-- Migración ADITIVA: una columna nueva en `trucks` y tablas nuevas. No se rehace ni se borra nada.
--
-- SIN FOREIGN KEY A `users` (igual que la 0062): `created_by` y `user_id` son INTEGER sueltos. Las FK a `trucks` y entre las
-- tablas nuevas sí van.

-- 1. Cada cuántos km toca el service de este camión. NULL = el de su tipo de vehículo (25.000 los grandes, 15.000 los chicos:
--    `shared/taller/disposicion.ts`). La oficina lo puede cambiar camión por camión.
ALTER TABLE trucks ADD COLUMN intervalo_service_km INTEGER;

-- 2. Los mecánicos: los nombres que se anotan en "quién lo hizo" de un service. `user_id` es, si alguno es también un usuario
--    del sistema (Raúl), cuál; sin FK. Se dan de baja, no se borran: los services viejos los nombran.
CREATE TABLE mecanicos (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre     TEXT NOT NULL,
  user_id    INTEGER,
  activo     INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Un nombre una sola vez, sin distinguir mayúsculas.
CREATE UNIQUE INDEX idx_mecanicos_nombre ON mecanicos (nombre COLLATE NOCASE);

-- 3. Los insumos: un modelo de filtro o un tipo de aceite del depósito.
--    `clase`: 'filtro' | 'aceite'.
--    `tipo`: para un filtro, qué filtro es (aceite_motor, centrifugo, trampa_gasoil, cartucho_gasoil, aire_motor, cabina, caja,
--    diferencial, aps, hidraulico); para un aceite, 'motor', 'caja_diferencial' o 'agua'. Los valores válidos los fija
--    `shared/taller/insumos.ts` (acá no hay CHECK para no tener que rehacer la tabla si Raúl suma un tipo).
--    `unidad`: 'u' (unidades, los filtros) o 'L' (litros, los aceites).
CREATE TABLE insumos (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  clase      TEXT NOT NULL CHECK (clase IN ('filtro', 'aceite')),
  tipo       TEXT NOT NULL,
  marca      TEXT NOT NULL DEFAULT '',
  modelo     TEXT NOT NULL,
  unidad     TEXT NOT NULL CHECK (unidad IN ('u', 'L')),
  activo     INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_insumos_clase_tipo ON insumos (clase, tipo);

-- 4. Los services. `tipos`: los códigos que se hicieron, separados por coma ("A,D,R"); vacío = un arreglo suelto, sin tipo.
--    El mecánico y el chofer son de la lista (`*_id`) o escritos a mano (`*_texto`); pueden quedar en blanco.
--    `es_carga_inicial`: el último service de un camión cargado con fecha y km viejos: no descuenta stock.
--    `version`: sube en cada edición; es el control de concurrencia (la escritura trae la versión que se vio).
CREATE TABLE taller_services (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  truck_id         INTEGER NOT NULL REFERENCES trucks(id),
  fecha            TEXT NOT NULL,
  km               REAL NOT NULL,
  tipos            TEXT NOT NULL DEFAULT '',
  mecanico_id      INTEGER REFERENCES mecanicos(id),
  mecanico_texto   TEXT,
  driver_id        INTEGER REFERENCES drivers(id),
  chofer_texto     TEXT,
  obs              TEXT NOT NULL DEFAULT '',
  es_carga_inicial INTEGER NOT NULL DEFAULT 0 CHECK (es_carga_inicial IN (0, 1)),
  version          INTEGER NOT NULL DEFAULT 1,
  created_by       INTEGER,
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
);

-- "El último service de un camión" se busca por fecha y, si empatan, por km.
CREATE INDEX idx_taller_services_camion ON taller_services (truck_id, fecha DESC, km DESC);

-- 5. Lo que se hizo en cada service. `sujeto` es el lugar ("Rueda 4", "Posición 7"; vacío si es del vehículo en general) y
--    `posicion` su número, si lo tiene. `fuera_del_tipo` = 1 para lo que se agregó a mano y no corresponde a ningún tipo
--    elegido (un filtro de cabina cambiado fuera del service). `insumo_id` y `cantidad`: el filtro o aceite que se usó.
CREATE TABLE taller_service_items (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  service_id     INTEGER NOT NULL REFERENCES taller_services(id) ON DELETE CASCADE,
  seccion        TEXT NOT NULL,
  sujeto         TEXT NOT NULL DEFAULT '',
  pieza          TEXT NOT NULL,
  accion         TEXT NOT NULL CHECK (accion IN ('reparado', 'nuevo', 'revisado', 'hecho')),
  posicion       INTEGER,
  medida         TEXT,
  obs            TEXT NOT NULL DEFAULT '',
  insumo_id      INTEGER REFERENCES insumos(id),
  cantidad       REAL,
  fuera_del_tipo INTEGER NOT NULL DEFAULT 0 CHECK (fuera_del_tipo IN (0, 1))
);

CREATE INDEX idx_taller_service_items_service ON taller_service_items (service_id);

-- 6. Los movimientos del stock de insumos: + una compra, − un uso. La existencia es la suma, así no hay un número que se pueda
--    desincronizar de la historia. Puede quedar NEGATIVA (se gastó el último y todavía no se cargó la compra): se muestra en
--    rojo. `service_id` y `truck_id` dicen en qué service y camión se usó (sueltos: borrar un service borra sus usos a mano).
CREATE TABLE insumo_movimientos (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  insumo_id  INTEGER NOT NULL REFERENCES insumos(id),
  fecha      TEXT NOT NULL,
  cantidad   REAL NOT NULL,
  obs        TEXT NOT NULL DEFAULT '',
  service_id INTEGER,
  truck_id   INTEGER,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_insumo_movimientos_insumo ON insumo_movimientos (insumo_id);
CREATE INDEX idx_insumo_movimientos_service ON insumo_movimientos (service_id);

-- 7. Qué insumo usa cada camión para cada tipo (de filtro o de aceite): de aceite de motor tienen unos cinco modelos distintos.
--    Al cargar un service de ese camión sale ya puesto el que le corresponde y se descuenta del stock.
CREATE TABLE camion_insumos (
  truck_id  INTEGER NOT NULL REFERENCES trucks(id),
  tipo      TEXT NOT NULL,
  insumo_id INTEGER NOT NULL REFERENCES insumos(id),
  PRIMARY KEY (truck_id, tipo)
);
