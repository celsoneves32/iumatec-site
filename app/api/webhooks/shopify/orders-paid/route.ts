import { waitUntil } from "@vercel/functions";
import { enqueueInvoice, invoicingEnabled, processInvoice } from "@/lib/sonic/invoice-jobs";
import { orderIdPattern, validSignature } from "@/lib/sonic/shopify-invoice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(request: Request) {
  if (!invoicingEnabled()) return new Response(null, { status: 404 });
  const secret = process.env.SHOPIFY_WEBHOOK_SECRET;
  const shop = process.env.SHOPIFY_STORE_DOMAIN?.trim().toLowerCase();
  if (!secret || !shop) return new Response(null, { status: 503 });
  if (request.headers.get("x-shopify-shop-domain")?.toLowerCase() !== shop ||
      request.headers.get("x-shopify-topic") !== "orders/paid") return new Response(null, { status: 401 });
  const raw = Buffer.from(await request.arrayBuffer());
  if (!validSignature(raw, request.headers.get("x-shopify-hmac-sha256"), secret)) {
    return new Response(null, { status: 401 });
  }
  let orderId: string;
  try {
    orderId = JSON.parse(raw.toString("utf8"))?.admin_graphql_api_id;
  } catch {
    return new Response(null, { status: 400 });
  }
  if (typeof orderId !== "string" || !orderIdPattern.test(orderId)) return new Response(null, { status: 400 });

  try {
    await enqueueInvoice(orderId);
  } catch {
    return new Response(null, { status: 503 });
  }
  waitUntil(processInvoice(orderId).catch(() => console.error("SONIC_INVOICE_JOB_FAILED")));
  return new Response(null, { status: 204 });
}
