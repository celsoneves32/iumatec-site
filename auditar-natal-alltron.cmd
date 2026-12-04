@echo off
setlocal
cd /d "%~dp0"

echo ===============================================
echo IUMATEC NATAL - AUDITORIA ALLTRON SO LEITURA
echo ===============================================
echo NENHUM preco, stock, encomenda ou produto sera alterado.
echo Ficheiros de custos ficam APENAS na pasta privada local.
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo ERRO: Node.js nao esta instalado ou nao foi encontrado no PATH.
  goto :error
)
if not exist ".env.local" (
  echo ERRO: .env.local nao foi encontrado na pasta do projeto.
  echo Nao escrevas credenciais nesta janela nem no chat.
  goto :error
)
if not exist "scripts\audit-alltron-current-profit.mjs" (
  echo ERRO: auditoria nao encontrada. Copia este ficheiro para a raiz do projeto iumatec-site.
  goto :error
)

echo A descarregar os feeds oficiais Alltron por FTPS...
echo A validar datas de geracao XML, SKU e variantes Shopify...
echo (Somente leitura de Alltron e Supabase.)
echo.

node --env-file=.env.local scripts\audit-alltron-current-profit.mjs --christmas-cost-export --output-dir=integrations/alltron/out/weihnachten-manual-audit
if errorlevel 1 (
  echo.
  echo AUDITORIA NAO APROVADA OU INTERROMPIDA.
  echo Nenhum desconto foi publicado. Verifica as mensagens acima.
  goto :error
)

echo.
echo AUDITORIA TERMINADA, MAS NENHUM DESCONTO FOI APROVADO.
echo Os custos so podem ser usados se o XML foi GERADO nas ultimas 24 horas.
echo.
echo Relatorio de bloqueios (sem custos):
echo integrations\alltron\out\weihnachten-manual-audit\weihnachten-candidate-blocked.json
echo.
echo Relatorio confidencial de custos - NAO PUBLICAR NO GITHUB:
echo integrations\alltron\out\weihnachten-manual-audit\weihnachten-candidate-costs.json
echo.
pause
exit /b 0

:error
echo.
echo Nao houve qualquer escrita externa.
pause
exit /b 1
