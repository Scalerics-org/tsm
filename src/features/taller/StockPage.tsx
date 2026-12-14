import { useSearchParams } from "react-router-dom";
import { Solapas } from "./Solapas";
import { StockConsumibles } from "./StockConsumibles";
import { StockCubiertas } from "./StockCubiertas";
import { StockBaterias } from "./StockBaterias";
import { StockRepuestos } from "./StockRepuestos";
import { StockCostos } from "./StockCostos";
import { usePuedeVerPrecios } from "../../lib/auth";

type Pestana = "cubiertas" | "aceites" | "filtros" | "baterias" | "repuestos" | "costos";

const PESTANAS: { id: Pestana; nombre: string }[] = [
  { id: "cubiertas", nombre: "Cubiertas" },
  { id: "aceites", nombre: "Aceites" },
  { id: "filtros", nombre: "Filtros" },
  { id: "baterias", nombre: "Baterías" },
  { id: "repuestos", nombre: "Repuestos" },
];

/** Sólo para quienes ven precios: el costo por km de mantenimiento de la flota. */
const PESTANA_DE_COSTOS: { id: Pestana; nombre: string } = { id: "costos", nombre: "Costo por km" };

/**
 * El depósito, con una pestaña por tipo de cosa: cubiertas, aceites (y líquidos) y filtros. La pestaña va en la URL
 * (`?tab=`), así el botón Atrás vuelve a la anterior. Cada pestaña muestra sólo lo suyo.
 */
export function StockPage() {
  const [params, setParams] = useSearchParams();
  const veLosPrecios = usePuedeVerPrecios();
  const pedida = params.get("tab");
  const pestana: Pestana =
    pedida === "aceites" || pedida === "filtros" || pedida === "baterias" || pedida === "repuestos" || (pedida === "costos" && veLosPrecios) ? pedida : "cubiertas";
  const ir = (p: Pestana) => setParams(p === "cubiertas" ? {} : { tab: p });

  return (
    <div className="space-y-6">
      <div>
        <div className="kicker">Taller</div>
        <h1 className="font-cond text-3xl">Stock</h1>
        <p className="mt-1 max-w-prose text-sm text-ink/60">Lo que hay en el depósito: cubiertas, aceites, filtros, baterías y repuestos.</p>
      </div>

      <Solapas etiqueta="Stock" opciones={veLosPrecios ? [...PESTANAS, PESTANA_DE_COSTOS] : PESTANAS} actual={pestana} onElegir={ir} />

      {pestana === "cubiertas" && <StockCubiertas />}
      {pestana === "aceites" && <StockConsumibles clase="aceite" />}
      {pestana === "filtros" && <StockConsumibles clase="filtro" />}
      {pestana === "baterias" && <StockBaterias />}
      {pestana === "repuestos" && <StockRepuestos />}
      {pestana === "costos" && <StockCostos />}
    </div>
  );
}
