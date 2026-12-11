// Cria (ou repõe) um utilizador e gera um link de uso único para ele definir a password.
// Uso: npm run convite -- <nome> [--remote]
//   Sem --remote corre na base local (wrangler dev). Com --remote corre na base do Cloudflare.
// O link vale 7 dias. A password nunca passa por aqui: a pessoa escolhe-a no link.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";

const args = process.argv.slice(2);
const remoto = args.includes("--remote");
const nome = (args.find((a) => !a.startsWith("--")) ?? "").trim().toLowerCase();
if (!/^[a-z0-9._-]{2,40}$/.test(nome)) {
  console.error("Uso: npm run convite -- <nome> [--remote]   (nome: letras minúsculas, números, . _ -)");
  process.exit(1);
}
const token = randomBytes(32).toString("base64url");
const hash = createHash("sha256").update(token).digest("base64");
const expira = new Date(Date.now() + 7 * 86400000).toISOString();
const sql = `INSERT INTO utilizadores (nome, convite_hash, convite_expira) VALUES ('${nome}', '${hash}', '${expira}')
ON CONFLICT(nome) DO UPDATE SET convite_hash = excluded.convite_hash, convite_expira = excluded.convite_expira;`;
execFileSync("npx", ["wrangler", "d1", "execute", "vendas", remoto ? "--remote" : "--local", "--command", sql], { stdio: "inherit" });
const base = remoto ? "https://vendas-namaacha.com" : "http://localhost:8787";
console.log(`\nLink para ${nome} definir a password (válido até ${expira.slice(0, 10)}, uso único):\n${base}/definir#${token}\n`);
