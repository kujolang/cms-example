export type ExtensionAccess = {
  plugins: boolean;
  themes: boolean;
  ai: boolean;
  blueprints: boolean;
  models: boolean;
};

export function extensionAccess(permissions: string[], native: boolean): ExtensionAccess {
  const allows = (key: string) => permissions.some(value => typeof value === "string" &&
    (value === "*" || value === key || (value.endsWith(".*") && key.startsWith(value.slice(0, -1)))));
  const settings = allows("admin.settings");
  return { plugins: allows("admin.plugins"), themes: settings, ai: settings && (native || allows("*")),
    blueprints: allows("*"), models: native && settings && allows("cms.write") };
}

export function canOpenExtension(access: ExtensionAccess | undefined, view: string) {
  switch (view) {
    case "themes": case "plugins": case "ai": case "blueprints": return access?.[view] === true;
    default: return true;
  }
}
