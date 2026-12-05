import { catalog } from "@/catalog";
import { Hero } from "@/components/hero";
import { ProductSection } from "@/components/product-section";
import { CATEGORIES } from "@/domain/category";

export default async function HomePage() {
  const sections = await Promise.all(
    CATEGORIES.map(async (category) => ({
      category,
      products: await catalog.byCategory(category),
    })),
  );
  const featured = sections[0].products[0];

  return (
    <>
      <Hero featured={featured} />
      {sections.map(({ category, products }) => (
        <ProductSection
          key={category}
          category={category}
          products={products}
        />
      ))}
    </>
  );
}
