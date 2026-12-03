import "server-only";

export function mariaEnabled() { return process.env.MERLY_STORAGE === "mariadb"; }
export function mariaConfigured() { return Boolean(process.env.MERLY_MARIA_TOKEN?.trim() && process.env.MERLY_MARIA_CATALOG_URL?.trim()); }
export type MariaProduct = {
 id:string; brand:string; name:string; description:string|null; presentation:string; category:string;
 ownBrand:boolean; imageUrl:string; salesUnit:string; quoteOnly:boolean; badge:string|null;
 isActive:boolean; isFeatured:boolean; sortOrder:number; updatedAt:string;
 tiers:Array<{min:number;price:number}>;
};
export async function readMariaCatalog():Promise<MariaProduct[]> {
 const token=process.env.MERLY_MARIA_TOKEN?.trim();
 const raw=process.env.MERLY_MARIA_CATALOG_URL?.trim();
 if(!token || !raw) throw new Error("MARIA_CONFIG_MISSING");
 const url=new URL(raw);
 if(url.origin!=="https://datos.merlyimport.com" || url.username || url.password || url.search || url.hash || !/^\/api\/merly_catalog_(qa|prod)\.php$/.test(url.pathname)) throw new Error("MARIA_URL_INVALID");
 const response=await fetch(url,{headers:{"X-Merly-Token":token},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(6000)});
 if(!response.ok) throw new Error("MARIA_HTTP_"+response.status);
 const data=await response.json();
 const environment=url.pathname.endsWith("_qa.php")?"qa":"production";
 if(data.ok!==true || data.storage!=="mariadb" || data.environment!==environment || !Array.isArray(data.products) || data.count!==data.products.length || data.count>5000) throw new Error("MARIA_INVALID_RESPONSE");
 const ids=new Set<string>();
 let count=0;
 for(const p of data.products){
  if(!p || typeof p.id!=="string" || !p.id || ids.has(p.id) || !["brand","name","presentation","category","imageUrl","salesUnit","updatedAt"].every(k=>typeof p[k]==="string") || !["ownBrand","isActive","isFeatured","quoteOnly"].every(k=>typeof p[k]==="boolean") || !Number.isInteger(p.sortOrder) || !Array.isArray(p.tiers)) throw new Error("MARIA_INVALID_PRODUCT");
  ids.add(p.id);
  for(const t of p.tiers){if(!Number.isInteger(t.min)||t.min<=0||!Number.isFinite(t.price)||t.price<0)throw new Error("MARIA_INVALID_TIER");count++;}
 }
 if(count!==data.tierCount) throw new Error("MARIA_INVALID_TIER_COUNT");
 return data.products;
}
