-- 0074 · Un mismo modelo para más de un tipo de filtro (Taller): el W9023/1 sirve para la caja y para el diferencial.
--
-- Aditiva: una tabla nueva, vacía, sin backfill y sin FK a `users`. El tipo PRINCIPAL del modelo sigue en `insumos.tipo`; acá
-- van los OTROS tipos para los que también se puede elegir (hoy sólo caja <-> diferencial, lo fija `shared/taller/insumos.ts`).
-- `camion_insumos` no cambia: sigue habiendo una fila por camión y tipo; sólo cambia qué modelos se pueden elegir para cada tipo.
-- El stock es uno solo (los movimientos cuelgan del modelo), así que caja y diferencial descuentan del mismo lugar.
CREATE TABLE insumo_tipos_extra (
  insumo_id INTEGER NOT NULL REFERENCES insumos(id),
  tipo      TEXT NOT NULL,
  PRIMARY KEY (insumo_id, tipo)
);

CREATE INDEX idx_insumo_tipos_extra_tipo ON insumo_tipos_extra (tipo);