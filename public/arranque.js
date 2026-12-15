/*
 * Red de seguridad del arranque (SCAL-291). Va en un archivo aparte, y no en línea en el index.html, porque la política de contenido
 * (public/_headers) sólo deja correr scripts de 'self'.
 *
 * Justo después de un deploy el HTML nuevo ya apunta a /assets/index-HASH.js, pero por un momento ese archivo no está y el hosting
 * devuelve el index.html con 200: el navegador lo rechaza (MIME text/html) y React nunca arranca, así que ni src/lib/recarga-por-version.ts
 * llega a correr. Este script va ANTES que la app y escucha los errores de carga de /assets/: recarga UNA vez (con la misma marca que
 * SCAL-286, así las dos protecciones comparten el "una vez") y, si vuelve a fallar, deja un aviso con un botón para recargar.
 * No toca nada si el error es de otra cosa. Sin sessionStorage no recarga: no se podría garantizar que sea una sola vez.
 */
(function (ventana) {
  var CLAVE = "tsm_recarga_por_version";
  var VENTANA_MS = 10000;
  var ESPERA_MS = 1500;

  /** ¿El recurso que falló es un script o un modulepreload de /assets/? */
  function esDeAssets(el) {
    if (!el || !el.tagName) return false;
    var tag = el.tagName.toUpperCase();
    var url = tag === "SCRIPT" ? el.src : tag === "LINK" && el.rel === "modulepreload" ? el.href : "";
    return typeof url === "string" && url.indexOf("/assets/") !== -1;
  }

  /** El aviso mínimo, sin React. Sólo si la app no pintó nada: nunca tapa una pantalla viva. */
  function avisar() {
    var raiz = ventana.document.getElementById("root");
    if (!raiz || raiz.childNodes.length > 0) return;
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
    if (!esDeAssets(evento && evento.target)) return;
    var almacen;
    var reciente;
    try {
      almacen = ventana.sessionStorage;
      var marca = Number(almacen.getItem(CLAVE));
      reciente = marca > 0 && Date.now() - marca < VENTANA_MS;
      if (!reciente) almacen.setItem(CLAVE, String(Date.now()));
    } catch (e) {
      return; // sin sessionStorage no se puede garantizar "una sola vez": no se recarga
    }
    if (reciente) return avisar();
    ventana.setTimeout(function () {
      ventana.location.reload();
    }, ESPERA_MS);
  }

  // Captura (tercer argumento): los errores de carga de recursos no burbujean.
  ventana.addEventListener("error", alFallar, true);
})(window);
