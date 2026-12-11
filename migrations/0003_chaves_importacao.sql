-- Chaves do envio automático (script no PC da empresa). Só se guarda o SHA-256 da chave.
CREATE TABLE IF NOT EXISTS chaves_importacao (
  hash TEXT PRIMARY KEY,
  descricao TEXT NOT NULL,
  criada_em TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
