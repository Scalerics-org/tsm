-- 0070 · El aceite de caja y el de diferencial pasan a ser dos tipos (pedido de Raúl del 10/12: cargando el stock no podía asignar
-- matrículas al aceite de caja porque compartía tipo con el de diferencial, y un camión necesita uno de cada uno).
--
-- Sin CHECK en `insumos.tipo` ni en `camion_insumos.tipo` (ver 0064): no hace falta rehacer ninguna tabla, sólo reclasificar lo que
-- ya hay. Los ids nuevos son `aceite_caja` y `aceite_diferencial` (no `caja` ni `diferencial`, que son los de los filtros: la clave de
-- `camion_insumos` es (camión, tipo) y chocarían).
--
-- Lo que ya estaba cargado como «caja_diferencial» queda como aceite de CAJA (sin pérdida de stock ni de movimientos); si algún modelo
-- era del diferencial, se da de alta de nuevo desde Stock → Aceites. Los services ya guardados no se tocan: sus ítems siguen diciendo
-- «Líquido de caja y diferencial» y su historia se ve igual.
UPDATE insumos SET tipo = 'aceite_caja' WHERE clase = 'aceite' AND tipo = 'caja_diferencial';
UPDATE camion_insumos SET tipo = 'aceite_caja' WHERE tipo = 'caja_diferencial';
