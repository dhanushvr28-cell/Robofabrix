# Robofabrix

Online shop for robot chassis, wheels and BO motors, with inventory and an admin panel. TypeScript and React in the browser, a Cloudflare Worker for the API, PostgreSQL for the data, and a private Cloudflare R2 bucket for product photos.

## The three logins

| Who | Where they sign in | How the account is made | What they can do |
|---|---|---|---|
| Customer | `/login` | They sign up at `/signup` | Shop, pay, track orders, open support tickets, ask for repairs, review parts they received |
| Technician | `/technician` | The admin adds them under Team and customers | Count stock, check market prices, ask to restock, pack and deliver orders, take tickets to an admin, do approved repairs |
| Admin | `/staff` | You run `npm run create-admin` once (see below) | Everything, including approvals, payments, settings and the activity log |

Optional: the admin can also add **employees** for the office. They sign in at `/staff` and see only the sections the admin picks.

**What a technician can't do:** change a price or a stock figure directly, answer a customer, close a ticket, or see purchase costs and bank details. Their counts and price checks go to **Approvals**, and the shop changes only when an admin approves. Everything they record is in the **Activity log** with their name and the time.

## Codes by email

Once an email account is connected under **Settings, Email**:

- a new customer's account is made only after they enter the 6-digit code sent to their address,
- customers, technicians and admins need a code to change their password, and the old password works until they enter it,
- "Forgot your password?" works on all three logins.

A code works for 10 minutes and five tries. Until an email account is connected, sign-up and password changes work without codes, and a forgotten password needs an admin. The admin's own can be reset with `npm run create-admin`.

## How customers pay

| Way | Needs | What happens |
|---|---|---|
| Cash on delivery | Nothing | The technician ticks the cash as collected on delivery |
| UPI | Your UPI ID, in Settings, Payments | The order page shows a QR code with the amount filled in. The customer enters the reference number, and the admin confirms it |
| Bank transfer | Your account and IFSC, in Settings, Payments | The same, with your bank details |
| Razorpay (cards, net banking, wallets) | Your Razorpay keys, in Settings, Payments | Confirmed by itself. Refunding the bill sends the money back |

UPI and bank transfers go straight to your account, but a bank doesn't tell a website when money arrives. So someone has to check the reference and press **Money received**. Razorpay is the only one that confirms by itself.

## GST

Leave the GSTIN empty until you're registered. The shop then charges and mentions no GST, and bills are plain invoices. When you get it, enter it under **Settings, GST**. New bills become tax invoices with CGST and SGST, or IGST for another state, and older bills don't change. Check each product's GST rate and HSN code first. GST rules can require registration before you sell goods to another state. If that applies to you, set **Settings, Delivery** to your own state until you're registered, and ask a tax adviser.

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

## Put it live on Vercel

Vercel publishes the pages by itself, but the shop also needs a database and a few settings. Until they're filled in, the site opens and says the database isn't connected.

1. **Database.** In your Vercel project, open Storage and add a PostgreSQL database, for example Neon. Pick a region near your customers and connect it to the project.
2. **Tables.** On your computer, put the database address in `.dev.vars` as `DATABASE_URL`. Run `npm install`, `npm run migrate` and, for the sample catalogue, `npm run seed`. Don't use `--demo` on the live database.
3. **Photos.** In Storage, add a Blob store with **private** access and connect it to the project.
4. **Settings.** In the project's Settings, under Environment Variables, add what you need from this table.
5. **Admin.** Run `npm run create-admin -- robofabrix@gmail.com "Your name"`. It prints a temporary password once.
6. **Publish.** Push this folder to the repository Vercel builds from, or run `npx vercel --prod` in it. `vercel.json` already holds the build command.

| Name | Needed for |
|---|---|
| `DATABASE_URL` | Everything. The database add-on may add it, or `POSTGRES_URL`, for you |
| `APP_URL` | Your address, such as `https://robofabrix.com`, with no slash at the end |
| `SETTINGS_KEY` | Locks the Razorpay and email keys that you type into Settings. 24 or more random characters. If you change it, type those keys in again |
| `CRON_SECRET` | The nightly clean-up. Any long random text |

Vercel accepts uploads up to 4.5 MB, so a very detailed banner design may be refused there. Export it with fewer small parts.

When Vercel builds the live site, it also updates the database tables by itself. If no Blob store is connected, photos are kept in the database.

## Fill in your company details

Everything is in the admin panel, under **Settings**: company, payments, GST, delivery and returns, website texts and email. Empty lines stay off the website. The wording of the policy pages is in `src/web/shop/Policies.tsx`. It's a plain first draft of what the shop does, not legal advice, so have someone qualified read it.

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

- To take one down, press **Remove design**. The banner holds up to 8. With none posted, it shows the four-wheel chassis kit, which comes apart as the page scrolls.
- With two or more designs, each makes one full turn before the next one comes in.
- The STEP file is opened in your browser and is never uploaded. The site stores a view-only copy of the outside shape. Anyone who can see the page could save that copy, so don't post a shape that must stay secret.
- Only the admin can post or remove. Employees can't.

**Updating a site that's already running:** run `npm install`, `npm run migrate` (it adds one table and changes nothing else), then `npm run deploy`.

## Optional services

Type these keys into **Settings** in the admin panel. They're stored encrypted, and there's a button to test each.

- **Razorpay:** under Payments. Add a webhook for `payment.captured` to the address shown there. Make a small real payment before you announce it.
- **Email:** under Email. Connect a Gmail account with a 16-letter app password from Google, or Resend with your own domain. It turns on the 6-digit codes, order updates, ticket replies and "Forgot password".

They can also be set where the site is hosted, as `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `GMAIL_ADDRESS`, `GMAIL_APP_PASSWORD`, `RESEND_API_KEY` and `MAIL_FROM`. A key typed into Settings wins.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Builds the site and runs it at localhost:8787 |
| `npm run web` | Instant reload for design changes at localhost:5173 (keep `npm run dev` running too) |
| `npm test` | Runs the security attacks and the shop, technician and support checks against localhost:8787. It adds and removes its own records, so never point it at the live database. It needs `RAZORPAY_WEBHOOK_SECRET="local-test-webhook-secret"` in `.dev.vars` |
| `npm run check-live` | Checks that `wrangler.jsonc` is filled in for the live site |
| `npm run deploy` | Runs that check, then builds and publishes |

## Logo, theme and 3D models

- **Logo:** `public/logo.webp`, `logo-64.png` (browser tab) and `logo-180.png` (phone home screen). Replace the files to change it everywhere.
- **Loading animation:** `public/gear.webp`, a copy of the full logo.
- **Theme:** black on cream white, or white on black in dark mode, with one accent (`--accent`), the yellow line in the logo. Text sizes are `--t-2` to `--t7`, and pages sit on a 12-column grid. It follows the visitor's device. The sun or moon button switches it, and the choice is remembered. Colours and the glass settings are at the top of `src/web/styles.css`.
- **Get quote button:** it floats over every shop page and opens the enquiry form with the part or cart already listed. Requests arrive under Enquiries. To change its words, edit `QuoteButton` in `src/web/shop/Layout.tsx`.
- **Banner background:** `src/web/art`, a render of the shop's own parts. If you replace a picture, replace its `-soft` partner with a blurred copy of the same picture.
- **3D models:** built in `src/web/three/models.ts`, in millimetres. In the admin panel, edit a product and pick one under "3D model". A product without a model shows its photo.

If you set up the earlier version on your computer, start again with an empty database so you get the new sample catalogue.

## Where things are

`src/worker` is the API, `src/vercel` lets it run on Vercel, `src/web/shop` the shop, `src/web/admin` the admin panel, `src/shared` the lists both sides use, and `db` the tables. The STEP reader is in `src/web/step`. It uses [occt-import-js](https://github.com/kovacsv/occt-import-js) and Open CASCADE, both under the LGPL 2.1 licence. Their licence texts are in `node_modules/occt-import-js/dist`.
