import { sites } from "@openai/sites-vite-plugin";
import vinext from "vinext";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { defineConfig, loadEnv } from "vite";
import hostingConfig from "./.openai/hosting.json" with { type: "json" };

const SITE_CREATOR_PLACEHOLDER_DATABASE_ID =
  "00000000-0000-4000-8000-000000000000";

const { d1, r2 } = hostingConfig;

const runtimeBindingNames = [
  "CMS_BASE_URL",
  "CMS_EXTENSION_CATALOG_URL",
  "CMS_BLUEPRINT_OPERATOR_URL",
  "CMS_BLUEPRINT_OPERATOR_TOKEN",
  "CMS_ACTIVITY_OPERATOR_URL",
  "CMS_LOCALIZATION_OPERATOR_URL",
  "CMS_STUDIO_OPERATOR_ORIGINS",
  "CMS_STUDIO_OPERATOR_TOKENS",
  "CMS_STUDIO_HOST_ORIGINS",
  "CMS_STUDIO_HOST_TOKENS",
  "CMS_API_TOKEN",
  "CMS_PLATFORM_IDENTITY_SECRET",
  "CMS_STUDIO_ALLOW_PASSWORD_LOGIN",
];

function localBindingNames() {
  const environment = process.env.CLOUDFLARE_ENV;
  const files = [...(environment && /^[a-z0-9_-]+$/i.test(environment) ? [`.dev.vars.${environment}`] : []), ".dev.vars"];
  const explicitFile = files.find((file) => existsSync(file));
  const values = explicitFile
    ? parseEnv(readFileSync(explicitFile, "utf8"))
    : loadEnv(environment ?? "development", process.cwd(), "CMS_");
  return runtimeBindingNames.filter((name) => Boolean(values[name]));
}

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === "seatbelt";

const localBindingConfig = {
  main: "./worker/index.ts",
  compatibility_flags: ["nodejs_compat", "nodejs_compat_populate_process_env"],
  d1_databases: d1
    ? [
        {
          binding: d1,
          database_name: "site-creator-d1",
          database_id: SITE_CREATOR_PLACEHOLDER_DATABASE_ID,
        },
      ]
    : [],
  r2_buckets: r2
    ? [
        {
          binding: r2,
          bucket_name: "site-creator-r2",
        },
      ]
    : [],
};

export default defineConfig(async ({ command, isPreview }) => {
  // Keep Wrangler and Miniflare state project-local. These are non-secret tool
  // settings; application environment belongs in ignored `.env*` files.
  process.env.WRANGLER_WRITE_LOGS ??= "false";
  process.env.WRANGLER_LOG_PATH ??= ".wrangler/logs";
  process.env.MINIFLARE_REGISTRY_PATH ??= ".wrangler/registry";

  // Wrangler snapshots its log path while the Cloudflare plugin is imported.
  const { cloudflare } = await import("@cloudflare/vite-plugin");

  return {
    server: isCodexSeatbeltSandbox
      ? { watch: { useFsEvents: false, usePolling: true } }
      : undefined,
    plugins: [
      vinext(),
      sites(),
      cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        config: {
          ...localBindingConfig,
          // Exclude local secrets from generated deployment artifacts and preview files.
          secrets: { required: command === "serve" && !isPreview ? localBindingNames() : [] },
        },
      }),
    ],
  };
});
