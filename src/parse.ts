import * as XLSX from "xlsx";

export type Empresa = "SAM" | "GES20";

export interface LinhaArtigo {
  codigo: string;
  artigo: string;
  unidade: string;
  qtd: number;
  bruto: number;
  descontos: number;
  liquido: number;
}

export interface Relatorio {
  empresa: Empresa;
  dataInicio: string; // YYYY-MM-DD
  dataFim: string; // YYYY-MM-DD
  ano: number;
  linhas: LinhaArtigo[];
  totalLiquido: number;
}

const num = (v: unknown): number => {
  if (typeof v === "number") return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v.replace(/\s/g, "").replace(",", "."));
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
};

const isoDate = (dmy: string): string => {
  const [d, m, y] = dmy.split("/");
  return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
};

function detectarEmpresa(cabecalho: string, nomeFicheiro: string): Empresa {
  const t = `${cabecalho} ${nomeFicheiro}`.toUpperCase();
  if (t.includes("GES20")) return "GES20";
  if (t.includes("SOCIEDADE DE ÁGUAS") || t.includes("SOCIEDADE DE AGUAS") || /\bSAM\b/.test(t)) return "SAM";
  throw new Error(`Não consegui identificar a empresa (SAM ou GES20) em "${nomeFicheiro}"`);
}

/**
 * Lê um relatório "Vendas por Artigo" exportado do Primavera (.xls ou .xlsx).
 * Estrutura esperada: linha 1 = nome da empresa, linha 3 = "Vendas por Artigo ( dd/mm/aaaa até dd/mm/aaaa)",
 * depois uma linha por artigo "CODIGO - Nome" com Qtd (col B), UN (C), V. Bruto (E), Descontos (F), V. Líquido (G),
 * e no fim "Total Geral".
 */
export function lerRelatorio(dados: ArrayBuffer | Uint8Array, nomeFicheiro = ""): Relatorio {
  const wb = XLSX.read(dados, { type: "array" });
  const sh = wb.Sheets[wb.SheetNames[0]];
  const rows: unknown[][] = XLSX.utils.sheet_to_json(sh, { header: 1, raw: true, defval: "" });

  const cabecalho = String(rows[0]?.[0] ?? "");
  const empresa = detectarEmpresa(cabecalho, nomeFicheiro);

  let dataInicio = "", dataFim = "";
  for (const r of rows.slice(0, 10)) {
    const m = String(r[0] ?? "").match(/(\d{1,2}\/\d{1,2}\/\d{4})\s*at[ée]\s*(\d{1,2}\/\d{1,2}\/\d{4})/i);
    if (m) { dataInicio = isoDate(m[1]); dataFim = isoDate(m[2]); break; }
  }
  if (!dataFim) throw new Error(`Não encontrei o período ("dd/mm/aaaa até dd/mm/aaaa") em "${nomeFicheiro}"`);

  const linhas: LinhaArtigo[] = [];
  let totalLiquido: number | null = null;
  for (const r of rows) {
    const a = String(r[0] ?? "").trim();
    if (a === "Total Geral") { totalLiquido = num(r[6]); continue; }
    const m = a.match(/^(\S+)\s+-\s+(.+)$/);
    if (!m || r[1] === "" || r[1] == null) continue;
    linhas.push({
      codigo: m[1], artigo: m[2].trim(), unidade: String(r[2] ?? ""),
      qtd: num(r[1]), bruto: num(r[4]), descontos: num(r[5]), liquido: num(r[6]),
    });
  }
  if (!linhas.length) throw new Error(`Nenhum artigo encontrado em "${nomeFicheiro}"`);

  const soma = Math.round(linhas.reduce((s, l) => s + l.liquido, 0) * 100) / 100;
  if (totalLiquido != null && Math.abs(soma - totalLiquido) > 0.05) {
    throw new Error(`A soma dos artigos (${soma}) não bate com o Total Geral (${totalLiquido}) em "${nomeFicheiro}"`);
  }
  return { empresa, dataInicio, dataFim, ano: Number(dataFim.slice(0, 4)), linhas, totalLiquido: totalLiquido ?? soma };
}
