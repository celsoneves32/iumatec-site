import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Product } from "@/lib/supabaseCatalog";

type ChristmasCatalogFilters = {
  minPrice?: number;
  maxPrice?: number;
  category?: string;
  subcategory?: string;
  skus?: string[];
};

const COLUMNS = [
  "sku", "slug", "title", "brand", "price", "image",
  "category", "subcategory", "in_stock", "stock_qty",
  "merchandise_id", "shopify_variant_id", "shopify_product_handle",
  "shopify_sync_status",
].join(",");

function getClient() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Missing Supabase environment variables");
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function toProduct(row: Record<string, unknown>): Product {
  const val = (key: string) => String(row[key] ?? "").trim();
  return {
    sku: val("sku"),
    slug: val("slug"),
    title: val("title"),
    brand: val("brand"),
    price: Number(row.price || 0),
    image: val("image") || null,
    category: val("category"),
    subcategory: val("subcategory"),
    inStock: row.in_stock === true,
    stockQty: Number(row.stock_qty || 0),
    merchandiseId: val("merchandise_id") || null,
    shopifyVariantId: val("shopify_variant_id") || null,
    shopifyProductHandle: val("shopify_product_handle") || null,
    shopifySyncStatus: val("shopify_sync_status") || null,
  };
}

/**
 * Lightweight, read-only catalog query for the Christmas landing page.
 * Uses the existing Supabase products table and the standard sellable gate.
 * Unlike queryCatalogProducts, does NOT perform an expensive exact count,
 * facet calculation, or global featured sort.
 *
 * Prices are never changed here. Discounts are approved separately.
 */
export async function getChristmasProducts(
  filters: ChristmasCatalogFilters,
  limit = 12,
): Promise<Product[]> {
  const client = getClient();
  let query = client.from("products")
    .select(COLUMNS)
    .or("shopify_sync_status.is.null,shopify_sync_status.neq.unmatched_shopify")
    .not("merchandise_id", "is", null)
    .gt("price", 0)
    .eq("in_stock", true)
    .gt("stock_qty", 0)
    .not("image", "is", null)
    .limit(Math.min(Math.max(1, limit), 24));

  if (Number.isFinite(filters.minPrice)) {
    query = query.gte("price", Number(filters.minPrice));
  }
  if (Number.isFinite(filters.maxPrice)) {
    query = query.lte("price", Number(filters.maxPrice));
  }
  if (filters.skus?.length) {
    query = query.in("sku", filters.skus.slice(0, 24));
  }
  if (filters.category) {
    query = query.eq("category", filters.category);
  }
  if (filters.subcategory) {
    query = query.eq("subcategory", filters.subcategory);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error("Christmas catalog query failed: " + error.message);
  }

  return (data || [])
    .map(row => toProduct(row as unknown as Record<string, unknown>))
    .filter(p => Boolean(p.slug && p.title && p.image && p.merchandiseId) &&
      Number(p.stockQty || 0) > 0 && p.price > 0);
}
