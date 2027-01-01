# Security check

Checked on 1 January 2027 with 70 automated tests: 42 attack the running site (`tests/security.test.ts`) 21 walk through payments, technicians, support and reviews and try to step outside the rules (`tests/flows.test.ts`), and 7 check the emailed codes (`tests/codes.test.ts`). All pass. This was run on a local copy of the Vercel version, not on your live site, and it isn't a substitute for an independent penetration test.

| # | Risk | Protection | How it was checked |
|---|---|---|---|
| 1 | SQL injection | Every query sends values separately from the SQL | 6 attacks on each of 8 search boxes, plus sorting, ids, dates and login |
| 2 | Cross-site scripting | React shows text as text. The browser is told to refuse inline and foreign scripts | Script saved as a product and customer name, then opened in a real browser |
| 3 | Cross-site request forgery | Changes are accepted only from the site's own address. Cookie is SameSite | Requests sent as if from 4 other origins |
| 4 | Server-side request forgery | No input can make the server open an address. It calls only Razorpay and Resend, at fixed addresses | Internal addresses sent as image links, and a code scan |
| 5 | Misconfigured CORS | No other site is given access | Requests and preflights from another origin |
| 6 | Remote code execution | Nothing on the server or the pages runs text as code. The STEP reader, a ready-made library, does build code as it runs, so it works in a sealed background worker in the admin's browser with no network, page or cookie access | Code scan, prototype pollution attempts, and a check of the worker's rules |
| 7 | Prompt injection | **Doesn't apply.** The site has no AI in it | Code and package scan |
| 8 | Session hijacking | Random 256-bit token, stored as a hash, in a cookie scripts can't read. New one at each sign-in. Staff are signed out after 2 idle hours | Old, stolen and idle sessions replayed |
| 9 | Exposed API keys | Keys typed into Settings are encrypted (AES-256-GCM) and never sent back to a browser | Scan of the published files and code, and requests for private files |
| 10 | Unauthenticated endpoints | Every route must declare who may use it, or the code won't compile | Every private route called without signing in |
| 11 | Mass assignment | Unknown fields are refused | Tried to set role, price, total and paid status |
| 12 | Unverified webhooks | Signature, amount and currency are checked, and each payment counts once. A receipt from the browser is also confirmed with Razorpay | Missing, wrong and replayed signatures, and made-up receipts |
| 13 | Public storage buckets | The bucket is private. Only product photos and banner designs can be read, through the site | Tried to list and leave the photo folder |
| 14 | No input validation | Every input has a type, format and limit | Negative, fractional and huge values, and 10 buyers racing for 3 units |
| 15 | No file upload validation | Photos: real JPG, PNG or WebP only, up to 3 MB. Banner designs: every byte must fit the model format, up to 12 MB, admin only. Both are renamed by the server | Scripts, SVG and PHP disguised as images. Pages, raw STEP files, and cut or altered models sent as designs |
| 16 | Excessive AI permissions | **Doesn't apply.** The site has no AI in it | Code and package scan |
| 17 | Privilege escalation | Role and section are checked on the server for each request | Every staff route called as a customer, and as a limited employee. Other people's orders and tasks requested |
| 18 | Authentication bypass | Slow password hashing, 8 tries per 15 minutes, one-use reset links | Forged cookies and headers, odd addresses, repeated guesses |

## Found and fixed while testing

- A hidden null character in a search box caused an error 500. No data was exposed. It's now refused.
- Page addresses returned an error 500 to search engines and link previews. Fixed.
- Employees without sales access got a blank dashboard. Fixed.

## Known limits

- Email codes start once an email account is connected under Settings. Until then new customers aren't asked to confirm their address.
- The sign-up page says when an email already has an account. That's common in shops, and it's limited to 10 tries an hour.
- There's no two-step sign-in for the admin. Use a long password you use nowhere else.
- A UPI or bank payment is confirmed by a person. The reference number a customer types is a claim, not proof, so always look for the money first.
- On Vercel, photo storage was tested in the database, not with a real Blob store.
- Razorpay, Gmail and Resend were tested with stand-ins and haven't been tried with real keys.

## After you go live

- Never turn on the R2 bucket's public address.
- Run `npm audit` monthly and update packages.
- Turn on daily backups with your database provider.
