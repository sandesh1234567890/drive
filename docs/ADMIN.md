# Admin panel

Web operations console for VIO CITY. It is served by the Express API, so there is
no separate deployment.

- **URL:** `https://uber-backend-6y2q.onrender.com/admin/`
- **Local:** `http://localhost:4000/admin/` when the backend runs locally
- **Files:** `public/admin/index.html` (single page, vanilla HTML/CSS/JS)
- **API:** `routes/admin.routes.js` -> `controllers/admin.controller.js`,
  `controllers/settlement.controller.js`

## Login

| Field | Value |
|---|---|
| Email | `admin@viocity.app` |
| Password | `viopass` |

The panel has a **Use demo login** button that fills these values. Change the
password before giving the panel to anyone outside the core team.

Admins are stored in the `admin` collection (`models/admin.model.js`). Create or
reset one:

```powershell
# local, with MONGO_* env vars set
npm run seed:admin        # reads ADMIN_EMAIL / ADMIN_PASSWORD
```

Or let the server create the first admin on boot: set `ADMIN_EMAIL` and
`ADMIN_PASSWORD` (8+ chars) in the environment - `server.js` creates it only when
no admin exists yet.

## Roles

| Role | Can do |
|---|---|
| `super_admin` | Everything, including team/settings |
| `operations` | Driver document review, trips, dispatch |
| `support` | Read-only views for helping customers |
| `finance` | Settlement runs, approvals, payouts |

The token carries the role (12 h JWT). `authAdmin` re-checks the account on every
request, and `adminRoles(...)` restricts sensitive routes.

## Tabs

### Dashboard
Live counters: active trips, online drivers, unassigned bookings, documents
pending review, trips completed in the last 24 h, riders, drivers.

### Drivers
List of captains with vehicle, phone, approval status and submitted documents
(number, expiry, status, image thumbnail).

Actions on a driver whose documents are submitted/under review/rejected:

- **Approve** - sets `approvalStatus = approved`, marks every document approved.
- **Reject** - asks for a reason (required), marks documents rejected.

The captain app reads the same record, so the driver sees the decision on the
Documents screen (and cannot go online while rejected/suspended).

### Trips
All rides with pickup/destination, rider, captain, fare and status. Filter by
status (`pending`, `accepted`, `ongoing`, `completed`, `cancelled`).

### Settlements
Driver payout statements.

1. **Run for last 7 days** groups completed, unsettled rides per driver:
   gross, commission (`COMMISSION_PERCENT`, default 15%), driver net, cash vs
   online collected.
2. **Approve** moves `accrued` -> `approved` (finance role).
3. **Mark paid** asks for a payout reference (bank UTR) -> `paid`.

Captains see the same statements in the app (Earnings screen).

## Admin API

| Method | Path | Purpose |
|---|---|---|
| POST | `/admin/login` | email + password -> token |
| GET | `/admin/stats` | dashboard counters |
| GET | `/admin/captains?approvalStatus=&search=` | driver list |
| POST | `/admin/captains/:id/review` | `{ decision: approve\|reject, reason }` |
| GET | `/admin/trips?status=` | trip list |
| POST | `/admin/settlements/run` | `{ from?, to? }` create statements |
| GET | `/admin/settlements?status=` | statement list |
| POST | `/admin/settlements/:id/approve` | finance approve |
| POST | `/admin/settlements/:id/pay` | `{ payoutRef }` mark paid |

Every request sends `Authorization: Bearer <token>`.

## Security notes

- The panel is public to reach; only the API accepts credentials. Do not paste
  credentials into the page source for real deployments.
- Reject/approve and payout actions record the admin id on the record.
- `authAdmin` rejects deactivated admins immediately.
- Never put customer phone numbers, documents or payment ids into screenshots or
  tickets.
