-- 0072 · Una reparación puede sacar repuestos del stock (Mecánica): el movimiento queda ligado al service.
--
-- Aditiva: una columna nueva y su índice. Sin FK (como el resto del Taller). `service_id` queda NULL en las entradas y salidas que se cargan
-- a mano desde Stock; lo llena el servidor cuando la salida sale de una reparación (en el MISMO batch que el service), y sirve para devolver
-- el repuesto al stock si ese service se borra.
ALTER TABLE repuesto_movimientos ADD COLUMN service_id INTEGER;

CREATE INDEX idx_repuesto_movimientos_service ON repuesto_movimientos (service_id);