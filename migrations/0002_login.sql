-- Login próprio do site (utilizador + password).
CREATE TABLE IF NOT EXISTS utilizadores (
  nome TEXT PRIMARY KEY,                 -- nome de utilizador, em minúsculas
  password_hash TEXT,                    -- PBKDF2-SHA256 (base64); NULL até a pessoa definir a password
  sal TEXT,
  iteracoes INTEGER,
  convite_hash TEXT,                     -- SHA-256 do link de convite / reposição (uso único)
  convite_expira TEXT,
  criado_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

CREATE TABLE IF NOT EXISTS sessoes (
  token_hash TEXT PRIMARY KEY,           -- SHA-256 do cookie; o cookie em si nunca é guardado
  nome TEXT NOT NULL REFERENCES utilizadores(nome) ON DELETE CASCADE,
  expira TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessoes_nome ON sessoes (nome);

-- Contagem de tentativas falhadas, por utilizador e por IP.
CREATE TABLE IF NOT EXISTS tentativas (
  chave TEXT PRIMARY KEY,
  falhas INTEGER NOT NULL DEFAULT 0,
  bloqueado_ate TEXT
);
