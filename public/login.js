const form = document.querySelector('#form');
const erro = document.querySelector('#erro');
const botao = document.querySelector('#botao');
form.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  erro.hidden = true; botao.disabled = true; botao.textContent = 'A entrar…';
  try {
    const r = await fetch('/api/login', {
      method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin',
      body: JSON.stringify({ utilizador: form.utilizador.value, password: form.password.value }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.erro || 'Não foi possível entrar.');
    const voltar = new URLSearchParams(location.search).get('voltar');
    location.replace(voltar && voltar.startsWith('/') && !voltar.startsWith('//') ? voltar : '/');
  } catch (e) {
    erro.textContent = e.message; erro.hidden = false;
    form.password.value = ''; form.password.focus();
  } finally { botao.disabled = false; botao.textContent = 'Entrar'; }
});
