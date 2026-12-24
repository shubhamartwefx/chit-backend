# Saina Chit Funds — Permission Matrix

Reference for role-based and permission-level access control in `chit-backend`.

## Permission naming

Format: `{resource}:{action}` where `action` is `read` or `write`.

Platform tier markers: `platform:super_admin:editor`, `platform:super_admin:manager`, `*`.

## Role models

| Role | Internal value | Auth URL slug(s) | Permission model |
|------|----------------|------------------|------------------|
| Super Admin | `super_admin` | `super-admin` | Tier: `full` (`*`), `manager`, or `editor` |
| Branch Store | `branch_store` | `branch-store`, `admin` (FE alias) | Assignable subset from Super Admin |
| Agent | `agent` | `agent` | Fixed default set on creation |
| Bidder | `bidder` | `bidder` | Fixed default set on creation |

## Super Admin tiers

| Tier | Marker | Can create branch store users | Can create super admin staff |
|------|--------|------------------------------|------------------------------|
| Full | `*` | Yes | Yes |
| Manager | `platform:super_admin:manager` | Yes | No |
| Editor | `platform:super_admin:editor` | No | No |

Hierarchy: `*` > manager > editor (manager satisfies editor-level checks).

## Privacy permissions (super-admin add-ons)

| Permission | Description |
|------------|-------------|
| `privacy:reveal` | Reveal unmasked sensitive user data (currently full Aadhaar) via `POST /super-admin/users/:userId/reveal`. Every attempt is audited. |

Not part of any tier bundle: `*` holds it implicitly; manager/editor staff receive it only through `PATCH /super-admin/staff/:userId/permissions` (callable by `*` only, whitelist `SUPER_ADMIN_GRANTABLE`). Grants apply on the staff member's next token refresh; revocations apply immediately because the reveal service re-checks stored permissions.

## Domain permission catalog

| Permission | Description |
|------------|-------------|
| `branches:read` | View branch data |
| `branches:write` | Create/update branches |
| `agents:read` | View agents |
| `agents:write` | Create/update agents |
| `bidders:read` | View bidders |
| `bidders:write` | Create/update bidders |
| `chits:read` | View chits |
| `chits:write` | Create/update chits |
| `reports:read` | View reports |
| `notifications:read` | View notifications |
| `notifications:write` | Send notifications |

## Default permission sets

### Agent (auto-assigned)

- `agents:read`, `bidders:read`, `bidders:write`, `chits:read`, `chits:write`, `reports:read`

### Bidder (auto-assigned)

- `chits:read`, `reports:read`

`notifications:*` remain in the domain catalog / branch assignable set but are **not** auto-granted until a notifications module ships.

## Route permission registry

Defined in [`src/config/rbac/route-permissions.ts`](../src/config/rbac/route-permissions.ts).

| Route | Required (any of) |
|-------|-------------------|
| `POST /super-admin/branch-stores` | `platform:super_admin:manager`, `*` |
| `GET /super-admin/branch-stores` | `platform:super_admin:editor`, `platform:super_admin:manager`, `*` |
| `POST /super-admin/agents` | `platform:super_admin:manager`, `*` |
| `GET /super-admin/agents` | editor, manager, or `*` |
| `POST /super-admin/bidders` | manager or `*` |
| `GET /super-admin/bidders` | editor, manager, or `*` |
| `POST /super-admin/staff` | `*` only |
| `PATCH /super-admin/staff/:userId/permissions` | `*` only |
| `POST /super-admin/users/:userId/reveal` | `privacy:reveal`, `*` |
| `GET /super-admin/staff` | manager or `*` |
| `GET /branch-store/agents` | `agents:read` |
| `GET /branch-store/bidders` | `bidders:read` |
| `POST /branch-store/bidders` | `bidders:write` |
| `POST /branch-store/bidders/:id/block` | `bidders:write` |
| `POST /branch-store/bidders/:id/unblock` | `bidders:write` |
| `GET /agent/bidders` | `bidders:read` |
| `POST /agent/bidders` | `bidders:write` |
| `POST /agent/bidders/:id/block` | `bidders:write` |
| `POST /agent/bidders/:id/unblock` | `bidders:write` |
| `GET /agent/subscriptions` | _(agent role only)_ |
| `GET /agent/subscriptions/current` | _(agent role only)_ |
| `POST /agent/subscriptions/create-order` | _(agent role only)_ |
| `POST /agent/subscriptions/confirm` | _(agent role only)_ |
| `GET /agent/invoices` | _(agent role only)_ |
| `GET /agent/invoices/:id` | _(agent role only)_ |
| `POST /bidder/chits/:id/join` | `chits:read` |
| `GET /bidder/reports` | `reports:read` |
| `GET /bidder/subscription-plans` | `chits:read` |
| `GET /bidder/subscriptions` | _(bidder role only)_ |
| `GET /bidder/subscriptions/current` | _(bidder role only)_ |
| `POST /bidder/subscriptions/create-order` | _(bidder role only)_ |
| `POST /bidder/subscriptions/confirm` | _(bidder role only)_ |
| `GET /bidder/invoices` | _(bidder role only)_ |
| `GET /bidder/invoices/:id` | _(bidder role only)_ |
| `GET /chits` | `chits:read` |
| `GET /chits/summary` | `chits:read` |
| `GET /chits/:id` | `chits:read` |
| `POST /chits` | `chits:write` |
| `PATCH /chits/:id` | `chits:write` |
| `DELETE /chits/:id` | `chits:write` |
| `POST /chits/:id/members` | `chits:write` |
| `PATCH /chits/:id/members/:bidderId` | `chits:write` |
| `DELETE /chits/:id/members/:bidderId` | `chits:write` |
| `POST /chits/:id/members/:bidderId/transfer` | `chits:write` |
| `GET /chits/:id/installments` | `chits:read` |
| `POST /chits/:id/installments` | `chits:write` |
| `GET /chits/:id/auction-rounds` | `chits:read` |
| `POST /chits/:id/auction-rounds` | `chits:write` |
| `GET /chits/:id/auction-rounds/:roundId` | `chits:read` |
| `POST /chits/:id/auction-rounds/:roundId/bids` | `chits:read` (bidder role) |
| `POST /chits/:id/auction-rounds/:roundId/close` | `chits:write` |
| `GET /reports/overview` | `reports:read` |
| `GET /directory/search` | _(agent, bidder, branch_store roles; see below)_ |
| `GET /directory/bidders/:id/reports` | _(agent, branch_store roles)_ |
| `POST /super-admin/users/:userId/block` | `platform:super_admin:manager`, `*` |
| `POST /super-admin/users/:userId/unblock` | `platform:super_admin:manager`, `*` |

Deprecated aliases `/super-admin/admins` use the same rules as `/branch-stores`.

**Provisioning:** Branch store accounts are **Super Admin only** (`POST /super-admin/branch-stores`). Agent and bidder may self-signup; SA and peer operators may also create bidders. Branch assignable permissions include full domain set (`chits:*`, `bidders:*`, etc.).

**Account block:** Platform can block branch/agent/bidder. Operators can block/unblock only bidders they **created** (`createdBy`). List endpoints support `status=blocked`.

**Runaway auto-block:** When an agent, branch store, or Super Admin reports a chit member with reason `amount_take_and_runaway` (`POST …/members/:bidderId/reports`, or updating a report’s reason to that value), the bidder’s user account is set to `blocked` with a fixed status reason and all refresh sessions are revoked — same helper as Super Admin block. Auto-block does **not** require `createdBy`. Unblock stays unchanged: Super Admin anywhere; agent/branch only if they created that bidder.

**Manual check (opaque URLs + runaway block):**

1. Agent/Branch/Admin: open BidderList → BidderDetails (or home → ChitDetail). Browser URL query uses an opaque token; Network tab still calls APIs with Mongo ObjectIds; page loads.
2. Tamper the query token → detail page shows a friendly empty/error state (no garbage API id).
3. Report a bidder with “Amount take and Runaway” → user `status=blocked`, sessions revoked; reporter may see a “account blocked” toast. The bidder can still log in and sees a locked Home with support contacts; other bidder modules redirect home. Writes still return `403 ACCOUNT_BLOCKED`.
4. Report with any other reason → no auto-block.
5. Unblock as creating agent / Super Admin still works; a non-creator agent still cannot unblock.

Frontends: set `NEXT_PUBLIC_URL_ID_SECRET` (see App.chits-fund / chits.artwefx `.env.local.example`).

Chit routes at `/api/v1/chits`: **read** allows `super_admin`, `branch_store`, `agent`, and `bidder`; **write** allows the first three only. **Peer ownership:** agents → own chits (`agentId`); branch stores → own chits (`branchStoreId`, no agent required); bidders → chits where they are in `members[]`; super admin → all (create requires `agentId` **or** `branchStoreId`).

**Directory search** (`/api/v1/directory`) powers the "Search Bidder / Agent" pages:

- `GET /directory/search?q=&role=` — exact lookup only: a 10-digit phone (optional `+91`), a display id (`BD-XXXX-XXXX` / `AG-XXXX-XXXX`, the last 8 hex chars of the Mongo id) or a 24-hex ObjectId. Anything else is `400`. Agents may search `bidder`, bidders may search `agent`, branch stores both; a `role` outside that set is `403`. Platform-wide, excludes the caller, max 10 results, rate limited to 60 requests / 15 min per user. Items: `{ id, name, phone, countryCode, role, status, reportCount? }` — `reportCount` (bidders only) counts reports across all non-deleted chits.
- `GET /directory/bidders/:id/reports` — platform-wide reports on a bidder, newest first: `{ bidderId, total, items: [{ reason, note, chitCode, createdAt }] }`. Reporter identity is not returned.

**Blocked accounts:** Branch / Super Admin stay locked out at login/refresh (`403 ACCOUNT_BLOCKED`). Blocked **agents and bidders** may log in and refresh; mutating routes still use `rejectIfBlocked` → `ACCOUNT_BLOCKED`. The agent FE shows a locked Dashboard with the super-admin reason, keeps Profile available, and denies other modules. The bidder FE shows a locked Home with customer care / email and denies other modules.

## Middleware

1. `authenticate` — valid JWT required
2. `authorize(...roles)` — role must match module
3. `authorizePermission(...perms)` — ALL permissions required (AND)
4. `authorizeAnyPermission(...perms)` — ANY permission required (OR)
5. `authorizeIf(fn)` — custom predicate over JWT permissions

## Adding new endpoints

1. Add permission string to `src/config/constants/permissions.ts` if new resource/action
2. Register route in `src/config/rbac/route-permissions.ts`
3. Apply `authorizePermission` or `authorizeIf` on the route
4. Update this document

## FE compatibility notes

- Auth slug `admin` remains valid and maps to `branch_store`
- JWT `role` value is now `branch_store` (not `admin`) — FE may need to accept both when reading cookies
- `redirectTo` paths unchanged: `/admin-dashboard/index` for branch store users

## Migration

Run once after deploy:

```bash
npm run migrate:branch-store
npm run migrate:agent-chits-write
```

`migrate:agent-chits-write` grants `chits:write` to existing agent users created before that permission was added to `AGENT_DEFAULT`.

Renames existing MongoDB users with `role: 'admin'` to `role: 'branch_store'`.
