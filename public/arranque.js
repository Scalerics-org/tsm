/*
 * Red de seguridad del arranque (SCAL-291, SCAL-298). Va en un archivo aparte, y no en línea en el index.html, porque la política de
 * contenido (public/_headers) sólo deja correr scripts de 'self'.
 *
 * Justo después de un deploy el HTML nuevo ya apunta a /assets/index-HASH.js, pero por un momento ese archivo no está y el hosting
 * devuelve el index.html con 200: el navegador lo rechaza (MIME text/html) y React nunca arranca, así que ni src/lib/recarga-por-version.ts
 * llega a correr. Este script va ANTES que la app y escucha los errores de carga de /assets/: recarga UNA vez por archivo y, si ese
 * mismo archivo vuelve a fallar, deja un aviso con un botón para recargar.
 *
 * El "una vez" NO vence por tiempo: la marca guarda el nombre del archivo que falló (misma clave que SCAL-286, que guarda la versión
 * que corría; para el archivo de entrada es el mismo nombre). Con poca señal una ventana de segundos vencía antes del fallo siguiente y
 * la recarga no terminaba nunca. Un deploy nuevo trae otro archivo, y ahí sí se vuelve a poder recargar.
 *
 * Sólo actúa mientras la app NO pintó nada (#root vacío): con la app abierta, un recurso que falla (se cortó la red mientras bajaba
 * una pantalla) no la recarga —se perdería lo que no se guardó—; de las pantallas diferidas se ocupa SCAL-286 con su aviso.
 * Sin sessionStorage no recarga: no se podría garantizar que sea una sola vez.
 */
(function (ventana) {
  var CLAVE = "tsm_recarga_por_version";
  var ESPERA_MS = 1500;

  /** El nombre del archivo de /assets/ de un script o modulepreload que falló, o null si no es de /assets/. */
  function archivoDeAssets(el) {
    if (!el || !el.tagName) return null;
    var tag = el.tagName.toUpperCase();
    var url = tag === "SCRIPT" ? el.src : tag === "LINK" && el.rel === "modulepreload" ? el.href : "";
    if (typeof url !== "string" || url.indexOf("/assets/") === -1) return null;
    return url.split("?")[0].split("#")[0].split("/").pop() || null;
  }

  /** La app ya pintó algo: ya no es un arranque que falló. */
  function appPintada() {
    var raiz = ventana.document.getElementById("root");
    return !!raiz && raiz.childNodes.length > 0;
  }

  /** El aviso mínimo, sin React. Sólo si la app no pintó nada: nunca tapa una pantalla viva. */
  function avisar() {
    var raiz = ventana.document.getElementById("root");
    if (!raiz || appPintada()) return;
    raiz.innerHTML =
      '<div role="alert" style="padding:32px 20px;text-align:center;font:16px/1.4 system-ui,sans-serif;color:#1d1f20">' +
      '<p style="margin:0 0 16px">No se pudo abrir la app.</p>' +
      '<button type="button" id="tsm-recargar" style="min-height:44px;padding:0 20px;font:inherit;font-weight:600;color:#fff;background:#1d2d3d;border:0">Tocá para recargar</button>' +
      "</div>";
    ventana.document.getElementById("tsm-recargar").onclick = function () {
      ventana.location.reload();
    };
  }

  function alFallar(evento) {
    var archivo = archivoDeAssets(evento && evento.target);
    if (!archivo || appPintada()) return;
    var yaRecargo;
    try {
      yaRecargo = ventana.sessionStorage.getItem(CLAVE) === archivo;
      if (!yaRecargo) ventana.sessionStorage.setItem(CLAVE, archivo);
    } catch (e) {
      return; // sin sessionStorage no se puede garantizar "una sola vez": no se recarga
    }
    if (yaRecargo) return avisar();
    ventana.setTimeout(function () {
      // Si en la espera la app llegó a pintar, ya no hay nada que arreglar.
      if (!appPintada()) ventana.location.reload();
    }, ESPERA_MS);
  }

  // Captura (tercer argumento): los errores de carga de recursos no burbujean.
  ventana.addEventListener("error", alFallar, true);
})(window);
