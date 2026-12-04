import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { renderInvoice } from "../lib/sonic/invoice";
import { prepareInvoice, validSignature, type ShopifyInvoiceOrder } from "../lib/sonic/shopify-invoice";

const money = (amount: string) => ({ shopMoney: { amount, currencyCode: "CHF" } });
const date = "2026-12-03T11:38:40Z";
const address = { name: "Testperson", company: null, address1: "Testweg 1", address2: null,
  zip: "4000", city: "Basel", country: "Schweiz", countryCodeV2: "CH" };
const merchant = ["Beispiel AG", "Testweg 2", "4000 Basel"];
const order: ShopifyInvoiceOrder = {
  id: "gid://shopify/Order/123",
  name: "#123",
  email: "example@example.test",
  processedAt: date,
  test: false,
  cancelledAt: null,
  displayFinancialStatus: "PAID",
  taxesIncluded: false,
  totalRefundedSet: money("0.00"),
  currentTotalPriceSet: money("15.65"),
  currentTotalTaxSet: money("0.00"),
  currentShippingPriceSet: money("9.90"),
  currentSubtotalPriceSet: money("5.75"),
  currentTaxLines: [],
  billingAddress: address,
  shippingAddress: address,
  lineItems: {
    pageInfo: { hasNextPage: false },
    nodes: [{ name: "Kamera-Abdeckung weiss", quantity: 1, currentQuantity: 1, originalTotalSet: money("5.75") }],
  },
};

test("only the unmodified Shopify webhook body passes signature verification", () => {
  const raw = Buffer.from('{"admin_graphql_api_id":"gid://shopify/Order/123"}');
  const signature = createHmac("sha256", "fixture").update(raw).digest("base64");
  assert.equal(validSignature(raw, signature, "fixture"), true);
  assert.equal(validSignature(Buffer.concat([raw, Buffer.from(" ")]), signature, "fixture"), false);
  assert.equal(validSignature(raw, "garbage", "fixture"), false);
});

test("renders a German PDF using Shopify's recorded zero VAT and standard shipping", async () => {
  const prepared = prepareInvoice(order, merchant, undefined, date);
  assert.ok("invoice" in prepared);
  assert.equal(prepared.invoice.tax, 0);
  assert.equal(prepared.invoice.shipping, 9.9);
  assert.equal(prepared.invoice.taxLines.length, 0);
  assert.equal(prepared.email, "example@example.test");
  const pdf = await renderInvoice(prepared.invoice);
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  await assert.rejects(renderInvoice({ ...prepared.invoice, total: 15.66 }), /Unbalanced/);
});

test("supports documented VAT and discounts and archives orders with no email", () => {
  const taxable: ShopifyInvoiceOrder = {
    ...order, email: null, taxesIncluded: true, currentSubtotalPriceSet: money("5.00"),
    currentTotalTaxSet: money("1.12"), currentTotalPriceSet: money("14.90"),
    currentTaxLines: [{ rate: 0.081, priceSet: money("1.12") }],
  };
  assert.deepEqual(prepareInvoice(taxable, merchant, undefined, date), { review: "merchant-vat-number" });
  const prepared = prepareInvoice(taxable, merchant, "TEST", date);
  assert.ok("invoice" in prepared);
  assert.equal(prepared.email, null);
  assert.equal(prepared.invoice.discount, 0.75);
  assert.equal(prepared.invoice.tax, 1.12);
});

test("edited, refunded, truncated and unreconciled orders require review", () => {
  assert.deepEqual(prepareInvoice({ ...order, totalRefundedSet: money("0.01") }, merchant, undefined, date),
    { review: "not-an-original-paid-order" });
  assert.deepEqual(prepareInvoice({ ...order, lineItems: { ...order.lineItems, pageInfo: { hasNextPage: true } } },
    merchant, undefined, date), { review: "order-lines-edited-or-incomplete" });
  assert.deepEqual(prepareInvoice({ ...order, currentTotalPriceSet: money("16.00") }, merchant, undefined, date),
    { review: "non-reconciling-total" });
});

test("job resumes after an ambiguous email outcome using the same private PDF and idempotency key", async t => {
  const values = {
    NEXT_PUBLIC_SUPABASE_URL: "https://supabase.example.test",
    SUPABASE_SERVICE_ROLE_KEY: "test-service-role",
    SHOPIFY_STORE_DOMAIN: "test-store.myshopify.com",
    SHOPIFY_ADMIN_ACCESS_TOKEN: "test-admin",
    SONIC_INVOICE_FROM: "2026-01-01T00:00:00Z",
    SONIC_INVOICE_SELLER: "Beispiel AG|Testweg 2|4000 Basel",
    SONIC_INVOICE_FROM_EMAIL: "billing@example.test",
    RESEND_API_KEY: "test-resend",
  };
  const previous = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  Object.assign(process.env, values);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  let row: Record<string, unknown> | undefined;
  let stored: Blob | undefined;
  let uploads = 0;
  let invoiceReads = 0;
  const sends: Array<{ key: string | null; body: string }> = [];

  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.hostname === "test-store.myshopify.com") {
      invoiceReads++;
      assert.match(String(init?.body), /SonicInvoiceOrder/);
      return Response.json({ data: { order } });
    }
    if (url.hostname === "api.resend.com") {
      sends.push({ key: new Headers(init?.headers).get("idempotency-key"), body: String(init?.body) });
      return sends.length === 1
        ? Response.json({ name: "application_error", message: "simulated timeout" }, { status: 500 })
        : Response.json({ id: "email-fixture" });
    }
    assert.equal(url.hostname, "supabase.example.test");
    if (url.pathname === "/rest/v1/sonic_invoice_jobs") {
      if (init?.method === "POST") {
        row ??= { order_id: order.id, queued_at: date,
          snapshot: null, storage_path: null, email_started_at: null, email_id: null, review_reason: null };
        return new Response(null, { status: 201 });
      }
      if (init?.method === "PATCH") {
        const matches = [...url.searchParams].every(([key, value]) => value !== "is.null" || row?.[key] == null);
        if (row && matches) Object.assign(row, JSON.parse(String(init.body)));
        return new Response(null, { status: 204 });
      }
      return Response.json(row);
    }
    assert.match(url.pathname, /\/storage\/v1\/object\/.*sonic-invoices\/shopify\/123.pdf$/);
    if (init?.method === "POST") {
      uploads++;
      assert.equal(new Headers(init.headers).get("x-upsert"), "false");
      stored = new Blob([init.body as BlobPart], { type: "application/pdf" });
      return Response.json({ Key: "sonic-invoices/shopify/123.pdf" });
    }
    assert.ok(stored);
    return new Response(stored);
  });

  const { enqueueInvoice, processInvoice } = await import("../lib/sonic/invoice-jobs");
  await enqueueInvoice(order.id);
  await assert.rejects(processInvoice(order.id), /invoice_email_failed/);
  assert.equal(row?.storage_path, "shopify/123.pdf");
  assert.equal(row?.email_id, null);
  await enqueueInvoice(order.id);
  await processInvoice(order.id);
  await processInvoice(order.id);

  assert.equal(row?.email_id, "email-fixture");
  assert.equal(row?.snapshot, null);
  assert.equal(uploads, 1);
  assert.equal(invoiceReads, 1);
  assert.equal(sends.length, 2);
  assert.equal(sends[0].key, "sonic-invoice/123");
  assert.deepEqual(sends[0], sends[1]);
  assert.match(sends[0].body, /Rechnung-IUM-123.pdf/);
});
