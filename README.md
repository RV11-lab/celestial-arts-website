# Celestial Arts website

Static site served by the Cloudflare Worker `celestialarts`. Pushing to `main` redeploys it via Cloudflare Workers Builds.

- `public/` is the live site. In `public/index.html`, `DEMO` stays `false`; `SB_URL` and `SB_KEY` point at the Supabase project (empty means orders are not open yet).
- `supabase/schema.sql` is the orders database: customers can only place orders (`place_order`) and track one with its number and phone (`track_order`); the studio logs in to see and update orders.
- `supabase/functions/notify-order` emails the studio for every new order through Resend.

## How updates go live

Every push to `main` triggers a Cloudflare build that runs `npx wrangler deploy`, publishing `public/` to https://celestialarts.estateinvestor1.workers.dev in about a minute.
