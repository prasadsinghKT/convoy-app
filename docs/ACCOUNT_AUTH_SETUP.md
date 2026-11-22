# CONVOY account authentication setup

## 1. Backend environment

Copy `backend/.env.example` to `backend/.env`. Keep your existing `DATABASE_URL` unchanged and add a fresh signing secret:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Paste the generated value into `JWT_SECRET`. Do not commit the real `.env` file.

## 2. Apply the account schema

From the backend directory:

```powershell
npx prisma generate
npx prisma migrate dev
```

The new migration creates the `User` table and links account-backed ride memberships. It does not delete existing ride data. If you have local, untracked Prisma migrations, back them up and reconcile them before pulling this branch; do not delete or overwrite them.

## 3. Configure Google Sign-In (optional)

1. Open Google Cloud Console and select or create a project.
2. Configure the OAuth consent screen.
3. Create an OAuth Client ID of type **Web application**.
4. Add your local frontend origin, usually `http://localhost:5173`, under Authorized JavaScript origins. Add your deployed frontend origin when deploying.
5. Copy the client ID into `GOOGLE_CLIENT_ID` in `backend/.env` and `VITE_GOOGLE_CLIENT_ID` in `frontend/.env`.
6. Restart both frontend and backend development servers.

Google sign-in remains hidden/unavailable until the client ID is configured. Email/password registration and login do not require Google configuration.

## 4. Account behaviour

- Passwords are stored as salted scrypt hashes, not plaintext.
- Account sessions use signed bearer tokens with a seven-day expiry.
- New rides created while signed in and rides joined while signed in are linked to that account.
- Account profile stores an optional emergency contact. An in-app SOS alert shares those details with connected crew members.
- SOS does not call emergency services, send SMS, or contact the saved person automatically.
- Guest ride entry remains available for backward compatibility. Guest-created memberships are not attached to an account and cannot appear in account ride history.

Use HTTPS in production, restrict CORS to your actual frontend origin, and add production-grade request rate limiting before public deployment.
