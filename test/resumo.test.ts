import { describe, it, expect } from "vitest";
import { calcularResumo } from "../src/dados";

const snap = (o: Record<string, [number, number]>) => new Map(Object.entries(o).map(([c, [qtd, liq]]) => [c, { artigo: "Art " + c, qtd, liq }]));
const vazio = () => snap({});

describe("calcularResumo", () => {
  it("calcula dia, mês, acumulado e variação a partir de acumulados", () => {
    const r = calcularResumo("2026-12-10", {
      SAM: { atual: "2026-12-10", anterior: "2026-12-09", inicioMes: "2026-11-30", anoAnterior: "2025-12-10" },
      GES20: { atual: "2026-12-10", anterior: "2026-12-09", inicioMes: "2026-11-30", anoAnterior: "2025-12-10" },
    }, {
      SAM: { atual: snap({ B1200: [110, 1100] }), anterior: snap({ B1200: [100, 1000] }), inicioMes: snap({ B1200: [50, 500] }), anoAnterior: snap({ B1200: [80, 900] }) },
      GES20: { atual: snap({ B1200: [20, 200], A0300: [5, 50] }), anterior: snap({ B1200: [20, 200] }), inicioMes: vazio(), anoAnterior: snap({ A0300: [10, 100] }) },
    });
    expect(r.disponivel).toEqual({ dia: true, mes: true });
    const b = r.linhas.find((l) => l.codigo === "B1200")!;
    expect(b.dia.SAM).toEqual({ qtd: 10, liq: 100 });
    expect(b.mes.SAM).toEqual({ qtd: 60, liq: 600 });
    expect(b.acum.total).toEqual({ qtd: 130, liq: 1300 });
    expect(b.varQtdPct).toBeCloseTo(62.5);
    const a = r.linhas.find((l) => l.codigo === "A0300")!;
    expect(a.dia.GES20).toEqual({ qtd: 5, liq: 50 });
    expect(a.varQtdPct).toBe(-50);
    expect(r.totais.acum.total.liq).toBe(1350);
    expect(r.totais.dia.total.liq).toBe(150);
    expect(r.totais.varLiqPct).toBe(35);
  });

  it("sem envio anterior não inventa o valor do dia", () => {
    const d = { atual: "2026-11-30", anterior: null, inicioMes: null, anoAnterior: null };
    const s = { atual: snap({ X: [5, 50] }), anterior: vazio(), inicioMes: vazio(), anoAnterior: vazio() };
    const r = calcularResumo("2026-11-30", { SAM: d, GES20: d }, { SAM: s, GES20: { ...s, atual: snap({ X: [5, 50] }) } });
    expect(r.disponivel).toEqual({ dia: false, mes: false });
    expect(r.totais.dia.total.liq).toBe(0);
    expect(r.totais.acum.total.liq).toBe(100);
  });
});
