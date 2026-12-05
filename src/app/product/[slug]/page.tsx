import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { catalog } from "@/catalog";
import { ProductDetailLoader } from "@/components/product-detail-loader";
import { ProductDetailSkeleton } from "@/components/product-detail-skeleton";
import styles from "./page.module.css";

type ProductPageProps = {
  params: Promise<{ slug: string }>;
};

export async function generateStaticParams() {
  const products = await catalog.all();
  return products.map((product) => ({ slug: product.slug }));
}

export async function generateMetadata({
  params,
}: ProductPageProps): Promise<Metadata> {
  const { slug } = await params;
  const product = await catalog.bySlug(slug);
  return product ? { title: product.name, description: product.tagline } : {};
}

export default function ProductPage({ params }: ProductPageProps) {
  return (
    <div className={styles.page}>
      <Link href="/" className={styles.back}>
        ← Все товары
      </Link>
      <div className={styles.panel}>
        <Suspense fallback={<ProductDetailSkeleton />}>
          <ProductDetailLoader params={params} />
        </Suspense>
      </div>
    </div>
  );
}
