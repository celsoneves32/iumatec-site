import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRight, Gift, ShieldCheck, Sparkles, Truck } from "lucide-react";
import ProductCard from "@/components/ProductCard";
import { queryCatalogProducts, type Product } from "@/lib/supabaseCatalog";

export const metadata: Metadata = {
  title: "Weihnachten 2026 – Technik & Geschenkideen",
  description: "Weihnachtsgeschenke entdecken: Technik, Gaming, Smart Home und Zubehör bei IUMATEC Schweiz.",
};
export const revalidate = 300;

const groups = [
  { title: "Geschenke unter CHF 50", subtitle: "Kleine Technikfreuden", maxPrice: 50, minPrice: 1 },
  { title: "Geschenke unter CHF 100", subtitle: "Praktische Geschenkideen", maxPrice: 100, minPrice: 50 },
  { title: "Geschenke unter CHF 200", subtitle: "Technik, die begeistert", maxPrice: 200, minPrice: 100 },
] as const;

function cardProduct(product: Product) {
  return {
    sku: product.sku,
    slug: product.slug,
    title: product.title,
    brand: product.brand,
    price: Number(product.price),
    image: product.image ?? null,
    category: product.category,
    subcategory: product.subcategory,
    inStock: product.inStock,
    stockQty: product.stockQty,
    merchandiseId: product.merchandiseId || product.shopifyVariantId || null,
    productHandle: product.shopifyProductHandle || product.slug,
    energyLabel: product.energyLabel,
  };
}

async function giftProducts(minPrice: number, maxPrice: number) {
  try {
    const response = await queryCatalogProducts({
      minPrice,
      maxPrice,
      inStock: true,
      sort: "featured",
      limit: 32,
    });
    const seen = new Set<string>();
    return response.products.filter((p) => {
      if (!p.slug || !p.image || !p.title || !p.merchandiseId ||
          p.stockQty === undefined || p.stockQty <= 0 ||
          p.price <= 0 || p.price > maxPrice || p.price < minPrice ||
          seen.has(p.slug)) return false;
      seen.add(p.slug);
      return true;
    }).slice(0, 8);
  } catch (error) {
    console.error("Christmas gift products unavailable", error);
    return [] as Product[];
  }
}

export default async function WeihnachtenPage() {
  const productGroups = await Promise.all(groups.map((group) => giftProducts(group.minPrice, group.maxPrice)));
  return (
    <main className="min-h-screen bg-[#f7f7f5]">
      <section className="relative overflow-hidden bg-[#102e27] text-white">
        <div className="pointer-events-none absolute -right-20 -top-32 h-96 w-96 rounded-full bg-[#b38b45]/20 blur-3xl" />
        <div className="mx-auto max-w-7xl px-5 py-16 sm:py-24">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/20 px-4 py-2 text-xs font-bold uppercase tracking-[0.18em] text-[#eed6a1]">
            <Sparkles size={15} /> Weihnachten 2026
          </div>
          <h1 className="mt-7 max-w-4xl text-5xl font-black leading-[1.05] tracking-tight sm:text-7xl">
            Technik schenken. <span className="text-[#e7c780]">Freude teilen.</span>
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-8 text-white/80">
            Entdecke Geschenkideen für jeden Geldbeutel – ausgewählt aus unserem Schweizer Techniksortiment.
          </p>
          <div className="mt-9 flex flex-wrap gap-3">
            <a href="#geschenkideen" className="inline-flex items-center gap-2 rounded-xl bg-[#d5ab61] px-6 py-4 font-black text-[#102e27] transition hover:bg-[#f0ca85]">
              Geschenkideen entdecken <ArrowRight size={18} />
            </a>
            <Link href="/produkte" className="inline-flex items-center gap-2 rounded-xl border border-white/35 px-6 py-4 font-bold text-white transition hover:bg-white/10">
              Alle Produkte
            </Link>
          </div>
          <div className="mt-12 flex flex-wrap gap-x-8 gap-y-3 text-sm text-white/80">
            <span className="inline-flex items-center gap-2"><Truck size={18} /> Lieferung in die Schweiz</span>
            <span className="inline-flex items-center gap-2"><ShieldCheck size={18} /> Sicherer Checkout</span>
            <span className="inline-flex items-center gap-2"><Gift size={18} /> Geschenkideen für jedes Budget</span>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 py-10 sm:py-14" id="geschenkideen">
        <div className="mb-9">
          <p className="text-xs font-black uppercase tracking-[0.2em] text-red-700">IUMATEC Weihnachtswelt</p>
          <h2 className="mt-2 text-3xl font-black tracking-tight text-neutral-950 sm:text-4xl">Geschenke nach Budget</h2>
          <p className="mt-3 text-neutral-600">Aktuelle Preise und Verfügbarkeit werden aus unserem Produktkatalog geladen.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {groups.map((group) => (
            <a key={group.title} href={`#budget-${group.maxPrice}`} className="group rounded-2xl border border-neutral-200 bg-white p-6 transition hover:border-[#b38b45] hover:shadow-md">
              <Gift className="mb-4 text-red-700" size={27} />
              <h3 className="text-lg font-black text-neutral-950">{group.title}</h3>
              <p className="mt-1 text-sm text-neutral-500">{group.subtitle}</p>
              <span className="mt-5 inline-flex items-center gap-2 text-sm font-bold text-red-700">Entdecken <ArrowRight size={15} /></span>
            </a>
          ))}
        </div>
        {groups.map((group, i) => (
          <section key={group.maxPrice} id={`budget-${group.maxPrice}`} className="scroll-mt-24 pt-16">
            <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-2xl font-black text-neutral-950 sm:text-3xl">{group.title}</h2>
                <p className="mt-2 text-neutral-500">{group.subtitle}</p>
              </div>
              <Link href={`/produkte?maxPrice=${group.maxPrice}`} className="inline-flex items-center gap-2 text-sm font-black text-red-700">
                Sortiment ansehen <ArrowRight size={16} />
              </Link>
            </div>
            {productGroups[i].length ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {productGroups[i].map((product) => (
                  <ProductCard key={product.slug} product={cardProduct(product)} />
                ))}
              </div>
            ) : (
              <div className="rounded-2xl border border-neutral-200 bg-white px-6 py-10 text-neutral-600">
                Zurzeit sind hier keine passenden Artikel verfügbar. <Link className="font-bold text-red-700 underline" href="/produkte">Gesamtes Sortiment ansehen</Link>
              </div>
            )}
          </section>
        ))}
        <p className="mt-12 text-xs leading-6 text-neutral-500">
          Preise und Lagerbestände können sich ändern. Massgeblich ist der im Checkout angezeigte Preis.
          Hier werden keine ungeprüften Rabatte oder durchgestrichenen Vergleichspreise beworben.
        </p>
      </section>
    </main>
  );
}
