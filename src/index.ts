import PostalMime from "postal-mime";
import { EmailMessage } from "cloudflare:email";
import { sessaoAtual, entrar, definirPassword, terminarSessao, cookieSessao, cookieApagar, chaveValida, bloqueado, falhou } from "./auth";
import { lerRelatorio } from "./parse";
import { guardarRelatorio, registarImportacao, datasDisponiveis, montarResumo, serieDiaria } from "./dados";
import { emailResumo } from "./resumo-email";

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  ENVIO?: SendEmail;              // binding send_email (Cloudflare Email Routing)
  REMETENTES_AUTORIZADOS: string; // emails que podem enviar Excel, separados por vírgula
  RESUMO_PARA?: string;           // destinatários do email diário, separados por vírgula
  RESUMO_DE?: string;             // remetente do email diário (ex.: resumo@dominio)
  SITE_URL?: string;
}

const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const lista = (s?: string) => (s ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
const eExcel = (nome: string) => /\.xlsx?$/i.test(nome);
const MAX_BYTES = 5 * 1024 * 1024;

// Páginas e ficheiros que se podem abrir sem sessão (o login e a definição de password).
const PUBLICOS = new Set(["/login", "/login.html", "/definir", "/definir.html", "/login.js", "/definir.js", "/estilo.css", "/manifest.webmanifest", "/favicon.ico"]);
const ePublico = (p: string) => PUBLICOS.has(p) || p.startsWith("/img/");
const ipDe = (req: Request) => req.headers.get("cf-connecting-ip") ?? "local";

async function corpoJson(req: Request): Promise<Record<string, unknown>> {
  try { const d = await req.json(); return d && typeof d === "object" ? (d as Record<string, unknown>) : {}; } catch { return {}; }
}

/** Login, logout e definição de password. Devolve null se não for uma destas rotas. */
async function rotasLogin(req: Request, env: Env, url: URL): Promise<Response | null> {
  const seguro = url.protocol === "https:";
  if (req.method !== "POST") return null;
  // Pedidos POST só da própria página (proteção contra CSRF).
  const origem = req.headers.get("origin");
  if (["/api/login", "/api/definir", "/api/sair"].includes(url.pathname) && origem && origem !== url.origin) return json({ erro: "Origem inválida" }, 403);
  if (url.pathname === "/api/login") {
    const d = await corpoJson(req);
    const r = await entrar(env.DB, d.utilizador, d.password, ipDe(req));
    if (!r.ok) return json({ erro: r.erro }, r.status);
    const resp = json({ ok: true, nome: r.nome });
    resp.headers.append("set-cookie", cookieSessao(r.token, seguro));
    return resp;
  }
  if (url.pathname === "/api/definir") {
    const d = await corpoJson(req);
    const r = await definirPassword(env.DB, d.convite, d.password, ipDe(req));
    if (!r.ok) return json({ erro: r.erro }, r.status);
    const resp = json({ ok: true, nome: r.nome });
    resp.headers.append("set-cookie", cookieSessao(r.token, seguro));
    return resp;
  }
  if (url.pathname === "/api/sair") {
    await terminarSessao(env.DB, req);
    const resp = json({ ok: true });
    resp.headers.append("set-cookie", cookieApagar(seguro));
    return resp;
  }
  return null;
}

async function importar(env: Env, dados: ArrayBuffer, nome: string, origem: string, remetente: string | null) {
  try {
    if (dados.byteLength > MAX_BYTES) throw new Error("Ficheiro demasiado grande");
    const rel = lerRelatorio(dados, nome);
    await guardarRelatorio(env.DB, rel, origem, nome, remetente);
    const msg = `${rel.empresa} ${rel.dataInicio} a ${rel.dataFim}: ${rel.linhas.length} artigos, total ${rel.totalLiquido.toFixed(2)} MT`;
    await registarImportacao(env.DB, origem, remetente, nome, true, msg);
    return { ok: true, ficheiro: nome, mensagem: msg };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await registarImportacao(env.DB, origem, remetente, nome, false, msg);
    return { ok: false, ficheiro: nome, mensagem: msg };
  }
}

/** Envio automático: o script no PC da empresa manda os Excel novos da pasta do servidor. */
async function importarAutomatico(req: Request, env: Env): Promise<Response> {
  const ip = ipDe(req);
  if (await bloqueado(env.DB, `imp:${ip}`)) return json({ erro: "Demasiadas tentativas" }, 429);
  const chave = await chaveValida(env.DB, req);
  if (!chave) {
    await falhou(env.DB, `imp:${ip}`);   // contador próprio: não bloqueia o login de quem está na mesma rede
    return json({ erro: "Chave inválida" }, 401);
  }
  let form: FormData;
  try { form = await req.formData(); } catch { return json({ erro: "Pedido inválido" }, 400); }
  const out = [];
  for (const f of form.getAll("ficheiros")) {
    if (typeof f === "string") continue;
    if (!eExcel(f.name)) { out.push({ ok: false, ficheiro: f.name, mensagem: "Não é um ficheiro Excel" }); continue; }
    out.push(await importar(env, await f.arrayBuffer(), f.name, "pasta", `${chave} (${req.headers.get("x-computador") ?? "?"})`.slice(0, 80)));
  }
  return json(out);
}

async function api(req: Request, env: Env, url: URL, eu: string): Promise<Response> {
  const p = url.pathname;
  if (p === "/api/eu") return json({ nome: eu });
  if (p === "/api/datas") return json(await datasDisponiveis(env.DB));
  if (p === "/api/resumo") {
    const datas = await datasDisponiveis(env.DB);
    const ate = url.searchParams.get("ate") ?? datas[0];
    if (!ate || !/^\d{4}-\d{2}-\d{2}$/.test(ate)) return json({ erro: "Ainda não há dados" }, 404);
    return json(await montarResumo(env.DB, ate));
  }
  if (p === "/api/serie") {
    const ano = Number(url.searchParams.get("ano") ?? new Date().getUTCFullYear());
    return json(await serieDiaria(env.DB, ano));
  }
  if (p === "/api/importacoes") {
    const { results } = await env.DB.prepare(`SELECT * FROM importacoes ORDER BY id DESC LIMIT 30`).all();
    return json(results);
  }
  if (p === "/api/upload" && req.method === "POST") {
    const form = await req.formData();
    const out = [];
    for (const f of form.getAll("ficheiros")) {
      if (typeof f === "string") continue;
      if (!eExcel(f.name)) { out.push({ ok: false, ficheiro: f.name, mensagem: "Não é um ficheiro Excel" }); continue; }
      out.push(await importar(env, await f.arrayBuffer(), f.name, "upload", eu));
    }
    return json(out);
  }
  return json({ erro: "Não encontrado" }, 404);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/api/importar" && req.method === "POST") return importarAutomatico(req, env);
    const login = await rotasLogin(req, env, url);
    if (login) return login;
    const eu = await sessaoAtual(env.DB, req);
    if (url.pathname.startsWith("/api/")) {
      if (!eu) return json({ erro: "Sem sessão" }, 401);
      return api(req, env, url, eu);
    }
    if (!eu && !ePublico(url.pathname)) {
      const destino = url.pathname === "/" ? "" : `?voltar=${encodeURIComponent(url.pathname)}`;
      return Response.redirect(`${url.origin}/login${destino}`, 302);
    }
    if (eu && (url.pathname === "/login" || url.pathname === "/login.html")) return Response.redirect(`${url.origin}/`, 302);
    const resp = await env.ASSETS.fetch(req);
    // Páginas com dados não ficam em cache partilhada.
    if (!ePublico(url.pathname)) {
      const r = new Response(resp.body, resp);
      r.headers.set("cache-control", "private, no-store");
      return r;
    }
    return resp;
  },

  /** Emails recebidos em vendas@dominio: importa os Excel em anexo se o remetente estiver autorizado. */
  async email(message: ForwardableEmailMessage, env: Env): Promise<void> {
    const de = message.from.toLowerCase();
    if (!lista(env.REMETENTES_AUTORIZADOS).includes(de)) {
      await registarImportacao(env.DB, "email", de, "", false, "Remetente não autorizado");
      message.setReject("Remetente não autorizado");
      return;
    }
    const raw = await new Response(message.raw).arrayBuffer();
    const email = await PostalMime.parse(raw);
    const anexos = (email.attachments ?? []).filter((a) => a.filename && eExcel(a.filename));
    if (!anexos.length) { await registarImportacao(env.DB, "email", de, "", false, "Email sem Excel em anexo"); return; }
    for (const a of anexos) {
      const buf = typeof a.content === "string" ? new TextEncoder().encode(a.content).buffer : (a.content as ArrayBuffer);
      await importar(env, buf as ArrayBuffer, a.filename!, "email", de);
    }
  },

  /** Todas as manhãs: envia o resumo do último dia com dados. */
  async scheduled(_c: ScheduledController, env: Env): Promise<void> {
    const para = lista(env.RESUMO_PARA);
    if (!env.ENVIO || !env.RESUMO_DE || !para.length) return;
    const datas = await datasDisponiveis(env.DB);
    if (!datas.length) return;
    const resumo = await montarResumo(env.DB, datas[0]);
    for (const to of para) {
      const raw = emailResumo(resumo, env.RESUMO_DE, to, env.SITE_URL ?? "");
      await env.ENVIO.send(new EmailMessage(env.RESUMO_DE, to, raw));
    }
  },
};
