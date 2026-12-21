-- Datos de EJEMPLO para una base LOCAL ya migrada (npm run db:seed:local).
--
-- Antes vivían en migrations/0002, 0005, 0007 y 0011, con DELETE de tablas reales: si d1_migrations perdía
-- filas, un migrations apply habría borrado producción (auditoría 16/12, hallazgo 5). Acá no hay ALTER
-- ni DELETE: sólo INSERT OR IGNORE, así que se puede correr dos veces y no pisa lo que ya existe.
--
-- Usuarios: admin@demo.uy y ops@demo.uy con la contraseña demo1234. Choferes con PIN 1234.
-- NUNCA contra --remote: son datos de mentira.

-- trucks
INSERT OR IGNORE INTO trucks (id,plate,brand,model,year,type,capacity_kg,odometer_km,avg_consumption_l100,status,avg_km_litro,odometer_at,camara_frio,venc_soa,venc_permiso_puerto,venc_applus,venc_sticker,clase,disposicion_taller,intervalo_service_km,baterias_cantidad) VALUES (1,'STZ 4821','Scania','R450',2021,'Tolva',28000,182450,35,'disponible',2.86,'2026-08-20 00:00:00',0,NULL,NULL,NULL,NULL,'camion',NULL,NULL,NULL);
INSERT OR IGNORE INTO trucks (id,plate,brand,model,year,type,capacity_kg,odometer_km,avg_consumption_l100,status,avg_km_litro,odometer_at,camara_frio,venc_soa,venc_permiso_puerto,venc_applus,venc_sticker,clase,disposicion_taller,intervalo_service_km,baterias_cantidad) VALUES (2,'BQL 7390','Volvo','FH16',2019,'Tanque',30000,341200,38,'disponible',2.63,'2026-08-20 00:00:00',0,NULL,NULL,NULL,NULL,'camion',NULL,NULL,NULL);
INSERT OR IGNORE INTO trucks (id,plate,brand,model,year,type,capacity_kg,odometer_km,avg_consumption_l100,status,avg_km_litro,odometer_at,camara_frio,venc_soa,venc_permiso_puerto,venc_applus,venc_sticker,clase,disposicion_taller,intervalo_service_km,baterias_cantidad) VALUES (3,'MRC 1177','Mercedes-Benz','Actros',2022,'Furgón',24000,98700,30,'disponible',3.33,NULL,0,NULL,NULL,NULL,NULL,'camion',NULL,NULL,NULL);

-- drivers
INSERT OR IGNORE INTO drivers (id,name,document,license_number,license_category,license_expiry,phone,status,pin_hash,default_truck_id,venc_permiso_puerto,venc_carnet_salud) VALUES (1,'Carlos Méndez','4.123.456-7','LIC-10231','C','2027-05-14','+598 99 123 456','activo','pbkdf2$100000$f153c0e576e1aab8522056277a9130a0$b12302f188ca1ed6dd9206e8e66ccdbfa820ea42cdf0f03dd562e135966b497f',1,NULL,NULL);
INSERT OR IGNORE INTO drivers (id,name,document,license_number,license_category,license_expiry,phone,status,pin_hash,default_truck_id,venc_permiso_puerto,venc_carnet_salud) VALUES (2,'Marta Rodríguez','3.987.654-1','LIC-20984','D','2026-11-02','+598 98 765 432','activo','pbkdf2$100000$ed63dc9cbe8f95f885bc92dd16aff405$27441c7ad1b4cae05d5263c79bc653d276ccea6bcbaf162e54c4978147055255',2,NULL,NULL);
INSERT OR IGNORE INTO drivers (id,name,document,license_number,license_category,license_expiry,phone,status,pin_hash,default_truck_id,venc_permiso_puerto,venc_carnet_salud) VALUES (3,'Diego Fernández','5.222.333-9','LIC-30877','C','2025-09-20','+598 91 555 777','activo','pbkdf2$100000$c6bf2dffb1e7bbdd045d2e2d3581a66f$59e96013aff3f66d2d12f3db0bdd0a12c446bfa975b402be43bba9c891b7ce9f',3,NULL,NULL);

-- users
INSERT OR IGNORE INTO users (id,email,password_hash,name,role,driver_id,created_at) VALUES (1,'admin@demo.uy','pbkdf2$100000$bf5635c1f4caae7ca3470f1dd4199bf9$b0e6d4e4f4e9a320e6d295a6ca673a15b4484be93db7c41b7d2b77b363a9f3a2','Admin General','admin',NULL,'2026-08-20 00:00:00');
INSERT OR IGNORE INTO users (id,email,password_hash,name,role,driver_id,created_at) VALUES (2,'ops@demo.uy','pbkdf2$100000$e86662392d398b8d21f6039cc3205e90$e0b34804d74e61935d978f1122e76717c64371dc384d181a9026a16700cee69f','Laura Operaciones','encargado',NULL,'2026-08-20 00:00:00');

-- trips
INSERT OR IGNORE INTO trips (id,template_id,provider_name,origin,destination,driver_id,truck_id,cargo_type,kilos,extra_label,extra_value,status,started_at,finished_at,notes,created_at,destinatario,field_values,remite,segments,edited_by,edited_at,kilometros,factura_numero,facturado_at,facturado_by,pago_at,pago_by,cargado_por_oficina,factura_quitada,factura_quitada_at,descargas,salida_desde) VALUES (1,NULL,'Casarone','Artigas','Montevideo',1,1,'Carga',28070,NULL,NULL,'EN_CURSO','2026-07-27 07:10:00',NULL,NULL,'2026-08-20 00:00:00','Tifecom','{"remito_carga":"113430","toneladas":"28.07"}','Casarone',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,0,NULL,NULL,NULL,NULL);
INSERT OR IGNORE INTO trips (id,template_id,provider_name,origin,destination,driver_id,truck_id,cargo_type,kilos,extra_label,extra_value,status,started_at,finished_at,notes,created_at,destinatario,field_values,remite,segments,edited_by,edited_at,kilometros,factura_numero,facturado_at,facturado_by,pago_at,pago_by,cargado_por_oficina,factura_quitada,factura_quitada_at,descargas,salida_desde) VALUES (2,NULL,'Molino Cañuelas','Montevideo','Rivera',3,3,'Pallets',NULL,NULL,NULL,'COMPLETADO','2026-07-26 06:00:00','2026-07-26 12:30:00','Entrega sin novedad.','2026-08-20 00:00:00','Jhon','{"hoja_ruta":"HR-4821","pallets":"18"}','Cañuelas',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,0,NULL,NULL,NULL,NULL);
INSERT OR IGNORE INTO trips (id,template_id,provider_name,origin,destination,driver_id,truck_id,cargo_type,kilos,extra_label,extra_value,status,started_at,finished_at,notes,created_at,destinatario,field_values,remite,segments,edited_by,edited_at,kilometros,factura_numero,facturado_at,facturado_by,pago_at,pago_by,cargado_por_oficina,factura_quitada,factura_quitada_at,descargas,salida_desde) VALUES (3,NULL,'Nayna','Tacuarembó','Montevideo',2,2,'Carga',28070,NULL,NULL,'COMPLETADO','2026-07-24 06:00:00','2026-07-24 14:00:00',NULL,'2026-08-20 00:00:00','Tifecom','{"remito_carga":"113430","toneladas":"28.07"}','Saman',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,0,NULL,NULL,NULL,NULL);

-- trip_photos
INSERT OR IGNORE INTO trip_photos (id,trip_id,r2_key,kind,taken_at,segment_sid) VALUES (1,2,'seed/t2_carga.jpg','carga','2026-07-26 06:05:00',NULL);
INSERT OR IGNORE INTO trip_photos (id,trip_id,r2_key,kind,taken_at,segment_sid) VALUES (2,2,'seed/t2_descarga.jpg','descarga','2026-07-26 12:20:00',NULL);
INSERT OR IGNORE INTO trip_photos (id,trip_id,r2_key,kind,taken_at,segment_sid) VALUES (3,3,'seed/t3_carga.jpg','carga','2026-07-24 06:05:00',NULL);

-- fuel_logs
INSERT OR IGNORE INTO fuel_logs (id,truck_id,driver_id,trip_id,odometer_km,liters,is_full,r2_key,logged_at,r2_key_boleta,liters_tanque1,liters_tanque2,edited_by,edited_at,verificado_by,verificado_at) VALUES (1,1,1,NULL,182000,300,1,NULL,'2026-07-05 08:00:00',NULL,NULL,NULL,NULL,NULL,NULL,NULL);
INSERT OR IGNORE INTO fuel_logs (id,truck_id,driver_id,trip_id,odometer_km,liters,is_full,r2_key,logged_at,r2_key_boleta,liters_tanque1,liters_tanque2,edited_by,edited_at,verificado_by,verificado_at) VALUES (2,1,1,NULL,182450,157,1,NULL,'2026-07-27 07:05:00',NULL,NULL,NULL,NULL,NULL,NULL,NULL);
INSERT OR IGNORE INTO fuel_logs (id,truck_id,driver_id,trip_id,odometer_km,liters,is_full,r2_key,logged_at,r2_key_boleta,liters_tanque1,liters_tanque2,edited_by,edited_at,verificado_by,verificado_at) VALUES (3,1,1,NULL,182900,160,1,NULL,'2026-08-01 08:00:00',NULL,NULL,NULL,NULL,NULL,NULL,NULL);
INSERT OR IGNORE INTO fuel_logs (id,truck_id,driver_id,trip_id,odometer_km,liters,is_full,r2_key,logged_at,r2_key_boleta,liters_tanque1,liters_tanque2,edited_by,edited_at,verificado_by,verificado_at) VALUES (4,3,3,2,98500,60,1,NULL,'2026-07-26 05:50:00',NULL,NULL,NULL,NULL,NULL,NULL,NULL);
INSERT OR IGNORE INTO fuel_logs (id,truck_id,driver_id,trip_id,odometer_km,liters,is_full,r2_key,logged_at,r2_key_boleta,liters_tanque1,liters_tanque2,edited_by,edited_at,verificado_by,verificado_at) VALUES (5,3,3,2,98700,70,1,NULL,'2026-07-26 12:40:00',NULL,NULL,NULL,NULL,NULL,NULL,NULL);

-- lecturas_odometro
INSERT OR IGNORE INTO lecturas_odometro (id,truck_id,periodo,kilometraje,r2_key,driver_id,tomada_at,edited_by,edited_at) VALUES (1,1,'2026-08',182450,NULL,NULL,'2026-08-20 00:00:00',NULL,NULL);
INSERT OR IGNORE INTO lecturas_odometro (id,truck_id,periodo,kilometraje,r2_key,driver_id,tomada_at,edited_by,edited_at) VALUES (2,2,'2026-08',341200,NULL,NULL,'2026-08-20 00:00:00',NULL,NULL);
INSERT OR IGNORE INTO lecturas_odometro (id,truck_id,periodo,kilometraje,r2_key,driver_id,tomada_at,edited_by,edited_at) VALUES (3,3,'2026-08',98700,NULL,NULL,'2026-08-20 00:00:00',NULL,NULL);

