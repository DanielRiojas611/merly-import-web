
import { neon } from "@neondatabase/serverless";

export const accounts = ["Efectivo","Banco","Yape","Plin","Otros"] as const;
export const channels = ["WhatsApp","Facebook","TikTok","Instagram","Web","Presencial","Otros"] as const;
export const categories = ["Publicidad digital","Producción audiovisual","Marketing","Tecnología","Personal","Logística","Almacenamiento","Servicios básicos","Administrativos","Financieros","Empaquetado","Otros"] as const;
export function financeSql() {
  const url = process.env.FINANCE_DATABASE_URL?.trim();
  if (!url) throw new Error("FINANCE_NOT_CONFIGURED");
  return neon(url);
}
export function financeToday() {
  return new Intl.DateTimeFormat("en-CA",{timeZone:"America/Lima",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
}
export function dateValue(v: unknown): string {
  if(typeof v!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(v) || v<"2000-01-01" || v>"2099-12-31") throw new Error("INVALID_DATE");
  const d=new Date(v+"T00:00:00Z");
  if(!Number.isFinite(d.getTime()) || d.toISOString().slice(0,10)!==v) throw new Error("INVALID_DATE");
  return v;
}
export function moneyValue(v: unknown, zero=false): string {
  if(typeof v!=="string" || !/^\d{1,12}(\.\d{1,2})?$/.test(v) || (!zero && Number(v)<=0)) throw new Error("INVALID_AMOUNT");
  return v;
}
export function stringValue(v: unknown,max=250,required=false): string {
  if(v==null && !required) return "";
  if(typeof v!=="string" || v.trim().length>max || (required&&!v.trim())) throw new Error("INVALID_TEXT");
  return v.trim();
}
export function enumValue(v: unknown, values: readonly string[]) {
  if(typeof v!=="string" || !values.includes(v)) throw new Error("INVALID_OPTION");
  return v;
}
export function uuidValue(v: unknown) {
  if(typeof v!=="string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)) throw new Error("INVALID_ID");
  return v;
}
