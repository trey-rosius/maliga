export const NEED_CATEGORY_VALUES = [
  "FOOD_SUPPLIES",
  "NUTRITION",
  "EDUCATION",
  "HYGIENE",
  "CONSTRUCTION_REPAIRS",
  "MEDICAL_HEALTH",
  "OTHER",
] as const;

export type NeedCategory = (typeof NEED_CATEGORY_VALUES)[number];

export const NEED_CATEGORIES: Array<{
  value: NeedCategory;
  labelEn: string;
  labelFr: string;
  suggestsAreaPhoto?: boolean;
  isFood?: boolean;
}> = [
  {
    value: "FOOD_SUPPLIES",
    labelEn: "Food Supplies",
    labelFr: "Denrées alimentaires",
    isFood: true,
  },
  {
    value: "NUTRITION",
    labelEn: "Infant Nutrition & Milk",
    labelFr: "Nutrition infantile & Lait",
    isFood: true,
  },
  {
    value: "EDUCATION",
    labelEn: "Education & School Kits",
    labelFr: "Éducation & Kits scolaires",
  },
  {
    value: "HYGIENE",
    labelEn: "Hygiene & Sanitation",
    labelFr: "Hygiène & Assainissement",
  },
  {
    value: "CONSTRUCTION_REPAIRS",
    labelEn: "Construction & Facility Repairs",
    labelFr: "Travaux & Réparations",
    suggestsAreaPhoto: true,
  },
  {
    value: "MEDICAL_HEALTH",
    labelEn: "Medical & Health",
    labelFr: "Santé & Soins médicaux",
  },
  {
    value: "OTHER",
    labelEn: "Other",
    labelFr: "Autre",
    suggestsAreaPhoto: true,
  },
];

export function formatNeedCategory(category: string, isFr = false): string {
  const found = NEED_CATEGORIES.find((c) => c.value === category);
  if (found) return isFr ? found.labelFr : found.labelEn;
  return category.replaceAll("_", " ");
}

export function isFoodNeedCategory(category: string): boolean {
  return category === "FOOD_SUPPLIES" || category === "NUTRITION";
}

export function suggestsAreaPhoto(category: string): boolean {
  return category === "CONSTRUCTION_REPAIRS" || category === "OTHER";
}
