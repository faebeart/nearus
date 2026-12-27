# NearUs — Private Location Sharing for iPhone & Android

**NearUs** is an Apple **Find My**-inspired location-sharing app that works across **iPhone and Android** with **zero App Store fees**, no user accounts, and complete privacy.

Install it on both phones directly from your browser (**Add to Home Screen**), create a private circle with a secret code (or scan a QR code), and see each other live on a smooth dark/light map.

---

## Features

- **Cross-Platform (iPhone + Android):** One installable Progressive Web App (PWA) for both devices.
- **Find My-Style Map & Sheet:** Frosted-glass UI, live pulsing avatar pins, distance line, accuracy ring, reverse-geocoded place names, battery level (on supported browsers), and Auto / Light / Dark / OpenStreetMap styles.
- **No Accounts Needed:** Create a private circle, pick a name/emoji/color, and share the secret code, invite link, or QR code.
- **Saved Favorite Places:** Save *Zuhause*, *Arbeit*, *Uni*, or *Gym* (including optional Home setup right on onboarding) so friendly place labels show instead of raw street names.
- **Optional Real Route & ETA:** Tap a friend and switch from the default *Luftlinie* (straight line) to **Walk / Bike / Car** for live route geometry and travel time via free FOSSGIS OSRM (no API key).
- **Live Movement & Heading Arrow:** Shows walking / cycling / driving speed (`km/h`) and a directional arrow on moving pins.
- **Quick Status & Wave ("Anstupsen"):** 1-tap status chips (*Unterwegs 🚶*, *Gleich da ⚡*, *Zuhause 🏠*, *Kaffee? ☕*) and emoji waves with vibration and an instant 3-button quick-reply banner.
- **Web Push Notifications (Android & iPhone):** Optional real push notifications via Supabase Edge Functions — Android supports **3 direct Quick-Reply buttons right inside the notification** (without opening the app!), while iPhone Home Screen PWAs open directly to the 1-tap quick-reply bar.
- **One-Tap Directions:** Opens **Apple Maps** on iPhone and **Google Maps** on Android.
- **Ping for Update:** Tap a friend to request a fresh GPS fix immediately.
- **Ghost Mode (Pause Sharing):** Hide your location anytime — coordinates are masked **server-side** in Postgres so no one else in the circle can read them.
- **iPhone Background Sync (Optional):** Copy-paste config inside **Settings** lets an iPhone send background updates automatically via the free built-in **Apple Shortcuts** app.
- **Instant Demo Mode:** Try the entire UI immediately even before connecting a backend.

---

## Quick Setup (5 Minutes, Completely Free)

### 1. Create a free Supabase backend

1. Go to [supabase.com](https://supabase.com) and create a new **free** project.
2. Open **SQL Editor** in your Supabase dashboard, paste the entire contents of [`supabase/schema.sql`](./supabase/schema.sql), and click **Run**.
3. Open **Project Settings → API** and copy:
   - **Project URL** (`https://xxxxx.supabase.co`)
   - **anon public key** (`eyJ...`)

### 2. Deploy to GitHub Pages (automatic)

1. Create a new GitHub repository and push this folder to the `main` branch.
2. In your GitHub repo, go to **Settings → Secrets and variables → Actions** and add two **Repository secrets**:
   - `VITE_SUPABASE_URL` → your Supabase Project URL
   - `VITE_SUPABASE_ANON_KEY` → your Supabase anon public key
3. Go to **Settings → Pages** and set **Source** to **GitHub Actions**.
4. The included workflow [`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml) automatically typechecks, tests, builds, and publishes your site at:
   `https://<your-username>.github.io/<repo-name>/`

> **Prefer Netlify?** Connect your GitHub repo to Netlify (it auto-reads [`netlify.toml`](./netlify.toml)) and add the same two environment variables (`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`).

### 3. Install on Both Phones

- **iPhone (Safari):** Open your deployed URL → tap **Share** → **Add to Home Screen** → **Add**.
- **Android (Chrome):** Open your deployed URL → tap **Menu (⋮)** → **Install app** / **Add to Home screen**.

### 4. Connect Together

1. One person opens NearUs, picks **Create Circle**, enters a name & emoji, and creates the circle.
2. Tap **Invite** to show the QR code or tap **Share Link**.
3. The other person scans the QR code or taps the link, picks their name & emoji, and joins — done!

---

## Optional: Background Updates Every 30 Min (iPhone & Android via OwnTracks)

Both iOS Safari and Android Chrome stop web apps when closed. To keep locations + battery updating silently every ~30 minutes (~1–2 % battery/day) on **both iPhone and Android**:

1. Deploy `supabase/functions/owntracks-sync/index.ts` in **Supabase → Edge Functions** with slug `owntracks-sync` and **Verify JWT = OFF**.
2. Install the free open-source **OwnTracks** app from Google Play (Android) or the App Store (iPhone).
3. In NearUs open **Settings → Hintergrund-Tracking (alle 30 Min)** and tap **Direkt in OwnTracks einrichten (1-Tap)** *(or download the `.otrc` file / copy the URL manually)*.
4. Grant **Location: Always** (iPhone) or **Immer zulassen + disable battery optimization** (Android) for OwnTracks.
5. Tap **Verbindung testen** in NearUs Settings to confirm it updates cleanly!

---

## Optional: Background Updates on iPhone (Apple Shortcuts)

iOS Safari pauses web apps when locked or closed. While NearUs always updates live whenever open, you can also keep an iPhone updating automatically in the background for free:

1. In NearUs on the iPhone, open **Settings → iPhone Background Sync (Shortcuts)**.
2. Open the iPhone **Shortcuts** app → **Automation** → **+** → choose a trigger (e.g., *Time of Day*, *Leave Home*, *Arrive*, or *Charger Connected*).
3. Add action **Get Current Location**.
4. Add action **Get Contents of URL**:
   - URL: copy from Settings
   - Method: **POST**
   - Headers: `apikey` (your anon key) and `Content-Type: application/json`
   - Request Body: **JSON** using the pre-filled template in Settings (insert the Shortcut's *Latitude* and *Longitude* variables).
5. Turn on **Run Immediately** so it updates silently in the background.

---

## Optional: Web Push Notifications (with Android Quick-Reply)

NearUs already ships the Service Worker (`public/sw.js`) and Supabase Edge Function (`supabase/functions/send-push/index.ts`). To turn on background push notifications:

1. Generate a free VAPID key pair once:
   ```bash
   npx web-push generate-vapid-keys
   ```
2. Add the **public** key as a GitHub Actions secret named `VITE_VAPID_PUBLIC_KEY`.
3. In your Supabase project, add Edge Function secrets (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT=mailto:you@example.com`) and deploy the function:
   ```bash
   supabase functions deploy send-push --no-verify-jwt
   ```
4. Re-deploy GitHub Pages, then turn on **Push-Benachrichtigungen** inside **Settings** on both phones.
   - **Android:** Notifications include 3 direct buttons (*🚶 Unterwegs*, *⚡ Gleich da*, *🏠 Zuhause*) that update your status **in the background without opening the app**.
   - **iPhone (iOS 16.4+):** Requires adding NearUs to your Home Screen first; tapping a push opens straight to the 1-tap 3-button quick-reply bar.

---

## Local Development

```bash
npm install
cp .env.example .env.local   # fill in your Supabase URL & anon key
npm run dev
```

Useful scripts:

- `npm run typecheck` — strict TypeScript check
- `npm test` — run unit tests with Vitest
- `npm run build` — build production bundle into `dist/`

---

## Security & Privacy Architecture

- **No open database tables:** Row Level Security (RLS) is enabled on `circles` and `members` with **zero direct anonymous policies**.
- **Token-gated RPCs:** Every read/write goes through Postgres `SECURITY DEFINER` functions using unpredictable 32-byte random device tokens (`gen_random_bytes(32)`).
- **Hashed invite codes:** Secret invite codes are hashed with SHA-256 (`pgcrypto`) before being stored.
- **No token leakage:** `get_circle_members` never returns other members' `device_token`s.
- **Server-enforced Ghost Mode:** When `is_sharing` is `false`, `get_circle_members` returns `NULL` for that member's coordinates for everyone else.
- **Self-hosted on your accounts:** Only you and your friend have the link and secret code, and your data lives solely in your own free Supabase project.

---

## License

MIT — fork it, customize it, and share it with your friends.
