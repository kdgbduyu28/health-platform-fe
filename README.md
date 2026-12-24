# health-platform-fe

Clinic platform front end: four web apps (patient, doctor, assistant,
admin) built with React Native for Web and Expo Router, sharing one package.
The backend is [health-platform-be](../health-platform-be) (Supabase).

| Path | What |
|---|---|
| `apps/patient`, `apps/doctor`, `apps/assistant`, `apps/admin` | each app's routes (`app/`) and its own screens (`src/`) |
| `packages/shared` | everything the apps share: models, data access, screens, UI components |

## Set up once

```sh
npm install
```

## Run an app locally

Opens in the browser:

```sh
npm run web:patient
npm run web:doctor
npm run web:assistant
npm run web:admin
```

## Check the code

```sh
npm run typecheck
npm test
```

Browser and accessibility tests (Playwright and axe, in `e2e/`) run in CI. They
build the patient and assistant apps against an address nothing answers, and
stand in for Supabase inside the browser; a request to any other host fails the
test. To run them here (the first line downloads a browser):

```sh
npx playwright install chromium
npm run test:e2e:build
npm run test:e2e
```

## Build and deploy

Build all four apps and deploy them to Cloudflare Pages:

```sh
./scripts/release.sh
```

Subset, clean first, or build without deploying:

```sh
./scripts/release.sh patient doctor
./scripts/release.sh --clean
./scripts/release.sh --no-deploy      # or: npm run build:web
```

Each build lands in `apps/<app>/dist`.

## Configuration

Configuration is read at build time from `EXPO_PUBLIC_*` variables; without
them the defaults in `packages/shared/src/config/supabase_config.ts` apply:

- `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_KEY`
- `EXPO_PUBLIC_VAPID_PUBLIC_KEY`
- `EXPO_PUBLIC_TURNSTILE_SITE_KEY` (`off` turns the sign-in check off)
- `EXPO_PUBLIC_PATIENT_APP_URL`: where the patient app is served, for the
  form QR code the staff apps print
- `EXPO_PUBLIC_LEGAL_OPERATOR`, `EXPO_PUBLIC_LEGAL_EMAIL`
