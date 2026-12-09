# CMS Example dependency hardening

Reviewed `main` at `9c2a1af780daaaf9df2a2be65a4802940d2eb7fe` and verified code commit `6f29c34fb6e72e50d2f487066be8a3b45cd3317c`. The example site provides a CMS frontend and Studio using Vinext, React, and Cloudflare development tooling. Verification ran with Node.js 26.13.1 against the locally started CMS backend.

| ID | Priority | Area | Finding and action | Status |
| --- | --- | --- | --- | --- |
| CMSX-01 | P1 | Build dependency | Update the affected cross-spawn lock resolution within its existing major line. | Fixed |
| CMSX-02 | P2 | Build dependency | Update the affected minimatch lock resolution. | Fixed |
| CMSX-03 | P2 | Build dependency | Update the affected Terser lock resolution. | Fixed |
| CMSX-04 | P1 | Cloudflare tooling | Align the Vite plugin, Wrangler, and Workers types on compatible releases that resolve the WebSocket dependency alert. | Fixed |

The runtime dependencies, frontend and Studio contracts, CMS API integration, storage formats and configuration remain compatible. No deployments or performance improvements are claimed. The Drupal-free CMS example uses its existing local CMS test fixture and does not require a coordinated release.

| Command | Result |
| --- | --- |
| `npm audit --json` | Before: 7 affected package entries, including 1 critical and 4 high. |
| `npm run check` | After: dependency-security tests, lint, type checks, seeded local CMS integration, production build, HTML and bindings checks, auth and unit boundaries passed. The audit reported zero vulnerabilities. |
| `git diff --check` | Passed. |
