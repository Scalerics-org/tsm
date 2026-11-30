-- Taller real, fase de cubiertas: las cubiertas pasan de la maqueta (localStorage) a la base.
--
-- Migración ADITIVA: una columna nueva en `trucks` y tablas nuevas. No se rehace ni se borra nada.
--
-- SIN FOREIGN KEY A `users`: `created_by` es un INTEGER suelto. Cada FK a `users` es una columna más que hay que resguardar
-- y reponer si algún día hay que rehacer esa tabla, como pasó con la 0049 y la 0061. Quién cargó una cubierta es un dato
-- de auditoría, no una relación de la que dependa nada. Las FK a `trucks` sí van.

-- 1. El tipo de vehículo con dibujo (ids de TIPOS_DE_VEHICULO de shared/taller/disposicion.ts). NULL = "deducilo del texto
--    del Tipo, como hasta ahora" (con su aviso "A confirmar"): lo que ya funciona sigue igual hasta que la oficina elija.
ALTER TABLE trucks ADD COLUMN disposicion_taller TEXT;

-- 2. Los modelos de cubierta. Se cargan los cuatro que la maqueta tenía fijos en el código, con los mismos nombres, para no
--    perder lo que se ve hoy. Se editan desde Stock.
CREATE TABLE cubierta_modelos (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre TEXT NOT NULL,
  medida TEXT NOT NULL DEFAULT '',
  activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1))
);

INSERT INTO cubierta_modelos (id, nombre, medida) VALUES (1, 'Bridgestone R269', '295/80 R22.5');
INSERT INTO cubierta_modelos (id, nombre, medida) VALUES (2, 'Michelin X Multi Z', '295/80 R22.5');
INSERT INTO cubierta_modelos (id, nombre, medida) VALUES (3, 'Pirelli FR85', '295/80 R22.5');
INSERT INTO cubierta_modelos (id, nombre, medida) VALUES (4, 'Goodyear KMax D', '295/80 R22.5');

-- 3. Las cubiertas. Una fila por cubierta, que la sigue entre camiones, stock y baja.
--    `estado`: stock_nueva | stock_usada | en_uso | baja. Sólo `en_uso` tiene camión y posición.
--    `codigo`: el número que le graban. Opcional (las viejas pueden no tenerlo) y único cuando existe.
--    `version`: sube en cada cambio. Es el control de concurrencia: cada escritura trae la versión que el usuario vio, y si ya
--    cambió, el servidor contesta 409 en vez de pisar lo de otra persona.
CREATE TABLE cubiertas (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo           TEXT,
  modelo_id        INTEGER NOT NULL REFERENCES cubierta_modelos(id),
  estado           TEXT NOT NULL CHECK (estado IN ('stock_nueva', 'stock_usada', 'en_uso', 'baja')),
  truck_id         INTEGER REFERENCES trucks(id),
  posicion         INTEGER,
  km_inicial       REAL,
  fecha_colocacion TEXT,
  motivo_baja      TEXT,
  fecha_baja       TEXT,
  obs              TEXT NOT NULL DEFAULT '',
  proveedor        TEXT,
  comprada_el      TEXT,
  version          INTEGER NOT NULL DEFAULT 1,
  created_by       INTEGER,
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK ((estado = 'en_uso') = (truck_id IS NOT NULL))
);

-- Dos cubiertas con el mismo número no, sin distinguir mayúsculas. Las que no tienen código no chocan entre sí.
CREATE UNIQUE INDEX idx_cubiertas_codigo ON cubiertas (codigo COLLATE NOCASE) WHERE codigo IS NOT NULL;
-- Nunca dos cubiertas en uso en la misma posición del mismo camión.
CREATE UNIQUE INDEX idx_cubiertas_posicion ON cubiertas (truck_id, posicion) WHERE estado = 'en_uso';
CREATE INDEX idx_cubiertas_estado ON cubiertas (estado);

-- 4. El recorrido, por tramos. Cada tramo es un lugar donde estuvo la cubierta: un camión en una posición, o el stock
--    (truck_id NULL). El tramo abierto (hasta NULL) es dónde está hoy. Los km de un tramo son los del tacógrafo de ESE camión
--    al entrar y al salir, así que sumarlos da lo que lleva la cubierta aunque haya pasado por varios camiones.
CREATE TABLE cubierta_tramos (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  cubierta_id INTEGER NOT NULL REFERENCES cubiertas(id) ON DELETE CASCADE,
  truck_id   INTEGER REFERENCES trucks(id),
  posicion   INTEGER,
  desde      TEXT NOT NULL,
  km_desde   REAL,
  hasta      TEXT,
  km_hasta   REAL,
  -- Por qué terminó el tramo ("Movida a la posición 5 de GTP 4321 · se gastó el borde"). Sólo los tramos cerrados lo tienen.
  motivo     TEXT
);

CREATE INDEX idx_cubierta_tramos_cubierta ON cubierta_tramos (cubierta_id);
-- Una cubierta tiene como mucho UN tramo abierto.
CREATE UNIQUE INDEX idx_cubierta_tramos_abierto ON cubierta_tramos (cubierta_id) WHERE hasta IS NULL;

-- 5. Los balanceos que se le hicieron a cada cubierta.
CREATE TABLE cubierta_balanceos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  cubierta_id INTEGER NOT NULL REFERENCES cubiertas(id) ON DELETE CASCADE,
  fecha       TEXT NOT NULL,
  km          REAL
);

CREATE INDEX idx_cubierta_balanceos_cubierta ON cubierta_balanceos (cubierta_id);

-- 6. El candado de las escrituras compuestas. D1 ejecuta un `batch` como una transacción, pero sólo la deshace si una
--    sentencia da ERROR (una que no cambia ninguna fila no la frena). Entonces la primera sentencia de cada batch inserta acá
--    un 1 si todo lo que el usuario vio sigue igual (versiones, posiciones vacías) y un 0 si no: el CHECK falla, el batch
--    entero se deshace y el servidor contesta 409. Queda siempre vacía.
CREATE TABLE taller_candado (
  ok INTEGER NOT NULL CHECK (ok = 1)
);
