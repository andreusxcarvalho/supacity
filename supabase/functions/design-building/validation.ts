export const kinds = ["house", "shop", "tower", "pavilion"] as const;
export const roofs = ["flat", "pitched", "dome"] as const;
export const decorations = ["garden", "solar", "chimney", "none"] as const;

export type Design = {
  kind: typeof kinds[number];
  color: string;
  roofColor: string;
  accentColor: string;
  floors: number;
  roof: typeof roofs[number];
  decoration: typeof decorations[number];
  sign: string;
};

export const responseSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    name: { type: "string" },
    design: {
      type: "object",
      additionalProperties: false,
      properties: {
        kind: { type: "string", enum: kinds },
        color: { type: "string" },
        roofColor: { type: "string" },
        accentColor: { type: "string" },
        floors: { type: "integer", enum: [1, 2, 3, 4, 5] },
        roof: { type: "string", enum: roofs },
        decoration: { type: "string", enum: decorations },
        sign: { type: "string" },
      },
      required: ["kind", "color", "roofColor", "accentColor", "floors", "roof", "decoration", "sign"],
    },
  },
  required: ["name", "design"],
} as const;

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const hasExactKeys = (value: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(value).length === keys.length && keys.every((key) => Object.hasOwn(value, key));
const codePointLength = (value: string) => Array.from(value).length;
const safeText = (value: unknown, minimum: number, maximum: number): value is string =>
  typeof value === "string" && codePointLength(value.trim()) >= minimum &&
  codePointLength(value) <= maximum && !/[\u0000-\u001f\u007f-\u009f]/u.test(value);
const isColor = (value: unknown): value is string =>
  typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value);

export function parsePrompt(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const prompt = value.trim();
  return codePointLength(prompt) >= 3 && codePointLength(prompt) <= 300 && !prompt.includes("\u0000")
    ? prompt
    : null;
}

export function isDesign(value: unknown): value is Design {
  if (!isObject(value) || !hasExactKeys(value, responseSchema.properties.design.required)) return false;
  return kinds.includes(value.kind as Design["kind"]) &&
    isColor(value.color) && isColor(value.roofColor) && isColor(value.accentColor) &&
    typeof value.floors === "number" && Number.isInteger(value.floors) && value.floors >= 1 && value.floors <= 5 &&
    roofs.includes(value.roof as Design["roof"]) &&
    decorations.includes(value.decoration as Design["decoration"]) && safeText(value.sign, 0, 18);
}

export function parseGeneratedBuilding(value: unknown): { name: string; design: Design } | null {
  if (!isObject(value) || !hasExactKeys(value, ["name", "design"]) ||
    !safeText(value.name, 1, 60) || !isDesign(value.design)) return null;
  return { name: value.name.trim(), design: value.design };
}
