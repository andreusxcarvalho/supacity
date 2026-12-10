import type { Building, BuildingDesign, BuildingKind } from "./types";

export const PALETTE = [
  "#f2ad91",
  "#e9c46a",
  "#91bda2",
  "#97b9d4",
  "#b8a1d1",
  "#efbecd",
];
export const TEMPLATES: Record<BuildingKind, BuildingDesign> = {
  house: {
    kind: "house",
    color: "#f2ad91",
    roofColor: "#be6251",
    accentColor: "#fff0d5",
    floors: 2,
    roof: "pitched",
    decoration: "chimney",
    sign: "HOME SWEET HOME",
  },
  shop: {
    kind: "shop",
    color: "#e9c46a",
    roofColor: "#4f8b77",
    accentColor: "#fff1d7",
    floors: 2,
    roof: "flat",
    decoration: "garden",
    sign: "HELLO, NEIGHBOR",
  },
  tower: {
    kind: "tower",
    color: "#97b9d4",
    roofColor: "#536e8e",
    accentColor: "#e9f3ff",
    floors: 4,
    roof: "flat",
    decoration: "solar",
    sign: "HEAD IN THE CLOUDS",
  },
  pavilion: {
    kind: "pavilion",
    color: "#b8a1d1",
    roofColor: "#82709f",
    accentColor: "#fff0d5",
    floors: 1,
    roof: "dome",
    decoration: "garden",
    sign: "DAYDREAM CLUB",
  },
};
export const PROMPTS = [
  {
    emoji: "🍜",
    label: "A tiny ramen shop",
    prompt:
      "A cozy peach ramen shop with a striped awning and a rooftop garden",
  },
  {
    emoji: "🌿",
    label: "A rooftop jungle",
    prompt:
      "A sage green tower covered in rooftop plants and sunny little windows",
  },
  {
    emoji: "📚",
    label: "A dreamy bookshop",
    prompt:
      "A lilac neighborhood bookshop with a golden roof and a little garden",
  },
  {
    emoji: "☁️",
    label: "A cloud clubhouse",
    prompt:
      "A sky blue pavilion with a round cream roof, a clubhouse for daydreamers",
  },
];
export function designFromPrompt(prompt: string): {
  name: string;
  design: BuildingDesign;
} {
  const text = prompt.toLowerCase();
  const kind: BuildingKind = /tower|skyscraper|high.?rise|hotel/.test(text)
    ? "tower"
    : /pavilion|club|museum|temple|round|dome/.test(text)
      ? "pavilion"
      : /shop|store|cafe|café|ramen|bakery|book|restaurant|coffee/.test(text)
        ? "shop"
        : "house";
  const design = { ...TEMPLATES[kind] };
  const colors: [RegExp, string][] = [
    [/pink|peach|coral/, "#f2ad91"],
    [/yellow|gold|sunny/, "#e9c46a"],
    [/green|sage|jungle/, "#91bda2"],
    [/blue|sky|cloud/, "#97b9d4"],
    [/purple|lilac|lavender/, "#b8a1d1"],
    [/rose|blush/, "#efbecd"],
  ];
  design.color =
    colors.find(([expression]) => expression.test(text))?.[1] ?? design.color;
  if (/garden|plant|green|jungle|flower/.test(text))
    design.decoration = "garden";
  if (/solar|eco/.test(text)) design.decoration = "solar";
  if (/dome|round/.test(text)) design.roof = "dome";
  if (/ramen/.test(text)) design.sign = "MISO HAPPY";
  else if (/book|library/.test(text)) design.sign = "ONE MORE CHAPTER";
  else if (/coffee|cafe|café/.test(text)) design.sign = "LITTLE BREW";
  else if (/bakery|cake/.test(text)) design.sign = "SWEET LITTLE BITES";
  const name = /ramen/.test(text)
    ? "Miso Happy"
    : /book|library/.test(text)
      ? "The Daydream Bookshop"
      : /jungle|garden/.test(text)
        ? "A Little Urban Jungle"
        : /cloud/.test(text)
          ? "The Cloud Club"
          : /coffee|cafe|café/.test(text)
            ? "Little Brew"
            : `The ${kind === "house" ? "Happy Home" : kind === "tower" ? "Skyline Studio" : kind === "shop" ? "Corner Shop" : "Daydream Pavilion"}`;
  return { name, design };
}

// A clearly labeled preview neighborhood while the real city loads or is offline.
export const PREVIEW_BUILDINGS: Building[] = [
  {
    plot: 7,
    name: "Miso Happy",
    design: { ...TEMPLATES.shop, color: "#efa28d", sign: "MISO HAPPY" },
  },
  {
    plot: 8,
    name: "The Greenhouse",
    design: {
      ...TEMPLATES.pavilion,
      color: "#91bda2",
      roofColor: "#5a8b6e",
      roof: "pitched" as const,
    },
  },
  { plot: 10, name: "Cloud Nine", design: { ...TEMPLATES.tower, floors: 4 } },
  {
    plot: 13,
    name: "Daydream Books",
    design: { ...TEMPLATES.shop, color: "#b8a1d1", sign: "DAYDREAM BOOKS" },
  },
  { plot: 16, name: "Peach House", design: { ...TEMPLATES.house } },
  {
    plot: 19,
    name: "Little Brew",
    design: { ...TEMPLATES.shop, color: "#f2d48d", sign: "LITTLE BREW" },
  },
  { plot: 22, name: "The Cloud Club", design: { ...TEMPLATES.pavilion } },
  {
    plot: 28,
    name: "Sunny Side",
    design: { ...TEMPLATES.house, color: "#e7c768", roofColor: "#cf8c48" },
  },
].map((b) => ({
  ...b,
  id: `preview-${b.plot}`,
  owner_id: null,
  creator_name: "SupaCity",
  prompt: "A little inspiration from the starter neighborhood.",
  is_demo: true,
  created_at: new Date("2026-12-10T00:00:00Z").toISOString(),
}));
