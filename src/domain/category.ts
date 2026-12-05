export const CATEGORIES = ["iphone", "mac", "accessories"] as const;

export type Category = (typeof CATEGORIES)[number];

export const CATEGORY_NAMES: Record<Category, string> = {
  iphone: "iPhone",
  mac: "Mac",
  accessories: "Аксессуары",
};
