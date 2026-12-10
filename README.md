# SupaCity

**Build a city together, one prompt at a time.**

A playful shared 3D neighborhood where a daydream becomes a little place on the map. Describe a ramen shop, a garden home, or a tiny observatory, then move in alongside everyone else.

**[Visit SupaCity →](https://supacity.vercel.app)**

![SupaCity's shared miniature neighborhood](docs/supacity.png)

**What you can do**

- Explore a 6 × 6 city with eight starter buildings, a public gallery, and day/evening lighting.
- Turn a prompt into an AI-designed building, or pick one of four styles and customize its color.
- Keep building when AI is unavailable with an explicitly labeled instant-design fallback.
- Claim one plot per visitor, then remix or remove your own building.
- Watch neighbors' changes arrive live and their windows light up when they visit.

Built with React, TypeScript, Vite, Three.js, and React Three Fiber.

**Why Supabase**

| Service | Role in the city |
| --- | --- |
| Postgres | Stores buildings, validates designs, and claims plots atomically. |
| Anonymous Auth | Gives each browser a visitor identity without a signup form. |
| Row-level security | Allows public reads; writes go through database functions that check ownership. |
| Realtime | Shares building additions, edits, and removals across visitors. |
| Presence | Tracks visitors and lights buildings whose owners are online. |
| Edge Functions | Verifies the visitor, applies AI quotas, and calls OpenAI for validated structured designs. |

**Run locally**

Install dependencies and create your local configuration:

```sh
npm ci
cp .env.example .env
```

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env` to your project's public connection values. Keep OpenAI keys, Supabase secret/service-role keys, and database credentials server-side; never give them a `VITE_` prefix.

Link your Supabase project and apply the migration, including the eight demo buildings. These commands use Supabase CLI 3.x:

```sh
npx --yes supabase login
npx --yes supabase link --project-ref YOUR_PROJECT_REF
npx --yes supabase db push --remote --yes
```

Enable **anonymous sign-ins** in your hosted project's Auth settings. The repository enables them for local Supabase, but the hosted setting must also be enabled.

Add only `OPENAI_API_KEY` to your project's Edge Function secrets in the Supabase dashboard, then deploy:

```sh
npx --yes supabase functions deploy design-building --use-api --no-verify-jwt
npm run dev
```

The function verifies the bearer token with Supabase Auth internally; `--no-verify-jwt` disables only the gateway check. Supabase supplies the function's own Supabase credentials.

**Checks**

```sh
npm run build
npx playwright install chromium
npm run test:e2e
npm run verify:backend
```

The browser tests cover building, remixing, removal, live updates, and mobile controls. Integration checks write to the configured city. Backend verification needs two empty plots, checks concurrent claims and ownership, and removes its temporary buildings; anonymous test accounts remain in Auth.

**A 45-second demo**

1. Open the city in two browser profiles and click **Build your little place** in one.
2. Describe a “peach ramen shop with a rooftop garden” and click **Dream it up with AI**, or choose a style.
3. Add your name, choose an empty plot, and click **Let's build it**. Watch it appear in the other browser.
4. Remix its color, switch to evening, and browse the neighborhood gallery.

**Hackathon scope**

- One city with 36 plots, including eight demo buildings: 28 visitor plots initially available.
- Ownership belongs to an anonymous browser session. Clearing site data loses access to editing that building.
- AI requests are limited to eight per user per rolling hour and 300 city-wide per UTC day. Failed upstream requests can still consume quota.
- Designs use a constrained set of reusable 3D primitives, colors, roofs, and decorations; arbitrary 3D models are outside this MVP.
