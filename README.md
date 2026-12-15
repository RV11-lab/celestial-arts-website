# Celestial Arts website

Static site served by the Cloudflare Worker `celestialarts`. Pushing to `main` redeploys it via Cloudflare Workers Builds.

- `public/` is the live site. In `public/index.html`, `DEMO` stays `false`, and `ORDERS_URL` is the Google Sheet web app URL (empty means orders are not open yet).
- `orders-sheet/Code.gs` is the Google Apps Script that stores orders in the owner's Google Sheet.

## How updates go live

Every push to `main` triggers a Cloudflare build that runs `npx wrangler deploy`, publishing `public/` to https://celestialarts.estateinvestor1.workers.dev in about a minute.
