# PostgreSQL and Prisma setup

The backend now uses Prisma-backed PostgreSQL operations for ride creation, joining, retrieval, crew-role changes, navigation sharing, GPS position updates, online state, and leaving a ride. Ride/member/navigation records and lifecycle events are stored in the database instead of an in-memory JavaScript Map.

## Data model

- `Ride`: ride identity, code, destination, status and session timestamps.
- `RideMember`: crew identity, role, online state and latest GPS position.
- `RideNavigation`: the shared destination and route.
- `ExitRequest`: schema foundation for the Admin-approved exit workflow.
- `RideEvent`: lifecycle and navigation audit events.
- `LocationHistory`: schema foundation for optional GPS history; high-frequency location history is not currently written.

## Local setup

Run these commands in PowerShell:

```powershell
cd D:\convoy-app\backend
npm install
```

Create a PostgreSQL database named `convoy_db`. Copy `.env.example` to `.env`, then set the password in `DATABASE_URL`:

```env
DATABASE_URL="postgresql://postgres:YOUR_PASSWORD@localhost:5432/convoy_db?schema=public"
```

Generate the Prisma client and create the first migration:

```powershell
npx prisma generate
npx prisma migrate dev --name init_convoy
```

Start the backend:

```powershell
npm run dev
```

Check the database-backed health endpoint:

```powershell
Invoke-RestMethod http://localhost:4000/api/health
```

Expected response:

```json
{ "ok": true, "database": "connected" }
```

## Important security notes

- Never commit `.env` or real database credentials.
- The repository root `.gitignore` already excludes `.env` files and node_modules.
- The current Admin identity mechanism is inherited from the existing application and is not production-grade authentication. A later security pass must replace client-supplied identity checks with authenticated sessions/tokens.

## Current scope and next work

PostgreSQL persistence is implemented for the core ride operations. The exit request approval workflow, session start/end controls, and richer event history remain to be implemented. The schema includes their foundation but that does not mean the UI/API workflows are complete.
