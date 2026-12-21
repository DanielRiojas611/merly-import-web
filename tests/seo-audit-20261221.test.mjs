import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");
test("commercial pages link directly to product detail while preserving quote cart", async () => {
  const home = await read("app/HomeClient.tsx");
  const catalog = await read("app/catalogo/CatalogClient.tsx");
  assert.ok(home.includes("href={productPath(product)}"));
  assert.ok(catalog.includes("href={productPath(product)}"));
  assert.ok(catalog.includes("Agregar a cotización"));
  assert.ok(home.includes('href: "/mayorista/higiene"'));
});
test("filtered catalog is excluded from indexing; campaign retains canonical", async () => {
  const catalog = await read("app/catalogo/page.tsx");
  const campaign = await read("app/tiktok-distribuidores/layout.tsx");
  assert.ok(catalog.includes("generateMetadata"));
  assert.ok(catalog.includes("index: false"));
  assert.ok(campaign.includes('canonical: "/distribuidor"'));
});
test("sitemap no longer reports an arbitrary product update date", async () => {
  const sitemap = await read("app/sitemap.ts");
  assert.ok(!sitemap.includes("2026-08-05"));
  assert.ok(!sitemap.includes("lastModified: modified,\n      changeFrequency"));
});
test("www permanently redirects to the official domain", async () => {
  const config = await read("next.config.ts");
  assert.ok(config.includes('value: "www.merlyimport.com"'));
  assert.ok(config.includes('destination: "https://merlyimport.com/:path*", permanent: true'));
});
