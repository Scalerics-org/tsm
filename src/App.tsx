import { Suspense } from "react";
import { lazyConRecarga } from "./lib/recarga-por-version";
import { PantallaNoCargo } from "./components/PantallaNoCargo";
import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "./lib/auth";
import { LIBRETA_TIPO, ROLES, type Role } from "@shared/domain";
import { Spinner } from "./components/ui";
import { AppShell } from "./components/AppShell";
import { LoginPage } from "./features/auth/LoginPage";
import { ChoferHome } from "./features/chofer/ChoferHome";
import { ChoferClientePage } from "./features/chofer/ChoferClientePage";
import { StartTripPage } from "./features/chofer/StartTripPage";
import { ChoferTripPage } from "./features/chofer/ChoferTripPage";
import { FuelPage } from "./features/chofer/FuelPage";
import { FrioFuelPage } from "./features/chofer/FrioFuelPage";
import { OpsSummary } from "./features/operaciones/OpsSummary";
import { OpsTripsPage } from "./features/operaciones/OpsTripsPage";
import { ConsumoPage } from "./features/operaciones/ConsumoPage";
import { ResumenClientePage } from "./features/operaciones/ResumenClientePage";
import { NuevoViajePage } from "./features/operaciones/NuevoViajePage";
import { OpsTripDetailPage } from "./features/operaciones/OpsTripDetailPage";
import { TemplatesPage } from "./features/operaciones/TemplatesPage";
import { LibretaPage } from "./features/operaciones/LibretaPage";
import { ProveedoresPage } from "./features/operaciones/ProveedoresPage";
import { ControlPage } from "./features/operaciones/ControlPage";
import { TruckDetailPage } from "./features/operaciones/TruckDetailPage";
import { DriverDetailPage } from "./features/operaciones/DriverDetailPage";
import { AdminDriversPage } from "./features/admin/AdminDriversPage";
import { AdminTrucksPage } from "./features/admin/AdminTrucksPage";
import { AdminUsersPage } from "./features/admin/AdminUsersPage";

/**
 * Adónde va cada rol cuando entra, o cuando pide una pantalla que no le toca.
 *
 * El "solo mirar" va a Viajes y no a /panel: el Resumen no lo puede ver, y mandarlo ahí era
 * mandarlo a un rebote —RequireRole lo devolvía a homePath, que lo devolvía a /panel— que
 * terminaba en una pantalla en blanco.
 */
function homePath(role: Role): string {
  if (role === ROLES.CHOFER) return "/";
  if (role === ROLES.MECANICO) return "/panel/taller";
  return role === ROLES.LECTOR ? "/panel/viajes" : "/panel";
}

function RequireRole({ roles, children }: { roles: Role[]; children: JSX.Element }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (!roles.includes(user.role)) return <Navigate to={homePath(user.role)} replace />;
  return children;
}

// La maqueta del Taller carga aparte (lazy): no engorda lo que baja el celular del chofer ni la oficina que no la abre.
// Si se despliega con la app abierta, ese chunk ya no existe: `lazyConRecarga` recarga una vez (SCAL-286).
const TallerMaqueta = lazyConRecarga(() =>
  import("./features/taller/TallerMaqueta").then((m) => ({ default: m.TallerMaqueta })),
);

export default function App() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="grid min-h-full place-items-center">
        <Spinner size={32} />
      </div>
    );
  }

  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  const OPS: Role[] = [ROLES.ENCARGADO, ROLES.ADMIN];
  const CH: Role[] = [ROLES.CHOFER];
  // Plantillas, clientes, proveedores y lugares: sólo admin. Operaciones ve el día, choferes y
  // camiones (Rodrigo, 16/9).
  const ADM: Role[] = [ROLES.ADMIN];
  // Las pantallas del "solo mirar": viajes, Consumo y Camiones (lista y ficha, sin editar). Las ve también el mecánico
  // (decisión del 30/11, después de la reunión con Raúl). Cualquier otra dirección de /panel lo rebota a su casa.
  const VER: Role[] = [ROLES.ENCARGADO, ROLES.ADMIN, ROLES.LECTOR, ROLES.MECANICO];
  const CAMIONES: Role[] = VER;
  // Choferes: la oficina la edita; el mecánico sólo la mira (con los vencimientos), y no entra a la ficha del chofer.
  const CHOFERES: Role[] = [...OPS, ROLES.MECANICO];
  // El Taller: oficina y mecánico. El lector no.
  const TALLER: Role[] = [...OPS, ROLES.MECANICO, ROLES.LECTOR];

  return (
    <AppShell>
      <Routes>
        <Route path="/login" element={<Navigate to={homePath(user.role)} replace />} />

        {/* Chofer */}
        <Route path="/" element={<RequireRole roles={CH}><ChoferHome /></RequireRole>} />
        <Route path="/cliente/:providerId" element={<RequireRole roles={CH}><ChoferClientePage /></RequireRole>} />
        <Route path="/viaje/nuevo/:templateId" element={<RequireRole roles={CH}><StartTripPage /></RequireRole>} />
        <Route path="/viaje/:id" element={<RequireRole roles={CH}><ChoferTripPage /></RequireRole>} />
        <Route path="/surtida" element={<RequireRole roles={CH}><FuelPage /></RequireRole>} />
        <Route path="/surtida-frio" element={<RequireRole roles={CH}><FrioFuelPage /></RequireRole>} />

        {/* Oficina */}
        <Route path="/panel" element={<RequireRole roles={OPS}><OpsSummary /></RequireRole>} />
        <Route path="/panel/control" element={<RequireRole roles={OPS}><ControlPage /></RequireRole>} />
        <Route path="/panel/viajes" element={<RequireRole roles={VER}><OpsTripsPage /></RequireRole>} />
        <Route path="/panel/consumo" element={<RequireRole roles={VER}><ConsumoPage /></RequireRole>} />
        <Route path="/panel/resumen-cliente" element={<RequireRole roles={OPS}><ResumenClientePage /></RequireRole>} />
        <Route path="/panel/viajes/nuevo" element={<RequireRole roles={OPS}><NuevoViajePage /></RequireRole>} />
        <Route path="/panel/viajes/:id" element={<RequireRole roles={VER}><OpsTripDetailPage /></RequireRole>} />
        <Route path="/panel/camion/:id" element={<RequireRole roles={VER}><TruckDetailPage /></RequireRole>} />
        <Route path="/panel/chofer/:id" element={<RequireRole roles={OPS}><DriverDetailPage /></RequireRole>} />
        {/* El Taller: oficina, mecánico (Raúl) y lector (Aníbal, sólo para mirar), con el login de siempre. */}
        <Route
          path="/panel/taller/*"
          element={
            <RequireRole roles={TALLER}>
              <PantallaNoCargo>
                <Suspense fallback={<Spinner size={28} />}>
                  <TallerMaqueta />
                </Suspense>
              </PantallaNoCargo>
            </RequireRole>
          }
        />
        <Route path="/panel/plantillas" element={<RequireRole roles={ADM}><TemplatesPage /></RequireRole>} />
        {/* Clientes y Proveedores son dos pantallas separadas: son dos cosas distintas y
            la palabra "cliente" venía significando las dos, que es lo que confundía.
            Clientes es la Libreta mostrando un solo tipo; Proveedores es su propia tabla. */}
        <Route
          path="/panel/clientes"
          element={
            <RequireRole roles={ADM}>
              <LibretaPage
                tipos={[LIBRETA_TIPO.DESTINATARIO]}
                titulo="Clientes"
                bajada="A quién va la carga. Es la lista que ve el chofer cuando marca para quién es cada bulto."
              />
            </RequireRole>
          }
        />
        <Route path="/panel/proveedores" element={<RequireRole roles={ADM}><ProveedoresPage /></RequireRole>} />
        <Route
          path="/panel/libreta"
          element={
            <RequireRole roles={ADM}>
              <LibretaPage
                tipos={[LIBRETA_TIPO.REMITENTE, LIBRETA_TIPO.LUGAR]}
                titulo="Lugares"
                bajada="Dónde se carga y dónde se descarga. Los clientes y los proveedores tienen su propia pantalla."
              />
            </RequireRole>
          }
        />

        {/* Admin */}
        <Route path="/admin/choferes" element={<RequireRole roles={CHOFERES}><AdminDriversPage /></RequireRole>} />
        <Route path="/admin/camiones" element={<RequireRole roles={CAMIONES}><AdminTrucksPage /></RequireRole>} />
        <Route path="/admin/usuarios" element={<RequireRole roles={[ROLES.ADMIN]}><AdminUsersPage /></RequireRole>} />

        <Route path="*" element={<Navigate to={homePath(user.role)} replace />} />
      </Routes>
    </AppShell>
  );
}
