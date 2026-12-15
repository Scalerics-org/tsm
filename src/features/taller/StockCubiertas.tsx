import { useState } from "react";
import { Corners } from "../../components/ui";
import { usePuedeCargarTaller } from "../../lib/auth";
import { fmtDate } from "../../lib/format";
import { MODELOS } from "./base";
import type { CubiertaEnStock, Estado } from "@shared/taller/tipos";
import { COLOR_ESTADO } from "./VistaSuperior";

const TEXTO_DEL_COLOR = { verde: "verde", ambar: "amarillo", rojo: "rojo" } as const;
import { codigoCoincideConLaBusqueda } from "@shared/taller/codigo-cubierta";
import { nombreDelModelo } from "./datos-extra";
import { FormularioDeAltaDeCubiertas, FormularioDeEdicionDeCubierta } from "./FormularioDeCubiertas";
import { AccionDeFila, ConfirmarBorrado } from "./CamposDeStock";
import { DialogoDeRecorrido, recorridoDeBaja, recorridoEnStock } from "./RecorridoDeCubierta";
import type { RecorridoDeCubierta } from "@shared/taller/movimientos";
import { uidDeStock } from "@shared/taller/movimientos";
import { mensajeDe } from "../../lib/api";
import { comprarCubiertas, editarCubierta, eliminarCubiertaDeStock, useBajas, useCubiertas, useModelosActivos, useStock, vistoDe } from "./cubiertas-api";
import { ModelosDeCubierta } from "./ModelosDeCubierta";
import { CorregirCubierta } from "./CorregirCubierta";

type Filtro = "todas" | "nueva" | "usada";

/**
 * Las cubiertas del depósito: las nuevas y las usadas, con el alta de lo comprado, la edición y la eliminación. Lo que no
 * está colocado en ningún vehículo es lo único que se puede eliminar, y eso ya es así porque acá sólo está el stock.
 */
export function StockCubiertas() {
  const soloMirar = !usePuedeCargarTaller();
  const [filtro, setFiltro] = useState<Filtro>("todas");
  const [busqueda, setBusqueda] = useState("");
  const [viendo, setViendo] = useState<{ titulo: string; codigo?: string; modeloId: string; recorrido: RecorridoDeCubierta; precioUsd?: number; terminada?: boolean } | null>(null);
  const [alta, setAlta] = useState(false);
  const [editando, setEditando] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState<string | null>(null);
  const [corrigiendo, setCorrigiendo] = useState<number | null>(null);
  const [errorDeLaLista, setErrorDeLaLista] = useState("");
  const { error: errorDeCarga } = useCubiertas();
  const bajas = useBajas();
  const stock = useStock();
  const lista = stock.filter((c) => (filtro === "todas" || c.estado === filtro) && codigoCoincideConLaBusqueda(c.codigo, busqueda));
  const nuevas = stock.filter((c) => c.estado === "nueva").length;
  const usadas = stock.length - nuevas;
  const cubiertaEditada = stock.find((c) => uidDeStock(c) === editando);
  const cubiertaAEliminar = stock.find((c) => uidDeStock(c) === confirmando);
  const codigosEnStock = (salvo?: string) => stock.filter((c) => uidDeStock(c) !== salvo).map((c) => c.codigo);

  return (
    <div className="space-y-6">
      <section className="panel">
        <Corners />
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/10 px-4 py-3">
          <h2 className="font-cond text-xl">Cubiertas</h2>
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="search"
              aria-label="Buscar una cubierta por código"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por código: TSM 01, tsm1…"
              className="input min-h-[44px] w-56"
              autoComplete="off"
            />
            <div role="group" aria-label="Qué cubiertas ver" className="flex">
              {(
                [
                  ["todas", `Todas (${stock.length})`],
                  ["nueva", `Nuevas (${nuevas})`],
                  ["usada", `Usadas (${usadas})`],
                ] as const
              ).map(([id, texto]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={filtro === id}
                  onClick={() => setFiltro(id)}
                  className={`min-h-[44px] border px-3 font-cond text-sm font-semibold ${
                    filtro === id ? "border-navy bg-navy text-bg" : "-ml-px border-ink/[.22] bg-white text-ink/70 hover:bg-ink/[.05]"
                  }`}
                >
                  {texto}
                </button>
              ))}
            </div>
            {!soloMirar && !alta && (
              <button type="button" onClick={() => setAlta(true)} className="btn btn-navy min-h-[44px]">
                + Agregar
              </button>
            )}
          </div>
        </div>

        {alta && (
          <div className="border-b border-ink/10 p-4">
            <FormularioDeAltaDeCubiertas
              existentes={codigosEnStock()}
              onGuardar={async (compra) => {
                await comprarCubiertas({
                  modelo_id: Number(compra.modeloId),
                  fecha: compra.fecha,
                  proveedor: compra.proveedor,
                  estado: compra.estado,
                  obs: compra.obs,
                  codigos: compra.codigos.map((c) => c.trim() || null),
                  precio_usd: compra.precioUsd,
                  km_previos: compra.kmPrevios,
                });
                setAlta(false);
              }}
              onCancelar={() => setAlta(false)}
            />
          </div>
        )}
        {cubiertaEditada && (
          <div className="border-b border-ink/10 p-4">
            <FormularioDeEdicionDeCubierta
              c={cubiertaEditada}
              existentes={codigosEnStock(editando ?? undefined)}
              onGuardar={async (cambios) => {
                const visto = vistoDe(cubiertaEditada);
                if (!visto) throw new Error("Esta cubierta no está cargada en la base.");
                await editarCubierta(visto.id, {
                  version: visto.version,
                  codigo: cambios.codigo ?? "",
                  modelo_id: cambios.modeloId ? Number(cambios.modeloId) : undefined,
                  obs: cambios.obs ?? "",
                  proveedor: cambios.proveedor ?? "",
                  comprada_el: cambios.desde ?? "",
                  precio_usd: cambios.precioUsd,
                  km_previos: cambios.kmPrevios,
                  estado: cambios.estado === "usada" ? "stock_usada" : "stock_nueva",
                });
                setEditando(null);
              }}
              onCancelar={() => setEditando(null)}
            />
          </div>
        )}
        {cubiertaAEliminar && (
          <div className="border-b border-ink/10 p-4">
            <ConfirmarBorrado
              texto={`¿Sacar del stock la cubierta ${cubiertaAEliminar.codigo || "sin código"}? Sólo se puede si nunca se usó; si tuvo recorrido, se da de baja.`}
              onConfirmar={() => {
                const visto = vistoDe(cubiertaAEliminar);
                setConfirmando(null);
                if (!visto) return;
                setErrorDeLaLista("");
                eliminarCubiertaDeStock(visto).catch((e) => setErrorDeLaLista(mensajeDe(e, "No se pudo sacar del stock.")));
              }}
              onCancelar={() => setConfirmando(null)}
            />
          </div>
        )}

        {(errorDeLaLista || errorDeCarga) && (
          <p role="alert" className="border-b border-ink/10 bg-st-redBg px-4 py-2 text-sm text-st-redTx">
            {errorDeLaLista || errorDeCarga}
          </p>
        )}

        <ModelosEnStock stock={stock} />

        <div className="hidden md:block">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="font-cond text-[11px] uppercase tracking-[0.12em] text-ink/50">
                {["Código", "Modelo", "Medida", "Estado", "Compra", "Observaciones", ""].map((c) => (
                  <th key={c} className="px-4 py-2 font-semibold">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lista.map((c) => (
                <tr key={uidDeStock(c)} className="border-t border-ink/10 align-top">
                  <td className="whitespace-nowrap px-4 py-2.5 font-cond text-base font-semibold">{c.codigo || <span className="font-normal text-ink/40">Sin código</span>}</td>
                  <td className="px-4 py-2.5">{nombreDelModelo(c.modeloId)}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-ink/60">{MODELOS[c.modeloId]?.medida}</td>
                  <td className="px-4 py-2.5">
                    <EstadoStock estado={c.estado} color={c.color} />
                  </td>
                  <td className="px-4 py-2.5 text-xs text-ink/60">
                    {c.desde ? fmtDate(c.desde) : "—"}
                    {c.proveedor && <span className="block text-ink/50">{c.proveedor}</span>}
                  </td>
                  <td className="px-4 py-2.5 text-ink/65">{c.obs}</td>
                  <td className="px-4 py-2.5 text-right">
                    <AccionesDeCubierta
                      soloMirar={soloMirar}
                      onRecorrido={() => setViendo({ titulo: "Recorrido de la cubierta", codigo: c.codigo, modeloId: c.modeloId, recorrido: recorridoEnStock(c), precioUsd: c.precioUsd })}
                      onEditar={() => setEditando(uidDeStock(c))}
                      onCorregir={c.id != null && (c.historial ?? []).some((t) => t.tipo === "vehiculo") ? () => setCorrigiendo(c.id as number) : undefined}
                      onEliminar={() => setConfirmando(uidDeStock(c))}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="divide-y divide-ink/10 md:hidden">
          {lista.map((c) => (
            <li key={uidDeStock(c)} className="px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <span className="font-cond text-lg font-semibold">{c.codigo || <span className="font-normal text-ink/40">Sin código</span>}</span>
                <EstadoStock estado={c.estado} color={c.color} />
              </div>
              <div className="text-sm text-ink/75">
                {nombreDelModelo(c.modeloId)}{MODELOS[c.modeloId]?.medida && <span className="text-ink/50"> · {MODELOS[c.modeloId]?.medida}</span>}
              </div>
              {(c.desde || c.proveedor) && (
                <div className="text-xs text-ink/55">
                  {c.desde ? `Comprada el ${fmtDate(c.desde)}` : ""}
                  {c.proveedor ? ` · ${c.proveedor}` : ""}
                </div>
              )}
              {c.obs && <div className="text-xs text-ink/60">{c.obs}</div>}
              <div className="mt-1">
                <AccionesDeCubierta
                  soloMirar={soloMirar}
                  onRecorrido={() => setViendo({ titulo: "Recorrido de la cubierta", codigo: c.codigo, modeloId: c.modeloId, recorrido: recorridoEnStock(c), precioUsd: c.precioUsd })}
                  onEditar={() => setEditando(uidDeStock(c))}
                  onCorregir={c.id != null && (c.historial ?? []).some((t) => t.tipo === "vehiculo") ? () => setCorrigiendo(c.id as number) : undefined}
                  onEliminar={() => setConfirmando(uidDeStock(c))}
                />
              </div>
            </li>
          ))}
        </ul>
      </section>

      {bajas.length > 0 && (
        <section className="panel">
          <Corners />
          <h2 className="border-b border-ink/10 px-4 py-3 font-cond text-xl">
            Bajas <span className="text-base text-ink/50">({bajas.length})</span>
          </h2>
          <ul className="divide-y divide-ink/10">
            {bajas.map((b) => (
              <li key={b.uid} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3">
                <div className="min-w-0">
                  <div className="text-[15px] font-semibold">
                    {b.codigo || <span className="font-normal text-ink/45">Sin código</span>} <span className="font-normal text-ink/55">· {nombreDelModelo(b.modeloId)}</span>
                  </div>
                  <div className="text-xs text-ink/60">
                    {b.motivo} · {fmtDate(b.fecha)} · salió de {b.patente} posición {b.posicion}
                    {b.obs ? ` · ${b.obs}` : ""}
                  </div>
                </div>
                <AccionDeFila onClick={() => setViendo({ titulo: "Recorrido de la cubierta dada de baja", codigo: b.codigo, modeloId: b.modeloId, recorrido: recorridoDeBaja(b), precioUsd: b.precioUsd, terminada: true })}>
                  Ver recorrido
                </AccionDeFila>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ModelosDeCubierta soloMirar={soloMirar} />

      {corrigiendo != null && <CorregirCubierta cubiertaId={corrigiendo} onCerrar={() => setCorrigiendo(null)} />}
      {viendo && <DialogoDeRecorrido {...viendo} onCerrar={() => setViendo(null)} />}
    </div>
  );
}

/** Las acciones de una cubierta. El lector sólo ve el recorrido: no agrega, edita ni elimina. */
function AccionesDeCubierta({
  soloMirar,
  onRecorrido,
  onEditar,
  onCorregir,
  onEliminar,
}: {
  soloMirar: boolean;
  onRecorrido: () => void;
  onEditar: () => void;
  onCorregir?: () => void;
  onEliminar: () => void;
}) {
  return (
    <span className="flex flex-wrap justify-end gap-x-1">
      <AccionDeFila onClick={onRecorrido}>Ver recorrido</AccionDeFila>
      {!soloMirar && <AccionDeFila onClick={onEditar}>Editar</AccionDeFila>}
      {!soloMirar && onCorregir && <AccionDeFila onClick={onCorregir}>Corregir recorrido</AccionDeFila>}
      {!soloMirar && (
        <AccionDeFila onClick={onEliminar} tipo="peligro">
          Eliminar
        </AccionDeFila>
      )}
    </span>
  );
}

/** Cuántas hay de cada modelo, para ver de un vistazo qué falta. */
function ModelosEnStock({ stock }: { stock: CubiertaEnStock[] }) {
  const activos = new Set(useModelosActivos().map((m) => String(m.id)));
  const cuenta = Object.values(MODELOS)
    .map((m) => ({
      modelo: m,
      nuevas: stock.filter((c) => c.modeloId === m.id && c.estado === "nueva").length,
      usadas: stock.filter((c) => c.modeloId === m.id && c.estado === "usada").length,
    }))
    .filter((c) => activos.has(c.modelo.id) || c.nuevas + c.usadas > 0);
  return (
    <ul className="grid gap-px border-b border-ink/10 bg-ink/10 sm:grid-cols-2 lg:grid-cols-4">
      {cuenta.map(({ modelo, nuevas, usadas }) => (
        <li key={modelo.id} className="bg-white px-4 py-3">
          <div className="text-sm font-semibold text-ink">{modelo.nombre}</div>
          <div className="mt-1 flex gap-4 font-cond text-sm tabular-nums text-ink/60">
            <span>
              <b className="text-xl text-ink">{nuevas}</b> nuevas
            </span>
            <span>
              <b className="text-xl text-ink">{usadas}</b> usadas
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** La usada muestra, con un cuadradito, el color con el que salió de su último tramo (verde / amarillo / rojo). */
function EstadoStock({ estado, color }: { estado: "nueva" | "usada"; color?: Estado }) {
  return (
    <span
      className={`border px-2 py-0.5 font-cond text-[11px] font-semibold uppercase tracking-[0.1em] ${
        estado === "nueva" ? "border-st-greenBd bg-st-greenBg text-st-greenTx" : "border-ink/25 bg-white text-ink/65"
      }`}
    >
      {estado === "usada" && color && (
        <i data-color-del-stock={color} title={`Salió ${TEXTO_DEL_COLOR[color]}`} aria-label={`Salió ${TEXTO_DEL_COLOR[color]}`} className="mr-1.5 inline-block h-2.5 w-2.5 align-baseline" style={{ background: COLOR_ESTADO[color] }} />
      )}
      {estado === "nueva" ? "Nueva" : "Usada"}
    </span>
  );
}
