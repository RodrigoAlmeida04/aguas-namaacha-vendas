# Envio automático dos Excel de vendas para o site

Este pacote instala, num computador da SAM, um pequeno programa que pega nos Excel
«Vendas por Artigo» que o Primavera guarda numa pasta do servidor e envia-os sozinho
para o site **https://vendas-namaacha.com**. Não é preciso enviar emails nem carregar nada à mão.

## O que é preciso

- Um computador da empresa com **Windows 10 ou 11**, que fique **ligado durante o dia**
  e com o utilizador com sessão iniciada (pode ficar bloqueado).
- Esse computador tem de **ver a pasta do servidor** onde ficam os Excel
  (por exemplo `\\SERVIDOR\Vendas` ou uma letra de rede como `V:\Vendas`).
- Acesso à internet (o envio é feito por HTTPS, como um navegador).
- **Não** é preciso ser administrador nem instalar mais nada.

## 1. O que o Marculoide (Facturação) tem de fazer todos os dias

1. No Primavera, tirar o relatório **«Vendas por Artigo»** da **SAM** e da **GES20**,
   de **1 de janeiro até ao dia anterior** (o mesmo relatório que já envia hoje).
2. Exportar cada um para **Excel** e guardar na pasta combinada, por exemplo:
   - `SAM_2026.xls`
   - `GES20_2026.xls`
3. Pode gravar sempre por cima com o mesmo nome. O programa percebe que o ficheiro mudou
   e volta a enviá-lo.

Os relatórios do ano anterior (`SAM_2025.xls`, `GES20_2025.xls`) já estão no site.
Só é preciso voltar a pô-los se forem alterados.

## 2. Instalar (uma vez, uns 2 minutos)

1. Copiar a pasta deste pacote (descompactada) para o computador, por exemplo para o Ambiente de Trabalho.
2. Dar **duplo clique em `instalar.bat`**.
   - Se o Windows mostrar «O Windows protegeu o seu PC», clicar em **Mais informações → Executar mesmo assim**.
3. Quando pedir, escrever (ou colar) o **caminho da pasta dos Excel** e carregar em Enter.
4. O instalador:
   - confirma que consegue abrir a pasta;
   - cria a tarefa agendada **«Vendas SAM - enviar Excel»**, que corre **de hora a hora, das 07:00 às 22:00**, e também quando se inicia sessão;
   - faz logo o **primeiro envio** e mostra o resultado (linhas com `OK`).

Depois disso não é preciso fazer mais nada.

## 3. Ver se está a funcionar

- No site, em **Carregar Excel → Últimas importações**, aparecem os envios com origem `pasta`.
- No computador, o registo fica em `%LOCALAPPDATA%\VendasSAM\registo.txt`
  (colar este caminho na barra do Explorador de ficheiros).
- Para enviar já, sem esperar pela hora seguinte: duplo clique em **`enviar-agora.bat`**.

## 4. Problemas comuns

| Mensagem no registo | O que fazer |
|---|---|
| `não consigo abrir a pasta` | O computador perdeu acesso à pasta do servidor. Confirmar a rede ou o caminho e voltar a correr o `instalar.bat`. |
| `ERRO 401` / `A chave ... não é aceite` | A chave do `config.txt` está errada ou foi desativada. Pedir uma nova ao Rodrigo. |
| `NÃO IMPORTADO ... Não consegui identificar a empresa` | O ficheiro não é o relatório «Vendas por Artigo» da SAM ou da GES20. |
| `NÃO IMPORTADO ... totais não batem` | O Excel ficou incompleto. Exportar de novo do Primavera. |
| `Sem Excel novos.` | Está tudo bem: não havia nada de novo para enviar. |

## 5. Desinstalar

Duplo clique em **`desinstalar.bat`**. Apaga a tarefa agendada e os ficheiros do programa.

## Segurança

- O ficheiro `config.txt` tem a **chave secreta** que autoriza o envio. Não o partilhes
  nem o deixes numa pasta pública. Se for perdido, o Rodrigo desativa essa chave e cria outra.
- A chave só serve para **enviar** Excel. Não dá acesso a ver os dados do site.
- O programa só lê a pasta: nunca apaga nem altera os Excel.
