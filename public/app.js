// Dashboard de vendas SAM + GES20. Lê /api/datas, /api/resumo e /api/serie.
const $ = (s) => document.querySelector(s);
const nf2 = new Intl.NumberFormat('pt-PT', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' });
const nf0 = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 0, useGrouping: 'always' });
const mt = (v) => nf2.format(v) + ' MT';
const curto = (v) => {
  const a = Math.abs(v);
  if (a >= 1e6) return nf2.format(v / 1e6).replace(/,?0+$/, '') + ' M';
  if (a >= 1e3) return nf0.format(v / 1e3) + ' mil';
  return nf0.format(v);
};
const pct = (v) => (v == null ? 'N/A' : (v > 0 ? '+' : '') + nf2.format(v) + '%');
const dataPT = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—');
const el = (tag, txt, cls) => { const e = document.createElement(tag); if (txt != null) e.textContent = txt; if (cls) e.className = cls; return e; };
// Empresas: azul (SAM) e laranja (GES20), o par mais fácil de distinguir, também com daltonismo.
// Anos: ano atual a azul forte, ano anterior a cinzento, para o atual sobressair.
const COR = { atual: '#1f6fd0', anterior: '#b9c3cf', SAM: '#1f6fd0', GES20: '#f28c28' };

let resumo = null;
let graficos = {};

async function obter(url) {
  const r = await fetch(url, { credentials: 'same-origin' });
  if (r.status === 401) { location.reload(); throw new Error('sessão'); }
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
}

function aviso(txt) { const a = $('#aviso'); a.textContent = txt || ''; a.hidden = !txt; }

function cartoes() {
  const t = resumo.totais, d = resumo.datas;
  const ano = resumo.ate.slice(0, 4);
  const ok = resumo.disponivel;
  const ant = d.GES20.anterior || d.SAM.anterior;
  $('#kDia').textContent = ok.dia ? mt(t.dia.total.liq) : '—';
  $('#kDiaNota').textContent = ok.dia
    ? `${dataPT(resumo.ate)} · SAM ${curto(t.dia.SAM.liq)} · GES20 ${curto(t.dia.GES20.liq)}` + (ant ? ` (vs. envio de ${dataPT(ant)})` : '')
    : 'Aparece quando houver o envio do dia anterior.';
  $('#kMes').textContent = ok.mes ? mt(t.mes.total.liq) : '—';
  $('#kMesNota').textContent = ok.mes ? `SAM ${curto(t.mes.SAM.liq)} · GES20 ${curto(t.mes.GES20.liq)}` : 'Aparece quando houver o envio do fim do mês anterior.';
  $('#kAcumRot').textContent = `Acumulado ${ano}`;
  $('#kAcum').textContent = mt(t.acum.total.liq);
  $('#kAcumNota').textContent = `${Number(ano) - 1}: ${mt(t.acumAnt.total.liq)}`;
  const kv = $('#kVar');
  kv.textContent = pct(t.varLiqPct);
  kv.className = 'grande ' + ((t.varLiqPct ?? 0) >= 0 ? 'pos' : 'neg');
  $('#kVarNota').textContent = `Valor líquido, 1 jan a ${dataPT(resumo.ate).slice(0, 5)}`;

  const falta = [];
  for (const e of ['SAM', 'GES20']) {
    if (!d[e].atual) falta.push(`não há dados da ${e}`);
    else if (d[e].atual !== resumo.ate) falta.push(`a ${e} só tem dados até ${dataPT(d[e].atual)}`);
    if (!d[e].anoAnterior) falta.push(`falta o acumulado de ${Number(ano) - 1} da ${e} para comparar`);
    else if (d[e].anoAnterior.slice(5) !== resumo.ate.slice(5)) falta.push(`a comparação com ${Number(ano) - 1} usa os dados até ${dataPT(d[e].anoAnterior)}`);
  }
  const unicos = [...new Set(falta)];
  aviso(unicos.length ? 'Atenção: ' + unicos.join('; ') + '.' : '');
}

function grafico(id, cfg) {
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  Chart.defaults.color = '#5d6b82';
  if (graficos[id]) graficos[id].destroy();
  graficos[id] = new Chart($(id), cfg);
}

function opcoesBase(fmtEixo, horizontal = false) {
  const eixoValor = { ticks: { callback: (v) => fmtEixo(v) }, grid: { color: '#eef0f3' } };
  return {
    responsive: true, maintainAspectRatio: false, indexAxis: horizontal ? 'y' : 'x',
    plugins: { legend: { position: 'bottom' } },
    scales: horizontal ? { x: eixoValor, y: { grid: { display: false } } } : { y: eixoValor, x: { grid: { display: false } } },
  };
}

async function graficoDiario() {
  const serie = (await obter('/api/serie?ano=' + resumo.ate.slice(0, 4))).filter((s) => s.data <= resumo.ate).slice(-31)
    .filter((s) => s.SAM != null || s.GES20 != null);
  const vazio = serie.length === 0;
  $('#gDiaVazio').hidden = !vazio;
  $('#gDia').style.visibility = vazio ? 'hidden' : 'visible';
  $('#gDia').parentElement.classList.toggle('sem-dados', vazio);
  if (vazio) { if (graficos['#gDia']) { graficos['#gDia'].destroy(); delete graficos['#gDia']; } return; }
  const o = opcoesBase(curto);
  o.scales.x.stacked = true; o.scales.y.stacked = true;
  o.plugins.tooltip = { callbacks: { label: (c) => `${c.dataset.label}: ${mt(c.parsed.y)}`, footer: (it) => 'Total: ' + mt(it.reduce((s, c) => s + c.parsed.y, 0)) } };
  grafico('#gDia', {
    type: 'bar',
    data: {
      labels: serie.map((s) => dataPT(s.data).slice(0, 5)),
      datasets: ['GES20', 'SAM'].map((e) => ({ label: e, data: serie.map((s) => s[e] ?? 0), backgroundColor: COR[e], borderRadius: 3, maxBarThickness: 36 })),
    },
    options: o,
  });
}

function graficoProdutos() {
  const per = $('#pPeriodo').value, met = $('#pMetrica').value;
  const top = resumo.linhas.filter((l) => l.codigo !== '00001')
    .sort((a, b) => b[per].total[met] - a[per].total[met]).slice(0, 12);
  const ano = resumo.ate.slice(0, 4);
  const fmt = met === 'liq' ? mt : (v) => nf0.format(v);
  const nome = (l) => { const t = `${l.codigo} ${l.artigo}`.replace('Água da Namaacha Mineral Natural', 'Namaacha').replace('Água Fonte Fresca Mineral Natural', 'Fonte Fresca'); const max = innerWidth < 600 ? 16 : 34; return t.length > max ? t.slice(0, max - 1) + '…' : t; };
  const datasets = [{ label: per === 'acum' ? ano : per === 'mes' ? 'Mês' : 'Dia', data: top.map((l) => l[per].total[met]), backgroundColor: COR.atual, borderRadius: 3 }];
  if (per === 'acum') datasets.push({ label: String(Number(ano) - 1), data: top.map((l) => l.acumAnt.total[met]), backgroundColor: COR.anterior, borderRadius: 3 });
  const o = opcoesBase(curto, true);
  o.plugins.tooltip = { callbacks: { title: (it) => `${top[it[0].dataIndex].codigo} - ${top[it[0].dataIndex].artigo}`, label: (c) => `${c.dataset.label}: ${fmt(c.parsed.x)}` } };
  grafico('#gProd', { type: 'bar', data: { labels: top.map(nome), datasets }, options: o });
}

function tabela() {
  const per = $('#tPeriodo').value;
  const t = $('#tabela'); t.replaceChildren();
  const ano = resumo.ate.slice(0, 4), ant = String(Number(ano) - 1);
  const blocos = per === 'acum' ? [['acum', ano], ['acumAnt', ant]] : [[per, per === 'mes' ? 'Mês até à data' : `Dia ${dataPT(resumo.ate)}`]];
  const th = t.createTHead();
  const h1 = th.insertRow(); h1.appendChild(el('th', ''));
  for (const [, rot] of blocos) { const c = el('th', rot); c.colSpan = 6; c.style.textAlign = 'center'; h1.appendChild(c); }
  if (per === 'acum') { const c = el('th', `${ano} vs. ${ant}`); c.colSpan = 2; c.style.textAlign = 'center'; h1.appendChild(c); }
  const h2 = th.insertRow(); h2.appendChild(el('th', 'Artigo'));
  for (const _ of blocos) for (const e of ['SAM', 'GES20', 'Total']) { h2.appendChild(el('th', `${e} Qtd`)); h2.appendChild(el('th', `${e} Valor Liq.`)); }
  if (per === 'acum') { h2.appendChild(el('th', 'Var. Qtd')); h2.appendChild(el('th', 'Var. (%)')); }

  const b = t.createTBody();
  const q = $('#tProcura').value.trim().toLowerCase();
  const soVendas = $('#tSoVendas').checked;
  const temVendas = (l) => blocos.some(([k]) => l[k].total.qtd || l[k].total.liq);
  const linhas = resumo.linhas.filter((l) => (!soVendas || temVendas(l)) && (!q || `${l.codigo} ${l.artigo}`.toLowerCase().includes(q)));
  const linha = (rotulo, l, total) => {
    const tr = b.insertRow(); if (total) tr.className = 'total';
    tr.appendChild(el('td', rotulo));
    for (const [k] of blocos) for (const e of ['SAM', 'GES20', 'total']) {
      tr.appendChild(el('td', total ? '' : nf0.format(l[k][e].qtd)));
      tr.appendChild(el('td', nf2.format(l[k][e].liq)));
    }
    if (per === 'acum') {
      tr.appendChild(el('td', total ? '' : nf0.format(l.acum.total.qtd - l.acumAnt.total.qtd)));
      const v = total ? l.varLiqPct : l.varQtdPct;
      tr.appendChild(el('td', v == null ? 'N/A' : nf2.format(v), v == null ? '' : v >= 0 ? 'pos' : 'neg'));
    }
  };
  for (const l of linhas) linha(`${l.codigo} - ${l.artigo}`, l, false);
  linha(per === 'acum' ? 'Total (Var. % do valor líquido)' : 'Total', resumo.totais, true);
}

async function carregar(ate) {
  try {
    resumo = await obter('/api/resumo' + (ate ? '?ate=' + ate : ''));
  } catch (e) {
    aviso('Ainda não há dados. Carrega os Excel em «Carregar Excel» ou espera pelo próximo email.');
    return;
  }
  for (const id of ['#pPeriodo', '#tPeriodo']) for (const o of $(id).options) {
    o.disabled = (o.value === 'dia' && !resumo.disponivel.dia) || (o.value === 'mes' && !resumo.disponivel.mes);
    if (o.disabled && o.selected) $(id).value = 'acum';
  }
  cartoes(); tabela();
  const espera = () => (window.Chart ? Promise.resolve() : new Promise((r) => addEventListener('load', r, { once: true })));
  await espera();
  graficoProdutos();
  await graficoDiario();
}

async function iniciar() {
  let datas = [];
  try { datas = await obter('/api/datas'); } catch { /* sem dados */ }
  const sel = $('#data');
  sel.replaceChildren(...datas.map((d) => new Option(dataPT(d), d)));
  sel.addEventListener('change', () => carregar(sel.value));
  $('#pPeriodo').addEventListener('change', graficoProdutos);
  $('#pMetrica').addEventListener('change', graficoProdutos);
  $('#tPeriodo').addEventListener('change', tabela);
  $('#tProcura').addEventListener('input', tabela);
  $('#tSoVendas').addEventListener('change', tabela);
  await carregar(datas[0]);
}
iniciar();

document.querySelector('#sair')?.addEventListener('click', async () => {
  await fetch('/api/sair', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
  location.replace('/login');
});
