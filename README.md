# Prowider lead distribution demo

Next.js full stack application for service enquiries, provider assignment, quota tracking and simulated subscriptions. PostgreSQL is required; business data is never stored in JSON or in-memory storage.

## Local setup

1. Install Node.js 20+ and PostgreSQL 14+.
2. Finish the PostgreSQL installer and start the PostgreSQL Windows service.
3. Run `pnpm install` and `powershell -ExecutionPolicy Bypass -File scripts/setup-local-postgres.ps1`. The script securely asks for the password you created, creates the `prowider` database, writes a private `.env`, and applies the schema and seed.
4. Run `pnpm dev`, then open `/request-service`, `/dashboard`, and `/test-tools`. The script prints the generated test-tools key.
## Data and allocation

`Service`, `Provider`, and `ProviderService` define the catalogue. `Lead` has a database unique constraint on `(mobile, serviceId)`. `LeadAssignment` has a unique `(leadId, providerId)` constraint. Allocation uses a serializable PostgreSQL transaction and transaction advisory lock. It checks mandatory and optional provider eligibility and the active quota window, then writes all three assignments together or leaves the lead pending with its reason. Rotation cursors persist in `RotationState`.

A provider quota is 10. Usage counts assignments since the current month or the most recent successful subscription reset, whichever is later. A successful payment resets the provider quota window. Dashboard data is queried from PostgreSQL and refreshes every three seconds.

## APIs

- `POST /api/leads`: validate and save a customer enquiry, then allocate it.
- `GET /api/dashboard?q=&service=&page=`: provider services, current quota usage, and paginated leads.
- `POST /api/subscribe`: create a pending payment; requires `x-test-key` matching `TEST_TOOLS_KEY`.
- `POST /api/webhook/payment-success`: accept `{eventId,paymentId,status}` with status `succeeded` or `failed`. Requires lowercase hex HMAC-SHA256 of the exact raw body in `x-signature`, using `WEBHOOK_SECRET`.
- `/api/test-tools/*`: test-only APIs all require `x-test-key`.

Webhook event IDs are unique in the database. Payment state and event history are written transactionally, and a payment can activate only once. Failed payments remain recorded and do not activate subscriptions.

## Notifications and testing

When `NOTIFICATION_WEBHOOK_URL` is set, each allocated lead assignment is sent as an HTTP POST with provider and lead details. Delivery success/failure and error text are stored on `LeadAssignment`. Failures can be retried from `/test-tools`. If no URL is configured, assignments are marked `NOT_CONFIGURED`; the testing panel can simulate failures to verify recording and retry behavior.

The protected `/test-tools` panel can generate 1, 10, or 20 concurrent leads, create pending subscriptions, simulate successful/failed/duplicate/invalid webhooks, check quotas, inspect pending allocation totals, retry pending allocations, and simulate/retry notification failures.

## Deployment

Deploy to a Node host such as Vercel and provision managed PostgreSQL. Run `pnpm db:push` and `pnpm db:seed` against the deployment database, and configure the same secrets as environment variables. A live URL requires deployment credentials and a PostgreSQL service; they are not present in this workspace.


