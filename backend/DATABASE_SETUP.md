# PostgreSQL and Prisma setup

This branch introduces the first database foundation for CONVOY. The existing application still uses its in-memory ride store until the service layer is migrated in the next implementation step. Do not expect rides to persist yet.

## Data model

- `Ride`: ride identity, code, destination, lifecycle status and timestamps.
- `RideMember`: crew identity, role, online state and latest GPS position.
- `RideNavigation`: the shared destination and route for a ride.
- `ExitRequest`: member exit requests and Admin review status.
- `RideEvent`: auditable ride events.
- `LocationHistory`: optional GPS history for later analytics and debugging.

Relations use cascading deletes so removing a ride also removes its associated records.

## Local setup (after Prisma dependencies are added)

1. Install PostgreSQL and create a database named `convoy_db`.
2. Copy `.env.example` to `.env` and set the local PostgreSQL password.
3. Install the Prisma packages from the backend directory:
   `npm install @prisma/client@6.19.0`
   `npm install -D prisma@6.19.0`
4. Generate the Prisma client:
   `npx prisma generate`
5. Create and apply the first migration:
   `npx prisma migrate dev --name init_convoy`

Never commit the real `.env` file or database password.

## Integration status

The schema is the first step only. The next step is to replace the synchronous in-memory operations in `src/rideStore.js` with Prisma-backed asynchronous operations, then update REST and Socket.IO handlers to await database reads and writes. Preserve the existing API response shapes so the React frontend does not need an unnecessary rewrite.
