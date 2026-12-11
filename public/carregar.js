const $ = (s) => document.querySelector(s);
const el = (tag, txt, cls) => { const e = document.createElement(tag); if (txt != null) e.textContent = txt; if (cls) e.className = cls; return e; };

async function historico() {
  const r = await fetch('/api/importacoes');
  if (!r.ok) return;
  const linhas = await r.json();
  const t = $('#hist'); t.replaceChildren();
  const h = t.createTHead().insertRow();
  for (const c of ['Quando', 'Origem', 'Ficheiro', 'Resultado']) h.appendChild(el('th', c));
  const b = t.createTBody();
  for (const l of linhas) {
    const tr = b.insertRow();
    tr.appendChild(el('td', new Date(l.quando).toLocaleString('pt-PT')));
    tr.appendChild(el('td', l.origem + (l.remetente ? ` (${l.remetente})` : '')));
    tr.appendChild(el('td', l.ficheiro || '—'));
    tr.appendChild(el('td', (l.ok ? '✓ ' : '✗ ') + l.mensagem, l.ok ? 'pos' : 'neg'));
  }
}

$('#form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const fd = new FormData();
  for (const f of $('#ficheiros').files) fd.append('ficheiros', f);
  const out = $('#resultados'); out.replaceChildren(el('p', 'A carregar…'));
  const r = await fetch('/api/upload', { method: 'POST', body: fd });
  out.replaceChildren();
  if (!r.ok) { out.appendChild(el('p', 'Erro ao carregar (' + r.status + ')', 'resultado erro')); return; }
  for (const x of await r.json()) out.appendChild(el('p', (x.ok ? '✓ ' : '✗ ') + x.ficheiro + ': ' + x.mensagem, 'resultado' + (x.ok ? '' : ' erro')));
  historico();
});
historico();
