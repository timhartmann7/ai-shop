import styles from "./product-detail-skeleton.module.css";

export function ProductDetailSkeleton() {
  return (
    <div className={styles.skeleton} aria-busy="true" aria-label="Загрузка">
      <div className={styles.media} />
      <div className={styles.lines}>
        <div className={styles.line} />
        <div className={styles.line} />
        <div className={styles.line} />
      </div>
    </div>
  );
}
