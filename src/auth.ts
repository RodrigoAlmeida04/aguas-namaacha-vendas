// Login próprio: passwords com PBKDF2-SHA256, sessões em cookie HttpOnly guardadas como hash no D1.
const enc = new TextEncoder();
const ITERACOES = 100_000;            // máximo suportado pelo PBKDF2 nos Workers
const SESSAO_DIAS = 30;
const MAX_FALHAS = 5;           // por utilizador
const MAX_FALHAS_IP = 20;       // por IP (várias pessoas podem partilhar a rede)
const BLOQUEIO_MIN = 15;
export const COOKIE = "sessao";

const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b instanceof Uint8Array ? b : new Uint8Array(b))));
const deB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const agora = () => new Date();
const iso = (d: Date) => d.toISOString();

export function aleatorio(bytes = 32): string {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return b64(a).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sha256(s: string): Promise<string> {
  return b64(await crypto.subtle.digest("SHA-256", enc.encode(s)));
}

async function pbkdf2(password: string, sal: Uint8Array, iteracoes: number): Promise<Uint8Array> {
  const chave = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: sal, iterations: iteracoes }, chave, 256));
}

function iguais(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

export const normalizarNome = (n: unknown) => (typeof n === "string" ? n.trim().toLowerCase() : "");

export function validarPassword(p: unknown): string | null {
  if (typeof p !== "string" || p.length < 10) return "A password tem de ter pelo menos 10 caracteres.";
  if (p.length > 200) return "Password demasiado longa.";
  return null;
}

export async function bloqueado(db: D1Database, chave: string): Promise<boolean> {
  const r = await db.prepare(`SELECT bloqueado_ate FROM tentativas WHERE chave = ?`).bind(chave).first<{ bloqueado_ate: string | null }>();
  return !!r?.bloqueado_ate && r.bloqueado_ate > iso(agora());
}

export async function falhou(db: D1Database, chave: string) {
  const max = chave.startsWith("ip:") ? MAX_FALHAS_IP : MAX_FALHAS;
  const ate = iso(new Date(Date.now() + BLOQUEIO_MIN * 60_000));
  await db.prepare(
    `INSERT INTO tentativas (chave, falhas) VALUES (?1, 1)
     ON CONFLICT(chave) DO UPDATE SET
       falhas = CASE WHEN bloqueado_ate IS NOT NULL AND bloqueado_ate <= ?3 THEN 1 ELSE falhas + 1 END,
       bloqueado_ate = CASE WHEN (CASE WHEN bloqueado_ate IS NOT NULL AND bloqueado_ate <= ?3 THEN 1 ELSE falhas + 1 END) >= ?4 THEN ?2 ELSE NULL END`
  ).bind(chave, ate, iso(agora()), max).run();
}

async function criarSessao(db: D1Database, nome: string): Promise<string> {
  const token = aleatorio();
  const expira = iso(new Date(Date.now() + SESSAO_DIAS * 86_400_000));
  await db.batch([
    db.prepare(`DELETE FROM sessoes WHERE expira < ?`).bind(iso(agora())),
    db.prepare(`INSERT INTO sessoes (token_hash, nome, expira) VALUES (?, ?, ?)`).bind(await sha256(token), nome, expira),
  ]);
  return token;
}

export function cookieSessao(token: string, seguro: boolean): string {
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSAO_DIAS * 86400}${seguro ? "; Secure" : ""}`;
}
export const cookieApagar = (seguro: boolean) => `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${seguro ? "; Secure" : ""}`;

export function lerCookie(req: Request): string | null {
  const c = req.headers.get("cookie") ?? "";
  for (const parte of c.split(";")) {
    const [k, ...v] = parte.trim().split("=");
    if (k === COOKIE) return v.join("=") || null;
  }
  return null;
}

export async function sessaoAtual(db: D1Database, req: Request): Promise<string | null> {
  const token = lerCookie(req);
  if (!token) return null;
  const r = await db.prepare(`SELECT nome FROM sessoes WHERE token_hash = ? AND expira > ?`).bind(await sha256(token), iso(agora())).first<{ nome: string }>();
  return r?.nome ?? null;
}

export async function terminarSessao(db: D1Database, req: Request) {
  const token = lerCookie(req);
  if (token) await db.prepare(`DELETE FROM sessoes WHERE token_hash = ?`).bind(await sha256(token)).run();
}

export type Resultado = { ok: true; token: string; nome: string } | { ok: false; erro: string; status: number };

export async function entrar(db: D1Database, nomeBruto: unknown, password: unknown, ip: string): Promise<Resultado> {
  const nome = normalizarNome(nomeBruto);
  const chaves = [`u:${nome}`, `ip:${ip}`];
  for (const k of chaves) if (await bloqueado(db, k)) return { ok: false, erro: `Demasiadas tentativas. Tenta de novo daqui a ${BLOQUEIO_MIN} minutos.`, status: 429 };
  const u = await db.prepare(`SELECT password_hash, sal, iteracoes FROM utilizadores WHERE nome = ?`).bind(nome).first<{ password_hash: string | null; sal: string | null; iteracoes: number | null }>();
  // Calcula sempre o hash, para não revelar pelo tempo de resposta se o utilizador existe.
  const sal = u?.sal ? deB64(u.sal) : crypto.getRandomValues(new Uint8Array(16));
  const calc = await pbkdf2(typeof password === "string" ? password : "", sal, u?.iteracoes ?? ITERACOES);
  if (!u?.password_hash || typeof password !== "string" || !iguais(calc, deB64(u.password_hash))) {
    for (const k of chaves) await falhou(db, k);
    return { ok: false, erro: "Utilizador ou password errados.", status: 401 };
  }
  await db.prepare(`DELETE FROM tentativas WHERE chave = ?`).bind(`u:${nome}`).run();
  return { ok: true, token: await criarSessao(db, nome), nome };
}

/** Define a password a partir de um link de convite (uso único). Termina as outras sessões desse utilizador. */
export async function definirPassword(db: D1Database, convite: unknown, password: unknown, ip: string): Promise<Resultado> {
  if (await bloqueado(db, `ip:${ip}`)) return { ok: false, erro: `Demasiadas tentativas. Tenta de novo daqui a ${BLOQUEIO_MIN} minutos.`, status: 429 };
  if (typeof convite !== "string" || !convite) return { ok: false, erro: "Link inválido.", status: 400 };
  const erroPw = validarPassword(password);
  if (erroPw) return { ok: false, erro: erroPw, status: 400 };
  const u = await db.prepare(`SELECT nome FROM utilizadores WHERE convite_hash = ? AND convite_expira > ?`).bind(await sha256(convite), iso(agora())).first<{ nome: string }>();
  if (!u) { await falhou(db, `ip:${ip}`); return { ok: false, erro: "Este link já foi usado ou expirou. Pede um novo.", status: 400 }; }
  const sal = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password as string, sal, ITERACOES);
  await db.batch([
    db.prepare(`UPDATE utilizadores SET password_hash = ?, sal = ?, iteracoes = ?, convite_hash = NULL, convite_expira = NULL WHERE nome = ?`).bind(b64(hash), b64(sal), ITERACOES, u.nome),
    db.prepare(`DELETE FROM sessoes WHERE nome = ?`).bind(u.nome),
    db.prepare(`DELETE FROM tentativas WHERE chave = ?`).bind(`u:${u.nome}`),
  ]);
  return { ok: true, token: await criarSessao(db, u.nome), nome: u.nome };
}

/** Verifica a chave do envio automático (cabeçalho "Authorization: Bearer <chave>"). Só o SHA-256 da chave está guardado no D1. */
export async function chaveValida(db: D1Database, req: Request): Promise<string | null> {
  const m = /^Bearer\s+(\S{32,200})$/i.exec(req.headers.get("authorization") ?? "");
  if (!m) return null;
  const r = await db.prepare(`SELECT descricao FROM chaves_importacao WHERE hash = ?`).bind(await sha256(m[1])).first<{ descricao: string }>();
  return r?.descricao ?? null;
}
