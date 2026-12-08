# Supabase MCP Lockdown & Repo Secret Hygiene Report

**Date:** 2026-12-04  
**Target Staging Project Ref:** `impwuikkkzjagpqmnuhp` (`spider-staging`)  
**Active MCP Config File:** `C:\Users\emara\.gemini\config\plugins\supabase\mcp_config.json`

---

## 1. Summary: Before vs. After

| Dimension | Before Lockdown | After Lockdown |
| :--- | :--- | :--- |
| **Project Scope** | Account-wide (ALL projects in org, including `axkhrfkrdhdzmvgqmukw`) | Single project only: `project_ref=impwuikkkzjagpqmnuhp` (`spider-staging`) |
| **Write Access** | Full read/write (`apply_migration`, `execute_sql` DML/DDL, edge function deploy, branching) | **Read-only (`read_only=true`)** — Postgres rejects writes with `ERROR 25006` |
| **Enabled Features** | All default feature groups (account, database, branching, functions, development, docs, debugging, storage, notebooks) | **`database,docs,debugging`** only (verified read-only) |
| **Other MCP Servers** | `figma_figma`, `vercel-plugin_vercel` | Untouched |
| **OAuth Token File** | `C:\Users\emara\.gemini\antigravity\mcp_oauth_tokens.json` — not present | Not present (OAuth handled by Antigravity plugin auth store) |

---

## 2. Findings Table

| Item | Status | Evidence (Command & Masked Output) |
| :--- | :---: | :--- |
| **Active MCP Config Discovery** | **PASS** | `Get-ChildItem C:\Users\emara\.gemini -Recurse -Depth 3 -Filter "*mcp*.json"` -> Active configs: `plugins\supabase\mcp_config.json` (207 B), `plugins\figma\mcp_config.json` (176 B), `plugins\vercel-plugin\mcp_config.json` (92 B). Global `mcp_config.json` files are `0 B`. Workspace `.agents/` does not exist. |
| **OAuth Token File Existence Check** | **PASS** | `Get-ChildItem C:\Users\emara\.gemini -Recurse -Depth 2 -Filter "*oauth*"` -> No `mcp_oauth_tokens.json` found. (No token file was opened or read.) |
| **Read-Only Query on Staging (`Step 5.1`)** | **PASS** | `supabase_mcp.execute_sql`: `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name;` -> Returned 14 staging `public` tables/views (`admin_audit_log`, `coupon_redemptions`, `orders`, `product_reviews`, `product_variant_availability`, `product_variants`, `products`, `profiles`, `spider_product_categories`, `spider_store_coupons`, `spider_store_settings`, `spider_store_shipping_areas`, `stock_alert_settings`, `stock_alerts`). |
| **Write Probe Rejected (`Step 5.2`)** | **PASS** | `supabase_mcp.execute_sql`: `create temporary table mcp_readonly_probe(x int);` -> Rejected: `ERROR: 25006: cannot execute CREATE TABLE in a read-only transaction`. |
| **Multi-Project Access Blocked (`Step 5.3`)** | **PASS** | `supabase_mcp.list_projects` -> Rejected: `{"error":{"name":"Error","message":"tool not found"}}`. Account-level tools removed; `axkhrfkrdhdzmvgqmukw` unreachable. |
| **Debugging Feature Confirmed Read-Only** | **PASS** | `supabase_mcp.search_docs` (`MCP server features debugging read_only`) -> Confirmed `debugging` exposes only `get_logs` and `get_advisors`. |
| **Figma & Vercel Config Auto-Approve Check** | **PASS** (plugin files) / **NOT VERIFIED** (IDE UI) | Read `figma/mcp_config.json`, `figma/mcp.json`, `vercel-plugin/mcp_config.json`, `vercel-plugin/mcp.json`: zero auto-approve / always-allow rules. `C:\Users\emara\.gemini\config\config.json` blocked by system protection boundary (`Permission denied`). |
| **Git Tracking of `.agents/` & `mcp_config.json`** | **PASS** (not tracked) / **FAIL** (not gitignored) | `git ls-files .agents/ "*mcp_config*" "*mcp.json*"` -> empty (0 tracked). `.gitignore` does not explicitly ignore `.agents/`, `*mcp_config.json`, or `mcp_oauth_tokens.json` (proposed addition below; not applied without approval). |
| **Tracked Repo Secret Scan (`Step 6`)** | **PASS** | `git grep -n -I -E "sb_secret_\|service_role\|SUPABASE_ACCESS_TOKEN\|SUPABASE_SERVICE_ROLE\|eyJhbGciOi[A-Za-z0-9_-]{15,}"` -> 0 real secrets or JWTs. Matches are only defensive checks (`runtime-config.ts:34,42`, `generate-store-config.mjs:20,28`), fake test fixtures (`integration-contracts.spec.ts:111,144,146` — `sb_secret_[MASKED]`), env lookups (`load-tests/env.mjs:29`, `notify-stock-alert/index.ts:41`), SQL `REVOKE`/`GRANT`, and docs. |
| **Staging Guard in `load-tests/env.mjs`** | **PASS** | `load-tests/env.mjs:23-54`: reads `SUPABASE_SERVICE_ROLE_KEY` from env/`.env.staging` (gitignored), refuses to run unless `url.includes(stagingRef)` and refuses if `prodRef && url.includes(prodRef)`. |
| **Staging Guard in `tests/security/helpers.mjs`** | **FAIL** | `tests/security/helpers.mjs:3-27`: does not use `service_role` (uses `SUPABASE_ANON_KEY` + admin login), **but lacks any `STAGING_PROJECT_REF` / production-URL guard**. Running it against a production URL with admin creds would mutate `spider_store_settings` (`run-security-tests.mjs:36-50`). Proposed guard below (not applied). |

---

## 3. Exact Masked MCP Config: Before and After

File: `C:\Users\emara\.gemini\config\plugins\supabase\mcp_config.json`  
*(No tokens, API keys, or passwords exist in this file; authentication uses hosted OAuth 2.1.)*

### Before
```json
{
  "mcpServers": {
    "mcp": {
      "serverUrl": "https://mcp.supabase.com/mcp",
      "headers": {
        "X-Source-Name": "antigravity-plugin",
        "X-Source-Version": "0.1.17"
      }
    }
  }
}
```

### After
```json
{
  "mcpServers": {
    "mcp": {
      "serverUrl": "https://mcp.supabase.com/mcp?project_ref=impwuikkkzjagpqmnuhp&read_only=true&features=database,docs,debugging",
      "headers": {
        "X-Source-Name": "antigravity-plugin",
        "X-Source-Version": "0.1.17"
      }
    }
  }
}
```

### Proposed Additions (Not Applied — Approve Before Editing)

**A. `.gitignore` addition:**
```gitignore
# Agent MCP configs & OAuth token caches
.agents/
*mcp_config.json
mcp_oauth_tokens.json
```

**B. Proposed staging guard for `tests/security/helpers.mjs` (inside `loadStagingEnv()`):**
```js
const stagingRef = process.env.STAGING_PROJECT_REF?.trim();
const prodRef = process.env.PROD_PROJECT_REF?.trim();
if (!stagingRef || !url.includes(stagingRef)) {
  console.error('REFUSING TO RUN: SUPABASE_URL must match STAGING_PROJECT_REF.');
  process.exit(1);
}
if (prodRef && url.includes(prodRef)) {
  console.error('REFUSING TO RUN: SUPABASE_URL matches PROD_PROJECT_REF.');
  process.exit(1);
}
```

---

## 4. Everything You Must Do Manually (and Where)

1. **Revoke Old Account-Wide Supabase OAuth Grants / Access Tokens:**
   - Go to **Supabase Dashboard -> Account Preferences -> Authorized Apps** (and **Access Tokens**).
   - Revoke any old account-wide MCP OAuth authorization or classic Personal Access Token that is no longer needed; keep only the newly scoped authorization (or create a scoped PAT limited to `spider-staging` if using CLI/CI).
2. **Rotate `service_role` Key if Ever Shared:**
   - If the staging or production `service_role` key was ever pasted into a chat, log, or shared document, rotate it in **Supabase Dashboard -> Project Settings -> API**.
3. **Check Antigravity UI Permission / Auto-Approve Settings (`NOT VERIFIED`):**
   - Open Antigravity Settings -> Permissions / MCP Tool Approvals and confirm no wildcard `mcp(*)` or `mcp(vercel/*)` / `mcp(figma/*)` auto-approve rules exist.
4. **Re-Verify After Future Supabase Plugin Updates:**
   - Because the locked-down URL lives inside `C:\Users\emara\.gemini\config\plugins\supabase\mcp_config.json`, updating the Supabase plugin (`0.1.17` -> newer) may reset `serverUrl` back to `https://mcp.supabase.com/mcp`. Re-check it after any plugin update.
5. **Audit Vercel & Figma MCP Permissions:**
   - `vercel-plugin_vercel` still has full read/write deployment, env-var, domain, and firewall tools on your connected Vercel account. Disable or scope it when working on client production projects if not needed.
6. **Production Supabase Dashboard Checklist:**
   - Confirm **Confirm email = ON**, **Custom SMTP**, **Site URL / Redirect URLs**, **Leaked Password Protection**, **CAPTCHA**, and **Daily Backups / PITR** in your production Supabase dashboard before client handover.

---

## 5. Remaining Risks (Ordered by Severity)

1. **High — Plugin Update Overwrite Risk:** Updating the Antigravity `supabase` plugin can overwrite `C:\Users\emara\.gemini\config\plugins\supabase\mcp_config.json` and silently restore account-wide read/write access.
2. **Medium — `vercel-plugin_vercel` Full Account Access:** The Vercel MCP remains connected with broad write tools (deployments, env vars, domains, firewall) without project scoping.
3. **Medium — Missing Staging Guard in `tests/security/helpers.mjs`:** Running `tests/security/run-security-tests.mjs` with wrong env vars could overwrite `spider_store_settings` on a non-staging project.
4. **Low — Global IDE Auto-Approve Settings `NOT VERIFIED`:** `C:\Users\emara\.gemini\config\config.json` could not be inspected due to system protection boundaries; must be verified manually in Antigravity UI.
5. **Low — `.gitignore` Missing `.agents/` & `*mcp_config.json`:** Neither exists in the repo today, but adding them prevents accidental future commits.

---

## 6. What This Agent Can and Can No Longer Do Against Your Database

### What This Agent CAN Still Do (on `spider-staging` / `impwuikkkzjagpqmnuhp` ONLY)
- Run read-only `SELECT` queries against `spider-staging` (`execute_sql`).
- Inspect schema metadata: list tables, extensions, and migrations.
- Search official Supabase documentation (`search_docs`).
- Read service logs and Security/Performance Advisors (`query_logs`, `get_advisors`, `get_issues`) on `spider-staging`.

### What This Agent CAN NO LONGER Do
- **Cannot see or touch any other Supabase project** (including `axkhrfkrdhdzmvgqmukw` or any future client production project).
- **Cannot write, alter, drop, or create anything** in Postgres (`INSERT`, `UPDATE`, `DELETE`, `CREATE TABLE`, `ALTER`, `DROP`, `apply_migration` are all blocked at the server/transaction level).
- **Cannot create, pause, restore, or delete projects or branches.**
- **Cannot deploy Edge Functions or manage Edge Function secrets.**
- **Cannot fetch project API keys (`get_publishable_keys`) or manage organization settings.**
