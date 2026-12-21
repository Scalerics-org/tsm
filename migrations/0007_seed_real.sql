-- SE MUDÓ A scripts/seed-local.sql (auditoría 16/12, hallazgo 5).
-- Era: Seed con los datos reales del Excel del cliente (proveedores, plantillas, viajes de ejemplo).
-- Esta migración BORRABA tablas con datos (DELETE FROM ...). Si d1_migrations perdía filas, un
-- migrations apply habría borrado producción. Ya figura aplicada en producción y en prueba, así que
-- no se vuelve a correr; el contenido original está en el historial de git. Se deja con el mismo nombre
-- para no tocar d1_migrations. Los datos de ejemplo van en scripts/seed-local.sql (sólo local).
-- Lo único que queda es el esquema: las dos columnas emite que 0008 (no-op) dejó acá. Sin ellas
-- las migraciones siguientes fallan sobre una base nueva. Es aditivo: no borra nada.
ALTER TABLE trip_templates ADD COLUMN remite TEXT;
ALTER TABLE trips ADD COLUMN remite TEXT;
