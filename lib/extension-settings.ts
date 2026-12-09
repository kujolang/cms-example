export type SettingsKind = "plugin" | "theme";
export type SettingValue = string | number | boolean;
type FieldType = "string" | "integer" | "number" | "boolean";

export type SettingsField = {
  key: string;
  type: FieldType;
  label: string;
  min?: number;
  max?: number;
  maxLength?: number;
  choices?: SettingValue[];
};

export type ExtensionSettings = {
  revision: string;
  fields: SettingsField[];
  values: Record<string, SettingValue>;
};

const maxFields = 64;
const maxStringLength = 1024;

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function safeKey(key: string) {
  const separated = key.replace(/([a-z0-9])([A-Z])/g, "$1_$2");
  return /^[a-z][a-z0-9_-]{0,63}$/i.test(key) &&
    !/password|passphrase|secret|token|credential|private|bearer|authorization|api[-_]?key|signing[-_]?key/i.test(separated) &&
    !/(^|[-_])(key|auth|url|uri|host|endpoint|origin|address|path|headers?|dsn|webhook|proxy|destination|constructor|prototype)([-_]|$)/i.test(separated);
}

function settingValue(value: unknown): value is SettingValue {
  return typeof value === "boolean" ||
    (typeof value === "string" && value.length <= maxStringLength) ||
    (typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER);
}

function revisionToken(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{8,128}$/.test(value);
}

export function extensionSettingsPath(kind: unknown, id: unknown) {
  if (kind !== "plugin" && kind !== "theme") return null;
  const parsed = typeof id === "string" && /^[1-9]\d{0,15}$/.test(id) ? Number(id) : id;
  return typeof parsed === "number" && Number.isSafeInteger(parsed) && parsed > 0
    ? `/v1/extensions/settings/${kind}/${parsed}`
    : null;
}

export function settingsUpdate(input: unknown) {
  if (!record(input) || !revisionToken(input.expected_revision) || !record(input.settings)) return null;
  const entries = Object.entries(input.settings);
  if (!entries.length || entries.length > maxFields ||
      entries.some(([key, value]) => !safeKey(key) || !settingValue(value))) return null;
  return { expected_revision: input.expected_revision, settings: input.settings };
}

function matchesType(value: unknown, type: FieldType): value is SettingValue {
  if (!settingValue(value)) return false;
  if (type === "integer") return Number.isSafeInteger(value);
  return typeof value === type;
}

function readField(value: unknown): SettingsField | null {
  if (!record(value) || typeof value.key !== "string" || !safeKey(value.key) ||
      typeof value.label !== "string" || !value.label.trim() || value.label.length > 128 ||
      Object.hasOwn(value, "default") || Object.hasOwn(value, "format") || "writeOnly" in value || "readOnly" in value ||
      value.secret === true || value.sensitive === true) return null;
  const { key, type, label, min, max, maxLength, choices } = value;
  if (type !== "string" && type !== "integer" && type !== "number" && type !== "boolean") return null;
  const field: SettingsField = { key, type, label };
  if (maxLength !== undefined) {
    if (type !== "string" || typeof maxLength !== "number" || !Number.isInteger(maxLength) ||
        maxLength < 0 || maxLength > maxStringLength) return null;
    field.maxLength = maxLength;
  }
  if (min !== undefined || max !== undefined) {
    if (type !== "integer" && type !== "number") return null;
    if (typeof min === "number" && matchesType(min, type)) field.min = min;
    else if (min !== undefined) return null;
    if (typeof max === "number" && matchesType(max, type)) field.max = max;
    else if (max !== undefined) return null;
    if (field.min !== undefined && field.max !== undefined && field.min > field.max) return null;
  }
  if (choices !== undefined) {
    if (!Array.isArray(choices) || !choices.length || choices.length > maxFields ||
        !choices.every((choice) => matchesType(choice, type)) || new Set(choices).size !== choices.length) return null;
    field.choices = choices;
  }
  return field;
}

export function readExtensionSettings(value: unknown): ExtensionSettings | null {
  if (!record(value) || !revisionToken(value.revision) || !Array.isArray(value.fields) ||
      value.fields.length > maxFields || !record(value.values)) return null;
  const fields: SettingsField[] = [];
  const values: Record<string, SettingValue> = {};
  const seen = new Set<string>();
  for (const input of value.fields) {
    const field = readField(input);
    if (!field) continue;
    if (seen.has(field.key)) return null;
    seen.add(field.key);
    fields.push(field);
    const stored = value.values[field.key];
    if (Object.hasOwn(value.values, field.key) && matchesType(stored, field.type)) values[field.key] = stored;
  }
  return { revision: value.revision, fields, values };
}
