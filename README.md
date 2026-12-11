# Vendas Águas da Namaacha (SAM + GES20)

Site que recebe todos os dias os relatórios «Vendas por Artigo» do Primavera (SAM e GES20), guarda o histórico e mostra um dashboard com o valor do dia, do mês, o acumulado do ano e a comparação com o ano anterior. Todas as manhãs envia um email curto com o resumo.

## Como funciona

1. O Marculoide exporta do Primavera, todos os dias, os relatórios «Vendas por Artigo» de 1 de janeiro até ao dia (SAM e GES20, do ano atual e do ano anterior até à mesma data) e envia-os com `vendas@<domínio>` em CC.
2. O Cloudflare Email Routing entrega esse email ao Worker (`src/index.ts`, função `email`). Só remetentes em `REMETENTES_AUTORIZADOS` são aceites.
3. `src/parse.ts` lê cada Excel: empresa, período, artigos (Qtd, V. Bruto, Descontos, V. Líquido) e confirma que a soma bate com o «Total Geral».
4. Os dados ficam na base D1 (`schema.sql`). O valor do dia é a diferença entre o acumulado do dia e o do envio anterior (`src/dados.ts`). Lançamentos atrasados aparecem no dia em que entram.
5. O dashboard (`public/`) mostra os números. Para entrar é preciso utilizador e password (login próprio do site, `src/auth.ts`): passwords cifradas com PBKDF2, sessão de 30 dias em cookie, bloqueio de 15 minutos após 5 tentativas falhadas.
6. Às 06:00 de Maputo (04:00 UTC) o Worker envia o resumo por email (`src/resumo-email.ts`).

Se o email falhar, os Excel podem ser carregados à mão em `/carregar.html`.

## Desenvolvimento local

```bash
npm install
npx wrangler d1 migrations apply vendas --local
npx wrangler dev --local --var DEV:1      # DEV=1 desliga o login, só localmente
# carregar Excel: abrir http://localhost:8787/carregar.html
npx tsc                                    # verificação de tipos
EXCEL_DIR=/pasta/com/os/xls npx vitest run # testes (os Excel reais não estão no repositório)
```

Os testes com os Excel reais esperam os ficheiros `SAM_2026.xls`, `SAM_2025.xls`, `GES20_2026.xls` e `GES20_2025.xls` em `EXCEL_DIR`.

## Pôr online (Cloudflare)

1. Conta Cloudflare e domínio na Cloudflare.
2. `npx wrangler login`
3. Base D1 `vendas` criada; o `database_id` está em `wrangler.jsonc`.
4. Workers & Pages → Import a repository, com o deploy command `npm run deploy` (aplica as migrações em `migrations/` e publica). Cada push para `main` publica de novo.
5. Ligar o Worker ao domínio (ex.: `vendas.<domínio>`).
6. **Contas:** `npm run convite -- <nome> --remote` cria o utilizador (ou repõe a password) e mostra um link de uso único, válido 7 dias, para a pessoa escolher a password. Sem `wrangler` no computador, o mesmo SQL pode ser corrido na consola do D1 no dashboard do Cloudflare. Para tirar o acesso a alguém: `DELETE FROM utilizadores WHERE nome = '<nome>';`
7. **Receber Excel:** Email Routing → regra `vendas@<domínio>` → «Send to a Worker» → este Worker.
8. **Email diário:** em Email Routing, verificar os endereços de destino; preencher `RESUMO_PARA`, `RESUMO_DE` (ex.: `resumo@<domínio>`) e `SITE_URL`.
9. Carregar uma vez os Excel do ano anterior, para haver comparação.

## Notas

- A biblioteca `xlsx` vem do npm (0.18.5). A SheetJS publica versões mais recentes só no CDN deles (`https://cdn.sheetjs.com`); convém trocar para essa quando possível. Como só aceitamos ficheiros de remetentes autorizados e de quem tem login, o risco é baixo.
- Os Excel e os dados de vendas são confidenciais: não os ponhas no repositório (`.gitignore` já exclui `*.xls`).

## Envio automático a partir de uma pasta (PC da empresa)

A pasta `envio-automatico/` tem um script PowerShell (`enviar-excel.ps1`) e um instalador (`instalar.bat`)
para um PC Windows da empresa. A tarefa agendada corre de hora a hora e envia os Excel novos ou alterados
de uma pasta do servidor para `POST /api/importar`, com o cabeçalho `Authorization: Bearer <chave>`.
As instruções para quem instala estão em `envio-automatico/LEIA-ME.md`.

Criar uma chave: gerar um valor aleatório longo, pôr `CHAVE=<valor>` no `config.txt` do pacote e guardar
só o SHA-256 (base64) na base de dados:
`INSERT INTO chaves_importacao (hash, descricao) VALUES ('<sha256 base64>', 'PC Facturação');`
Para desativar: `DELETE FROM chaves_importacao WHERE descricao = 'PC Facturação';`
