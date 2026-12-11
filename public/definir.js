const form = document.querySelector('#form');
const erro = document.querySelector('#erro');
const botao = document.querySelector('#botao');
// O código do convite vem depois do # para nunca ser enviado ao servidor nos pedidos de página.
const convite = location.hash.slice(1);
history.replaceState(null, '', location.pathname);
const mostrar = (m) => { erro.textContent = m; erro.hidden = false; };
if (!convite) { mostrar('Este link está incompleto. Pede um novo ao Rodrigo.'); botao.disabled = true; }
form.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  erro.hidden = true;
  if (form.password.value !== form.repetir.value) return mostrar('As passwords não são iguais.');
  botao.disabled = true; botao.textContent = 'A guardar…';
  try {
    const r = await fetch('/api/definir', {
      method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin',
      body: JSON.stringify({ convite, password: form.password.value }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.erro || 'Não foi possível guardar.');
    location.replace('/');
  } catch (e) { mostrar(e.message); botao.disabled = false; botao.textContent = 'Guardar e entrar'; }
});
