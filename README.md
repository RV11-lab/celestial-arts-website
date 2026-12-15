# Celestial Arts website

Static site served by the Cloudflare Worker `celestialarts`. Pushing to `main` redeploys it via Cloudflare Workers Builds.

- `public/` is the live site. In `public/index.html`, `DEMO` stays `false`; `SHEET_URL` is the Google Sheet web app (/exec) that stores orders now; `SB_URL`/`SB_KEY` are for a later move to Supabase. All empty means orders are not open yet.
- `orders-sheet/Code.gs` is the Google Apps Script behind the sheet (current backend).
- `supabase/` (for later) `schema.sql` is the orders database: customers can only place orders (`place_order`) and track one with its number and phone (`track_order`); the studio logs in to see and update orders.
- `supabase/functions/notify-order` emails the studio for every new order through Resend.

## How updates go live

Every push to `main` triggers a Cloudflare build that runs `npx wrangler deploy`, publishing `public/` to https://celestialarts.estateinvestor1.workers.dev in about a minute.
