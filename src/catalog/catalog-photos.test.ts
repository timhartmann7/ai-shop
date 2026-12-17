import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { catalog } from "./index";

const publicDir = join(import.meta.dirname, "../../public");

describe("фото каталога", async () => {
  const products = await catalog.all();

  it("в каталоге 23 товара", () => {
    expect(products).toHaveLength(23);
  });

  const cases = products.flatMap((product) =>
    product.colors.map((color) => ({
      name: `${product.id} / ${color.id}`,
      path: product.colorImage(color.id),
      expected: `/products/${product.slug}/${color.id}.webp`,
    })),
  );

  it.each(cases)("есть файл для $name", ({ path, expected }) => {
    expect(path).toBe(expected);
    expect(existsSync(join(publicDir, path)), `нет файла public${path}`).toBe(
      true,
    );
  });
});
