import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Corners } from "../../components/ui";
import { fmtDate } from "../../lib/format";
import { MODELOS } from "./base";
import { enLaDireccion } from "./datos";
import { nombreDelModelo } from "./datos-extra";
import { useBajas, useCubiertas, useStock } from "./cubiertas-api";
import { useFlota } from "./FlotaReal";
import { useFlotaConLoCargado } from "./servicio";
import { DialogoDeRecorrido, fmtTotalDelRecorrido } from "./RecorridoDeCubierta";
import { COLOR_ESTADO } from "./VistaSuperior";
import { contarGomeria, filasDeGomeria, listaDeGomeria, type FilaDeGomeria, type FiltroDeGomeria } from "./gomeria";

const TEXTO_DEL_COLOR = { verde: "verde", ambar: "amarillo", rojo: "rojo" } as const;

/**
 * Gomería: todas las cubiertas en un solo lugar (puestas, en el depósito y dadas de baja), con buscador por código y por matrícula.
 * Es para encontrar y mirar: al tocar una se abre su recorrido, y nada se mueve ni se edita desde acá.
 */
export function GomeriaPage() {
  const [params, setParams] = useSearchParams();
  const [filtro, setFiltro] = useState<FiltroDeGomeria>("todas");
  const [viendo, setViendo] = useState<FilaDeGomeria | null>(null);
  const busqueda = params.get("q") ?? "";
  const { error } = useCubiertas();
  const flota = useFlotaConLoCargado(useFlota().flota);
  const stock = useStock();
  const bajas = useBajas();
  const todas = filasDeGomeria(flota, stock, bajas);
  const cuenta = contarGomeria(todas);
  const lista = listaDeGomeria(todas, filtro, busqueda);
  const buscar = (texto: string) => setParams(texto ? { q: texto } : {}, { replace: true });

  const FILTROS: [FiltroDeGomeria, string][] = [
    ["todas", `Todas (${cuenta.todas})`],
    ["puestas", `Puestas (${cuenta.puestas})`],
    ["stock", `En stock (${cuenta.stock})`],
    ["bajas", `Bajas (${cuenta.bajas})`],
    ["por_cambiar", `Por cambiar (${cuenta.por_cambiar})`],
  ];

  return (
    <div className="space-y-5">
      <div>
        <div className="kicker">Taller</div>
        <h1 className="font-cond text-3xl">Gomería</h1>
        <p className="mt-1 max-w-prose text-sm text-ink/60">
          Todas las cubiertas: las que están puestas, las del depósito y las dadas de baja. Buscá por código o por matrícula y tocá una para ver su recorrido.
        </p>
      </div>

      <div className="space-y-3">
        <label className="block max-w-sm">
          <span className="label">Buscar por código o por matrícula</span>
          <input
            type="search"
            value={busqueda}
            onChange={(e) => buscar(e.target.value)}
            placeholder="TSM 01, tsm1, 4325, GTP 4325…"
            className="input min-h-[44px] text-base"
            autoComplete="off"
          />
        </label>
        <div role="group" aria-label="Qué cubiertas ver" className="flex flex-wrap">
          {FILTROS.map(([id, texto]) => (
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
        {filtro === "por_cambiar" && <p className="text-xs text-ink/60">Las puestas en rojo y en amarillo, de la más gastada a la menos.</p>}
      </div>

      {error && (
        <p role="alert" className="border border-st-redBd bg-st-redBg px-4 py-2 text-sm text-st-redTx">
          {error}
        </p>
      )}

      {lista.length === 0 && (
        <p role="status" data-gomeria-vacia className="panel px-4 py-5 text-sm text-ink/65">
          {todas.length === 0 ? "Todavía no hay cubiertas cargadas." : "Ninguna cubierta coincide."}
        </p>
      )}

      <div className={`panel hidden ${lista.length ? "md:block" : ""}`}>
        <Corners />
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="font-cond text-[11px] uppercase tracking-[0.12em] text-ink/50">
              {["Código", "Modelo", "Medida", "Dónde está", "Km", "Color", ""].map((c) => (
                <th key={c} className="px-4 py-2.5 font-semibold">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lista.map((f) => (
              <tr key={f.clave} data-fila-de-gomeria={f.lugar} className="border-t border-ink/10 align-top">
                <td className="whitespace-nowrap px-4 py-2.5 font-cond text-base font-semibold">
                  <Codigo codigo={f.codigo} />
                </td>
                <td className="px-4 py-2.5">{nombreDelModelo(f.modeloId)}</td>
                <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-ink/60">{MODELOS[f.modeloId]?.medida}</td>
                <td className="px-4 py-2.5">
                  <DondeEsta f={f} />
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 font-cond text-base font-semibold tabular-nums">{fmtTotalDelRecorrido(f.recorrido)}</td>
                <td className="px-4 py-2.5">
                  <Color color={f.color} />
                </td>
                <td className="px-4 py-2.5 text-right">
                  <button type="button" onClick={() => setViendo(f)} className="min-h-[44px] px-2 font-cond text-sm font-semibold text-brand-700 underline">
                    Ver recorrido
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="space-y-3 md:hidden">
        {lista.map((f) => (
          <li key={f.clave} data-fila-de-gomeria={f.lugar} className="panel">
            <Corners />
            <button type="button" onClick={() => setViendo(f)} aria-label={`Ver el recorrido de ${f.codigo || "la cubierta sin código"}`} className="flex w-full items-start justify-between gap-3 px-4 pt-3 text-left active:bg-brand-100">
              <span className="min-w-0">
                <span className="block font-cond text-2xl font-semibold leading-tight">
                  <Codigo codigo={f.codigo} />
                </span>
                <span className="block text-sm text-ink/70">
                  {nombreDelModelo(f.modeloId)}{MODELOS[f.modeloId]?.medida && <span className="text-ink/50"> · {MODELOS[f.modeloId]?.medida}</span>}
                </span>
              </span>
              <span className="flex flex-none items-center gap-2">
                <span className="font-cond text-base font-semibold tabular-nums text-ink/70">{fmtTotalDelRecorrido(f.recorrido)}</span>
                <Color color={f.color} />
              </span>
            </button>
            <div className="px-4 pb-3 pt-1 text-sm">
              <DondeEsta f={f} />
            </div>
          </li>
        ))}
      </ul>

      {viendo && (
        <DialogoDeRecorrido titulo={viendo.titulo} codigo={viendo.codigo} modeloId={viendo.modeloId} recorrido={viendo.recorrido} precioUsd={viendo.precioUsd} terminada={viendo.terminada} onCerrar={() => setViendo(null)} />
      )}
    </div>
  );
}

const Codigo = ({ codigo }: { codigo?: string }) => (codigo ? <>{codigo}</> : <span className="font-normal text-ink/40">Sin código</span>);

/** «GTP 4325 · posición 3» (con link a la ficha del camión), «En stock (nueva)» o «Baja: motivo · fecha». */
function DondeEsta({ f }: { f: FilaDeGomeria }) {
  if (f.lugar === "puesta" && f.patente) {
    return (
      <span>
        <Link to={`/panel/taller/${enLaDireccion(f.patente)}`} className="inline-flex min-h-[44px] items-center font-semibold text-brand-700 underline">
          {f.patente}
        </Link>{" "}
        <span className="text-ink/70">· posición {f.posicion}</span>
      </span>
    );
  }
  if (f.lugar === "stock") return <span className="text-ink/75">{f.textoDeStock}</span>;
  return (
    <span className="text-ink/75">
      Baja: {f.motivoDeBaja || "sin motivo"}
      {f.fechaDeBaja ? ` · ${fmtDate(f.fechaDeBaja)}` : ""}
    </span>
  );
}

/** El color de las puestas (verde, amarillo, rojo); las demás no llevan. */
function Color({ color }: { color?: FilaDeGomeria["color"] }) {
  if (!color) return <span className="text-ink/30">—</span>;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold capitalize" style={{ color: COLOR_ESTADO[color] }}>
      <i data-color-de-gomeria={color} className="block h-3 w-3 flex-none" style={{ background: COLOR_ESTADO[color] }} />
      {TEXTO_DEL_COLOR[color]}
    </span>
  );
}
