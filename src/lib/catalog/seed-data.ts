/**
 * Defaults every new organization receives. The database seeds them through
 * public.seed_organization_defaults; tests/db/catalog.test.ts keeps both equal.
 * Prices and markups are placeholders: item names start with "EDIT ·".
 */
export const SEED_COST_CODES = [
  { code: "01-000", name: "General Conditions" },
  { code: "02-000", name: "Demolition" },
  { code: "06-200", name: "Trim & Baseboard" },
  { code: "09-300", name: "Tile" },
  { code: "09-600", name: "Underlayment & Floor Prep" },
  { code: "09-640", name: "Wood Flooring" },
  { code: "09-650", name: "Resilient Flooring" },
] as const;

export type SeedCatalogItem = {
  name: string;
  description: string;
  costType: "material" | "labor";
  unit: "sqft" | "lf" | "box";
  unitCostCents: number;
  markupBp: number;
  costCode: (typeof SEED_COST_CODES)[number]["code"];
  coverageSqftPerUnit: number | null;
};

export const SEED_CATALOG_ITEMS: readonly SeedCatalogItem[] = [
  { name: "EDIT · LVP material", description: "Luxury vinyl plank flooring (23.64 sq ft per box)", costType: "material", unit: "box", unitCostCents: 5900, markupBp: 3000, costCode: "09-650", coverageSqftPerUnit: 23.64 },
  { name: "EDIT · LVP install labor", description: "Install luxury vinyl plank flooring", costType: "labor", unit: "sqft", unitCostCents: 200, markupBp: 5000, costCode: "09-650", coverageSqftPerUnit: null },
  { name: "EDIT · Hardwood material", description: "Hardwood flooring", costType: "material", unit: "sqft", unitCostCents: 550, markupBp: 3000, costCode: "09-640", coverageSqftPerUnit: null },
  { name: "EDIT · Hardwood install labor", description: "Install hardwood flooring", costType: "labor", unit: "sqft", unitCostCents: 400, markupBp: 5000, costCode: "09-640", coverageSqftPerUnit: null },
  { name: "EDIT · Tile material", description: "Floor tile", costType: "material", unit: "sqft", unitCostCents: 350, markupBp: 3000, costCode: "09-300", coverageSqftPerUnit: null },
  { name: "EDIT · Tile install labor", description: "Install floor tile", costType: "labor", unit: "sqft", unitCostCents: 600, markupBp: 5000, costCode: "09-300", coverageSqftPerUnit: null },
  { name: "EDIT · Underlayment", description: "Flooring underlayment", costType: "material", unit: "sqft", unitCostCents: 40, markupBp: 3000, costCode: "09-600", coverageSqftPerUnit: null },
  { name: "EDIT · Demo existing floor", description: "Remove existing flooring", costType: "labor", unit: "sqft", unitCostCents: 150, markupBp: 5000, costCode: "02-000", coverageSqftPerUnit: null },
  { name: "EDIT · Baseboard install", description: "Install baseboard", costType: "labor", unit: "lf", unitCostCents: 175, markupBp: 5000, costCode: "06-200", coverageSqftPerUnit: null },
];
