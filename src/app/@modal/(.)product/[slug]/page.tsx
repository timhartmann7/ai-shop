import { Suspense } from "react";
import { catalog } from "@/catalog";
import { Modal } from "@/components/modal";
import { ProductDetailLoader } from "@/components/product-detail-loader";
import { ProductDetailSkeleton } from "@/components/product-detail-skeleton";

const TITLE_ID = "product-modal-title";

type ProductModalProps = {
  params: Promise<{ slug: string }>;
};

export async function generateStaticParams() {
  const products = await catalog.all();
  return products.map((product) => ({ slug: product.slug }));
}

export default function ProductModal({ params }: ProductModalProps) {
  return (
    <Modal labelledBy={TITLE_ID}>
      <Suspense fallback={<ProductDetailSkeleton />}>
        <ProductDetailLoader params={params} titleId={TITLE_ID} />
      </Suspense>
    </Modal>
  );
}
