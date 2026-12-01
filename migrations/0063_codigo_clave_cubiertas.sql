-- 0063 · El código de cubierta, una sola forma.
-- TSM marca las cubiertas a fuego como "TSM XX". A mano se escribe "TSM 01", "TSM01", "TSM-01" o "TSM 1" y el índice único de
-- `codigo` (sólo mayúsculas/minúsculas) las toma por cuatro cubiertas. `codigo_clave` es la forma para comparar: mayúsculas, sin
-- espacios ni guiones y sin ceros a la izquierda en el número (la calcula `formaDelCodigo`, en shared/taller). Es aditiva:
-- no toca `codigo` ni su índice, y sin código (NULL) no choca con nadie.
ALTER TABLE cubiertas ADD COLUMN codigo_clave TEXT;

-- Las filas que ya existen: en SQL no hay forma simple de quitar los ceros del número, así que se rellena con el criterio más
-- simple (mayúsculas, sin espacios ni guiones). Alcanza: producción no tiene ninguna cubierta y las de prueba no llevan ceros.
UPDATE cubiertas
   SET codigo_clave = UPPER(REPLACE(REPLACE(TRIM(codigo), ' ', ''), '-', ''))
 WHERE codigo IS NOT NULL AND TRIM(codigo) <> '';

CREATE UNIQUE INDEX idx_cubiertas_codigo_clave ON cubiertas (codigo_clave) WHERE codigo_clave IS NOT NULL;
