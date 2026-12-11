import PostalMime from "postal-mime";
import { EmailMessage } from "cloudflare:email";
import { createRemoteJWKSet, jwtVerify } from "jose";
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
  ACCESS_TEAM?: string;           // <equipa>.cloudflareaccess.com
  ACCESS_AUD?: string;            // "Application Audience (AUD) Tag" da aplicação Access
  DEV?: string;                   // "1" só em desenvolvimento local: desliga a verificação de login
}

const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const lista = (s?: string) => (s ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
const eExcel = (nome: string) => /\.xlsx?$/i.test(nome);
const MAX_BYTES = 5 * 1024 * 1024;

let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;
async function utilizador(req: Request, env: Env): Promise<string | null> {
  if (env.DEV === "1") return "dev@local";
  if (!env.ACCESS_TEAM || !env.ACCESS_AUD) return null;
  const token = req.headers.get("cf-access-jwt-assertion");
  if (!token) return null;
  jwks ??= createRemoteJWKSet(new URL(`https://${env.ACCESS_TEAM}/cdn-cgi/access/certs`));
  try {
    const { payload } = await jwtVerify(token, jwks, { issuer: `https://${env.ACCESS_TEAM}`, audience: env.ACCESS_AUD });
    return typeof payload.email === "string" ? payload.email : null;
  } catch {
    return null;
  }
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

async function api(req: Request, env: Env, url: URL): Promise<Response> {
  const p = url.pathname;
  if (p === "/api/eu") return json({ email: await utilizador(req, env) });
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
      out.push(await importar(env, await f.arrayBuffer(), f.name, "upload", await utilizador(req, env)));
    }
    return json(out);
  }
  return json({ erro: "Não encontrado" }, 404);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    // Tudo atrás do Cloudflare Access; a API volta a verificar o token por segurança.
    if (url.pathname.startsWith("/api/")) {
      if (!(await utilizador(req, env))) return json({ erro: "Sem sessão" }, 401);
      return api(req, env, url);
    }
    return env.ASSETS.fetch(req);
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
