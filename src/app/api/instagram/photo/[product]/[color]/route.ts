import { readFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { catalog } from "@/catalog";

/**
 * Фото товара в JPEG для директа Instagram: каталог хранит WebP, а Meta принимает картинки PNG, JPEG и GIF.
 * Путь к файлу берётся только из каталога — произвольный путь из URL не читается.
 */
export async function GET(
  _request: Request,
  ctx: RouteContext<"/api/instagram/photo/[product]/[color]">,
) {
  const { product: slug, color } = await ctx.params;
  const product = await catalog.bySlug(slug);
  if (!product || !product.colors.some((item) => item.id === color)) {
    return new Response("Not found", { status: 404 });
  }
  const file = join(process.cwd(), "public", product.colorImage(color));
  const jpeg = await sharp(await readFile(file))
    .flatten({ background: "#ffffff" })
    .resize({
      width: 1080,
      height: 1080,
      fit: "inside",
      withoutEnlargement: true,
    })
    .jpeg({ quality: 85 })
    .toBuffer();
  return new Response(new Uint8Array(jpeg), {
    headers: {
      "content-type": "image/jpeg",
      "cache-control": "public, max-age=86400",
    },
  });
}
