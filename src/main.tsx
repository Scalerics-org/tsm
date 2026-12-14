import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "./index.css";
import App from "./App";
import { AuthProvider } from "./lib/auth";
import { registrarServiceWorker } from "./lib/pwa";
import { instalarRecargaPorPreload } from "./lib/recarga-por-version";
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
