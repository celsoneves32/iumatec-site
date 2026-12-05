import { createHash, timingSafeEqual } from "node:crypto";
import { invoiceStatus, invoicingEnabled, processInvoice } from "@/lib/sonic/invoice-jobs";
import { orderIdPattern } from "@/lib/sonic/shopify-invoice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

async function handle(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  if (!invoicingEnabled()) return new Response(null, { status: 404, headers });
  const token = process.env.SONIC_INVOICE_OPERATOR_TOKEN;
  const supplied = request.headers.get("authorization");
  const digest = (value: string) => createHash("sha256").update(value).digest();
  if (!token || token.length < 32 || !supplied ||
      !timingSafeEqual(digest(supplied), digest("Bearer " + token))) {
    return new Response(null, { status: 401, headers });
  }
  const id = new URL(request.url).searchParams.get("id");
  if (!id || !orderIdPattern.test(id)) return new Response(null, { status: 400, headers });
  try {
    const status = await invoiceStatus(id);
    if (!status) return new Response(null, { status: 404, headers });
    if (request.method === "GET") return Response.json(status, { headers });
    await processInvoice(id);
    return Response.json(await invoiceStatus(id), { headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}

export const GET = handle;
export const POST = handle;
