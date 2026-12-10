# SupaCity

**Build a city together, one prompt at a time.**

A living, shared isometric city built from visitors' prompts. Describe a building, watch it take shape, and leave your mark on the skyline.

## Status

Initial repository setup. The Supabase backend is provisioned; the application is not implemented yet.

## Planned experience

- Describe a building, such as a neon ramen shop with a rooftop garden.
- An Edge Function calls OpenAI to translate the prompt into a constrained, structured design.
- Reusable geometry renders the building in the shared city.
- Supabase Realtime synchronizes changes, while Presence lights up buildings whose owners are online.
- Anonymous Auth and row-level security enforce ownership. A Postgres function claims plots atomically.

The hackathon MVP is one city, a fixed isometric camera, four building styles, and one building per visitor.

## Setup

Copy the environment template and fill in your own values:

```sh
cp .env.example .env
```

Authenticate and link your Supabase project:

```sh
npx --yes supabase login
npx --yes supabase link --project-ref YOUR_PROJECT_REF
```

The initial configuration was created with Supabase CLI 3.6.0. Application installation and development commands will be added with the frontend.

Keep credentials in the ignored `.env` file. OpenAI and database credentials are server-side secrets and must never be included in browser code.
