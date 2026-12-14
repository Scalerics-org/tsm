-- 0073 · Precio de filtros y aceites (Taller): el último precio de cada modelo y el precio de cada movimiento de stock.
--
-- Aditiva: dos columnas nuevas, sin FK ni backfill. Todo en dólares (igual que cubiertas y baterías). NULL = sin precio: nunca se inventa.
--   insumos.precio_usd            el «último precio» de referencia del modelo, por unidad (filtros) o por litro (aceites). Lo edita
--                                 quien puede ver y cargar precios; una compra con precio lo actualiza.
--   insumo_movimientos.precio_usd el precio unitario de ESA fila: en una compra, lo que se pagó; en una salida por service, el último
--                                 precio vigente en el momento de guardarlo (se copia en el mismo batch). Así el costo de un service
--                                 viejo no cambia si mañana sube el precio. Los movimientos que ya existen quedan sin precio.
ALTER TABLE insumos ADD COLUMN precio_usd REAL;

ALTER TABLE insumo_movimientos ADD COLUMN precio_usd REAL;
