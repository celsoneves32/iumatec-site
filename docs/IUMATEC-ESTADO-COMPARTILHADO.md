# IUMATEC — Estado partilhado dos dois chats
Atualizado: 2026-12-03 (Europe/Paris).

## Fonte de verdade
- GitHub: https://github.com/celsoneves32/iumatec-site
- Vercel: projeto `iumatec-site`, equipa `iumatec`
- Produção: branch `iumatec-v2`.
- Última produção-base observada: `63224e746141b5080828a083a11c6ab678ae99dc` — inclui a correção de timeout de Natal.
- Branch SONIC sincronizada: `sonic-safety-current-production-20261203` (criada a partir do commit `63224e7`).
- Branches SONIC anteriores: `sonic-safety-gate-20261202` (PR #6, encerrado) e `sonic-safety-on-latest-production-20261202` (PR #8, a substituir).

## Integrações
- Shopify: `shop.iumatec.ch`, moeda CHF. Site público `iumatec.ch` distribuído pela Vercel.
- 3 LMP em rascunho na Shopify com inventário de venda zero: Alltron 2286297, 2286303 e 2286300.
- Alltron: quatro feeds (artigos XML, preços XML, imagens CSV, etiquetas energia) recolhidos com sucesso a 2026-12-02.
- ALSO: recolha local read-only com parser corrigido; correspondência de produtos não validada para publicação.
- Encomendas reais e entregas diretas Alltron já realizadas; a automação integral de encomendas, tracking e sincronização de stock continua pendente.
- Não copiar stock de fornecedor para inventário físico da loja sem lógica de fulfillment e controlo de expedição.

## Proteção SONIC
- `scripts/sync-master-shopify.mjs`: simulação por defeito, lote por defeito de 10, autorização de escrita, localização explícita, publicação separadamente autorizada e lista de SKU aprovados.
- `tests/sync-master-shopify-safety.test.mjs`: quatro testes de segurança sem segredos.
- `.github/workflows/sonic-shopify-safety.yml`: validação de sintaxe e testes em PR.
- CI e Preview do commit final da branch limpa devem passar antes de integrar; `READY` não garante sincronização fornecedor/Shopify.
- Este PR não publica produtos nem altera inventário ou encomendas.

## Regras para dois chats sem perda de alterações
1. Consultar este ficheiro, o último commit de `iumatec-v2` e os deploys Vercel antes de cada operação.
2. Trabalhar em branches separadas e PRs; evitar edição simultânea do mesmo ficheiro.
3. Antes do merge comparar base e branch; se `behind_by > 0`, reconciliar.
4. Promover apenas integrações aprovadas e testadas na única branch de produção `iumatec-v2`.
5. O GitHub partilha o estado confirmado, mas os dois chats não sincronizam automaticamente mensagens nem planos.

## Próximos trabalhos
- Confirmar testes e Preview da branch SONIC limpa.
- Publicação controlada somente após validação de IVA, preços, margens, stock e logística.
- Automatizar stock, preço, encomendas e tracking Alltron; evoluir também integração ALSO validada.
