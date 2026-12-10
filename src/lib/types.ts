export type BuildingKind = "house" | "shop" | "tower" | "pavilion";
export type BuildingDesign = {
  kind: BuildingKind;
  color: string;
  roofColor: string;
  accentColor: string;
  floors: number;
  roof: "flat" | "pitched" | "dome";
  decoration: "garden" | "solar" | "chimney" | "none";
  sign: string;
};
export type Building = {
  id: string;
  plot: number;
  owner_id: string | null;
  creator_name: string;
  name: string;
  prompt: string;
  design: BuildingDesign;
  is_demo: boolean;
  created_at: string;
};
export type DesignResult = {
  name: string;
  design: BuildingDesign;
  source: "ai" | "fallback";
};
export type CityEvent = {
  id: string;
  name: string;
  creator: string;
  time: string;
};
