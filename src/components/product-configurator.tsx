"use client";

import Image from "next/image";
import { useId, useState } from "react";
import type { ProductColor } from "@/domain/product";
import styles from "./product-configurator.module.css";

type ColorOption = ProductColor & { image: string };

type VariantOption = {
  sku: string;
  label: string;
  price: string;
  inStock: boolean;
};

type ProductConfiguratorProps = {
  productName: string;
  variantLegend: string;
  colors: readonly ColorOption[];
  variants: readonly VariantOption[];
};

/** Выбор цвета и варианта. Данные готовит сервер, здесь только состояние выбора. */
export function ProductConfigurator({
  productName,
  variantLegend,
  colors,
  variants,
}: ProductConfiguratorProps) {
  const groupId = useId();
  const [colorId, setColorId] = useState(colors[0].id);
  const [sku, setSku] = useState(
    (variants.find((option) => option.inStock) ?? variants[0]).sku,
  );
  const color = colors.find((option) => option.id === colorId) ?? colors[0];
  const variant = variants.find((option) => option.sku === sku) ?? variants[0];

  return (
    <>
      <div className={styles.media}>
        <div className={styles.frame}>
          <Image
            key={color.id}
            src={color.image}
            alt={`${productName}, цвет ${color.name}`}
            fill
            sizes="(max-width: 800px) 90vw, 560px"
            loading="eager"
            className={styles.image}
          />
        </div>
      </div>

      <div className={styles.options}>
        <div className={styles.summary} aria-live="polite">
          <p className={styles.price}>{variant.price}</p>
          <p className={variant.inStock ? styles.inStock : styles.outOfStock}>
            {variant.inStock ? "В наличии" : "Нет в наличии"}
          </p>
        </div>

        {colors.length > 1 && (
          <fieldset className={styles.group}>
            <legend className={styles.legend}>
              Цвет · <span className={styles.current}>{color.name}</span>
            </legend>
            <div className={styles.swatches}>
              {colors.map((option) => (
                <label
                  key={option.id}
                  className={styles.swatch}
                  title={`${option.name} (${option.original})`}
                >
                  <input
                    type="radio"
                    name={`${groupId}-color`}
                    value={option.id}
                    checked={option.id === color.id}
                    onChange={() => setColorId(option.id)}
                    className={styles.radio}
                  />
                  <span
                    className={styles.swatchFill}
                    style={{ background: option.hex }}
                  />
                  <span className="visually-hidden">{option.name}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}

        {variants.length > 1 && (
          <fieldset className={styles.group}>
            <legend className={styles.legend}>{variantLegend}</legend>
            <div className={styles.variants}>
              {variants.map((option) => (
                <label key={option.sku} className={styles.variant}>
                  <input
                    type="radio"
                    name={`${groupId}-variant`}
                    value={option.sku}
                    checked={option.sku === variant.sku}
                    onChange={() => setSku(option.sku)}
                    className={styles.radio}
                  />
                  <span className={styles.variantLabel}>
                    {option.label}
                    {!option.inStock && (
                      <span className={styles.variantNote}>Нет в наличии</span>
                    )}
                  </span>
                  <span className={styles.variantPrice}>{option.price}</span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
      </div>
    </>
  );
}
