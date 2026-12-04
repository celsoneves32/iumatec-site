import React from "react";
import { Document, Page, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { toCents } from "./commercial.mjs";

export type Invoice = {
  number: string;
  orderName: string;
  date: string;
  orderDate: string;
  seller: string[];
  buyer: string[];
  taxesIncluded: boolean;
  taxLines: { rate: number; amount: number }[];
  lines: { title: string; quantity: number; total: number }[];
  shipping: number;
  discount: number;
  tax: number;
  total: number;
};

const money = (amount: number) => "CHF " + amount.toFixed(2);
const date = (value: string) => new Intl.DateTimeFormat("de-CH", {
  timeZone: "Europe/Zurich", dateStyle: "medium",
}).format(new Date(value));

export function invoiceAmountsMatch(invoice: Invoice) {
  const goods = invoice.lines.reduce((sum, item) => sum + toCents(item.total), 0);
  const tax = invoice.taxLines.reduce((sum, line) => sum + toCents(line.amount), 0);
  return tax === toCents(invoice.tax) && goods - toCents(invoice.discount) +
    toCents(invoice.shipping) + (invoice.taxesIncluded ? 0 : tax) === toCents(invoice.total);
}

export async function renderInvoice(invoice: Invoice) {
  if (!invoiceAmountsMatch(invoice)) throw new Error("Unbalanced invoice");
  const h = React.createElement;
  const line = (value: string, key = value) => h(Text, { key, style: { marginBottom: 5 } }, value);
  const doc = h(Document, { title: "Rechnung " + invoice.number, language: "de-CH" },
    h(Page, { size: "A4", style: { padding: 42, fontSize: 11, fontFamily: "Helvetica" } },
      h(View, { wrap: false },
        ...invoice.seller.map((value, i) => line(value, "seller-" + i)),
        h(Text, { style: { fontSize: 24, marginVertical: 18 } }, "Rechnung " + invoice.number),
        line("Rechnungsdatum: " + date(invoice.date)),
        line("Bestellung " + invoice.orderName + " vom " + date(invoice.orderDate)),
        h(Text, { style: { fontSize: 12, marginTop: 10, marginBottom: 5 } }, "Rechnungsadresse"),
        ...invoice.buyer.map((value, i) => line(value, "buyer-" + i))),
      h(View, { style: { marginVertical: 16 } },
        ...invoice.lines.map((item, i) => h(View, {
          key: i, wrap: false, style: { flexDirection: "row", marginBottom: 8 },
        },
        h(Text, { style: { flex: 1, paddingRight: 10 } }, item.quantity + " × " + item.title),
        h(Text, null, money(item.total))))),
      h(View, { wrap: false },
        line("Versand: " + money(invoice.shipping)),
        ...(invoice.discount ? [line("Warenrabatt: −" + money(invoice.discount))] : []),
        ...invoice.taxLines.map((tax, i) => line(
          (invoice.taxesIncluded ? "Enthaltene MWST " : "MWST ") +
          new Intl.NumberFormat("de-CH", { style: "percent", maximumFractionDigits: 3 }).format(tax.rate) +
          ": " + money(tax.amount), "tax-" + i)),
        h(Text, { style: { fontSize: 16, marginTop: 10, marginBottom: 7 } },
          "Gesamtbetrag: " + money(invoice.total)),
        line("Bezahlt")),
      h(Text, {
        fixed: true, style: { position: "absolute", bottom: 22, right: 42, fontSize: 9 },
        render: ({ pageNumber, totalPages }) => pageNumber + " / " + totalPages,
      })));
  return renderToBuffer(doc);
}
