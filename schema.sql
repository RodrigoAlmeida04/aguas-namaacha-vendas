-- Cada Excel recebido ("Vendas por Artigo" do Primavera) é um relatório.
-- Os relatórios são acumulados desde 1 de janeiro até data_fim.
CREATE TABLE IF NOT EXISTS relatorios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  empresa TEXT NOT NULL CHECK (empresa IN ('SAM','GES20')),
  data_inicio TEXT NOT NULL,
  data_fim TEXT NOT NULL,
  ano INTEGER NOT NULL,
  total_liquido REAL NOT NULL,
  origem TEXT NOT NULL,          -- 'email' ou 'upload'
  ficheiro TEXT,
  remetente TEXT,
  recebido_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_rel ON relatorios (empresa, data_inicio, data_fim, id);

CREATE TABLE IF NOT EXISTS linhas (
  relatorio_id INTEGER NOT NULL REFERENCES relatorios(id) ON DELETE CASCADE,
  codigo TEXT NOT NULL,
  artigo TEXT NOT NULL,
  unidade TEXT,
  qtd REAL NOT NULL,
  bruto REAL NOT NULL,
  descontos REAL NOT NULL,
  liquido REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_linhas ON linhas (relatorio_id);

-- Registo de cada tentativa de importação (para perceber falhas).
CREATE TABLE IF NOT EXISTS importacoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quando TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  origem TEXT NOT NULL,
  remetente TEXT,
  ficheiro TEXT,
  ok INTEGER NOT NULL,
  mensagem TEXT
);

-- O relatório mais recente para cada empresa e período (um reenvio substitui o anterior).
CREATE VIEW IF NOT EXISTS relatorios_atuais AS
SELECT r.* FROM relatorios r
WHERE r.data_inicio = substr(r.data_fim,1,4) || '-01-01'
  AND r.id = (SELECT max(id) FROM relatorios r2
              WHERE r2.empresa = r.empresa AND r2.data_inicio = r.data_inicio AND r2.data_fim = r.data_fim);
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
-- Chaves do envio automático (script no PC da empresa). Só se guarda o SHA-256 da chave.
CREATE TABLE IF NOT EXISTS chaves_importacao (
  hash TEXT PRIMARY KEY,
  descricao TEXT NOT NULL,
  criada_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
