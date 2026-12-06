import { mariaEnabled } from "./mariadb-client";
import { BlobNotFoundError, BlobPreconditionFailedError, head, put } from "@vercel/blob";
import { revalidatePath, revalidateTag } from "next/cache";
import { getDatabasePublishedCatalog } from "./neon-catalog";
import { catalogSnapshotTarget } from "./published-catalog";

export async function publishCatalogSnapshot() {
  if (process.env.MERLY_SELF_HOSTED === "1") {
    if (!mariaEnabled()) throw new Error("MARIA_CONFIG_MISSING");
    const products = await getDatabasePublishedCatalog();
    if (new Set(products.map(p => p.id)).size !== products.length) throw new Error("CATALOG_SNAPSHOT_INCOMPLETE");
    revalidateTag(catalogSnapshotTarget().tag, { expire: 0 });
    for (const path of ["/", "/catalogo", "/productos", "/productos/[slug]", "/marcas/[slug]", "/mayorista/[slug]", "/sitemap.xml", "/api/catalogo"]) {
      if (path.includes("[")) revalidatePath(path, "page");
      else revalidatePath(path);
    }
    return products.length;
  }

  const target = catalogSnapshotTarget();
  if (mariaEnabled() && !target.qa) throw new Error("MARIA_PUBLICATION_NOT_CERTIFIED");
  if (process.env.VERCEL_ENV === "preview" && !target.qa) throw new Error("PREVIEW_PUBLICATION_NOT_ISOLATED");
  const token = (target.qa ? process.env.MERLY_QA_BLOB_READ_WRITE_TOKEN : process.env.BLOB_READ_WRITE_TOKEN)?.trim();
  if (!token) throw new Error("BLOB_STORAGE_NOT_CONFIGURED");
  for (let attempt = 0; attempt < 3; attempt++) {
    let etag: string | undefined;
    try { etag = (await head(target.url, { token })).etag; }
    catch (error) { if (!(error instanceof BlobNotFoundError)) throw error; }
    const products = await getDatabasePublishedCatalog();
    const total = products.length;
    if (new Set(products.map(p => p.id)).size !== total) throw new Error("CATALOG_SNAPSHOT_INCOMPLETE");
    try {
      await put(target.path, JSON.stringify({ exportedAt: new Date().toISOString(), products }), {
        token, access: "public", contentType: "application/json", addRandomSuffix: false,
        allowOverwrite: Boolean(etag), ...(etag ? { ifMatch: etag } : {}), cacheControlMaxAge: 60,
      });
    } catch (error) { if (error instanceof BlobPreconditionFailedError) continue; throw error; }
    revalidateTag(target.tag, { expire: 0 });
    for (const path of ["/", "/catalogo", "/productos", "/sitemap.xml", "/api/catalogo"]) revalidatePath(path);
    return total;
  }
  throw new Error("CATALOG_PUBLICATION_CONFLICT");
}

export async function synchronizePublishedCatalog() {
  try { await publishCatalogSnapshot(); return null; }
  catch (error) { console.error("Catalog snapshot synchronization failed", error); return "Los cambios se guardaron, pero falta actualizar el catálogo público. Usa Actualizar catálogo público para reintentar."; }
}
