import { notFound } from "next/navigation";
import { catalog } from "@/catalog";
import { ProductDetail } from "./product-detail";

type ProductDetailLoaderProps = {
  params: Promise<{ slug: string }>;
  titleId?: string;
};

/** Находит товар по slug из адреса. Читает params сам, чтобы страница вокруг оставалась общим каркасом. */
export async function ProductDetailLoader({
  params,
  titleId,
}: ProductDetailLoaderProps) {
  const { slug } = await params;
  const product = await catalog.bySlug(slug);
  if (!product) {
    notFound();
  }
  return <ProductDetail product={product} titleId={titleId} />;
}
