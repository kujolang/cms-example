export function isBlueprintId(value: unknown): value is string {
  return typeof value === "string" && /^B(?:0[1-9]|10)$/.test(value);
}

export function isBlueprintRevision(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

export type BlueprintItem = { id: string; name: string; version: string };
export type BlueprintCatalog = { items: BlueprintItem[] };
export type BlueprintPreview = BlueprintItem & {
  revision: string;
  blocked: boolean;
  dependencies: { kind: string; key: string; version: string; required: boolean; status: string }[];
  missingEnvironment: string[];
  rows: { kind: string; identity: string; state: "create" | "unchanged" | "conflict" }[];
  setup: string[];
  validation: string[];
  recovery: string[];
  configuration: { key: string; settings: Record<string, unknown> }[];
};
export type BlueprintApply = { id: string; blocked: boolean; applied: { ref: string; id: number }[] };
