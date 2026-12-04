import React from "react";
import { Document, Page, Text, View, renderToBuffer } from "@react-pdf/renderer";

export type Invoice = { number: string; date: string; seller: string; buyer: string; taxLabel: string; lines: { title: string; quantity: number; total: number }[]; shipping: number; discount: number; tax: number; total: number };
const money = (n: number) => "CHF " + n.toFixed(2);
export async function renderInvoice(invoice: Invoice) {
  const h = React.createElement;
  const line = (value: string) => h(Text, {style:{marginBottom:8}}, value);
  const doc = h(Document, null, h(Page, {size:"A4",style:{padding:42,fontSize:11,fontFamily:"Helvetica"}}, 
    h(View,null,line(invoice.seller),h(Text,{style:{fontSize:24,marginVertical:20}},"Rechnung "+invoice.number),line("Datum: "+invoice.date),line(invoice.buyer),
    ...invoice.lines.map((item,i)=>h(Text,{key:i,style:{marginBottom:8}},item.quantity+" x "+item.title+" — "+money(item.total))),
    line("Versand: "+money(invoice.shipping)),line("Rabatt: "+money(invoice.discount)),line(invoice.taxLabel+": "+money(invoice.tax)),h(Text,{style:{fontSize:16,marginTop:16}},"Gesamtbetrag: "+money(invoice.total)),line("Bezahlt"))));
  return renderToBuffer(doc);
}
