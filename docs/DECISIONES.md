# Decisiones

Decisiones ya tomadas y escritas en el código, reunidas acá para no tener que ir a buscarlas. No es
una lista de todo lo que se decidió en el proyecto — solo lo que ya está documentado en un comentario
o en un test, así que nada de esto es una interpretación nueva.

## El service worker no cachea nada, a propósito

`public/sw.js` instala la app en el celular y recibe las notificaciones push de viaje cerrado — y
nada más. No guarda ningún archivo en caché ni sirve nada sin conexión. Del comentario del archivo:

> NO cachea nada. Es a propósito: un chofer con una versión vieja guardada en el celular es peor
> que un chofer sin app. Acá se corrigen cosas seguido y todas tienen que llegarle en el próximo
> arranque, no cuando al navegador se le ocurra. Si algún día hace falta que funcione sin señal, se
> agrega con cuidado y para pantallas puntuales — no para todo.

Es la opción (a) de "sin conexión" del manual de arranque: un cartel y listo, porque el chofer
siempre tiene señal en la operación real. No se agregó una estrategia de caché porque no la pidió
nadie y agregarla mal es peor que no tenerla — un service worker viejo sirviendo assets nuevos es de
los bugs más difíciles de diagnosticar que hay.

## Los "vacíos" se deducen, no se le piden al chofer

`shared/vacios.ts`: un viaje vacío (el camión vuelve sin carga desde donde descargó hasta donde
vuelve a cargar) no es algo que el chofer cargue — se calcula solo, comparando dónde terminó un viaje
contra dónde arrancó el siguiente. Del comentario del archivo:

> POR QUÉ DEDUCIRLOS Y NO PEDIRLOS. Las plantillas de viaje vacío existen desde hace un mes y NUNCA
> se usaron: cero viajes vacíos cargados en toda la historia. Pedirle al chofer un registro más por
> cada retorno ya se probó y no funciona. El dato, en cambio, ya está: entre dónde descargó y dónde
> volvió a cargar.

Para que la deducción no invente vacíos por errores de tipeo, los nombres de lugar se normalizan
antes de comparar (`"Montevideo"`, `"Mdeo"` y `"MONTEVIDEO"` cuentan como el mismo lugar) y hay un
umbral mínimo, `KM_VACIO_MINIMO = 70`, fijado por el cliente: por debajo de eso no es un viaje
vacío, es moverse dentro de la misma zona.

## Sacarle la factura a un viaje también le saca el pago

`desmarcarFacturados` (`api/repos/trips.ts`) limpia `pago_at` y `pago_by` junto con la factura. Un
viaje verde sin factura no se entiende, y sacar la factura es corregir un error, no algo de todos
los días. **Lo que se pierde:** el quién y el cuándo del pago. La factura que tenía queda en
`factura_quitada`, pero el pago no deja rastro. La alternativa descartada era bloquear "sacar
factura" mientras el viaje figure pago. Marcar el pago, en cambio, sólo agrega información: no toca
la factura ni saca al viaje de ningún resumen (decidido con Rodrigo el 23/9/2026).

## El campo de la factura también lleva "S/F" o a quién se le cobra

`trips.factura_numero` es texto libre a propósito: la oficina anota el número de la factura, "S/F", o
—cuando el viaje se arregla sin factura— a quién le corresponde pagarlo ("SAMAN"). Cualquiera de las
tres lo deja como facturado y lo saca del resumen por cliente de lo que falta facturar, que es lo que
Rodrigo ya hacía a mano. Sólo cambió cómo se lo nombra en la pantalla.

## La verificación mensual del gasoil no es una cuenta nueva

`shared/verificacion-mensual.ts` compara los litros de cada mes contra los km que hizo el camión,
para encontrar la surtida que nadie registró. Reusa lo que ya existía: los km y litros del mes son
los de `monthlyConsumption` (por calendario, con los chorros adentro, los mismos que muestra el
Resumen) y "lo habitual" es la mediana de los tramos de ese camión (`rangoDeSurtidas`). Se calla en
el mes en curso, con pocos tramos, con un mes medido desde su propia primera surtida y cuando la
diferencia son pocos litros: una alarma falsa enseña a no mirar más la pantalla. La cámara de frío
no entra (`surtidas_frio` va aparte porque no mueve kilómetros).

## A quién se le cobra cada carga se asigna desde la lista de Viajes, y sólo lo escribe la oficina

En la columna Cliente de Viajes hay un tick por carga (`ClientePorCarga.tsx`); tocarlo abre un
diálogo con el selector de la libreta y alta en el mismo lugar (Rodrigo, 25/9/2026: los choferes
cargan para clientes que todavía no existen, así que al asignar el cliente casi nunca está). Al
chofer no se le agrega ningún paso. Aparece cuando **el viaje tiene cargas** —Otros Viajes y
Mdeo-Bella Unión—, no por una lista de plantillas. Los viajes clásicos se ven como siempre.

- **Ruta propia**: `PUT /trips/:id/segments/:sid/cobro`. `PUT /segments` recibe la lista entera y por
  cada guardado cuenta usos de la libreta (el contador que ordena lo que ve el chofer), re-resuelve
  por regla las cargas no manuales y depende de que el navegador reenvíe bien todas las demás.
- Lo asignado queda `cobro_manual: true` (ninguna regla lo pisa) y lleva `cobro_id`, el id de la
  libreta, sólo para cobro tipo cliente. **Sin migración**: las cargas son JSON. El nombre lo pone el
  servidor desde la entrada. Todavía **nada propaga** un cambio de nombre en la libreta a las cargas
  que ya tienen `cobro_id`: el id deja la puerta abierta, no está hecho.
- "Quitar la asignación" devuelve la carga a las reglas de hoy. Un viaje facturado (409) o cancelado
  no se toca, y el lector no llega (la ruta es sólo de oficina).
- Del quinto tick en adelante hay un "+N más" que se abre en la misma fila y avisa si alguna de las
  ocultas está sin asignar.
- **El contador de "pendientes de cobro" de la libreta cambia de significado**: lista las cargas sin
  cobro, agrupadas por combinación remitente→destinatario. Una carga asignada a mano tiene cobro
  aunque no exista regla, así que sale de esa lista: deja de contar "combinaciones sin regla" y pasa
  a contar "renglones sin cobro". Una combinación sin regla que la oficina resolvió carga por carga
  ya no aparece como pendiente, y la regla que la resolvería para siempre no se crea sola. No se
  tocó; queda para decidir si hace falta otro aviso.

## `PUT /trips/:id/segments` descarta en silencio una carga sin lugar de carga

Hueco conocido, **sin arreglar a propósito**. `parseSegments` (`api/routes/trips.ts`) filtra los
renglones cuyo `remitente` viene vacío, y la ruta guarda lo que queda: si el cliente manda una carga
sin lugar de carga, esa carga desaparece del viaje **sin ningún aviso** —con sus fotos colgando de un
`sid` que ya no existe—. Hoy lo evitan las pantallas (`AgregarCargaOficina` y `EditarLugaresDeCarga`
exigen el lugar antes de mandar), no el servidor. No se cambió porque cambiar lo que el servidor acepta
toca a todos los que llaman a esa ruta y no estaba en el pedido; el arreglo natural es rechazar con 400
"falta el lugar de carga" en vez de descartar, pero hay que mirar antes que nadie mande a propósito una
fila vacía al final. Una carga que se pierde sin avisar es justo lo que ya nos mordió.

## La lista de departamentos en el teléfono empuja el resto de la pantalla (anotado, sin arreglar)

Rodrigo probó el cierre en un celular (25/9/2026): al abrir el selector de departamentos (`LibretaPicker`,
19 opciones) el bloque "Lugar de descarga" pasa a medir unos 1.000 px de alto y empuja todo hacia abajo.
Es un selector que usan varias pantallas del chofer y de la oficina, así que no se tocó de paso. Ideas
para mirarlo aparte: que la lista se abra a pantalla completa en el teléfono, o con un alto máximo más
chico, y que se cierre sola al elegir (eso ya lo hace).

## Un cliente de cobranza marcado "sólo para cobrar" se ve para el chofer sólo si él mismo lo da de alta

`libreta.solo_cobro` es literal: marcado, el chofer no lo ve en su lista, sin excepción por `usos`.
La rareza que eso deja está anotada a propósito para que no parezca un error: si un chofer da de alta un
nombre que ya existe como cliente de cobranza (el alta es idempotente y reutiliza la entrada existente),
recibe esa entrada marcada, la puede usar en su carga y sube `usos`, pero sigue marcada y oculta para
los demás choferes. Se prefirió esa rareza a una regla escondida del tipo "marcado, salvo que se use":
un tilde que a veces no tilda es el que nadie vuelve a mirar. Si molesta, la salida es desmarcarlo desde
Clientes (que avisa con el número de cargas). El filtro vive en la ruta `GET /libreta` (sólo para el
chofer) y no en `listLibreta`, porque `createEntry` usa esa consulta para no duplicar nombres.

## Sin señal al abrir la app: una página propia, la única excepción al "no cachea nada" (2/10/2026)

Un chofer con 4G de una rayita abrió el sitio y vio el "No se puede acceder a este sitio / ERR_FAILED" de Chrome:
el service worker hacía `respondWith(fetch(...))` y, sin red, la promesa se rechazaba. Ahora `public/sw.js` guarda UNA
página, `/sin-senal.html` (HTML suelto, sin JS, con el botón Reintentar como enlace: la política de contenido no
deja scripts en línea), en un caché versionado (`tsm-2`), y la muestra sólo cuando una NAVEGACIÓN falla por falta de
red. Un 404 o un 500 se devuelve tal cual; la API, los assets y la app siguen yendo sólo a la red.
- Se guarda una **copia limpia** de la respuesta: el hosting redirige `/sin-senal.html` a `/sin-senal` y Chrome no
  muestra en una navegación una respuesta que vino de una redirección (volvía a dar ERR_FAILED; se vio probando).
- Si la instalación no pudo guardarla (mala señal justo ahí), se reintenta en la próxima navegación con red.

## Reintentos cuando no llega respuesta (29/9/2026)

`src/lib/api.ts` envuelve cada pedido con `conReintentos` (`src/lib/reintentos.ts`); ninguna pantalla cambia
cómo llama a `api.get` / `api.post`. Antes había un solo intento y un corte lo resolvía el usuario
volviendo a tocar (Rodrigo lo vio dos veces, 25/9/2026).

- **Sólo cuando NO llegó respuesta** (`ApiError` con status 0). Una respuesta con error (4xx, 5xx) nunca
  se reintenta: el servidor contestó y repetir no cambia nada.
- **Qué se reintenta está en una lista explícita**, no inferida por método (`sePuedeReintentar`): todos los
  GET (menos `/auth/*`, para que al abrir sin señal la app siga enseguida con el usuario guardado) y
  cuatro escrituras que el servidor reconoce como reenvío: sumar una carga, corregir su cantidad, los
  datos del camino y el alta de libreta. Todo lo demás se manda una sola vez, como antes. Sumar una ruta a
  la lista es decidir que reenviarla es seguro; ver la tabla de arriba.
- **Tiempo:** 3 intentos en total, con 1 s y 3 s de espera entre ellos. El primer intento espera lo de
  siempre (30 s); cada reintento espera como mucho 15 s (`ESPERA_REINTENTO_MS`). Peor caso: 30 + 1 + 15 + 3 +
  15 = 64 s, contra 30 s antes. Se eligió 15 s y no 30 porque ya hubo una falla y quien espera es el chofer;
  y el corte de señal de verdad (sin red, no lenta) falla al instante, así que ahí son 4 s. Reenviar es
  seguro justamente porque las rutas de la lista toleran que el primer pedido sí haya llegado.
- **Lo que ve el chofer:** una franja "Sin señal. Reintentando… (intento 2 de 3)" (`AvisoReintentando`)
  mientras dura; si fallan los tres, el mismo `SIN_SENAL` de hoy.
- **Sin reintento a ciegas:** surtida, cámara de frío, salir, cerrar y lecturas no se reenvían sin mirar antes si
  ya llegaron (ver "Antes de reenviar, mirar si ya llegó"). Fotos, cancelar y borrar una carga siguen con un
  solo intento: un corte ahí lo resuelve el chofer volviendo a tocar. Las fotos necesitan una clave de
  reenvío (migración).

## Qué altas del chofer se pueden reenviar sin duplicar (29/9/2026)

Punto de partida de cualquier reintento automático: si el pedido llegó y se perdió la respuesta, ¿qué pasa
al mandarlo otra vez? Revisado ruta por ruta.

| Alta / cambio | Reenviarla | Por qué |
|---|---|---|
| `POST /trips/:id/segments` (sumar una carga) | **Segura** | El celular manda su `sid`; si ya está guardado con el mismo lugar de carga es un reenvío y se devuelve el viaje sin crear nada (`shared/reenvio-de-carga.ts`). Antes le inventaba otro sid y duplicaba. Un sid repetido con OTRO lugar de carga sigue recibiendo uno nuevo, para no pisar la foto de otra. |
| `PATCH /trips/:id/segments/:sid` (cantidad) | **Segura** | Pone un valor, no suma. |
| `PATCH /trips/:id/campos` (datos del camino) | **Segura** | Pone valores, no suma. |
| `POST /libreta` (alta rápida de nombre) | **Segura** | Reutiliza la entrada si el nombre ya existe. |
| `POST /fuel` (surtida de gasoil) | Verificando | Sin clave de reenvío guardaría otra surtida (y otro aviso a la oficina, y el consumo del camión). Tras un corte la app lee las recientes del camión y compara. |
| `POST /frio` (gasoil de cámara) | Verificando | Igual: guardaría otra surtida de litros; se verifica igual. |
| `POST /trips/:id/finish` (cerrar) | Verificando | Ya cerrado responde 409 "no está en curso". Tras un corte la app lee el viaje: si está completado, es éxito. |
| `POST /trips` (salir) | Verificando | El freno "un viaje a la vez" da 409 "todavía tenés un viaje sin cerrar". Tras un corte la app lee el viaje en curso: si es de la misma plantilla y camión, es el que salió. |
| `POST /lecturas` (tacógrafo del mes) | Verificando | Una por mes: el segundo da 409 "ya está cargada". Tras un corte la app lee la lectura del mes: la misma es éxito, una distinta es el conflicto real. |
| `DELETE /trips/:id/segments/:sid` | Un solo intento | Los datos no se dañan (va por `sid`, no borra otra), pero el reenvío recibe 404 "ya no está": el chofer vería un error de algo que salió bien. |
| `POST /photos` (foto) | **No** | Una carga puede tener varias fotos con el mismo `segment_sid`, así que no hay cómo reconocer un reenvío: cada envío suma una foto. Hace falta una clave de reenvío (migración). |

"Verificando" = no se reenvía a ciegas: ver la sección siguiente. Las de arriba se reintentan solas (ver
"Reintentos cuando no llega respuesta"); las verificables, con la lectura de por medio.

## Antes de reenviar, mirar si ya llegó (29/9/2026)

Lo que no tiene clave de reenvío no se reintenta a ciegas. Tras un "sin respuesta", `enviarVerificando`
(`src/lib/verificar-envio.ts`) espera 2 s, lee cómo quedó con un GET y compara con lo que mandó: si ya está,
sale como si hubiera salido bien; si no, manda UNA vez más; si la lectura tampoco contesta, el `SIN_SENAL` de
siempre. Un 409 del reenvío tampoco se muestra sin volver a mirar. **El servidor no cambia su forma de guardar**:
nunca descarta nada por su cuenta.

- **Surtida de gasoil y de cámara de frío** (`shared/envio-ya-llego.ts`): "ya está" = mismo chofer, mismos
  litros y, en el gasoil, mismo odómetro, cargada en los últimos 10 minutos (`VENTANA_REENVIO_MIN`). Dos
  surtidas parecidas con otro odómetro NO son la misma; una igual de hace una hora tampoco. La hora es la del
  servidor: `GET /fuel/recientes` y `GET /frio/recientes` (sólo lectura, del camión del chofer, no disparan
  avisos) devuelven `ahora` junto a las últimas 20, porque el reloj de un celular puede estar corrido.
- **Riesgo que queda:** si el primer pedido todavía se está guardando cuando se lee (más lento que 2 s), la
  lectura no lo ve y el reenvío lo duplica. Por eso existe el aviso de surtidas repetidas en Control.
- **Aviso en Control: "Surtidas que parecen repetidas"** (`shared/surtidas-repetidas.ts`): pares del mismo
  camión con el mismo odómetro (el gasoil) y los mismos litros, a 30 minutos o menos (`VENTANA_REPETIDA_MIN`),
  de los últimos 30 días; la cámara de frío se compara por camión y litros. La ventana es más ancha que la de
  reenvío a propósito: acá un falso positivo cuesta un vistazo, allá era tragarse una surtida real. **Sólo
  avisa**: no borra ni marca nada, y el renglón lleva a la ficha del camión, donde la oficina decide cuál
  sobra. Una vez borrada una de las dos, el aviso se va solo. El lector no lo ve (Control no está en su lista).

## "Internacional Otros": el cuarto internacional, una plantilla más (migración 0054)

Rodrigo (26/9/2026): hace falta un internacional que diga "otros" para el transportista que no sea ninguno de
los cargados, o "van a quedar colgados". Es una plantilla del cliente "Internacional" con la forma de Valvis:
al salir, origen (lista de lugares, con alta) y lugar de carga opcional; en el puente, N° de MIC (si no se
cargó ahí lo pide el cierre) y la foto "Hoja MIC", **opcional**; al cerrar, departamento de destino, lugar de
descarga, kilos de descarga (obligatorios, para que el viaje tenga con qué facturarse) y foto "Remito de
descarga". La migración escribe la forma completa y no la copia de la fila de Valvis, para no heredar a
escondidas lo que la oficina haya editado ahí, y no inserta nada si ya existe una "Internacional Otros".

- **Un cambio de código mínimo:** la foto del puente sólo se ofrecía si `foto_carga_requerida`. Ahora también
  se ofrece, marcada "(opcional)", si la plantilla tiene `carga_photo_label` aunque no la exija. Ninguna
  plantilla existente cambia: las que tienen etiqueta ("Hoja MIC") la exigen.
- **Camiones con lista de plantillas:** un camión al que la oficina le restringió las plantillas
  (`camion_plantillas`) no ve la nueva hasta que se la agreguen desde Camiones.
- **Preguntas abiertas para Rodrigo:** si un "Otros" puede terminar en Argentina (la lista de departamentos
  es de Uruguay), si siempre hay MIC, y si los kilos van obligatorios. Si alguna respuesta cambia algo, se
  ajusta la plantilla.

## Un grupo de campos donde alcanza con uno

`TemplateField.requiere_uno_de` (`shared/domain.ts`): dos o más campos de la misma plantilla y la
misma etapa con el mismo texto ahí (cualquier texto, es sólo una etiqueta) forman un grupo donde
alcanza con que uno tenga algo — `grupoIncompleto` lo valida, con el mensaje ya armado ("Completá
uno de estos: A o B."). `missingField` ignora el `required` de un campo agrupado: lo exige el
grupo entero, no cada uno. Nace de Molino Cañuelas (28/9/2026): "Cantidad de pallets" y "Si
cargás en Logipark…" eran los dos obligatorios, y con carga sólo en Logipark había que poner un 0
en el otro para poder seguir — un 0 que en el Excel se lee como "cargó cero pallets", no como "no
corresponde". No es un lenguaje de reglas nuevo: es la misma idea de "obligatorio" corrida del
campo al grupo, para que sirva en cualquier plantilla futura con el mismo problema sin tocar
código de nuevo. Se configura desde Plantillas, poniéndole el mismo texto de grupo a los campos
que corresponda.

## Vencimientos de documentos: columnas, y sólo avisan

Camión: SOA, Permiso Puerto, APPLUS y Sticker. Chofer: Permiso Puerto y Carnet de salud (la libreta de
conducir ya existía y se queda en `drivers.license_expiry`). Migración 0053: seis columnas de fecha
`TEXT` nulas, sin valor por defecto. Se eligieron **columnas y no una tabla de documentos** porque la
lista es concreta y estable; el séptimo documento, si aparece, es una columna más.

- **Avisa, no bloquea.** Nada de `shared/vencimientos.ts` se usa en la salida del chofer ni frena
  ninguna ruta: un camión con el SOA vencido sale igual. No es la app la que decide si un camión sale.
- **Sin fecha = no se sabe, no "vencido".** Las fichas y las listas sin nada cargado se ven como antes.
- **Una fecha es un día, no un instante.** Se cuenta en días de calendario contra el "hoy" de Uruguay
  (`hoyEnUruguay`, UTC−3); como instante UTC, a las 21 h el día del vencimiento ya sería "mañana".
- **Umbral:** `DIAS_PARA_AVISAR = 30` (ámbar hasta 30 días, rojo cuando venció). Vive en una constante.
- **Guardar desde una pantalla vieja no borra lo ya cargado:** el PUT sólo escribe las fechas que vienen
  en el pedido (`parseVencimientos` devuelve sólo las claves presentes); una clave vacía sí la borra.
- **Es de oficina:** `GET /reports/vencimientos` es sólo encargado y admin (el lector y el chofer reciben
  403, y no está en la lista blanca del lector). Editan quienes ya editaban camiones y choferes.
- El aviso del Resumen, el de Control y la marca de las listas de Camiones y Choferes salen de la misma
  función (`avisosDeVencimientos` / `resumenDeVencimientos`), con el mismo umbral. Control tenía su
  tarjeta de licencias a 60 días y con `Date.now()` en UTC, sin ninguna razón escrita: el mismo chofer
  podía figurar "por vencer" en una pantalla y no en la otra. Se unificó en 30 (decisión de Gonzalo).
  `/reports/alerts` sigue mandando `expiringLicenses` (misma cuenta) sólo para una pestaña de Control
  abierta antes del deploy; la pantalla nueva usa `vencimientos`.

## Fotos subidas desde la oficina

- **Se puede sumar en cualquier estado del viaje, también facturado.** `bloqueoPorFacturacion` con alcance "foto" frena el BORRADO (es irreversible y saca el respaldo); agregar un respaldo no cambia lo facturado y es justo lo que falta cuando un viaje que cargó la oficina quedó sin remito o MIC. Sumar no consulta esa guarda a propósito.
- Misma ruta que el chofer (`POST /photos` con `kind` y `segment_sid`) y la misma compresión. El lector lo frena la lista blanca de `requireAuth`; esconder el botón es comodidad.
- **No se guarda quién subió la foto:** `trip_photos` no tiene esa columna. Mostrarlo pide una migración aditiva; pendiente de decidir.
- Sin reintento automático, como el resto de las subidas.

## El mes en curso: la oficina ve lo mismo que el chofer (8/10/2026)

Rodrigo veía en la oficina un km/L del mes que diferia en decimales del que ven los choferes en el celular.
Eran dos cuentas a propósito (calendario en la oficina, de tanque lleno a tanque lleno en el chofer). Su pedido:
"mientras no altere cómo medir el consumo y lo que te pedí acorde a los cierres, me gustaría ver lo mismo que
ellos, para estar alineados".

- **"Mes en curso" es el MES CALENDARIO DE HOY (hora de Uruguay), no el último mes con surtidas.** Un camión que no cargó nada este mes tiene su mes anterior como último con datos, y ese ya cerró: sale por calendario y dice "cerrado". `consumoMensualParaMostrar` recibe el "hoy" por parámetro y marca `en_curso`; la etiqueta de las pantallas sale de ahí. (`closed` de `monthlyConsumption` y la verificación mensual siguen con la semántica de siempre: el último mes con datos no se juzga, que es el lado seguro.)
- **Mes abierto: una sola cuenta.** `consumoDelMesEnCurso` (`shared/domain.ts`) es la cuenta del chofer
  (primer a último llenado del mes, sin contar lo que sigue en el tanque). `fuelFeedback` la usa para el
  acumulado `month_kml` y la oficina para el mes abierto (`consumoMensualParaMostrar`): mismos datos, mismo número.
- **Mes cerrado: sin cambios.** Sigue por calendario (`consumoDelPeriodo` vía `monthlyConsumption`), que es lo
  que cierra con las facturas del gasoil: cada litro cae en el mes en que se compró. Al cerrar un mes su número
  puede moverse un poco respecto de lo que se veía abierto, y es esperable: cambia la regla, no el dato.
- **Qué pantallas:** las tarjetas de consumo mensual del Resumen y de la pantalla Consumo, y el consumo mensual de
  la ficha del camión (las tres por `consumoMensualDelCamion` / `consumoMensualParaMostrar`). Cada tarjeta dice de
  dónde sale: "en curso · de tanque lleno a tanque lleno, como lo ve el chofer" o "cerrado · por calendario".
- **Lo que NO cambia:** el "Rendimiento del período" de Consumo (Desde/Hasta es un rango libre, por defecto toda la
  historia), la tarjeta por camión del Resumen (rango elegido), la verificación de litros faltantes (al mes abierto
  no lo juzga: "en_curso"), las anomalías de Control (sólo meses cerrados) y el rango de surtidas.
- **Con menos de dos llenados en el mes** no hay tramo que medir: el km/L queda vacío (igual que en el celular) y
  los km y litros que se muestran son los del calendario.
- No se unifican las cuentas para los meses cerrados sin preguntar: si algún día se quiere, es otra decisión.

## Km de un viaje: suman todas las paradas, y se recalcula setiembre (10/10/2026)

Rodrigo: "descargamos en estancias, en el medio, y no las considera" y "me gustaría recalcular septiembre".

- **Con descargas por lugar (Otros Viajes), los km estimados suman los tramos** entre donde salió, donde cargó cada
  carga y el departamento de cada descarga (`paradasDelViaje` / `kmEstimadosDelViaje`, `shared/vacios.ts`): el mismo
  recorrido que dibuja `recorridoVisible`. Nunca da menos que el directo; si un tramo tiene un lugar que la app no
  conoce, vuelve al directo. Los viajes de recorrido fijo y la ida y vuelta de Manassi no cambian.
- **Los km se estiman una sola vez, al cerrar, y se guardan.** Desplegar la regla nueva no mueve los ya cerrados;
  para eso está el recálculo.
- **El recálculo es un script que NO escribe** (`scripts/recalcular-km.mjs --mes 2026-09 [--remote]`, un solo SELECT):
  deja un CSV con el antes/después por viaje y un .sql con los UPDATE, para aplicar a mano con respaldo hecho. Cada
  UPDATE exige que el km siga valiendo lo de antes. La cuenta está en `shared/recalculo-km.ts`, con tests.
- **No hay marca de "km estimado" en la base.** Se toma como estimado el que coincide con lo que habría estimado la regla
  vieja (`kmDirectoDelViaje`); un número tipeado a mano casi nunca coincide. Quedan afuera los viajes de plantillas que
  piden los km y los no completados; los que la oficina tocó entran si coinciden, marcados en el CSV.
- Setiembre no tiene salida real ni estancia elegida: en la práctica el recálculo es sólo la suma de paradas.

## Desde dónde sale el camión a buscar la carga (migración 0057, 10/10/2026)

Rodrigo: "somos de base Bella Unión, pero es variable". Los 130 km de Bella Unión a Artigas, a buscar carga, son
un vacío que la app no veía. Una base fija por camión no sirve porque varía: se le pregunta al chofer al salir.

- **`trips.salida_desde`** (texto, nullable, aditiva): una localidad de la lista cerrada de `shared/salida.ts`.
  Nunca queda en la base un texto que la app no entienda (`salidaValida` lo normaliza o lo descarta). NULL = no se
  sabe, y los vacíos se calculan como siempre.
- **Opcional, nunca frena la salida.** No entra en `exige_carga_al_salir` ni en los campos obligatorios; una app
  vieja que no lo manda sigue andando; lo que la lista no reconoce se ignora.
- **El chofer** lo elige en la pantalla de salida, con la sugerencia de donde terminó el último viaje de ese camión
  (`GET /trips/salida-sugerida`): casi siempre es confirmar. La oficina lo carga o corrige en Viaje nuevo y en
  Editar viaje.
- **Cómo cuenta en los vacíos:** con salida real son DOS tramos, fin del viaje anterior → salida → lugar de carga
  (Montevideo → Bella Unión → Artigas), cada uno con su piso de 70 km, y ninguno es "retorno": el retorno copia los
  km del viaje anterior y ya no describe el camino. Si la salida es el mismo lugar de carga o donde terminó el
  viaje anterior, todo sigue como siempre.
- Los números de esos camiones suben (más vacíos, menos "km sin justificar" en Control) sólo en los viajes que
  llegan con salida; los demás no cambian.
- **14/10/2026: el chofer ya no la responde.** Rodrigo pidió no preguntarle nada más y los km salen de reglas fijas
  (ver "Km fijos de buscar carga"). La pregunta se sacó de la pantalla del chofer; la columna, la corrección de la
  oficina y el cálculo con la salida (para los viajes de antes del 1/10 y los pares sin regla) siguen. Sólo 6 viajes
  llegaron a tenerla y en los 6 coincidía con donde terminó el viaje anterior: nunca movió un número.

## Estancias fuera de la ruta: el desvío suma a los km (migración 0058, 10/10/2026)

Rodrigo: "descargamos en estancias, en el medio... son diferentes estancias, no son muchas pero son diferentes, y
quedan entre 40 y 100 km aprox de Artigas". Están en el mismo departamento que la ciudad, así que el recorrido por
departamentos no las veía.

- **Van en la libreta que ya existe**, no en una tabla nueva: `libreta.km_desde_ciudad` (entero, nullable, aditiva).
  Agregar un tipo de libreta obliga a recrear la tabla por su CHECK, y la 0019 cuenta cómo se llevó puestas las
  reglas de cobro. Cualquier entrada que no sea un remitente puede ser una estancia; la oficina (admin) le pone los
  km en la pantalla de Libreta. Vacío o 0 = no es una estancia.
- **Se reconoce por el nombre** que el chofer escribe en "Dónde descargaste" (sin mayúsculas ni acentos, el criterio
  de siempre de la libreta) y, si la entrada tiene departamento, que sea el de la descarga. El chofer ve las
  estancias de sugerencia al escribir (`GET /libreta/estancias`); no hace falta que elija nada distinto. Lo hace el
  servidor: no se confía en un campo que mande el celular.
- **El desvío es una foto del momento:** la descarga guarda `km_desvio` (en el JSON de `trips.descargas`, sin
  migración) cuando se cierra el viaje o la oficina corrige las descargas. Cambiarle los km a una estancia después
  no reescribe los viajes hechos. Al corregir las descargas de un viaje se reevalúa.
- **Cuenta:** `VECES_QUE_SE_RECORRE_LA_ESTANCIA = 2` (`shared/estancias.ts`): ir y volver a la ruta. ASUMIDO, A
  CONFIRMAR con Rodrigo; si la estancia queda de paso, o es la última parada y no se vuelve, es 1 y se cambia ahí.
  `kmEstimadosDelViaje` suma los desvíos a los km del recorrido.
- **No se recalculan solos los km de un viaje ya cerrado** (se estiman una vez, al cerrar): corregir las descargas
  guarda el desvío pero deja los km como estaban. Para eso está el script de recálculo.

## Ambiente de prueba: Rodrigo mira antes de que llegue a los choferes (prueba.tsm.scalerics.com, 13/10/2026)

Rodrigo quiere ver cada cambio antes de que llegue a los choferes, y no había dónde: producción es lo único que
existe y los choferes la usan todos los días. El circuito queda así: se programa, se despliega a la prueba,
Rodrigo mira y da el OK, y recién ahí va a producción.

- **Es un Worker aparte con todo propio:** `tsm-prueba` (`[env.prueba]` en `wrangler.toml`), su base
  `logistica_db_prueba` y su bucket `logistica-fotos-prueba`. En wrangler los bindings y las vars no se heredan
  de un env a otro, por eso se repiten enteros. `npm run deploy` (producción) no cambia: sigue desplegando el
  mismo Worker al mismo lugar.
- **Arranca como copia de producción** para que Rodrigo entre con su mismo usuario y vea sus camiones y viajes.
  La copia va **siempre de producción a prueba, nunca al revés**: lo que se carga en la prueba no es real, y
  una base de prueba que alimentara a producción es la forma más fácil de meter datos inventados en la plata
  que se factura. `scripts/prueba-desde-respaldo.mjs` arma el .sql desde un respaldo y no ejecuta nada.
- **Las suscripciones push NO se copian** (`push_subscriptions`): cada fila es el celular de una persona real, y
  una prueba que dispare un aviso de viaje cerrado se lo mandaría a un chofer de verdad. La tabla sí se crea
  (la app la usa), vacía. Tampoco `intentos_login`: son contadores de bloqueo de producción. La lista está en
  `TABLAS_QUE_NO_SE_COPIAN` (`shared/respaldo-prueba.ts`) y un test mira que cualquier tabla de las migraciones
  con `endpoint` o `p256dh` esté en ella.
- **La prueba tiene claves y secrets propios:** su par VAPID y su `JWT_SECRET`. Así un token de un ambiente no
  entra en el otro, y un celular que se suscriba a la prueba no es un celular suscripto a producción.
- **Franja de PRUEBA:** arriba de todas las pantallas, fija, con "AMBIENTE DE PRUEBA — lo que cargues acá no es
  real". La prende la variable `AMBIENTE = "prueba"` del Worker, que `/api/health` devuelve y la app lee; en
  producción la variable no existe y no se dibuja nada. Sólo el valor exacto "prueba" la prende, y si la app no
  puede averiguarlo (sin señal) asume producción: preferible una franja de menos en la prueba que una de más en
  producción.
- **La carga sólo anda en la base de prueba (la traba `_solo_prueba`):** el .sql borra todas las tablas antes de
  recrearlas, y `logistica_db` / `logistica_db_prueba` difieren en un sufijo. Su primera instrucción toca una tabla
  marca que existe sólo en la prueba; en cualquier otra base falla ahí y no se borra nada. Es el mismo miedo del seed
  que borraba producción (0007). La marca no está en `migrations/` y el script nunca la borra.
- **Las fotos viejas no se copian:** los viajes copiados apuntan a archivos del bucket de producción. El visor ya
  contesta "No se pudo cargar la imagen" cuando la foto no existe, así que la pantalla no se rompe.

## Km fijos de buscar carga, por lugar (13 y 14/10/2026, desde el 1/10)

Rodrigo pidió no preguntarle nada al chofer y que los km de "ir a buscar carga" salgan de reglas fijas. El 14/10 las
precisó: "Siempre que descargue en Bella Unión y vaya Artigas hay que sumar los 137. Excepto que el camión haga un
viaje [que] descargue agencia, Bella Unión - Artigas. Pero ahí él lo debe cargar porque es un viaje cargado."

- **Las reglas viven en `shared/buscar-carga.ts`** (`REGLAS_BUSCAR_CARGA`), una tabla {fin del viaje anterior, a qué
  carga va (origen o plantilla)} → km. Hoy son dos: Bella Unión → carga en Artigas = 137 (Casarone, Manassi Artigas -
  Minas o cualquier otro), y Bella Unión → plantilla 12 (Manassi, carga en ALUR) = 15. Van a venir más (otros viajes
  que descargan en el departamento de Artigas, estancias): se agrega una fila, gana la primera que coincide.
- **Por lugar y no por la plantilla del viaje anterior:** no importa qué viaje dejó al camión en Bella Unión (5, 19, 20,
  22 o cualquiera). La excepción de Rodrigo sale sola: "Viaje Agencia Artigas" (plantilla 28) termina en Artigas, así
  que el siguiente no tiene tramo.
- **Fijos y sin el piso de 70 km:** son los km que el cliente da por buenos para ese movimiento; los 15 de ALUR cuentan.
  Le ganan al retorno y a la salida que el chofer haya cargado. Es UN tramo, de tipo nuevo `buscar_carga`, que en los
  totales cuenta como "a buscar carga" (todo lo que no es retorno).
- **Sólo desde el 1/10/2026**, por el día de Uruguay en que arrancó el viaje siguiente (`started_at` está en UTC: las
  02:59 del 1/10 todavía son 30/9). Setiembre está cerrado y facturado con la cuenta de antes: probado con el respaldo
  del 13/10, setiembre da exactamente igual, camión por camión.
- **Con el respaldo del 13/10, octubre sólo cambia en 15 km** (camión 9, viaje 418 → 423, ALUR): los 137 de Bella Unión
  → Artigas ya salían de la estimación entre los dos lugares. El "cero" que veía Rodrigo no es de esta cuenta: ver la
  ventana de fotos de Control (los viajes de octubre entran recién con la foto de noviembre).
- **Riesgo conocido, no resuelto:** un viaje de "Otros viajes" que descarga en Bella Unión y carga el departamento
  "Artigas" deja el destino guardado como "Artigas" y el tramo da 0. No hay casos así hoy.

## Zafra de arroz: km fijos por plantilla, orden, campo Sí/No y carga por script, solo a prueba (migración 0059 y scripts/zafra-de-arroz.sql, 19/10/2026)

Rodrigo pidió un cliente nuevo, "Zafra de arroz", con 7 viajes (B.Brum-SAMAN T.G, Patitas-SAMAN SALTO, Puesto-SAMAN TBO…)
con los km que él da por buenos, "que aún no les figure a ellos" y listos para febrero. Para eso la app necesitaba tres
cosas, y los datos de la zafra van por un script aparte.

- **Km fijos por plantilla** (`trip_templates.km_fijos`, nullable, aditiva). Al cerrar, si nadie cargó los km reales, el viaje
  toma los de la plantilla en vez de la estimación entre ciudades (que no conoce B. Brum, Patitas ni Puesto). Los km reales del
  chofer o de la oficina mandan siempre. Las plantillas que existen quedan en NULL y se estiman como hasta hoy.
- **Orden de las plantillas** (`trip_templates.orden`, nullable). El orden sigue siendo por cliente y, ADENTRO de cada cliente,
  primero las que tienen orden (de menor a mayor) y después las demás por nombre: las plantillas existentes no cambian de
  lugar, y Zafra de arroz queda en su lugar alfabético entre los clientes. La API (`ORDER BY`) y las pantallas que repiten el
  orden usan lo mismo (`compararPlantillas`, shared/domain.ts).
- **Tipo de campo Sí/No** (`si_no`). En el celular son dos botones grandes, y "obligatorio" es haber elegido uno (nada viene
  preelegido). Se guarda como el texto "Sí" o "No", no como true/false, así el Excel, el resumen por cliente y la ficha lo
  muestran como se lee sin traducir nada. El servidor rechaza cualquier otro valor al cerrar, al completar el puente y al
  corregir desde la oficina.
- **Cómo se esconde a los choferes: `active = 0`.** Es lo único que cierra los dos lados: la lista del chofer sólo trae las
  activas, y el alta de un viaje rechaza una plantilla inactiva ("Plantilla de viaje no disponible"), así que ni mandando el
  id a mano se sale de viaje. La oficina sí las ve en Plantillas ("inactiva") y las edita. Se descartó dejarlas activas pero
  sin camiones: una plantilla sin camiones asignados la ven TODOS. Se descartó `camion_plantillas`: eso es la lista cerrada
  de un camión y habría que tocar camiones que hoy no se tocan.
- **Cómo se prende en febrero:** Plantillas → abrir cada una → tildar "Activa" → guardar (7 veces). El script las deja
  asignadas de antemano al camión GTP 4371 (lo busca por la patente; si no existe no asigna nada), así que al prenderlas
  las ve sólo ese camión y no toda la flota. Para ampliarlo, se agregan camiones en el mismo editor.
  (Superado: ahora el script las carga activas con `visible_desde = 2027-01-15` y aparecen solas ese día; ver "Plantillas que
  aparecen solas desde una fecha" más abajo. `active = 0` queda para apagarlas a mano.)
- **Destinos: las tres plantas de Samán** (Saman T.G, Saman Salto y Saman TBO, Tacuarembó). Rodrigo los corrigió el 19/10,
  después de que se escribió la carga; el nombre del viaje sigue el mismo patrón ("Puesto-SAMAN TBO").
- **Campo de la descarga: "Número de boleta de balanza"** (`boleta_balanza`, texto, obligatorio). Samán siempre emite la
  boleta de la balanza, así que es un solo número, no "remito o boleta".
- **La zafra va por script, solo a prueba: NO es una migración.** Se descartó dejarla en `migrations/`, porque el deploy
  aplica las migraciones pendientes a producción y la zafra no puede llegar a producción sin el OK de Rodrigo. Vive en
  `scripts/zafra-de-arroz.sql`, se corre a mano y el comando para prueba está en su encabezado (`--env prueba`, base
  `logistica_db_prueba`). En producción se corre sólo con el OK de Rodrigo. La primera sentencia del script falla si la base
  no tiene la 0059, así que no deja el proveedor cargado sin sus plantillas. Refrescar la prueba desde producción borra la
  zafra: después de cada refresco se vuelve a correr el script (README, "Ambiente de prueba"). El test de la zafra verifica que
  ninguna migración la crea.
- **Pendiente, no hecho: facturación de la zafra** (Rodrigo, 19/10): "El sobrepeso es a los productores y solo lo que se
  pasó." El viaje se le cobra a Samán, y los kilos de más, al productor. Faltan dos datos: (a) cuántos kilos se pasó: o lo
  carga el chofer, o sale de comparar los kilos con un máximo permitido por camión; (b) quién es el productor de cada viaje.
  Se resuelve antes de febrero. No se programó nada todavía.
- **Pendiente, no hecho:** los lugares de la zafra (B. Brum, Patitas, Puesto, Saman T.G, Saman Salto y Saman TBO) no los
  conoce `shared/distancias.ts`, así que entre dos viajes seguidos de un camión los vacíos van a salir como tramos "sin
  estimar". Cuando se prenda hay que decidir cómo cuentan (una regla fija de `shared/buscar-carga.ts`, como las de Bella Unión).

## Plantillas que aparecen solas desde una fecha (migración 0060, 19/10/2026)

La zafra de arroz tiene que aparecerle a los choferes el 15/1/2027. La plantilla lleva una fecha, `trip_templates.visible_desde`
(texto AAAA-MM-DD, día de Uruguay, nullable, aditiva), y la lista del chofer y el alta del viaje la comparan con el "hoy" de
Uruguay en cada pedido.

- **Por qué una fecha en la plantilla y no una tarea programada:** no hay nada que tenga que correr ese día. Una tarea (un cron, un
  "prender" automático) es una pieza más que puede no correr, y si falla se entera el chofer, en la ruta, el 15/1 a la mañana. Con la
  fecha escrita en la fila no hay nada que ejecutar, y si algo está mal se ve ANTES: en Plantillas, con la marca "Choferes: desde
  15/01/2027". Y prenderla antes, o atrasarla, es cambiar la fecha en esa misma pantalla.
- **La regla** (`plantillaVisibleParaChofer`, shared/domain.ts): el chofer ve la plantilla si está `active` Y (no tiene fecha O la
  fecha ya llegó). Después se sigue aplicando lo de los camiones asignados (`plantillaParaChofer` junta las dos). La fecha se compara
  contra `hoyEnUruguay`: a las 00:00 del 15/1 de Uruguay son las 03:00 UTC, y el día UTC la mostraría tres horas tarde.
- **Dónde se aplica:** la lista que ve el chofer (`GET /templates`, con y sin `?truck=`) y el alta del viaje
  (`POST /trips`: rechaza con 404 "Plantilla de viaje no disponible" aunque llegue el id a mano). El celular no guarda plantillas:
  ni el service worker ni el almacenamiento del navegador las cachean, así que no hay otra copia que vigilar. La oficina ve y edita
  la plantilla siempre, tenga o no fecha, y puede cargar viajes con ella.
- **Una fecha mal escrita se rechaza (400), no se descarta:** descartarla la dejaría "sin fecha" y la plantilla le aparecería a los
  choferes hoy. Y una fecha ilegible que ya estuviera en la base no la muestra.
- **Las plantillas que existen** tienen `visible_desde` NULL: se comportan exactamente igual que hasta hoy.
- **La zafra** (`scripts/zafra-de-arroz.sql`) ahora se carga activa y con `visible_desde = '2027-01-15'`: si el script se corre en
  producción queda invisible hasta ese día y después le aparece sola al GTP 4371. En la prueba se corre además un UPDATE (en el
  README) que le saca la fecha, para que Rodrigo la vea ya.

## Taller real, fase 0: preparar el terreno (23/10/2026)

La primera fase del plan para pasar el Taller de la maqueta a la base (`instrucciones/PLAN-taller-real.md`). No tiene migraciones
y no cambia lo que ve ningún usuario, salvo un error que se confirmó.

- **La lógica pura del Taller pasó a `shared/taller/`** (regla 3 de CLAUDE.md: funciones puras, sin pantalla ni almacenamiento):
  `tipos` (km y vida de la cubierta, `proximoService`, `estadoDelProximo`, `ultimoService`), `disposicion` (tipos de vehículo,
  ejes, posiciones, intervalos y umbrales, `avisoDeCambioDeTipo`), `tipos-de-service`, `cambio-cubiertas`, `movimientos`,
  `stock-consumibles`, `stock-cubiertas`, `flota-real` (`tipoDesdeTexto`, `disposicionDesdeTexto`), `servicio` (el catálogo de lo que
  se marca, `seccionesDeService`, `itemsDeMarcas`, `marcasSegunTipos`, `consumosDeMarcas`, `cambiosDeCubiertas`,
  `buscarEnHistorial`), más `modelos` y `piezas-de-rueda`, que la lógica necesita y salieron de los datos de ejemplo. Nada de
  `shared/taller/` importa de `src/` ni de React. Se quedan en `src/features/taller/`: el store de localStorage y los hooks
  (`servicio.ts`), los datos de ejemplo (`datos.ts`, `datos-extra.ts`, `base.ts`), `vehiculoDeCamion` y el dibujo (`dibujo.ts`:
  `ANCHO`, `lugarEnElDibujo`, `altoDelDibujo`, que son de pantalla). Los tests existentes siguen pasando cambiando sólo los imports.
- **Se sacó la fecha fija `HOY = "2026-10-05"`** de la maqueta: las pantallas usan el día real de Uruguay (`hoyEnUruguay`) y las
  funciones puras reciben "hoy" por parámetro (`proximoService(v, hoy)`, `piezasDeRueda(v, n, hoy)`, `componentesDe(v, hoy)`). Los
  tests usan una fecha fija pasada por parámetro, no la del reloj. Los datos de ejemplo se arman relativos al día en que carga el módulo.
- **"Frenos y rodaje" se rompía con los camiones reales** (confirmado con un test): un camión de la base no sabe cuánto anda por día
  (`kmPorDia = 0`), `piezasDeRueda` dividía por ese cero y `toISOString` tiraba `RangeError` al abrir la ficha de una cubierta. Ahora
  sin km por día la fecha queda en `null` (se muestra "—"), igual que `proximoService`. No se rehizo Frenos y rodaje: esos datos son de
  ejemplo y en la fase 5 salen de los services.
- **El servidor rechaza por defecto los roles que no conoce** (`esRolConocido`, shared/domain.ts, en `requireAuth`): 403 para
  cualquier rol que no esté en `ROLES`. Antes un rol así caía del lado "oficina" en las rutas que sólo piden estar autenticado (crear
  un viaje, cancelarlo, borrar una foto, cargar una surtida o una lectura…), que es el lado que escribe y borra. Es lo que hay que
  cerrar antes de sumar el rol de mecánico, que va a tener su propia lista blanca como la del lector. Al cerrarlo salió que tres tests
  (`chofer-sin-cobro`, `facturado-cancelar-foto`, `foto-ajena`) devolvían al usuario de oficina SIN rol y pasaban por ese agujero: se
  les agregó el rol que firma cada token.

## Rol mecánico, para Raúl (migración 0061, 23/10/2026)

Fase 1 del plan del Taller real. Raúl hoy entra como lector sólo para ver Camiones; con el Taller real necesita cargar services, así
que tiene un rol propio: `mecanico` ("Mecánico").

- **La migración rehace `users`** (opción A: el rol sigue siendo una columna con CHECK) porque SQLite no deja cambiar un CHECK. El
  riesgo era `DROP TABLE users`: con las claves foráneas prendidas dispara `ON DELETE CASCADE` y `SET NULL` en las tablas que apuntan
  a `users`. Por eso la migración resguarda `push_subscriptions` (cascade) y cada columna `*_by` (set null) antes del DROP y las repone
  después. Son 10 columnas: `trips.facturado_by`, `trips.pago_by`, `fuel_logs.edited_by`, `fuel_logs.verificado_by`,
  `lecturas_odometro.edited_by`, `surtidas_frio.edited_by`, `horas_frio.updated_by`, `viaje_cliente_facturacion.facturado_by` y
  `.pago_by`, más `push_subscriptions.user_id`. El grep del código da una más (`trips.created_by`, de la 0001) que ya no existe: la
  0004 rehízo `trips` sin ella. Un test recorre `PRAGMA foreign_key_list` de todas las tablas y falla si aparece una columna nueva hacia
  `users`: quien la sume tiene que agregarla a esta lista.
- **Se probó con una copia de datos reales**: todas las tablas idénticas antes y después, `foreign_key_check` vacío, los NULL siguen
  NULL. `horas_frio.updated_by` no tenía filas reales para ejercitar: se cubre con el test de D1 real.
- **Qué ve el mecánico: lo del lector, más lo suyo (decisión del 30/11).** La primera versión lo dejaba sólo en el Taller (por el
  presupuesto: "no ve viajes, ni facturación, ni cobranza, ni las surtidas de gasoil"); el 28/11 Rodrigo pidió que viera además Camiones,
  Choferes, km y vencimientos, sin viajes. **El 30/11, en la reunión con Raúl, Gonzalo decidió que ve también viajes, kilómetros y
  consumo, sólo para mirar, como cuando era lector. Esto reemplaza lo de "sin viajes" del 28/11.** Entonces la lista blanca del
  mecánico (`api/lib/permisos-mecanico.ts`, aplicada en `requireAuth`) es la del lector (`permisos-lector.ts`) COMPONIÉNDOLA, no
  copiándola —si el lector suma algo, el mecánico lo tiene—, más: `reports/vencimientos` y las rutas de las cubiertas del Taller (donde
  sí escribe). Lo que el lector no ve, el mecánico tampoco: la planilla para facturar (`trips.csv?planilla=facturar`, que además frena
  la propia ruta), la facturación, Control, el Resumen, Usuarios, las plantillas, y cualquier escritura fuera del Taller. Un test fija
  las dos cosas: que contiene toda la lista del lector, y que lo propio suyo es exactamente los vencimientos y las rutas de `/api/taller`.
- **`drivers` le llega recortada**: id, nombre, estado, camión asignado (id y patente) y los tres vencimientos (libreta, Permiso
  Puerto, carnet de salud). Sin PIN (la consulta nunca lo trae), documento, teléfono, número de licencia ni viaje en curso. El lector,
  igual que antes: id, nombre y estado (no ve la pantalla de Choferes). `trucks` le llega entero, con el rendimiento (km/L): ahora ve el
  consumo.
- **`reports.use("*")` y `reports/vencimientos`.** El `reports.use("*")` ahora incluye al mecánico (ve la ficha del camión y el consumo,
  como el lector) y lo que no se le abre lo cierra la lista blanca, no el `requireRole`. `reports/vencimientos` sigue declarada ANTES de
  ese `use`, con su propio `requireRole(ENCARGADO, ADMIN, MECANICO)` (el lector no la ve).
- **Pantallas**: cae en `/panel/taller`; su menú es Viajes, Consumo, Camiones, Choferes y Taller. En Viajes, Consumo y Camiones (con
  ficha) se comporta como el lector: `useSoloMirar` le esconde cualquier botón que escriba. La lista de Choferes la mira sin alta,
  edición ni baja y sin el documento, y sin entrar a la ficha del chofer (es de la oficina). Su lista de Camiones suma una columna con los
  documentos y sus fechas. Arriba de la Flota del Taller tiene los avisos de vencimientos (con enlace a la ficha del camión; los de
  choferes quedan como texto). `usePuedeCargarTaller` es lo que le deja escribir en el Taller. `/panel/control`, `/admin/usuarios` y
  las demás rutas lo rebotan al Taller.- **El rol `cliente` queda RESERVADO en el CHECK** (pedido de Rodrigo, 24/11/2026: que un cliente o proveedor vea sólo sus cargas).
  Se agregó en esta misma 0061 para no rehacer `users` otra vez, pero no tiene permisos ni pantallas: no está en `ROLES`, así que si
  alguien lo pusiera a mano en la base el servidor lo rechaza por defecto (403 en todas las rutas, `auth/me` incluida). Tampoco hay
  columna para saber de qué cliente es: eso es un `ADD COLUMN` aditivo que se decide cuando se programe la funcionalidad.
- **Para dar de alta a Raúl**: Usuarios → rol "Mecánico". Si hoy es lector, se le cambia el rol desde ahí.

## Taller real: cubiertas en la base (migración 0062, 30/11/2026)

Las cubiertas dejaron de ser una maqueta que vive en el navegador de cada uno: se guardan en la base y las ven todos. Rodrigo lo pidió
primero porque en diciembre llega una camada nueva que van a numerar, y tiene que entrar directo al sistema real. Los services, aceites
y filtros siguen en la maqueta hasta sus fases.

- **Qué se guarda.** `trucks.disposicion_taller` (el tipo de vehículo con dibujo; `NULL` = "deducilo del texto del Tipo", con su
  "A confirmar") y cuatro tablas: `cubierta_modelos` (arranca con los cuatro modelos que la maqueta tenía fijos), `cubiertas` (estado
  `stock_nueva`, `stock_usada`, `en_uso` o `baja`; sólo `en_uso` tiene camión y posición), `cubierta_tramos` y `cubierta_balanceos`.
  La migración es aditiva: no rehace nada.
- **Por qué el recorrido es por tramos.** Una cubierta pasa por camiones distintos y por el stock, y cada camión tiene su propio
  tacógrafo. Cada tramo es un lugar (camión y posición, o el stock) con los km del tacógrafo de ESE camión al entrar y al salir;
  sumarlos da lo que lleva la cubierta, y el tramo abierto (sin `hasta`) es dónde está hoy. Así una cubierta que se mueve no vuelve a
  cero, y el historial de una posición sale de los tramos de todas las que estuvieron ahí. Cada tramo cerrado guarda también por qué
  terminó ("Movida a la posición 5 de GTP 4321 · se gastó el borde").
- **Por qué no hay FK a `users`.** `created_by` es un entero suelto. Cada FK a `users` es una columna más que hay que resguardar y
  reponer si algún día hay que rehacer esa tabla, como pasó con la 0049 y la 0061; quién cargó una cubierta es un dato de auditoría, no
  una relación de la que dependa nada. Las FK a `trucks` sí van, y borrar un camión con cubiertas se frena con un mensaje.
- **Índices.** El código es único sin distinguir mayúsculas y sólo si existe (las cubiertas viejas pueden no tener número), nunca dos
  cubiertas en uso en la misma posición del mismo camión, y una cubierta tiene como mucho un tramo abierto.
- **Cómo se controla la concurrencia.** El celular manda la INTENCIÓN ("mover la cubierta 12, que vi en la versión 3, a la posición 5")
  y nunca el resultado. Cada cubierta tiene una `version` que sube en cada cambio, y cada escritura trae la que el usuario vio. El
  servidor valida contra la base con una cuenta pura (`shared/taller/cubiertas-plan.ts`) y ejecuta todo en UN `db.batch`. Como D1 sólo
  deshace el batch cuando una sentencia da ERROR (una que no cambia ninguna fila no lo frena), la primera sentencia inserta en
  `taller_candado` un 1 si las versiones y las posiciones vacías siguen como se vieron y un 0 si no: el CHECK falla, el batch entero se
  deshace y el servidor contesta 409 "Otra persona movió esta cubierta; recargá". Hay dos defensas: el planificador compara contra lo
  que leyó, y el candado lo vuelve a comprobar dentro de la transacción (para la carrera de dos pedidos que leyeron lo mismo). Los
  índices únicos son la tercera: dos cubiertas distintas a la misma posición vacía dan 409 y no queda nada a medias.
- **Qué se puede hacer** (`/api/taller`, administrador, encargado y mecánico; el lector no entra al Taller): comprar (modelo, fecha,
  proveedor y un código por cubierta), poner una del stock o una nueva en una posición vacía, mover a otra posición o a otro camión
  (si el destino está ocupado: intercambio, o la que estaba va a stock o a baja), sacar a stock usada, dar de baja con motivo (fin de
  vida, mala maniobra, objeto u otro), rotar, anotar un balanceo, corregir datos y editar los modelos. Al sacar o mover se puede poner
  otra en el lugar que queda libre, en el mismo pedido. Cada ruta está en la lista blanca del mecánico, una por una. Elegir el tipo de
  vehículo de un camión (`PUT /api/trucks/:id/disposicion`) es sólo de administrador y encargado, y se frena si dejaría cubiertas
  colocadas en posiciones que el tipo nuevo no tiene.
- **Validaciones.** La posición tiene que existir en la disposición de ese camión; los remolques llevan cubiertas pero no tienen
  service, el montacargas no lleva. El km no puede ser negativo, y si es menor al que tenía al colocarla se guarda igual y avisa (el
  odómetro no es monótono, ver CLAUDE.md). En otro camión, el tramo nuevo arranca con el odómetro de ese camión.
- **La carga inicial** de lo que cada camión ya tiene puesto es el mismo "Poner una cubierta" aceptando una cubierta que no está en el
  stock: modelo, código opcional, fecha de colocación y km aproximados de cuando se la colocó, posición por posición.
- **Compras con rango.** "Desde 1001 hasta 1040" arma 40 códigos (con prefijo opcional y conservando los ceros de adelante); también
  se pueden pegar los códigos o cargar sólo la cantidad. Como mucho 200 por compra; un código repetido es 409 con un mensaje claro y
  no deja nada cargado a medias.
- **Los services todavía no mueven cubiertas.** "Nuevo service" anota lo que marcó Raúl (cambio, rotación, balanceo) pero no toca
  las cubiertas, y la pantalla se lo dice: el movimiento real se hace desde la cubierta. Se unirá en la fase de services.
- **Lo que tenía la maqueta no se migra** (decisión 7 del plan): es de prueba y tiene ids frágiles. La primera vez que se abre el
  Taller nuevo en un navegador con cubiertas de la maqueta, un aviso lo dice una sola vez y se borran esas claves del navegador (los
  services, aceites y filtros de la maqueta quedan).
- **Qué queda en la maqueta:** services, aceites, filtros, frenos y componentes, y el montacargas (datos de ejemplo).

## Código de cubierta: una sola forma (migración 0063, 1/12/2026; TSM implícito el 3/12)

- **Qué pasaba.** TSM marca cada cubierta a fuego con "TSM XX" (TSM + número), pero a mano se escribe "TSM 01", "TSM01", "TSM-01" o
  "TSM 1". El índice único de `codigo` sólo ignoraba mayúsculas, así que eran cuatro cubiertas distintas y el buscador no las juntaba.
  Se resolvió antes de que el mecánico cargue la primera, porque después habría que fusionar duplicados a mano.
- **Una forma que se guarda y se ve, otra que se compara** (`formaDelCodigo`, `shared/taller/codigo-cubierta.ts`). `mostrar`: mayúsculas y
  un solo espacio entre las letras y los números ("TSM 01"), con los ceros tal como se escribieron ("TSM 001"); un código sin letras
  queda como está ("1001") y uno que no encaja en letras + números ("A1B2") sólo se pasa a mayúsculas y se le colapsan espacios y
  guiones, sin inventar. `clave`: mayúsculas, sin espacios ni guiones y sin ceros a la izquierda ("TSM1"). Dos cubiertas con la misma
  clave son la misma.
- **Dónde se aplica.** El servidor guarda `codigo = mostrar` y `codigo_clave = clave` en la compra, al poner una nueva y al corregir los
  datos; "ya existe" compara por clave y el 409 nombra la cubierta que ya está ("Ya hay una cubierta con el código TSM 01"). El rango
  con prefijo "TSM" o "TSM " genera "TSM 01", "TSM 02"… La búsqueda por código (`GET /api/taller/cubiertas?q=` y el buscador del stock)
  también compara por clave: "tsm1" encuentra "TSM 01".
- **"TSM" implícito (decisión de Gonzalo, 3/12).** Todas las cubiertas de TSM se marcan "TSM <número>", y Raúl cargó las primeras
  escribiendo sólo el número. Un código que es sólo número, o "TSM" + número, se guarda "TSM <número>" (con los ceros como se escribieron:
  "082" → "TSM 082") y su clave es el número sin ceros ("82"): "82", "TSM 82", "tsm-82" y "TSM 082" son la misma cubierta. Cualquier
  otro código (otras letras, mezclas) sigue como antes. El rango sin prefijo, o con "TSM", genera "TSM 24"…
- **La migración (sin publicar todavía cuando esto se decidió, así que se editó la misma 0063)** agrega la columna y el índice único
  parcial, y deja bien las filas que ya existen en SQL: "82" pasa a "TSM 82" con clave "82". Primero rellena sólo la clave y crea el
  índice, y recién después reescribe los códigos: si dos existentes chocan en la clave ("82" y "TSM 082") el índice falla y se frena
  todo sin haber tocado ningún código. Deja el índice viejo de `codigo` como está.
- **Cambio que se nota:** un prefijo con guion ("N-") ya no queda "N-0098" sino "N 0098": la regla es una sola para todos.

## Costo por km de las cubiertas (migración 0063, 3/12/2026, tarjeta SCAL-74)

- **Qué pidió Raúl.** Anotar cuánto costó la compra de un modelo y cruzarlo con los km que rodó cada cubierta: una R269 hizo 100.000 km
  en dirección y 50.000 en un eje de atrás y se descarta; si costó US$ 300, son 300 / 150.000 = US$ 0,002 el km.
- **Siempre en dólares** (decisión de Gonzalo). `cubiertas.precio_usd REAL`, `NULL` = sin precio; va en la misma 0063, que todavía no
  estaba publicada. Se carga en la compra (un campo "Precio por cubierta", el mismo para todas las de esa compra), al poner a mano una
  cubierta nueva y se corrige con la edición de datos. Un precio que no es un monto, o negativo, es 400.
- **La cuenta** es `costoPorKm(precio, km)` en `shared/taller/costo-por-km.ts`: precio / km recorridos, con los km de TODOS los tramos
  de la cubierta (la misma suma que ya se muestra como total del recorrido). Sin precio o sin km da `null`: no se inventa un costo.
- **Dónde se ve.** En el recorrido de cada cubierta (la ficha en el camión y la ventana del stock): precio y costo por km "hasta ahora",
  o "al darse de baja" si ya terminó, con 4 decimales. En Stock → Modelos, por modelo: el promedio del costo por km de las cubiertas
  DADAS DE BAJA que tienen precio y km > 0 (promedio de los costos de cada una, no total sobre total: cada cubierta pesa lo mismo) y
  cuántas entraron en la cuenta; sin ninguna, "todavía sin cubiertas terminadas". Las que siguen en uso o en el stock no cuentan:
  todavía no terminaron de rendir y bajarían el promedio sin ser un costo real.
- **El precio también se piensa por modelo** (Raúl). `cubierta_modelos.precio_usd` es el ÚLTIMO precio de referencia del modelo (NULL = sin
  precio); se ve y se edita en Stock → Modelos. La compra y "Poner una nueva a mano" lo traen precargado al elegir el modelo y se puede
  cambiar; si una compra se hace con precio, ese pasa a ser el nuevo de referencia (en el mismo batch que las cubiertas: si la compra se
  rechaza, no cambia). El costo por km SIEMPRE usa el `precio_usd` de cada cubierta, no el del modelo: si el modelo sube, las ya
  compradas no cambian de costo. Los precios que mandó Raúl no se cargan en la migración: se cargan en la base una vez desplegado.
- **Todavía no.** Al reemplazar una cubierta por una nueva a mano en un movimiento (no en "Poner") no se pide el precio: se corrige
  después desde Stock.


## Taller real: services, insumos y mecánicos (migración 0064, 4/12/2026, tarjetas SCAL-77 y SCAL-78)

Los services dejan de ser de la maqueta: viven en la base, con sus ítems, el stock de filtros y aceites y los mecánicos. Migración
aditiva (`0064_taller_services.sql`): `trucks.intervalo_service_km` y las tablas `mecanicos`, `insumos`, `taller_services`,
`taller_service_items`, `insumo_movimientos` y `camion_insumos`. Ninguna tiene clave foránea a `users` (como en cubiertas).

**Los 6 pedidos de Raúl (2/12) y cómo se resolvieron**

1. *Mecánicos:* hay una lista (pantalla Mecánicos); al cargar un service se elige de la lista o se deja en blanco y se escribe el nombre
   (se puede sumar a la lista ahí mismo). Mecánico y chofer son opcionales.
2. *Un cambio de filtro fuera de un service:* el tipo de service es opcional. Un service sin tipos que tiene al menos un ítem (por
   ejemplo el filtro de cabina) es válido; el ítem queda con `fuera_del_tipo` cuando no es de los que trae el tipo elegido.
3. *Fecha y km reales:* se escriben a mano, con la ayuda «poné el km real del trabajo; el sugerido es el último que tiene el sistema».
   El servidor sólo AVISA (no frena) si el km es menor que el del último service o la fecha es futura.
4. *Modelos de filtro:* son insumos de la base, por tipo (aceite de motor, centrífugo, trampa y cartucho de gasoil, aire, cabina, caja,
   diferencial, APS, hidráulico), con marca y modelo, igual que los modelos de cubierta.
5. *Filtro asignado a la patente:* `camion_insumos` guarda qué insumo usa cada camión por tipo. Al marcar el ítem en un service viene
   preelegido ese insumo (o el único activo de ese tipo) y se descuenta del stock al guardar.
6. *Aceites:* el de motor es el mismo para todos; caja y diferencial tienen tres tipos. Son insumos en litros: se pide cuántos litros.

**Decisiones de diseño**

- El stock es la suma de los movimientos (compra +, uso −, ajuste ±) y **puede quedar negativo**: dos services que gastan el último
  filtro pasan los dos y el stock se ve en rojo (se corrige con una compra o un ajuste). Borrar un service borra sus usos y devuelve el stock.
- Cada escritura es un solo `db.batch` con el candado `taller_candado` por versión del service: si dos personas editan el mismo
  service, la segunda recibe 409.
- El último service de un camión se elige por **fecha** y, si empatan, por km (el odómetro no es monótono). El próximo = km del último +
  intervalo (el del camión si la oficina lo puso en Camiones, si no el de su tipo: 25.000 / 15.000). Color: rojo a menos de 1.000 km o
  pasado, ámbar hasta 3.000, verde el resto. Antes los umbrales eran otros.
- **Carga inicial:** un service marcado como «último que tenía antes del sistema» se guarda con su fecha y km viejos y no descuenta stock.
- **Lector («solo mirar»):** queda fuera de todo lo de services, insumos y mecánicos (la API contesta 403). Si se quiere que lo lea, es
  agregar las rutas GET a su lista.
- El mecánico puede cargar services, insumos, compras y asignaciones; no puede borrar insumos ni mecánicos ni cambiar el intervalo de service
  de un camión (eso es de admin y encargado).
- Los services que Raúl cargó en la maqueta están en el `localStorage` de SU navegador (`tsm-taller-maqueta-v5`). La primera vez que abre
  el Taller se le ofrece «Pasar al sistema» service por service (sin descontar stock); nada se borra solo: la maqueta se limpia cuando ya
  pasó todos o cuando elige «Descartar».
- `taller_service_items.sujeto` (no estaba en el pedido) guarda «Rueda 4», «Posición 7»… para no perder ese dato de los ítems por rueda.
- No hay un endpoint aparte de «próximos services»: se calculan en el navegador con los services y el intervalo, como antes.

**Todavía de ejemplo:** componentes y frenos y rodaje (con un aviso en pantalla). Las cubiertas dentro de un service siguen
anotándose sin mover cubiertas (eso es SCAL-75, otra fase).

## Service de cubiertas desde el dibujo (migración 0065, 4/12/2026, tarjeta SCAL-75)

Une las cubiertas (0062/0063) con los services (0064): en «Nuevo service», paso «Qué se hizo», la sección Cubiertas es el dibujo del
camión. Se toca una posición y se elige: revisada, rotar con otra, cambiar por una del stock (la que salía va a stock usada o a baja con
motivo), agregar una cubierta nueva (se da de alta en el momento y se pone ahí), sacar o dar de baja dejando la posición vacía, y
balancear. «Todas revisadas» marca las que no tienen otra acción.

**Decisiones de diseño**

- *Los tipos sólo sugieren.* Elegir R, N, RB o NB en el paso 1 abre la sección y propone (rotar, cambiar/agregar, balancear las
  delanteras), pero lo que cuenta es lo marcado en el dibujo; no se mueve nada por haber elegido un tipo.
- *Un solo batch.* Al guardar, el servidor arma el plan de cubiertas con los mismos planificadores de siempre
  (`shared/taller/service-cubiertas.ts` → `planearMovimiento`/`planearPoner`/`planearRotacion`) y escribe, en UN `db.batch`: el candado
  de las cubiertas (`taller_candado`), el service, sus ítems, lo que sale del stock, TODOS los movimientos y el candado vacío al final.
  Lo que el celular manda por posición es la cubierta que VIO (id y versión): si alguna cambió, 409 «Otra persona movió una cubierta;
  recargá y probá de nuevo» y no queda nada (ni el service). El mismo 409 sale si una nueva repite un código ya usado (por clave).
- *Migración 0065, aditiva y sin FK a users.* No alcanza con un solo `service_id` en `cubierta_tramos`: un tramo se abre en un service y
  se cierra en otro. Por eso son dos columnas (`service_abre_id`, `service_cierra_id`) más `cubierta_balanceos.service_id`, todas
  enteros sueltos con un índice parcial.
- *Los ítems de cubiertas los arma el servidor* desde lo marcado (uno por posición tocada: «revisada», «rotada con la 4», «nueva TSM 30»,
  «Balanceo de la cubierta 2»); los que el celular mande sueltos en la sección Cubiertas se ignoran cuando hay acciones.
- *Cada movimiento queda en el recorrido de la cubierta y ligado al service,* con la fecha y el km del service. La etiqueta del service
  («A+R del 04/12») va como nota del movimiento, así el recorrido dice «en el service A+R del 04/12».
- *Balancear sólo en el eje delantero* (el de id `dir` de la disposición); en las demás posiciones la opción no aparece y el servidor
  contesta 400 si se la fuerza. Una posición que queda vacía no se balancea.
- *Un service que movió cubiertas no se borra* («Este service movió cubiertas; para corregirlo, mové las cubiertas desde el dibujo»,
  409). Se puede editar sólo en lo que no es de cubiertas: sus ítems de cubiertas se conservan. Un service que sólo marcó «revisada» no
  movió nada y se borra como cualquier otro.
- Un service sin cubiertas marcadas sigue exactamente igual que antes (mismo camino, mismo batch).


## Precio de cubiertas solo para admin, mecánico y lector (4/12/2026)

Pedido de Raúl: «el precio de las cubiertas, con la información de km y precio, los usuarios que podemos ver: Raúl, Rodrigo, Aníbal,
solo nosotros 3. Si yo le tengo que pedir a los gurices que me carguen cubiertas y códigos no hay problema, pero el precio le agrego yo
después y los de la oficina no lo ven».

- *Quién ve:* administrador (Rodrigo), mecánico (Raúl) y lector (Aníbal). *Quién escribe:* administrador y mecánico. El encargado
  (Matías, Diego, Rosario) ni lo ve ni lo escribe. Si un día hay otro lector, también va a ver los precios: la regla es por rol, no por
  persona. Una sola definición: `puedeVerPrecios(rol)` y `puedeEditarPrecios(rol)` en `shared/taller/precios.ts`, que usan el servidor
  y la pantalla.
- *Se saca en el servidor, no sólo en la pantalla.* Para el encargado, `precio_usd` NO va en el JSON de ninguna ruta: listado de
  cubiertas (todas, en uso, stock, por camión, por código), una cubierta con su recorrido, modelos (listar, crear y editar). El costo por
  km se calcula en el navegador a partir de `precio_usd`, así que sin el precio tampoco hay US$/km. Los km sí los ve todo el que ve el
  Taller: lo que se oculta es el dinero.
- *Lo que mande el encargado se ignora, sin 403:* al crear o editar una cubierta o un modelo, al cargar una compra, al poner una
  cubierta nueva y al agregar una desde el service (SCAL-75), se conserva el precio que había (o queda sin precio, si no había). Que no
  sea un error es a propósito: «los gurices» cargan la cubierta y el código, y Raúl le agrega el precio después. La compra del encargado
  tampoco toca el «último precio» del modelo.
- *En pantalla,* para quien no puede escribir no aparece el campo de precio (compra, cubierta, modelo, carga desde el service ni al
  poner una nueva); para quien no puede ver no aparece el precio ni el costo por km (recorrido, modelos).
- *El lector ve el Taller solo para mirar (decisión de Gonzalo del 4/12/2026, tarjeta SCAL-229).* Aníbal es el único lector y es de los
  tres que pueden ver el precio, así que se le abrió el Taller entero. Servidor: cada GET del Taller (cubiertas, modelos, recorrido,
  services, insumos, asignaciones, mecánicos) acepta al lector y recibe `precio_usd`; TODAS las escrituras (POST, PUT, PATCH, DELETE)
  siguen siendo de admin, encargado y mecánico, y al lector le contestan 403 (`ESCRIBEN_EN_EL_TALLER` y `VEN_EL_TALLER`, con
  `puedeEscribirTaller`/`puedeVerTaller`, en `shared/taller/permisos.ts`; la lista blanca de `permisos-lector.ts` suma sólo los GET y
  un test recorre todas las rutas del Taller para que una ruta nueva no se abra sola). Pantalla: «Taller» en su menú y, adentro, ningún
  botón ni formulario que escriba (nuevo service, mover, poner o sacar una cubierta, compras, editar cubiertas y modelos, insumos de un
  camión, matrículas de un modelo, mecánicos, pasar la maqueta al sistema). Lo que ya veía fuera del Taller no cambió.

## Equipos: los remolques usan el tacógrafo de su tractor (migración 0067, 7/12/2026)

Pedido de Raúl del 5/12: los semirremolques y acoplados no tienen tacógrafo propio (`odometer_km` 0); los km de sus cubiertas son los del
tractor que los lleva. Un remolque cambia de tractor, y sus cubiertas tienen que seguir sumando sin cortarse.

- *El «km de equipo».* Cada remolque tiene un contador de km que no se corta al cambiar de tractor. El primer enganche arranca con
  `km_equipo_desde = km_tractor_desde` (así lo que ya se cargó con el km del tractor queda bien). Mientras está enganchado avanza lo que
  avanza el tacógrafo del tractor: `km_equipo_desde + max(0, odómetro_de_hoy − km_tractor_desde)`; nunca resta si el odómetro se corrige
  para abajo (el odómetro no es monótono). Al cerrarse el enganche queda fijo (`km_tractor_hasta`), y el siguiente arranca donde quedó. Sin
  enganche abierto no avanza. Los km de los tramos de las cubiertas de un remolque están en unidades de este contador. Todo esto está en
  `shared/taller/equipos.ts` (funciones puras) y es lo ÚNICO que cambia: el «odómetro de hoy» de un remolque pasa de `odometer_km` al
  contador (`conKmDeEquipo`, `api/repos/enganches.ts`); poner, mover, sacar, varias a la vez, balancear y los services siguen igual.
- *Raúl escribe el km del TRACTOR* («km de GTP 4383») y el servidor lo pasa al contador con el enganche que cubría esa fecha. Si ese día
  el remolque no tenía tractor, 400 con mensaje claro: sin tractor no hay de dónde sacar los km (la pantalla lo avisa y manda a enganchar).
  Corregir un tramo ya cargado (`PATCH …/tramos/:id`) sigue en unidades del contador.
- *Cambiar de equipo* es UNA escritura con candado (`taller_candado`): cierra el enganche abierto del remolque (con el km del tractor que se
  suelta), cierra el del tractor nuevo si llevaba otro remolque (ese queda sin tractor, y lo avisa) y abre el nuevo; si lo que se vio
  cambió, 409. Pide dos km (el del tractor viejo y el del nuevo), precargados con el último tacógrafo conocido de cada uno en esa fecha
  (surtidas y lecturas); Raúl solo confirma. Hay a lo sumo un enganche abierto por remolque y por tractor (índices únicos parciales).
  Aplica igual a los acoplados (sorras) y a un rígido que lleva un acoplado.
- *Permisos:* escriben administrador, encargado y mecánico; el lector mira. Sin precios. Rutas: `GET /api/taller/equipos`,
  `GET /api/taller/equipos/odometro/:id?fecha=`, `POST /api/taller/equipos/enganchar` y `/desenganchar`.
- *Carga inicial* (`scripts/equipos-carga-inicial.sql`, a mano, nunca como migración): `desde` es la fecha de la cubierta más vieja del
  remolque y `km_tractor_desde` el tacógrafo REAL del tractor ese día (lecturas y surtidas), NO el `km_inicial` de la cubierta: algunas se
  cargaron con km 0 (GBA 5708: TSM 82 y 83) y el contador arrancaría en cero. Las cubiertas con km 0, mayor al odómetro de hoy del tractor o
  a más de 5.000 km del tacógrafo de su fecha NO se tocan: van a `tramos_a_revisar` (la pantalla muestra «Revisar km» hasta que se corrige
  el tramo) y salen en una lista para pasarle a Raúl.
- *Queda afuera:* corregir enganches viejos (tarea aparte). El GBA 8469 figuraba dos veces en la lista del 5/12; el 9/12 se aclaró que el GTP 4267
  va con el GBA 6865 y el GTP 4413 con el GBA 8469, y los dos equipos se cargaron ese día con el mismo script.

## Insumos con stock negativo: se permite a propósito (21/12/2026, decidido por Gonzalo)

- Un service que usa un filtro o un aceite que no está cargado como compra **se guarda igual**: no se frena a Raúl en el taller por
  una compra que no se anotó. El stock de ese insumo queda en negativo (`existencia` es la suma de sus movimientos y puede ser
  negativa: `api/repos/taller-services.ts`, `listInsumos`; `shared/taller/insumos.ts`).
- Queda en negativo hasta que se carga la compra o se corrige la cantidad con un ajuste. En Stock se ve en rojo
  (`shared/taller/stock-consumibles.ts`) y el alta del service avisa «Va a quedar en negativo» antes de guardar
  (`src/features/taller/NuevoService.tsx`), pero no lo impide.
- Los **repuestos** no siguen esta regla: su candado exige que la existencia no baje de cero (`repos/taller-repuestos.ts`).
- Sale de la auditoría del 16/12 (hallazgo 15), donde figuraba como «decisión tomada, a revisar» porque no estaba escrita acá.

## react-router se queda en la 6.30.x por ahora (21/12/2026; se revisa en febrero de 2027, después de la zafra)

- **Gravedad al 21/12/2026: ALTA.** `npm audit --omit=dev` marca react-router 6.0.0–7.18.2 con 4 advisories: open redirect por
  backslash en `<Link>`/`useNavigate` (GHSA-wrjc-x8rr-h8h6), constructor injection en la hidratación SSR (GHSA-337j-9hxr-rhxg),
  open redirect por tab en `redirect()` (GHSA-7m2v-44vx-v55w) y ReDoS en `matchPath`/`matchRoutes` (GHSA-x8j4-g9rr-8j87).
  Instalada: react-router y react-router-dom 6.30.6. El arreglo solo existe en la 7, que es un cambio que rompe.
- **Exposición baja:** es una SPA sin SSR (no hay hidratación ni `redirect()` de loaders), y ningún `navigate(` usa datos de la URL
  ni del `state`. Antes la decisión se había tomado con 2 advisories moderados; la auditoría del 16/12 (hallazgo 2) avisó que subió a alta.
- **Se revisa en febrero de 2027**, cuando termine la zafra: pasar a la 7 toca todas las pantallas y no conviene en plena temporada.
- Si la gravedad anotada acá cambia (aparece una crítica, o un advisory que nos toque sin SSR), se revisa antes. El CI corre
  `npm audit --omit=dev --audit-level=critical` para avisar si aparece algo peor que esto.
