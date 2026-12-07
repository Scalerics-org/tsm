-- 0066 · Los km que una cubierta ya traía cuando entró al sistema (pedido de Raúl, 5/12). Aditiva: una columna con 0 por defecto.
--
-- Las cubiertas USADAS entran al sistema con km que ya habían hecho antes (de antes del sistema, o en un camión que no se registró).
-- Esos km se suman a los de sus tramos: al color, al % de uso y al costo por km. Entero, cero o más; sin clave foránea.
ALTER TABLE cubiertas ADD COLUMN km_previos INTEGER NOT NULL DEFAULT 0 CHECK (km_previos >= 0);
