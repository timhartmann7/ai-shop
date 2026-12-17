import { tool } from "ai";
import { z } from "zod";
import type { Catalog } from "@/catalog/catalog";

export type ShowProductPhotoOutput =
  | {
      ok: true;
      productId: string;
      name: string;
      colorId: string;
      colorName: string;
      imageUrl: string;
      /** Страница товара на сайте. */
      href: string;
      /** Цена в формате витрины: самая низкая среди вариантов. */
      price: string;
      /** У товара несколько вариантов с разной ценой — витрина пишет «от». */
      priceFrom: boolean;
      inStock: boolean;
    }
  | {
      ok: false;
      error: string;
      availableColors?: { id: string; name: string }[];
    };

/** Показывает клиенту карточку товара с фото в цвете. Название, цвет, цену и путь к фото берёт из каталога. */
export function showProductPhotoTool(catalog: Catalog) {
  return tool({
    description:
      "Показать клиенту карточку товара: фото в выбранном цвете, название и цену. Передавай id товара и id цвета из каталога.",
    inputSchema: z.object({
      productId: z
        .string()
        .describe("id товара из каталога, например macbook-air-13"),
      colorId: z.string().describe("id цвета этого товара, например sky-blue"),
    }),
    execute: async ({
      productId,
      colorId,
    }): Promise<ShowProductPhotoOutput> => {
      const products = await catalog.all();
      const product = products.find((item) => item.id === productId);
      if (!product) {
        return {
          ok: false,
          error: `В каталоге нет товара с id «${productId}».`,
        };
      }
      const color = product.colors.find((item) => item.id === colorId);
      if (!color) {
        return {
          ok: false,
          error: `У товара «${product.name}» нет цвета с id «${colorId}».`,
          availableColors: product.colors.map(({ id, name }) => ({ id, name })),
        };
      }
      const price = product.startingPrice();
      return {
        ok: true,
        productId: product.id,
        name: product.name,
        colorId: color.id,
        colorName: color.name,
        imageUrl: product.colorImage(color.id),
        href: `/product/${product.slug}`,
        price: price.format(),
        priceFrom: product.variants.some(
          (variant) => variant.price.cents !== price.cents,
        ),
        inStock: product.isAvailable(),
      };
    },
  });
}
