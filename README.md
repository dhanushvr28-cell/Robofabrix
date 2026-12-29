# Robofabrix

Online shop for robot chassis, wheels and BO motors, with inventory and an admin panel. TypeScript and React in the browser, a Cloudflare Worker for the API, PostgreSQL for the data, and a private Cloudflare R2 bucket for product photos.

## The three logins

| Who | Where they sign in | How the account is made |
|---|---|---|
| Admin | `/staff` | You run `npm run create-admin` once (step 5) |
| Employee | `/staff` | The admin adds them under Team and customers, and picks what they can open |
| Customer | `/login` | They sign up at `/signup` with Gmail or any other email, and a password |

## Try it on your computer

You need Node.js 22.18 or newer and PostgreSQL 15 or newer.

1. Create an empty database called `robofabrix`.
2. Copy `.dev.vars.example` to `.dev.vars` and put your database address in it.
3. In a terminal in this folder:

```
npm install
npm run migrate
npm run seed -- --demo
```

4. Tell the Worker where the database is, then start it.

   Windows PowerShell:
   ```
   $env:CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE="postgres://USER:PASSWORD@localhost:5432/robofabrix"
   npm run dev
   ```
   Mac or Linux:
   ```
   export CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE="postgres://USER:PASSWORD@localhost:5432/robofabrix"
   npm run dev
   ```
5. Open http://localhost:8787. Test logins are in `.demo-logins.txt`.

## Put it live on Cloudflare

Cloudflare doesn't host PostgreSQL itself, so the database lives with a provider such as Neon or Supabase, and Cloudflare Hyperdrive connects to it.

1. **Database.** Create a PostgreSQL database with a provider. Pick a region near your customers. Copy its connection address.
2. **Tables.** Put that address in `.dev.vars` as `DATABASE_URL`, then run `npm install` and `npm run migrate`. For the sample catalogue, also run `npm run seed`. Don't use `--demo` on the live database.
3. **Cloudflare.** Run these, and paste the id from the second command into `wrangler.jsonc`:
   ```
   npx wrangler login
   npx wrangler hyperdrive create robofabrix-db --caching-disabled --connection-string="YOUR DATABASE ADDRESS"
   npx wrangler r2 bucket create robofabrix-media
   ```
   Keep caching off. With it on, stock and sign-ins can be up to a minute out of date.
4. **Address.** In `wrangler.jsonc`, set `APP_URL` to your site's address, for example `https://robofabrix.com`. No slash at the end.
5. **Admin.** Run `npm run create-admin -- robofabrix@gmail.com "Your name"`. It prints a temporary password once. You choose your own at first sign-in. Run it again if you ever get locked out.
6. **Publish.** Run `npm run deploy`. It stops and tells you what to fix if the id from step 3 or the address from step 4 isn't filled in. Add your domain in the Cloudflare dashboard under the Worker's settings.
7. **Company details.** Sign in at `/staff`, open Settings, and fill in your address, phone and GSTIN. They appear on every bill.

Use the Workers Paid plan. Checking a password securely takes more processing time than the free plan allows for one request.

## Banner designs

The box at the top of the home page shows your newest designs, turning at the same speed as the product models.

1. Sign in as the admin and open **Banner** in the menu, or press **Post or remove designs** on the home page banner.
2. Press **Post a design** and choose a `.step` or `.stp` file (up to 60 MB). If it lies on its side, press **Tip forward** or **Tip sideways**.
3. Add a title, and a short text and a product link if you want them. Then press **Post design**.

- To take one down, press **Remove design**. The banner holds up to 8. With none posted, it shows the four-wheel chassis kit.
- With two or more designs, each makes one full turn before the next one comes in.
- The STEP file is opened in your browser and is never uploaded. The site stores a view-only copy of the outside shape. Anyone who can see the page could save that copy, so don't post a shape that must stay secret.
- Only the admin can post or remove. Employees can't.

**Updating a site that's already running:** run `npm install`, `npm run migrate` (it adds one table and changes nothing else), then `npm run deploy`.

## Optional services

Add these as secrets, never in a file you share: `npx wrangler secret put NAME`.

| Turns on | Secrets |
|---|---|
| Online payment (Razorpay) | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` |
| "Forgot password" emails (Resend) | `RESEND_API_KEY`, and set `MAIL_FROM` in `wrangler.jsonc` to an address on a domain you've verified |

In Razorpay, add a webhook for `payment.captured` to `https://YOUR-SITE/api/webhooks/razorpay`, using the same secret. Make a small real payment before you announce it. Without Razorpay, customers pay by cash on delivery or bank transfer.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Builds the site and runs it at localhost:8787 |
| `npm run web` | Instant reload for design changes at localhost:5173 (keep `npm run dev` running too) |
| `npm test` | Runs the security attacks against localhost:8787. It adds and removes its own records, so never point it at the live database. It needs `RAZORPAY_WEBHOOK_SECRET="local-test-webhook-secret"` in `.dev.vars` |
| `npm run check-live` | Checks that `wrangler.jsonc` is filled in for the live site |
| `npm run deploy` | Runs that check, then builds and publishes |

## Logo, theme and 3D models

- **Logo:** `public/logo.webp`, `logo-64.png` (browser tab) and `logo-180.png` (phone home screen). Replace the files to change it everywhere.
- **Loading animation:** `public/gear.webp`, the gear from the logo without the yellow line. To use the full logo instead, replace this file with a copy of `logo.webp`.
- **Theme:** black on cream white, or white on black in dark mode. It follows the visitor's device. The sun or moon button switches it, and the choice is remembered. Colours and the glass settings are at the top of `src/web/styles.css`.
- **Get quote button:** it floats over every shop page and opens the enquiry form with the part or cart already listed. Requests arrive under Enquiries. To change its words, edit `QuoteButton` in `src/web/shop/Layout.tsx`.
- **Banner background:** `src/web/art`, a render of the shop's own parts. If you replace a picture, replace its `-soft` partner with a blurred copy of the same picture.
- **3D models:** built in `src/web/three/models.ts`, in millimetres. In the admin panel, edit a product and pick one under "3D model". A product without a model shows its photo.

If you set up the earlier version on your computer, start again with an empty database so you get the new sample catalogue.

## Where things are

`src/worker` is the API, `src/web/shop` the shop, `src/web/admin` the admin panel, `src/shared` the lists both sides use, and `db` the tables. The STEP reader is in `src/web/step`. It uses [occt-import-js](https://github.com/kovacsv/occt-import-js) and Open CASCADE, both under the LGPL 2.1 licence. Their licence texts are in `node_modules/occt-import-js/dist`.
