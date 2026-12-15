import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "./index.css";
import App from "./App";
import { AuthProvider } from "./lib/auth";
import { registrarServiceWorker } from "./lib/pwa";
import { instalarRecargaPorPreload, limpiarMarcaDeRecarga, VENTANA_RECARGA_MS } from "./lib/recarga-por-version";
import { FranjaDePrueba } from "./components/FranjaDePrueba";

registrarServiceWorker();
instalarRecargaPorPreload();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <FranjaDePrueba />
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>,
);

// La app arrancó: pasada la ventana, la marca de una recarga vieja ya no tiene que frenar la próxima. No se borra de inmediato:
// una pantalla que sigue fallando después de arrancar volvería a recargar en bucle.
setTimeout(limpiarMarcaDeRecarga, VENTANA_RECARGA_MS);
