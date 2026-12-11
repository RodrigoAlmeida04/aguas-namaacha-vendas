import type { Resumo } from "./dados";

const fmt = (n: number, d = 2) => n.toLocaleString("pt-PT", { minimumFractionDigits: d, maximumFractionDigits: d }).replace(/ | /g, " ");
const int = (n: number) => fmt(n, 0);
const dataPT = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "—");
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const b64 = (s: string) => {
  const bytes = new TextEncoder().encode(s);
  let bin = ""; for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/.{76}/g, "$&\r\n");
};

export function htmlResumo(r: Resumo, siteUrl: string): string {
  const t = r.totais;
  const varTxt = t.varLiqPct == null ? "N/A" : `${t.varLiqPct > 0 ? "+" : ""}${fmt(t.varLiqPct)}%`;
  const cor = (t.varLiqPct ?? 0) >= 0 ? "#1a7f37" : "#c62828";
  const top = !r.disponivel.dia ? [] : [...r.linhas].filter((l) => l.dia.total.liq !== 0).sort((a, b) => b.dia.total.liq - a.dia.total.liq).slice(0, 8);
  const linha = (rotulo: string, sam: number, ges: number, tot: number) =>
    `<tr><td style="padding:4px 8px">${rotulo}</td><td style="padding:4px 8px;text-align:right">${fmt(sam)}</td><td style="padding:4px 8px;text-align:right">${fmt(ges)}</td><td style="padding:4px 8px;text-align:right"><b>${fmt(tot)}</b></td></tr>`;
  return `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#222;max-width:640px">
<h2 style="margin:0 0 4px">Vendas líquidas SAM + GES20</h2>
<p style="margin:0 0 16px;color:#666">Dados até ${dataPT(r.ate)} · valores em MT</p>
<table style="border-collapse:collapse;width:100%;font-size:14px">
<tr style="color:#666"><td></td><td style="padding:4px 8px;text-align:right">SAM</td><td style="padding:4px 8px;text-align:right">GES20</td><td style="padding:4px 8px;text-align:right">Total</td></tr>
${r.disponivel.dia ? linha(`Dia (${dataPT(r.ate)})`, t.dia.SAM.liq, t.dia.GES20.liq, t.dia.total.liq) : ""}
${r.disponivel.mes ? linha("Mês até à data", t.mes.SAM.liq, t.mes.GES20.liq, t.mes.total.liq) : ""}
${linha(`Acumulado ${r.ate.slice(0, 4)}`, t.acum.SAM.liq, t.acum.GES20.liq, t.acum.total.liq)}
${linha(`Acumulado ${Number(r.ate.slice(0, 4)) - 1} (mesmo período)`, t.acumAnt.SAM.liq, t.acumAnt.GES20.liq, t.acumAnt.total.liq)}
</table>
<p style="font-size:16px">Variação face ao ano anterior: <b style="color:${cor}">${varTxt}</b></p>
${top.length ? `<h3 style="margin:16px 0 4px">Produtos do dia</h3><table style="border-collapse:collapse;width:100%;font-size:13px">
<tr style="color:#666"><td style="padding:3px 8px">Artigo</td><td style="padding:3px 8px;text-align:right">Qtd</td><td style="padding:3px 8px;text-align:right">Valor Liq.</td></tr>
${top.map((l) => `<tr><td style="padding:3px 8px">${esc(l.codigo)} - ${esc(l.artigo)}</td><td style="padding:3px 8px;text-align:right">${int(l.dia.total.qtd)}</td><td style="padding:3px 8px;text-align:right">${fmt(l.dia.total.liq)}</td></tr>`).join("")}
</table>` : ""}
${siteUrl ? `<p style="margin-top:20px"><a href="${esc(siteUrl)}" style="background:#0b5cad;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">Abrir o dashboard</a></p>` : ""}
</body></html>`;
}

export function emailResumo(r: Resumo, de: string, para: string, siteUrl: string): string {
  const assunto = `Resumo de Vendas Líquidas SAM/GES20 | ${dataPT(r.ate)}`;
  return [
    `From: Resumo de Vendas <${de}>`,
    `To: ${para}`,
    `Subject: =?UTF-8?B?${b64(assunto).replace(/\r\n/g, "")}?=`,
    `Message-ID: <${crypto.randomUUID()}@${de.split("@")[1]}>`,
    `Date: ${new Date().toUTCString()}`,
    "MIME-Version: 1.0",
    "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    b64(htmlResumo(r, siteUrl)),
  ].join("\r\n");
}
