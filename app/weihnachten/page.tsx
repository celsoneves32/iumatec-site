import Link from "next/link";
import type { Metadata } from "next";
import {
  ArrowRight, Gift, ShieldCheck, Sparkles, Truck, Star,
  Gamepad2, Laptop, House, Smartphone, Heart, Snowflake,
} from "lucide-react";
import ProductCard from "@/components/ProductCard";
import { approvedChristmasOffer, hasConfiguredChristmasOffers } from "@/lib/weihnachtenPromotionGuard";
import type { Product } from "@/lib/supabaseCatalog";
import { getChristmasProducts } from "@/lib/christmasCatalog";
import christmasCandidates from "@/config/weihnachtenDealCandidates2026.json";

export const metadata: Metadata = {
  title: "Weihnachten 2026 – Geschenkideen & Technik",
  description: "Weihnachtszauber bei IUMATEC Schweiz: Technikgeschenke, Gaming, Smart Home und Geschenkideen für jedes Budget.",
};
export const revalidate = 300;

// Read-only gift-guide shortlist. The old supplier feed is NOT used for prices
// or promotional labels. Three SKUs stay excluded due to duplicate identity or
// conflicting historical stock evidence; product data comes from the live catalog.
const excludedGiftSkus = new Set([
  "PC DE ZU TA KM5221WBKB-SWI",
  "PC HP ZU TASTATUR 18H24AA",
  "VI LO WEBCAM C920 REFRESH",
]);
const giftShortlist = christmasCandidates.products
  .filter(p => !excludedGiftSkus.has(p.sku))
  .map(p => ({ sku: p.sku, merchandiseId: p.merchandiseId }));
const giftBySku = new Map(giftShortlist.map(p => [p.sku, p.merchandiseId]));
const giftOrder = new Map(giftShortlist.map((p, index) => [p.sku, index]));
// Five verified-to-exist Shopify variants to feature, NOT approved markdowns.
const highlightedGiftSkus = [
  "TA LO MK270",
  "VI LO WEBCAM C925E",
  "SMA KH PH TAH6506BK/00",
  "VI LO C920S",
  "SMA KH URB PALO ALTO BLK",
] as const;
const highlightedGiftSet = new Set<string>(highlightedGiftSkus);

const budgets = [
  { title: "Unter CHF 50", subtitle: "Kleine Überraschungen, grosse Freude", min: 1, max: 49.99 },
  { title: "CHF 50 bis 100", subtitle: "Geschenke, die begeistern", min: 50, max: 100 },
  { title: "CHF 100 bis 200", subtitle: "Für besondere Weihnachtsmomente", min: 100.01, max: 200 },
  { title: "Ab CHF 200", subtitle: "Besondere Technik-Highlights", min: 200.01, max: 5000 },
] as const;

const categories = [
  { title: "Für Gamer", subtitle: "Gaming-Technik und Zubehör", value: "PC-Komponenten", subcategory: "Grafikkarten", icon: Gamepad2 },
  { title: "Für Home Office", subtitle: "Clever arbeiten und schenken", value: "Office & Business", subcategory: undefined, icon: Laptop },
  { title: "Für Smart Home Fans", subtitle: "Smarte Ideen fürs Zuhause", value: "Smart Home", subcategory: undefined, icon: House },
  { title: "Für Mobile Fans", subtitle: "Technik für unterwegs", value: "Mobile", subcategory: undefined, icon: Smartphone },
] as const;

function asCard(product: Product) {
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

function isReady(product: Product): boolean {
  return Boolean(product.slug && product.title && product.image &&
    (product.merchandiseId || product.shopifyVariantId) &&
    Number.isFinite(Number(product.price)) && product.price > 0 &&
    Number(product.stockQty || 0) > 0 && product.inStock !== false);
}

function unique(products: Product[], count: number): Product[] {
  const keys = new Set<string>();
  return products.filter((p) => {
    const key = String(p.sku || p.slug || "").trim();
    if (!isReady(p) || !key || keys.has(key)) return false;
    keys.add(key);
    return true;
  }).slice(0, count);
}

async function safeProducts(filters: { minPrice?: number; maxPrice?: number }, limit = 8) {
  try {
    const products = await getChristmasProducts(filters, limit);
    return unique(products, 6);
  } catch (error) {
    console.error("IUMATEC Weihnachten – catalog query failed", error);
    return [] as Product[];
  }
}

function FestiveStars() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      <span className="absolute left-[8%] top-[15%] text-2xl text-[#e9c982]/80 motion-safe:animate-pulse">✦</span>
      <span className="absolute right-[18%] top-[19%] text-4xl text-[#e9c982]/70 motion-safe:animate-pulse">✧</span>
      <span className="absolute right-[9%] bottom-[20%] text-2xl text-[#e9c982]/80 motion-safe:animate-pulse">✦</span>
      <span className="absolute left-[42%] bottom-[12%] text-xl text-[#f4d8a1]/60">✧</span>
      <div className="absolute -left-24 top-0 h-80 w-80 rounded-full bg-[#a91225]/30 blur-[90px]" />
      <div className="absolute -right-20 top-0 h-96 w-96 rounded-full bg-[#b38b45]/20 blur-[100px]" />
      <div className="absolute bottom-0 left-1/4 h-40 w-96 rounded-full bg-[#bb1f32]/15 blur-[85px]" />
    </div>
  );
}

function SectionTitle({ eyebrow, title, description }: { eyebrow: string; title: string; description: string }) {
  return (
    <div className="mb-7">
      <p className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-[0.18em] text-[#a91f32]">
        <Sparkles size={15} /> {eyebrow}
      </p>
      <h2 className="mt-2 text-3xl font-black tracking-tight text-neutral-950 sm:text-4xl">{title}</h2>
      <p className="mt-3 max-w-3xl leading-7 text-neutral-600">{description}</p>
    </div>
  );
}

function Products({ products }: { products: Product[] }) {
  if (!products.length) {
    return <p className="rounded-2xl bg-white px-6 py-7 text-neutral-600">
      Zurzeit sind hier keine passenden Artikel verfügbar. <Link href="/produkte" className="font-bold text-[#a91f32] underline">Zum gesamten Sortiment</Link>
    </p>;
  }
  return <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
    {products.map(p => <ProductCard key={p.sku || p.slug} product={asCard(p)} />)}
  </div>;
}

export default async function WeihnachtenPage() {
  // Five small catalog queries instead of nine; category navigation links remain.
  const [budgetProducts, giftCandidates] = await Promise.all([
    Promise.all(budgets.map(b => safeProducts({ minPrice: b.min, maxPrice: b.max }))),
    getChristmasProducts({ skus: giftShortlist.map(p => p.sku) }, 24).catch((error) => {
      console.error("IUMATEC Weihnachten – gift shortlist unavailable", error);
      return [] as Product[];
    }),
  ]);
  const giftProducts = unique(giftCandidates.filter(p =>
    giftBySku.get(p.sku) === (p.merchandiseId || p.shopifyVariantId) &&
    Boolean(p.sku && p.image && Number(p.stockQty || 0) > 0),
  ), 24).sort((a, b) => {
    return (giftOrder.get(a.sku) ?? 999) - (giftOrder.get(b.sku) ?? 999);
  });
  const highlightedGifts = highlightedGiftSkus.flatMap(sku => {
    const found = giftProducts.find(p => p.sku === sku);
    return found ? [found] : [];
  });
  const otherGifts = giftProducts.filter(p => !highlightedGiftSet.has(p.sku));
  const possibleOffers = hasConfiguredChristmasOffers()
    ? [...giftProducts, ...budgetProducts.flat()]
    : [];
  const seenOffers = new Set<string>();
  const verifiedOffers = possibleOffers.flatMap((product) => {
    const offer = approvedChristmasOffer({
      sku: product.sku,
      merchandiseId: product.merchandiseId || product.shopifyVariantId,
      price: product.price,
    });
    if (!offer || !isReady(product) || seenOffers.has(product.sku)) return [];
    seenOffers.add(product.sku);
    return [{ product, offer }];
  }).slice(0, 12);
  return (
    <main className="min-h-screen bg-[#faf7f3]">
      <section className="relative overflow-hidden bg-[#182d26] text-white">
        <FestiveStars />
        <div className="relative mx-auto max-w-7xl px-5 py-20 sm:py-28">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#e7c780]/40 bg-white/5 px-4 py-2 text-xs font-black uppercase tracking-[0.18em] text-[#e7c780]">
            <Snowflake size={15} /> Weihnachtszauber 2026 <Sparkles size={15} />
          </div>
          <div className="mt-7 max-w-4xl">
            <p className="mb-4 text-sm font-bold tracking-[0.17em] text-[#e8c984]">FÜR KLEINE UND GROSSE GLÜCKSMOMENTE</p>
            <h1 className="text-5xl font-black leading-[1.07] tracking-tight sm:text-7xl">
              Technik schenken.<br />
              <span className="text-[#e7c780]">Freude teilen.</span>
            </h1>
            <p className="mt-7 max-w-2xl text-lg leading-8 text-white/85">
              Die Magie von Weihnachten steckt in den kleinen Momenten.
              Entdecke Technikgeschenke für Familie, Freunde und dich selbst – für jedes Budget.
            </p>
          </div>
          <div className="mt-10 flex flex-wrap gap-3">
            <a href="#geschenkfavoriten" className="inline-flex items-center gap-2 rounded-xl bg-[#e1ba76] px-6 py-4 font-black text-[#182d26] transition hover:bg-[#f2d394]">
              Weihnachtsgeschenke entdecken <ArrowRight size={18} />
            </a>
            <a href="#technikfans" className="inline-flex items-center gap-2 rounded-xl border border-white/40 bg-white/5 px-6 py-4 font-bold text-white transition hover:bg-white/15">
              Für Technikfans <ArrowRight size={17} />
            </a>
          </div>
          <div className="mt-14 flex flex-wrap gap-x-8 gap-y-3 text-sm text-white/80">
            <span className="inline-flex items-center gap-2"><Truck size={18} /> Lieferung in die Schweiz</span>
            <span className="inline-flex items-center gap-2"><ShieldCheck size={18} /> Sicherer Checkout</span>
            <span className="inline-flex items-center gap-2"><Gift size={18} /> Ideen für jedes Budget</span>
          </div>
        </div>
        <div className="h-2 bg-gradient-to-r from-[#9d1727] via-[#d9b36a] to-[#9d1727]" />
      </section>

      <section id="geschenkfavoriten" className="mx-auto max-w-7xl scroll-mt-24 px-5 pt-14 sm:pt-20">
        <SectionTitle
          eyebrow="Unsere Geschenkfavoriten"
          title="Technikgeschenke für Weihnachten 2026"
          description="Eine handverlesene Auswahl aus unserem Schweizer Sortiment – mit aktuellen Katalogpreisen und direktem Weg zum sicheren Checkout. Keine ungeprüften Rabatte."
        />
        {highlightedGifts.length > 0 && (
          <div className="mb-10">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-xl font-black text-[#182d26] sm:text-2xl">5 Geschenk-Highlights</h3>
              <span className="rounded-full border border-[#d6b471] bg-[#fff9ed] px-3 py-1 text-xs font-bold text-[#78531d]">
                Aktuelle Shoppreise · keine ungeprüften Rabatte
              </span>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
              {highlightedGifts.map(p => <ProductCard key={p.sku} product={asCard(p)} />)}
            </div>
          </div>
        )}
        {giftProducts.length ? (
          otherGifts.length ? <Products products={otherGifts} /> : null
        ) : (
          <div className="rounded-2xl border border-[#ecd9c0] bg-white p-7">
            <p className="font-semibold text-neutral-800">Entdecke weitere Geschenkideen aus unserem Sortiment.</p>
            <Link href="/produkte" className="mt-3 inline-flex items-center gap-2 font-bold text-[#a91f32]">
              Alle verfügbaren Produkte ansehen <ArrowRight size={17} />
            </Link>
          </div>
        )}
        <p className="mt-6 text-sm leading-6 text-neutral-600">
          Standardversand CHF 9.90, kostenlos ab CHF 99 Warenwert. Für Sperrgut können
          besondere Versandkosten gelten. Lieferzeiten und Verfügbarkeit im Checkout prüfen.
        </p>
      </section>

      <section className="mx-auto max-w-7xl px-5 py-14 sm:py-20" id="geschenkideen">
        <SectionTitle eyebrow="Unsere Weihnachtswelt" title="Magische Geschenkideen für jedes Budget"
          description="Ob kleine Überraschung oder grosses Technik-Highlight – finde die passende Idee für deine Liebsten." />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {budgets.map((b, i) => <a key={b.title} href={["#budget-0","#budget-1","#budget-2","#budget-3"][i]}
            className="group relative overflow-hidden rounded-3xl border border-[#ecd9c0] bg-white p-6 shadow-sm transition hover:-translate-y-1 hover:border-[#c9a15f] hover:shadow-lg">
            <span className="absolute -right-4 -top-5 text-7xl text-[#a91f32]/10">✦</span>
            <Gift size={31} className="text-[#a91f32]" />
            <h3 className="mt-6 text-xl font-black text-neutral-950">{b.title}</h3>
            <p className="mt-2 text-sm text-neutral-600">{b.subtitle}</p>
            <span className="mt-6 inline-flex items-center gap-2 text-sm font-black text-[#a91f32]">Geschenke entdecken <ArrowRight size={16} /></span>
          </a>)}
        </div>
      </section>

      <section className="bg-[#a91f32] text-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-5 py-10 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-widest text-[#f3d9a1]"><Star size={15} /> Ein bisschen Weihnachtsmagie</p>
            <h2 className="mt-2 text-2xl font-black sm:text-3xl">Die schönsten Geschenke kommen von Herzen.</h2>
            <p className="mt-2 text-white/80">Und manchmal steckt darin genau die Technik, die noch gefehlt hat.</p>
          </div>
          <Heart size={55} className="shrink-0 text-[#f2d394]" />
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-5 pb-12 pt-6 sm:pb-20">
        {budgets.map((b, i) => (
          <section key={b.title} id={"budget-"+i} className="scroll-mt-24 pt-16">
            <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs font-black uppercase tracking-widest text-[#a91f32]">Geschenkideen · IUMATEC Schweiz</p>
                <h2 className="mt-2 text-2xl font-black text-neutral-950 sm:text-3xl">{b.title}</h2>
                <p className="mt-1 text-neutral-600">{b.subtitle}</p>
              </div>
              <Link href="/produkte" className="inline-flex items-center gap-2 text-sm font-bold text-[#a91f32]">Alle Produkte <ArrowRight size={16} /></Link>
            </div>
            <Products products={budgetProducts[i]} />
          </section>
        ))}
      </section>

      {verifiedOffers.length > 0 && (
        <section className="bg-[#fff0e8] py-14">
          <div className="mx-auto max-w-7xl px-5">
            <SectionTitle eyebrow="Geprüfte Weihnachtsangebote"
              title="Weihnachtspreise mit geprüften Rabatten"
              description="Nur Angebote mit bestätigter Preishistorie, geprüfter Marge und verifiziertem Checkout." />
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {verifiedOffers.map(({ product, offer }) => (
                <div key={product.sku} className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#a91f32] px-4 py-2 text-sm font-bold text-white">
                    <span>Weihnachtsangebot −{offer.percent}%</span>
                    <span className="text-xs text-white/85">Statt CHF {offer.previousPrice.toFixed(2)}</span>
                  </div>
                  <ProductCard product={asCard(product)} />
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      <section id="technikfans" className="bg-white py-16 sm:py-20">
        <div className="mx-auto max-w-7xl px-5">
          <SectionTitle eyebrow="Für jeden Geschmack" title="Geschenke für jeden Technik-Typ"
            description="Gaming, Home Office, Smart Home oder Mobile: Hier findet jeder Technikfan sein Weihnachtsgeschenk." />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {categories.map(c => {
              const Icon = c.icon;
              return <Link key={c.value} href={"/produkte?category="+encodeURIComponent(c.value)+(c.subcategory ? "&subcategory="+encodeURIComponent(c.subcategory) : "")}
                className="rounded-2xl border border-neutral-200 bg-[#faf7f3] p-5 transition hover:border-[#a91f32] hover:shadow-md">
                <Icon size={28} className="text-[#a91f32]" />
                <h3 className="mt-4 font-black text-neutral-900">{c.title}</h3>
                <p className="mt-2 text-sm text-neutral-600">{c.subtitle}</p>
                <span className="mt-4 inline-flex items-center gap-2 text-sm font-bold text-[#a91f32]">Entdecken <ArrowRight size={14} /></span>
              </Link>;
            })}
          </div>
          <p className="mt-6 text-sm text-neutral-600">
            Mehr Technikgeschenke findest du direkt in den Kategorien.
          </p>
        </div>
      </section>

      <section className="bg-[#182d26] px-5 py-16 text-center text-white">
        <div className="mx-auto max-w-3xl">
          <Sparkles className="mx-auto text-[#e7c780]" size={32} />
          <h2 className="mt-5 text-3xl font-black sm:text-4xl">Mach Weihnachten noch ein bisschen magischer.</h2>
          <p className="mt-4 leading-7 text-white/80">Entdecke Technik, die Freude macht – mit transparenten Preisen und sicherem Checkout bei IUMATEC Schweiz.</p>
          <Link href="/produkte" className="mt-7 inline-flex items-center gap-2 rounded-xl bg-[#e1ba76] px-7 py-4 font-black text-[#182d26] transition hover:bg-[#f2d394]">
            Jetzt Geschenkideen finden <ArrowRight size={17} />
          </Link>
        </div>
      </section>
      <div className="mx-auto max-w-7xl px-5 py-8 text-xs leading-6 text-neutral-500">
        Preise und Verfügbarkeit können sich ändern. Massgeblich ist der im Checkout angezeigte Preis.
        Es werden keine ungeprüften Rabatte oder durchgestrichenen Vergleichspreise beworben.
      </div>
    </main>
  );
}
