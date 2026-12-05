# SONIC Master Update

## Preços, fornecedores e encomendas

- O envio standard para a Suíça custa CHF 9.90 e fica gratuito a partir de CHF 99.00, inclusive. O checkout Shopify continua a definir o preço final e o perfil de Sperrgut. O cálculo de catálogo estima uma encomenda de um artigo. O plano de compra avalia a encomenda completa, contabiliza cada grupo de expedição e exige CHF 2.00 de lucro e 10% de margem.
- No Shopify, verificar primeiro `shop.features.marketDrivenShipping`. Quando está ativo, confirmar as taxas da opção standard em **Markets → Suíça → Shipping**, pela configuração `Market.delivery.shipping`. Em 5 de dezembro de 2026 essa configuração devolveu CHF 9.90, gratuitidade a partir de CHF 99.00 e uma opção Sperrgut separada de CHF 59.00. A regra de CHF 49.00 encontrada no perfil geral antigo fica fora das tarifas ativas do mercado. Para a verificação de checkout, usar CHF 98.99 e CHF 99.00, repetir com desconto e verificar Sperrgut separadamente.
- Alltron mantém a reserva de CHF 5.90 mais CHF 3.00 para envio direto. Cotações documentadas podem substituir a estimativa no plano. Sperrgut, dimensões incertas e ALSO exigem cotação antes de uma compra elegível.
- A recuperação de IVA de compra em preços de catálogo exige `IUMATEC_PRICING_RECOVERABLE_VAT=true`. Para a reconciliação de vendas, usar IVA e comissões efetivamente registados e crédito de IVA sustentado pelas faturas.
- O índice ALSO usa `AvailableQuantity` de `stock.txt`, associado por `ProductID`. Requer também a tabela de preços. Quantidades zero ou sem correspondência ficam indisponíveis. O ficheiro histórico serve para replay. O master e a auditoria exigem ficheiros recentes para selecionar ALSO. A fonte pode ser configurada com `ALSO_STOCK_FILE`.
- `SONIC_ALSO_VERIFIED_OFFERS` aponta para um JSON privado indexado por `ProductID` com `ean`, `brand`, `mpn`, `packUnits`, `packagingVerified`, `shippingQuoteReference` e `shippingCostGross`. Só atestar a embalagem quando ambas as fontes confirmarem a mesma unidade de venda. A auditoria de encomendas exige também `IUMATEC_ALSO_ENABLED=true` e uma cotação para aquela encomenda. Os adaptadores de compra existentes continuam em simulação. O transporte comercial de pedidos e o acesso a feeds vivos dependem de validação com as contas dos fornecedores.

### Auditoria privada de uma encomenda

```bash
node scripts/audit-paid-orders.mjs '#123'
node scripts/build-purchase-plan.mjs
node scripts/execute-purchase-plan.mjs
```

Definir `SONIC_ORDER_MASTER` para um master de staging, `SONIC_ORDER_REPORT` para um caminho privado alternativo e `SONIC_ORDER_EVIDENCE` para um JSON privado com cotações e custos comprovados. A auditoria guarda o estado e o tracking que o Shopify devolve. Os relatórios e o ledger local de submissões ficam fora do Git.

O JSON de evidências tem uma entrada por GID de encomenda. A propriedade `shippingQuotes` é um mapa indexado por `alltron` ou `also`, com `reference` e `grossCost`. A propriedade `actual` usa esta estrutura, com montantes em CHF e custo total por linha.

```json
{
  "gid://shopify/Order/123": {
    "actual": {
      "orderId": "gid://shopify/Order/123",
      "shipmentsFinal": true,
      "lines": [
        {
          "lineItemId": "gid://shopify/LineItem/456",
          "quantity": 1,
          "reference": "exemplo-fatura",
          "grossCost": 3.12,
          "recoverableVat": 0
        }
      ],
      "shipments": [
        {
          "shipmentId": "exemplo-expedicao",
          "reference": "exemplo-comprovativo",
          "grossCost": 8.90,
          "recoverableVat": 0
        }
      ]
    }
  }
}
```

A margem real fica pendente enquanto faltarem documentos ou comissão Shopify. Encomendas alteradas, canceladas, de teste ou com reembolso exigem análise humana. Se a expedição tiver custo zero, registar a confirmação desse valor.

### Tracking

O cliente vê o tracking Shopify no histórico de encomendas. Para associar tracking a um fulfillment já confirmado, preparar um JSON privado com `orderId`, `fulfillmentId`, `supplier`, `reference`, `company` e `packages` com `number` e `url` para cada volume. Executar `node scripts/confirm-supplier-tracking.mjs <ficheiro>` para simular. A aplicação requer `SONIC_TRACKING_APPLY=true` e `--apply`. A rotina compara o tracking existente, exige o fulfillment correto e não pede uma segunda notificação ao Shopify.

## Fatura em alemão e arquivo privado

Usar um projeto Supabase de staging e um destinatário de teste. Aplicar a migração de `supabase/migrations` apenas nesse projeto durante a validação. Para testar emissão integral, usar um pedido pago sintético num ambiente isolado. O estado `test` do Shopify é tratado como revisão e pode ser verificado como um caso separado. Verificar no Shopify e nas apps de faturação se já existe um emissor de faturas. Aproveitar uma subscrição `orders/paid` existente se houver. Para este fluxo, o destino é `/api/webhooks/shopify/orders-paid`.

- Configurar `SHOPIFY_STORE_DOMAIN` com o domínio `.myshopify.com`, `SHOPIFY_ADMIN_ACCESS_TOKEN` com acesso à encomenda e aos dados de faturação necessários, `SHOPIFY_WEBHOOK_SECRET`, `SHOPIFY_ADMIN_API_VERSION`, `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` e `RESEND_API_KEY` no servidor.
- Configurar `SONIC_INVOICE_SELLER` no formato `Nome legal|Rua e número|Código postal e localidade|Schweiz`, `SONIC_INVOICE_VAT_NUMBER` quando aplicável e `SONIC_INVOICE_FROM_EMAIL` com remetente verificado no Resend. Usar `SONIC_INVOICE_FROM` para fixar a data inicial em ISO 8601 com fuso. A emissão fica desligada até `SONIC_INVOICE_ENABLED=true`.
- Verificar um evento de pagamento no ambiente isolado, o PDF em alemão, um único email após redelivery e que o PDF só abre com a conta proprietária. Testar também uma compra sem email, que permite arquivo com morada adequada e fica sinalizada para revisão do envio.
- O endpoint de operação `/api/admin/sonic-invoice?id=<GID codificado>` aceita um bearer token de `SONIC_INVOICE_OPERATOR_TOKEN`. O GET mostra o estado de uma tarefa e o POST retoma trabalhos pendentes. Se o estado de envio ficar incerto durante 23 horas, confirmar o envio no Resend antes da intervenção manual.
- Para valores com IVA, verificar os dados do emitente, a taxa e o valor com a referência oficial suíça. O PDF usa os montantes Shopify e sinaliza divergências de total, documentos com reembolsos e moradas incompletas para revisão. [Faturação e IVA na Suíça](https://www.kmu.admin.ch/en/invoicing)

Não há novos agendamentos. Os testes foram adicionados à verificação de segurança SONIC existente. A branch de produção e a ativação dos serviços são independentes da abertura da pull request.
