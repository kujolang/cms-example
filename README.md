# Kujo CMS Example

[![Version](https://img.shields.io/badge/version-1.2.0-black)](https://github.com/kujolang/cms-example)
[![built for Kujo](https://img.shields.io/badge/built%20for-Kujo-white.svg)](https://github.com/kujolang/kujo)

CMS Example 1.2.0 supplies the public frontend and Studio for [Kujo CMS 1.2.1](https://github.com/kujolang/cms/releases/tag/v1.2.1). `cms-backend.json` records the tested backend release. The Field Notes theme keeps its separate 1.0.2 manifest version.

Agent-facing code map and targeted verification: [`AGENTS.md`](AGENTS.md).

Dependency security: Vite is pinned to 8.3.5 and React and its Server Components runtime to 19.2.9. The satori override keeps its private fflate dependency on the patched 0.7.5 release. Until upstream ships a braces fix, this repository installs its reviewed, depth-bounded private fork via an npm override. See [`vendor/braces/SECURITY-PATCH.md`](vendor/braces/SECURITY-PATCH.md). `npm run check` runs both fork regression tests and the full dependency audit.

It includes:

- A public editorial frontend at `http://localhost:3000/`
- A stacked article archive at `http://localhost:3000/articles`
- Full article detail routes at `http://localhost:3000/articles/:slug`
- Standalone CMS page routes at `http://localhost:3000/pages/:slug`
- A browser-friendly CMS console at `http://localhost:3000/cms`
- The raw Kujo CMS backend at `http://127.0.0.1:4200/v1`
- An isolated SQLite database in `.data/`

The frontend is a separate application. It only reads published content from the CMS public API; write credentials stay in the local seed script.

This repository is also a portable theme package. [`kujo-theme.json`](kujo-theme.json) declares its entrypoints, templates, assets, settings, compatible CMS contract, content types, menu locations, and distribution metadata. See [`docs/THEME-PACKAGE.md`](docs/THEME-PACKAGE.md) for validation, installation, reuse, and deployment guidance.

The publication includes a consistent site header and footer, a live slide-out search, responsive article archive, configurable Tabler-powered share links, newsletter callouts, and a rich Markdown renderer with syntax-highlighted code and copy controls.

The CMS Studio provides a familiar multi-page administration flow: `/cms` is a dashboard, `/cms/content` is a browse-first, filterable content list, and creation, editing, taxonomies, SEO reporting, social-sharing controls, user management, and registration settings each have dedicated routes. The SEO workspace is paginated and filterable, exposes issue-level content signals and metadata lengths, supports focused quick edits and checkbox-driven bulk updates, and stores optional account attribution for each configured sharing network. Editors can create articles or pages, edit Markdown with a rendered preview, choose an active author, manage status and scheduling, assign taxonomy terms, create custom taxonomies and comma-separated term batches, edit SEO and custom metadata, upload social images, and save revision snapshots before updates. Every menu, select control, and icon is part of the same responsive site kit, with icons supplied by Tabler Icons.

The administration API is authenticated and capability-gated. Users, profiles, roles, approval state, social links, and PBKDF2 password credentials are durable records in the Kujo CMS database. Administrators can create and edit users, approve or reject registrations, suspend accounts, reset passwords, and choose whether public signup is open, approval-based, or closed. Every signed-in user has a self-service `/account` page. Local development demonstrates HTTP-only, SameSite cookies containing bounded, revocable CMS session tokens; hosted deployments can exchange a trusted platform identity for the same core user and capability model. The browser never receives password hashes or the CMS write token. Image uploads are resized and converted to WebP in the browser, then signature-verified and stored through the CMS media library; production deployments can register objects verified by S3, GCS, Azure, R2, or custom storage adapters.

All shipped raster assets use WebP. Public article cards lazy-load images, while above-the-fold and detail images carry explicit dimensions and priority hints.

## Run It

Check out CMS v1.2.1 in `../cms` and run `kennel install` there. Use Node 22.23.5+, 24.22.3+, or 26.13.1+ on the supported release lines, then install this frontend’s dependencies:

```bash
npm ci
```

Start the backend, frontend, and Studio together. This command is idempotent: if either listener is already running, it reports that instead of replacing the logs with an address-in-use error.

```bash
npm run local:start
```

Stop the local backend, frontend, and Studio started by this checkout:

```bash
npm run local:stop
```

Start the CMS backend in the first terminal:

```bash
npm run cms:start
```

Seed five complete articles, two complete pages, their metadata, taxonomy, and image references in a second terminal:

```bash
npm run cms:seed
```

Start the frontend:

```bash
npm run dev
```

Open:

- Frontend: `http://localhost:3000/`
- CMS console: `http://localhost:3000/cms`
- Account signup: `http://localhost:3000/signup`
- User profile: `http://localhost:3000/account`
- Raw backend API: `http://127.0.0.1:4200/v1`

Local CMS Studio demonstration accounts:

- Administrator: `admin@fieldnotes.local` / `fieldnotes-demo`
- Editor: `editor@fieldnotes.local` / `editor-demo`

These accounts are bootstrapped into the local CMS database on first use. Password verification stays in this trusted application adapter, while CMS issues, expires, and revokes the session and returns the effective capability set. Use an appropriate production identity adapter before exposing the studio publicly.

In production, password sign-in is disabled unless `CMS_STUDIO_ALLOW_PASSWORD_LOGIN=true`; the bundled demo accounts are created only in development and denied sign-in in production even if an old database still contains them. Platform identity headers are ignored unless `CMS_PLATFORM_IDENTITY_SECRET` is set to a private value of at least 32 characters and a trusted ingress injects the matching `x-cms-platform-identity-secret` header. That ingress must authenticate the user and strip all client-supplied `oai-authenticated-user-*` and `x-cms-platform-identity-secret` headers before injecting its own. Never expose the shared secret to the browser.

The production-build render tests explicitly enable demo-user login for their own process with `CMS_STUDIO_ALLOW_DEMO_USERS=true`. Never set that test-only flag on a deployed server.

Agent and terminal access mirrors the SEO workspace through the backend API and CLI. With the local backend running, use `npm run cms:seo -- help`, `npm run cms:seo -- report 'readiness=needs_work&limit=25'`, or the documented update and bulk commands. The wrapper reads the local development token without exposing it to browser code.

The AI & automation workspace displays each canonical Ability ID, version, and
definition digest. Read operations execute directly after policy approval;
mutations use the backend's two-step request-bound approval flow and keyed
idempotency receipt. The browser console intentionally does not proxy Ability
execution through its shared bootstrap token, because doing so would erase the
calling agent's principal and weaken approval attribution. Use the CMS
`scripts/cms-ai.sh approve` / `run-approved` workflow or an authenticated Agents
SDK/MCP gateway for execution.

## Configuration

The local defaults assume the sibling Kujo CMS repository is at `../cms` and the `kujo` binary is available on `PATH`.

Override either path when needed:

```bash
CMS_REPO=/path/to/cms KUJO_BIN=/path/to/kujo npm run cms:start
```

The frontend uses `CMS_BASE_URL=http://127.0.0.1:4200` by default. Use a local ignored `.env` or `.dev.vars` for development settings. In production, set `CMS_BASE_URL` as a runtime binding and supply `CMS_API_TOKEN` and any `CMS_PLATFORM_IDENTITY_SECRET` as Worker secrets. Build output contains neither the secret values nor local preview variables.

Local startup generates a private bootstrap token in `.data/cms-api-token`, and the seed script reads the same token. Override `CMS_API_TOKEN` when needed and apply the production hardening guidance in the CMS HOWTO before deployment.

### First-party extension catalog

Set `CMS_EXTENSION_CATALOG_URL` as a Studio runtime variable to the final URL of a
`kujo.cms.catalog/v1` JSON index from a trusted publisher. HTTPS works for hosted
and self-hosted indexes. Loopback HTTP works for local development. If the index
and its assets are served from loopback HTTP, open Studio on the same computer
and use that index origin for its relative asset URLs.

In **Themes** or **Plugins**, choose **Browse catalog** to search by name, feature
description, category, or dependency. Filter by package type, category, and
verification status. The catalog flags newer verified stable releases for
installed packages. Blueprint entries link to their documented setup
procedures. The installed library remains accessible when the index is offline.

For a verified theme or plugin with a release artifact and SHA-256 digest,
download the release and choose **Upload this release**. Studio checks the ZIP
identity and bytes against the selected release before passing the upload to
CMS. Ordinary ZIP uploads remain available under **Installed**. Studio starts
new uploads with activation unchecked. Theme selection and plugin activation
record CMS status. Frontend deployment and external plugin runtime configuration
use their respective operational procedures.

The index endpoint is configured server-side. The adapter reads at most 1 MiB of
JSON and does not follow redirects, send CMS credentials, or download ZIP
artifacts. The browser opens artifact and demo links as explicit user actions.
When hosting Studio, supply the catalog URL as a runtime binding.

### Theme and plugin settings

In **Installed**, open **Settings** for a theme or plugin, edit the admitted
scalar fields, and choose **Save settings**. CMS validates each change against
the package schema. If another operator saves first, reopen **Settings** to
load the latest revision. The editor requires the CMS extension settings
endpoints and the corresponding CMS permission (`admin.settings` for themes
or `admin.plugins` for plugins).

### Blueprint operator

Studio's **Blueprints** page connects to an optional, separate Node service.
The service is disabled until both sides are configured. It reads the ten
bundled profiles and their checked media from a trusted local CMS checkout.
Keep that checkout on a reviewed revision and writable only by its maintainer.
The operator accepts fixed profile IDs and applies to the one configured CMS.

On the host running the operator, set `CMS_BLUEPRINT_CMS_REPO` to the absolute
path of that checkout, and set `CMS_BASE_URL`, an authorized `CMS_API_TOKEN`,
and a distinct random `CMS_BLUEPRINT_OPERATOR_TOKEN`. Supply any additional
environment settings required by the selected blueprint. Start the operator:

```sh
node scripts/blueprint-operator.mjs
```

It binds only to loopback on port 4343 by default. Set
`CMS_BLUEPRINT_OPERATOR_URL=http://127.0.0.1:4343` and the matching
`CMS_BLUEPRINT_OPERATOR_TOKEN` in Studio's runtime configuration for local use.
Keep the token in an ignored local secrets file or a production secret binding.
When Studio runs on another host, use a restricted HTTPS ingress in front of the
operator and set that origin as `CMS_BLUEPRINT_OPERATOR_URL`. Configure the same
`CMS_BASE_URL` origin on both services so Studio cannot send an operation to a
different CMS. Keep the operator's CMS token and local checkout path on its host.

An administrator with full CMS permissions can select a blueprint, preview
dependencies and conflicts, and explicitly confirm publication of demo
content. The operator recalculates the preview before apply. Use the setup
instructions to prepare the exact dependencies first. After an interrupted
apply, review the completed resource IDs and run a fresh preview. Apply creates
missing records through the canonical CMS blueprint installer and preserves
existing content. Edit authored profiles in the trusted checkout.

Run `CMS_REPO=/path/to/cms node --test tests/blueprint-operator.test.mjs` against
a CMS checkout containing the blueprint runtime to exercise native preview and
apply, including stale and conflicting previews.

### Translation Status

Set `CMS_LOCALIZATION_OPERATOR_URL` to the trusted Localization connector
origin for the same CMS. Put it behind authorized ingress for non-loopback
deployments. Studio adds **Translation Status** to the sidebar for eligible
CMS session holders when the active Localization package advertises editorial
status. Select the CMS content type and the translation group key shared by
its variants to review each locale's status. The view uses each editor's
native CMS permission and does not manage or publish the underlying entries.

Run the native fixture after building the pinned Localization ZIP:

```sh
CMS_REPO=/path/to/cms node --import tsx --test tests/localization-workspace.test.mjs
```

## Validate

```bash
npm run check
```

The test harness starts an isolated CMS on an available loopback port, uses a fresh fixture token, checks build outputs for credential values, seeds a
temporary database, builds the application, runs rendered and authentication
regressions, and removes the temporary state. It does not depend on a developer
server or `.data/cms.db`; the sibling `../cms` checkout and a Kujo executable are
required. `npm run check` also runs lint and the dependency audit.

The pinned `@esbuild-kit/core-utils` esbuild override in `package.json` keeps Drizzle Kit's legacy loader off an affected esbuild release. Remove it only after Drizzle Kit drops that loader or supplies a patched compatible version. The Node render tests supply an empty `cloudflare:workers` tracing namespace; the real Cloudflare runtime is unchanged.

The backend repository remains the source of truth for API behavior and its release gate. This example stays in its own repository: the reusable user, role, registration, and API work belongs to the backend repository, while the publication frontend and custom administration interface remain here.

### Included in Studio

Pair this branch with kujolang/cms at 7cc7066 or its compatible successors. Use the editor, SEO and Activity screens directly. The plugin browser omits standalone editions of included features. Existing ZIP installations still have settings, disable and rollback controls. Visitor sharing is separate from the optional Social Publisher service. A fresh CMS seeds an inactive Analytics Connector record. It does not start analytics collection.

- **Content** includes a model designer, typed entry fields, draft pattern files, media selection, cover descriptions, scheduling and preview diagnostics. Native CMS administrators with write access can create models. The editor supports groups and repeaters defined through the API in addition to the eight types offered by the designer.
- **Pages** include a visual editor. Apply changes in the builder, then save in Studio. For a new design, the editor can generate plain fallback copy from the blocks. Handwritten fallback text takes priority. Review the last ten snapshots in Revision history using a native session with CMS write access. Loading one stages content and metadata. It preserves the current URL, author, taxonomy and publication settings until you decide to save.
- **Redirect earlier published slugs** is optional on articles and pages. It resolves earlier published revisions directly to the current public address. Existing routes take priority. Draft-only addresses never become aliases. Bulk rules still belong in Redirect Manager.
- **SEO & sharing** includes a copy and link audit. Each batch compares up to 100 published articles and 100 pages. It excludes noindex records and does not make network requests to links found in copy. Live link probes and sitemap discovery remain separate.
- **Public search** queries the CMS when the panel opens or a search changes. It searches published article and page titles, excerpts and bodies beyond the original first page of results.

### Activity Log workspace

Sign in with a native session and activity.read to view CMS events at /cms/activity. Downloads require activity.export. The default reads a limited set of event fields from the CMS over HTTP. No SQLite access or plugin install is required. To use the optional Activity Log service instead, activate it and configure CMS_ACTIVITY_OPERATOR_URL with its trusted HTTPS origin or a loopback HTTP origin. A configured service failure does not silently switch data sources.

### Optional account privacy choices

With Privacy Manager active and a policy published, set CMS_PRIVACY_OPERATOR_URL to the trusted service origin on the server. Use HTTPS except for loopback development. Account holders can review, save and withdraw optional purposes on /account. The server passes only their native session to the consent endpoint. A stale policy or revision requires a fresh review. This stores account choices. It does not track anonymous visitors or enforce other services' use of consent.

### Analytics and Forms Builder workspaces

Register and activate current pinned Analytics and Forms Builder archives.
Use **Plugins → Settings** to point each installed plugin's `service_url`
at its trusted service. Set the following reporting credentials on the
CMS and connector processes. Studio uses the signed-in user's native CMS
session and needs no connector or reporting credential.

| Plugin | CMS process | Connector process |
| --- | --- | --- |
| Analytics | `CMS_PLUGIN_ANALYTICS_BEARER` | `ANALYTICS_REPORT_BEARER` |
| Forms Builder | `CMS_PLUGIN_FORMS_BUILDER_BEARER` | `FORMS_REPORTING_BEARER` |

A signed-in `admin.plugins` operator can open **Analytics** to choose a date
range, filter by event or campaign, and group counts by day, event, page path,
campaign or referrer. **Forms Builder** lists
configured forms, published state, submission volume, pending review and
failed notifications. Form authoring and review of individual submissions
remain in the protected Forms Builder service. The Studio report receives
only aggregate counts. The sidebar entries follow the enabled CMS abilities.

### Publishing with the expansion Studio

Choose Page in the content editor, open Page Builder, then apply your design
and save the page in Studio. Markdown remains the fallback. Template exports
include the authored content and design, so keep private drafts private.
Import a pattern on a new entry of the same type. Typed fields come from
the selected model. Preview includes an on-demand accessibility review.

Set CMS_NEWSLETTER_SIGNUP_URL to the public HTTPS subscription page of your
Newsletter service, for example https://newsletter.example.org/subscribe.
Leave it unset to show that signup is unavailable. No credentials, fragments
or tracking parameters belong in this setting. Email confirmation runs on
the Newsletter service.

Use Plugins → Review setup for the installed configuration and Check runtime
for connectivity. These have separate meanings. The supplied payment services
still require test credentials.

In Content, choose **Rename a model field** for a custom model with a portable field definition. A native administrator with CMS write access can preview the number of records checked and affected. Apply uses the reviewed digest. Changes to model or entry data require a fresh preview. CMS records the previous entry values in revisions. To reverse the rename, reload models, preview the opposite direction and review the new counts. External templates and integrations need their own updates. This workflow covers top-level keys in models with up to 500 entries and 4 MiB of metadata.

### Scoped administration

Studio separates plugin management (admin.plugins) from theme and connector
management (admin.settings). A plugin runtime probe requires both. Native AI
discovery and connector changes use the signed-in CMS session. Studio does
not share discovery responses between operators. Platform identities without
a native session need full site permission for AI administration. Blueprints
require full site permission. Model changes require a native settings
administrator with cms.write.

### Plugin workspaces

Activate a package and open Settings to manage it. The 50 entries in `lib/live-plugins.ts` use native Studio screens, CMS records, a published-page accessibility check or the package's service. Available actions depend on the package. Studio defaults prefill controls where supported. They do not override provider policy. Check the selected record and version before confirming a write. A queued response means the work was accepted. Check the service for completion before retrying.

The server requires a native session, plugin administration permission and an active installation. Configure these server-only bindings as JSON objects keyed by the exact plugin key. Keep secrets out of browser settings and source control.

- `CMS_STUDIO_OPERATOR_ORIGINS` maps keys to dedicated trusted origins, for example `{"crm":"https://crm.example.org"}`. Use HTTPS or loopback HTTP. Session-backed services receive the operator's native bearer session and enforce their own permissions. Redirects are refused.
- `CMS_STUDIO_OPERATOR_TOKENS` supplies service credentials for forms_builder, newsletter, reviews_testimonials, search, redirect_manager, payments, subscriptions, donations and taxes. Studio restricts these operations to super administrators.
- `CMS_STUDIO_HOST_ORIGINS` and `CMS_STUDIO_HOST_TOKENS` connect backup_restore and popup-builder management to a private operator. For a local Studio, use `http://127.0.0.1:4397`. A remote Worker needs a separately secured, reachable service. Never expose the raw loopback listener publicly.

Run `node scripts/plugin-host.mjs` with an absolute CMS_REPO and a random CMS_HOST_TOKEN of at least 32 characters. For snapshots, provide absolute CMS_DB_PATH and CMS_BACKUP_DIR paths with restricted permissions. Set CMS_HOST_PATH to select a SQLite CLI that supports read-only WAL databases. Verify a snapshot before staging recovery. Recovery writes a new file alongside the configured database and leaves the running database untouched. For promotions, set POPUP_CONFIG to a writable validated configuration file and CMS_ORIGIN to the trusted CMS origin. The public promotion handler listens on loopback port 4316 by default.

The panel filters and exports only the returned, bounded fields. Use the dedicated Forms and Analytics screens for full reports. Disconnected services require configuration before use. Provider credentials, delivery, billing and external execution remain the responsibility of each service.

#### Reading the results

Studio interprets schedules in the operator's browser time zone. The API takes an explicit UTC instant, including milliseconds. Invalid local times during the spring clock change are rejected. Newsletter audience review counts eligible subscribers before scheduling. **Process due deliveries** runs the connected worker for all due jobs, including confirmations. The delivery report separates queue acceptance from verified delivery and bounce events. A zero delivery count alone does not mean a send failed.

Payments shows incomplete, paid, undelivered and pending refund counts. Reconcile a refund using its original request ID. For editorial suggestions, check the source and brief first, then send the matching prompt fingerprint with the reviewed request. Read the returned quotes and open questions before changing a draft. Studio omits sensitive text and limits report fields. Check original sources for the full context.
