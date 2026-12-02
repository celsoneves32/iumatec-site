# IUMATEC - Estado partilhado dos dois chats
Atualizado: 2026-12-02 (Europe/Paris).

## Fonte de verdade
- GitHub: https://github.com/celsoneves32/iumatec-site
- Vercel: projeto `iumatec-site`, equipa `iumatec`
- **Produção**: branch `iumatec-v2` (não publicar branches de funcionalidade diretamente)
- **Correções SONIC**: branch `sonic-safety-gate-20261202`, PR #6: https://github.com/celsoneves32/iumatec-site/pull/6
- Trabalho em dois chats deve consultar o estado GitHub/Vercel antes de novos commits, alterações de Shopify, merges ou deploys; conversas não sincronizam automaticamente os respetivos planos internos.

## Deploys verificados a 2026-12-02
- Produção Vercel READY: commit `74007183196268c97e9e9ea9ef3d0f2235b14ef3`, merge da campanha Natal 2026 em `iumatec-v2`.
- Preview da branch SONIC READY (verificação anterior): commit `fcbe3073da2810ed58dfbae73fbcb75a25d5d6a1`.
- Comparação GitHub antes deste documento: `sonic-safety-gate-20261202` estava 3 commits à frente e 0 atrás de `iumatec-v2`; alterações apenas em `scripts/sync-master-shopify.mjs`.
- Preview READY não é publicação em produção. Nenhuma alteração SONIC está integrada na branch de produção enquanto PR #6 não for revisto e integrado.

## Segurança SONIC
- `scripts/sync-master-shopify.mjs`: simulação por defeito, limite de 10 candidatos por defeito; autorização explícita de escrita, localização explícita de inventário, autorização de publicação e allowlist de SKU.
- PR #6 permanece **draft**, aguardando testes de código/integração, revisão de segurança e merge consciente.
- Atenção: Vercel READY testa a compilação, não valida que o script de sincronização executa corretamente.
- Não alterar preços, stocks, publicar produtos nem transmitir encomendas automaticamente sem validação do fornecedor e das regras de margem.

## Shopify / fornecedores
- Shopify: `shop.iumatec.ch`, moeda CHF. Loja/site customizado `iumatec.ch` usa Vercel.
- 3 produtos LMP criados na Shopify como DRAFT com inventário de venda 0 e imagens: Alltron 2286297, 2286303 e 2286300.
- Feeds Alltron: ArtikeldatenV2.xml, PreisdatenV2.xml, imagens CSV e energielabels; tarefa local de recolha terminou com código 0 em 2026-12-02.
- ALSO: recolha diária read-only corrigida localmente; publicação e cross-match ainda dependem de validação.
- A Alltron já foi usada em encomendas reais e entregas diretas; não pressupor falta de conta ou necessidade de reabrir onboarding.
- Pendente: encaminhamento automático Shopify -> Alltron, tracking, stock horário, sincronização Shopify com localização/fluxo de fulfillment corretos.
- **Não confundir stock de fornecedor com inventário físico da localização Shopify existente.**

## Regra de colaboração entre dois chats
1. Cada chat trabalha numa branch separada ou no mesmo PR de forma sequencial; não escrever simultaneamente no mesmo ficheiro.
2. Antes de cada merge, comparar a branch com `iumatec-v2` e verificar CI / deployment checks.
3. Integrar alterações revistadas via PR na `iumatec-v2`; o Vercel publica a nova versão da mesma loja.
4. Não promover previews nem fazer merges por uma indicação `READY` isolada.
5. Atualizar este documento com commits/PRs e bloqueios materiais; o GitHub é o estado partilhado, não a memória de cada chat.

## CI de seguranca adicionado no PR #6
- Tests isolados: `tests/sync-master-shopify-safety.test.mjs`: quatro casos de fail-closed sem credenciais reais.
- Workflow: `.github/workflows/sonic-shopify-safety.yml`; validacao sintatica e testes em pull requests para `iumatec-v2`.
- Commit do workflow: `d00989616f637f446c70600ac3aed56fd3709e2b`.
- A 2026-12-02, CI **ainda sem resultado de execucao confirmado**; nao fazer merge ate os testes passarem e haver revisao.
- A comparacao da branch com a producao antes desta atualizacao tinha `ahead_by=6`, `behind_by=0`.
