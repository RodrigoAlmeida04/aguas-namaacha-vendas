import type { Empresa, Relatorio } from "./parse";

export const EMPRESAS: Empresa[] = ["SAM", "GES20"];

type Valores = { qtd: number; liq: number };
type Snapshot = Map<string, { artigo: string; qtd: number; liq: number }>;

const r2 = (n: number) => Math.round(n * 100) / 100;
const zero = (): Valores => ({ qtd: 0, liq: 0 });

export async function guardarRelatorio(db: D1Database, rel: Relatorio, origem: string, ficheiro: string, remetente: string | null) {
  const ins = await db
    .prepare(`INSERT INTO relatorios (empresa,data_inicio,data_fim,ano,total_liquido,origem,ficheiro,remetente) VALUES (?,?,?,?,?,?,?,?) RETURNING id`)
    .bind(rel.empresa, rel.dataInicio, rel.dataFim, rel.ano, rel.totalLiquido, origem, ficheiro, remetente)
    .first<{ id: number }>();
  const id = ins!.id;
  const stmt = db.prepare(`INSERT INTO linhas (relatorio_id,codigo,artigo,unidade,qtd,bruto,descontos,liquido) VALUES (?,?,?,?,?,?,?,?)`);
  const batch = rel.linhas.map((l) => stmt.bind(id, l.codigo, l.artigo, l.unidade, l.qtd, l.bruto, l.descontos, l.liquido));
  for (let i = 0; i < batch.length; i += 50) await db.batch(batch.slice(i, i + 50));
  return id;
}

export async function registarImportacao(db: D1Database, origem: string, remetente: string | null, ficheiro: string, ok: boolean, mensagem: string) {
  await db.prepare(`INSERT INTO importacoes (origem,remetente,ficheiro,ok,mensagem) VALUES (?,?,?,?,?)`)
    .bind(origem, remetente, ficheiro, ok ? 1 : 0, mensagem).run();
}

/** Datas (data_fim) com relatórios acumulados do ano, mais recentes primeiro. */
export async function datasDisponiveis(db: D1Database): Promise<string[]> {
  // Só o ano mais recente: o ano anterior serve apenas para comparar.
  const { results } = await db.prepare(`SELECT DISTINCT data_fim FROM relatorios_atuais WHERE ano = (SELECT max(ano) FROM relatorios_atuais) ORDER BY data_fim DESC`).all<{ data_fim: string }>();
  return results.map((r) => r.data_fim);
}

/** Último relatório acumulado de uma empresa com data_fim <= ate, no mesmo ano. */
async function snapshotAte(db: D1Database, empresa: Empresa, ate: string, estrito = false): Promise<{ data: string; linhas: Snapshot } | null> {
  const ano = ate.slice(0, 4);
  const rel = await db
    .prepare(`SELECT id, data_fim FROM relatorios_atuais WHERE empresa = ? AND ano = ? AND data_fim ${estrito ? "<" : "<="} ? ORDER BY data_fim DESC LIMIT 1`)
    .bind(empresa, Number(ano), ate)
    .first<{ id: number; data_fim: string }>();
  if (!rel) return null;
  const { results } = await db.prepare(`SELECT codigo, artigo, qtd, liquido FROM linhas WHERE relatorio_id = ?`).bind(rel.id).all<{ codigo: string; artigo: string; qtd: number; liquido: number }>();
  const m: Snapshot = new Map();
  for (const l of results) {
    const o = m.get(l.codigo) ?? { artigo: l.artigo, qtd: 0, liq: 0 };
    o.qtd += l.qtd; o.liq += l.liquido; m.set(l.codigo, o);
  }
  return { data: rel.data_fim, linhas: m };
}

const mesmoDiaAnoAnterior = (d: string) => `${Number(d.slice(0, 4)) - 1}${d.slice(4) === "-02-29" ? "-02-28" : d.slice(4)}`;
const inicioDoMes = (d: string) => `${d.slice(0, 7)}-01`;

export interface LinhaResumo {
  codigo: string;
  artigo: string;
  dia: Record<Empresa | "total", Valores>;
  mes: Record<Empresa | "total", Valores>;
  acum: Record<Empresa | "total", Valores>;
  acumAnt: Record<Empresa | "total", Valores>;
  varQtdPct: number | null;
  varLiqPct: number | null;
}

export interface Resumo {
  ate: string;
  datas: Record<Empresa, { atual: string | null; anterior: string | null; inicioMes: string | null; anoAnterior: string | null }>;
  /** false quando falta o envio anterior (ou o do fim do mês anterior) e o valor do dia/mês não se pode calcular. */
  disponivel: { dia: boolean; mes: boolean };
  linhas: LinhaResumo[];
  totais: Omit<LinhaResumo, "codigo" | "artigo">;
}

const pct = (a: number, b: number) => (b ? r2(((a - b) / Math.abs(b)) * 100) : null);

/**
 * Monta o resumo à data `ate`, no formato do resumo do Marculoide:
 * por artigo e por empresa, o valor do dia, do mês e acumulado do ano, e o acumulado do ano anterior até ao mesmo dia.
 * O "dia" é a diferença entre o acumulado de `ate` e o acumulado anterior disponível (lançamentos atrasados caem no dia em que entram).
 */
export async function montarResumo(db: D1Database, ate: string): Promise<Resumo> {
  const datas = {} as Resumo["datas"];
  const snaps = {} as Record<Empresa, { atual: Snapshot; anterior: Snapshot; inicioMes: Snapshot; anoAnterior: Snapshot }>;
  for (const e of EMPRESAS) {
    const atual = await snapshotAte(db, e, ate);
    const anterior = await snapshotAte(db, e, atual?.data ?? ate, true);
    const mesIni = await snapshotAte(db, e, inicioDoMes(ate), true);
    const ant = await snapshotAte(db, e, mesmoDiaAnoAnterior(ate));
    datas[e] = { atual: atual?.data ?? null, anterior: anterior?.data ?? null, inicioMes: mesIni?.data ?? null, anoAnterior: ant?.data ?? null };
    const vazio: Snapshot = new Map();
    // Sem acumulado anterior no mesmo ano, o ponto de partida é 1 de janeiro (zero).
    snaps[e] = { atual: atual?.linhas ?? vazio, anterior: anterior?.linhas ?? vazio, inicioMes: mesIni?.linhas ?? vazio, anoAnterior: ant?.linhas ?? vazio };
  }
  return calcularResumo(ate, datas, snaps);
}

export function calcularResumo(
  ate: string,
  datas: Resumo["datas"],
  snaps: Record<Empresa, { atual: Snapshot; anterior: Snapshot; inicioMes: Snapshot; anoAnterior: Snapshot }>,
): Resumo {
  // Sem acumulado anterior no mesmo ano só se sabe o dia se for 1 de janeiro; o mês, se for janeiro.
  const disponivel = {
    dia: EMPRESAS.every((e) => !datas[e].atual || datas[e].anterior != null || datas[e].atual!.slice(5) === "01-01"),
    mes: EMPRESAS.every((e) => !datas[e].atual || datas[e].inicioMes != null || datas[e].atual!.slice(5, 7) === "01"),
  };
  for (const e of EMPRESAS) {
    if (!disponivel.dia) snaps[e].anterior = snaps[e].atual;
    if (!disponivel.mes) snaps[e].inicioMes = snaps[e].atual;
  }
  const codigos = new Map<string, string>();
  for (const e of EMPRESAS) for (const k of ["anoAnterior", "inicioMes", "anterior", "atual"] as const) for (const [c, v] of snaps[e][k]) codigos.set(c, v.artigo);

  const get = (s: Snapshot, c: string): Valores => { const v = s.get(c); return v ? { qtd: v.qtd, liq: v.liq } : zero(); };
  const sub = (a: Valores, b: Valores): Valores => ({ qtd: a.qtd - b.qtd, liq: r2(a.liq - b.liq) });
  const add = (a: Valores, b: Valores): Valores => ({ qtd: a.qtd + b.qtd, liq: r2(a.liq + b.liq) });
  const bloco = () => ({ SAM: zero(), GES20: zero(), total: zero() });

  const linhas: LinhaResumo[] = [];
  const tot = { dia: bloco(), mes: bloco(), acum: bloco(), acumAnt: bloco() };
  for (const [codigo, artigo] of [...codigos].sort((a, b) => a[0].localeCompare(b[0]))) {
    const l = { codigo, artigo, dia: bloco(), mes: bloco(), acum: bloco(), acumAnt: bloco() };
    for (const e of EMPRESAS) {
      const s = snaps[e];
      l.acum[e] = get(s.atual, codigo);
      l.dia[e] = sub(l.acum[e], get(s.anterior, codigo));
      l.mes[e] = sub(l.acum[e], get(s.inicioMes, codigo));
      l.acumAnt[e] = get(s.anoAnterior, codigo);
    }
    for (const k of ["dia", "mes", "acum", "acumAnt"] as const) {
      l[k].total = add(l[k].SAM, l[k].GES20);
      for (const e of [...EMPRESAS, "total"] as const) tot[k][e] = add(tot[k][e], l[k][e]);
    }
    if (Object.values(l.acum).some((v) => v.qtd || v.liq) || Object.values(l.acumAnt).some((v) => v.qtd || v.liq)) {
      linhas.push({ ...l, varQtdPct: pct(l.acum.total.qtd, l.acumAnt.total.qtd), varLiqPct: pct(l.acum.total.liq, l.acumAnt.total.liq) });
    }
  }
  return { ate, datas, disponivel, linhas, totais: { ...tot, varQtdPct: null, varLiqPct: pct(tot.acum.total.liq, tot.acumAnt.total.liq) } };
}

/** Série diária do valor líquido de um ano: diferença entre acumulados consecutivos, por empresa. */
export async function serieDiaria(db: D1Database, ano: number) {
  const { results } = await db
    .prepare(`SELECT empresa, data_fim, total_liquido FROM relatorios_atuais WHERE ano = ? ORDER BY data_fim`)
    .bind(ano).all<{ empresa: Empresa; data_fim: string; total_liquido: number }>();
  const porData = new Map<string, { data: string; SAM: number | null; GES20: number | null; acumSAM: number | null; acumGES20: number | null }>();
  const ultimo: Record<Empresa, number> = { SAM: 0, GES20: 0 };
  for (const r of results) {
    const o = porData.get(r.data_fim) ?? { data: r.data_fim, SAM: null, GES20: null, acumSAM: null, acumGES20: null };
    o[r.empresa] = r2(r.total_liquido - ultimo[r.empresa]);
    o[`acum${r.empresa}`] = r.total_liquido;
    ultimo[r.empresa] = r.total_liquido;
    porData.set(r.data_fim, o);
  }
  // O primeiro acumulado do ano cobre muitos dias: não é um "dia".
  const linhas = [...porData.values()];
  const primeiro: Record<Empresa, boolean> = { SAM: true, GES20: true };
  for (const l of linhas) for (const e of EMPRESAS) if (l[e] != null && primeiro[e]) { primeiro[e] = false; if (l.data.slice(5) !== "01-01") l[e] = null; }
  return linhas;
}
