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
