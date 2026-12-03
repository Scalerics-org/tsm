-- 0063 · El código de cubierta, una sola forma, y el precio de compra.
-- TSM marca todas las cubiertas a fuego como "TSM <número>". A mano se escribe "TSM 01", "TSM01", "TSM-01", "TSM 1" o sólo "1", y el
-- índice único de `codigo` (sólo mayúsculas/minúsculas) las toma por cubiertas distintas. `codigo_clave` es la forma para comparar
-- (la calcula `formaDelCodigo`, en shared/taller): de las de TSM, el número sin ceros a la izquierda; del resto, mayúsculas sin
-- espacios ni guiones. `precio_usd` es lo que costó cada cubierta, siempre en dólares (NULL = sin precio), para el costo por km.
-- `cubierta_modelos.precio_usd` es el ÚLTIMO precio de referencia del modelo (NULL = sin precio): precarga la compra, pero el costo por km
-- siempre usa el `precio_usd` de cada cubierta, así que si sube el del modelo no cambia el costo de las ya compradas.
-- Es aditiva: no borra ni renombra nada y deja el índice viejo de `codigo` como está.
ALTER TABLE cubiertas ADD COLUMN codigo_clave TEXT;
ALTER TABLE cubiertas ADD COLUMN precio_usd REAL;
ALTER TABLE cubierta_modelos ADD COLUMN precio_usd REAL;

-- Paso 1 · la clave de las que ya existen. Es lo único que se toca antes de la comprobación de abajo, y es una columna nueva.
-- Un código que es sólo número, o "TSM" + número (con espacios o guiones en el medio), tiene de clave el número sin ceros a la
-- izquierda ("0" queda "0"). Cualquier otro: mayúsculas, sin espacios ni guiones.
WITH n AS (
  SELECT id,
         UPPER(TRIM(codigo)) AS t,
         CASE
           WHEN UPPER(TRIM(codigo)) NOT GLOB '*[^0-9]*' THEN UPPER(TRIM(codigo))
           WHEN UPPER(TRIM(codigo)) GLOB 'TSM*' THEN LTRIM(SUBSTR(UPPER(TRIM(codigo)), 4), ' -')
         END AS d
    FROM cubiertas
   WHERE codigo IS NOT NULL AND TRIM(codigo) <> ''
)
UPDATE cubiertas
   SET codigo_clave = (
     SELECT CASE
              WHEN n.d <> '' AND n.d NOT GLOB '*[^0-9]*' THEN CASE WHEN LTRIM(n.d, '0') = '' THEN '0' ELSE LTRIM(n.d, '0') END
              ELSE REPLACE(REPLACE(n.t, ' ', ''), '-', '')
            END
       FROM n WHERE n.id = cubiertas.id
   )
 WHERE id IN (SELECT id FROM n);

-- Paso 2 · la comprobación: si dos cubiertas existentes tienen la misma clave (por ejemplo "82" y "TSM 082"), este índice falla y
-- la migración entera se frena sin haber tocado ningún código. Hay que resolverlo a mano antes de volver a correrla.
CREATE UNIQUE INDEX idx_cubiertas_codigo_clave ON cubiertas (codigo_clave) WHERE codigo_clave IS NOT NULL;

-- Paso 3 · el código se deja en la forma de mostrar ("82" → "TSM 82", "tsm-082" → "TSM 082"). Con el índice ya creado ninguna
-- choca con otra, así que esta sentencia no puede fallar por repetidos. Las demás (otras letras) quedan como están.
WITH n AS (
  SELECT id,
         CASE
           WHEN UPPER(TRIM(codigo)) NOT GLOB '*[^0-9]*' THEN UPPER(TRIM(codigo))
           WHEN UPPER(TRIM(codigo)) GLOB 'TSM*' THEN LTRIM(SUBSTR(UPPER(TRIM(codigo)), 4), ' -')
         END AS d
    FROM cubiertas
   WHERE codigo IS NOT NULL AND TRIM(codigo) <> ''
)
UPDATE cubiertas
   SET codigo = 'TSM ' || (SELECT n.d FROM n WHERE n.id = cubiertas.id)
 WHERE id IN (SELECT id FROM n WHERE d <> '' AND d NOT GLOB '*[^0-9]*');
