# IUMATEC Weihnachten 2026 — seleção para auditoria

**Estado:** 27 produtos reais encontrados no Shopify, a aguardar custo atualizado Alltron/ALSO, histórico de preço e confirmação do checkout. **Nenhum desconto aprovado nem publicado.**

Fonte: `config/weihnachtenDealCandidates2026.json`. Os preços e o stock são uma fotografia da pesquisa no Shopify em 2026-12-03, não uma garantia de disponibilidade futura. As ofertas devem cruzar o SKU e o `merchandiseId` com Shopify e os identificadores do fornecedor, sem associação ambígua.

## Proteção obrigatória antes de qualquer preço novo

1. Confirmar custo de aquisição atualizado no feed, incluindo qual o campo de custo líquido. O script existente `scripts/audit-alltron-current-profit.mjs` usa EXPR ou INPR como fallback, mas a semântica deve ser verificada com o fornecedor.
2. Confirmar no checkout o preço final, o IVA aplicável, os portes efetivamente cobrados, os custos de envio do fornecedor e as comissões de pagamento.
3. Recalcular a economia unitária para cada preço candidato, incluindo impostos, comissão proporcional e fixa, envio e custo de aquisição. Exigir **margem >= 10%** e **lucro líquido >= CHF 2**; para destaque dar preferência a margem >= 12% e lucro >= CHF 5.
4. Validar o histórico de preço e a conformidade dos preços de referência antes de publicar qualquer desconto percentual ou preço riscado.
5. Confirmar stock > 0, preço Shopify coincidente com o preço mostrado na página, imagem e variante válida. Revalidar imediatamente antes de publicar.
6. Só depois de aprovação explícita e atualização efetiva no Shopify adicionar a oferta validada a `config/weihnachtenApprovedDeals.json`. Os campos `marginVerified`, `priceHistoryVerified`, `shopifyCheckoutVerified` e `approved` não podem ser marcados como verdadeiros sem evidências documentadas.

## Discrepâncias identificadas (não assumir valores silenciosamente)

- O script de auditoria atual usa, por defeito, **portos grátis acima de CHF 49**, portes ao cliente CHF 9.90, comissão 3.15% + CHF 0.35 e reserva de envio do fornecedor CHF 5.90.
- Na página pública observada nesta conversa, o cabeçalho anuncia **portes grátis a partir de CHF 99**. É necessário reconciliar esta diferença com a configuração efetiva do checkout e os custos de fornecedor.
- A documentação anterior do projeto referia comissões 2% + CHF 0.30. Não utilizar essas condições como verificadas sem confirmação atual.

**Proibido:** inventar custos ou percentagens, usar comparação com um preço anterior não verificado, alterar feeds ou scripts de sincronização ALSO/Alltron, publicar diretamente para produção sem confirmar a margem.

## Processo de integração

Este trabalho está isolado numa branch de preparação do **mesmo** repositório `celsoneves32/iumatec-site`. Integrar na `iumatec-v2` somente quando o trabalho paralelo da integração ALSO/Alltron estiver compatível. Não criar nova loja nem novo projeto Vercel.

## Simulador de preços seguro (adicionado)

O script \`scripts/audit-weihnachten-candidates.mjs\` prepara um relatório local **sem mudar nada no Shopify**. Requer dois ficheiros privados (não enviar credenciais ao chat nem guardar dados de fornecedor no repositório público):

- \`--costs=...\`: array JSON com \`sku\`, \`merchandiseId\`, \`purchaseCostNetCHF\`, \`supplierVerifiedAt\` e \`sourceReference\`. A ligação entre SKU e variante deve ser única e inequívoca.
- \`--assumptions=...\`: JSON com \`verifiedAt\`, \`vatRate\`, \`paymentRate\`, \`paymentFixedCHF\`, \`supplierShippingGrossCHF\`, \`customerShippingGrossCHF\`, \`freeShippingFromCHF\`, \`supplierShippingIncludesVat\`, \`vatRegistered\`, \`minimumMarginRate\` (pelo menos 0.10) e \`minimumProfitCHF\` (pelo menos 2).

Execução num ambiente autorizado com os ficheiros reais:

\`\`\`bash
node scripts/audit-weihnachten-candidates.mjs \
  --costs=private/costs-verified.json \
  --assumptions=private/checkout-economics-verified.json \
  --output=integrations/alltron/out/weihnachten-candidates-audit.json
\`\`\`

Saída: \`REVIEW_SIMULATION_ONLY\` quando existe folga teórica para descontar; senão, um estado \`BLOCKED_...\`. **Nenhuma simulação é uma oferta aprovada.** A passagem ao Shopify exige verificação adicional do preço atual, stock, preço anterior e checkout. Nunca preencher \`weihnachtenApprovedDeals.json\` automaticamente a partir deste relatório.

A ligação live ao feed Alltron/ALSO continua a ser tratada no outro fluxo do projeto. Ainda não há prova de custos recentes para os 27 candidatos nesta branch.
