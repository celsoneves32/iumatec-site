# IUMATEC: auditoria de Natal com um duplo clique

Na **pasta raiz** `iumatec-site`, fazer duplo clique em `auditar-natal-alltron.cmd`. Não é necessário abrir PowerShell nem copiar credenciais. O ficheiro utiliza `.env.local` do projeto (Node.js 20 ou superior), descarrega em modo leitura os ficheiros `PreisdatenV2.xml` e `ArtikeldatenV2.xml` por FTPS e consulta o Supabase sem fazer alterações.

## Proteções
- Não altera preços, stock, encomendas ou publicação Shopify.
- As credenciais permanecem no computador e não são carregadas para o GitHub.
- O auditor verifica as datas de **geração dentro de ambos os XML**; copiar um ficheiro antigo hoje não o torna recente.
- Custos só são exportados se forem identificados de modo exato pelo SKU e ID da variante, com requisitos de verificação.
- Continua a ser necessária revisão dos custos do checkout, IVA, taxa de pagamento, logística e histórico de preços.
- O auditor existente impõe contagens mínimas do catálogo completo; se falhar, termina com alerta, mesmo que escreva um relatório local.

## Resultados (pastas privadas ignoradas pelo Git)
- `integrations/alltron/out/weihnachten-manual-audit/latest.json` — auditoria geral; **pode conter custos**.
- `integrations/alltron/out/weihnachten-manual-audit/weihnachten-candidate-costs.json` — **CONFIDENCIAL**, custos por candidato, não enviar para GitHub/serviços públicos.
- `integrations/alltron/out/weihnachten-manual-audit/weihnachten-candidate-blocked.json` — resumo dos candidatos bloqueados, sem custos.

Não publicar nenhum desconto apenas com estes relatórios; são insumos de revisão e não autorizações.
