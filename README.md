# Bar ordering app

Customers order from their phone, the bartender sees a live queue and a running total per customer name.
No dependencies. Needs Node 18 or newer.

## Run it

    BAR_PIN=1234 node server.js

- `BAR_PIN`: PIN for the bartender screen. Set it. Without it, anyone on the Wi-Fi can open `/bar`.
- `OWNER_PIN`: separate PIN for the **Costs** tab (purchase prices and margins). Set it in the DigitalOcean settings, never in the repo. The bar PIN does not open Costs, and the server refuses cost data without it. If it is not set, Costs stays locked.
- `CURRENCY`: currency code or symbol. Default `EUR`. Amounts show as 8.00 in English and 8,00 in Italian.
- No tax is added. Prices in the menu are the final prices, and a customer's total is the sum of their drinks.
- `PORT`: default 3000.

The server prints the addresses to use when it starts.

## Screens

- `/`          Customer menu. When it opens, the customer is asked for a name for their order; that name is their tab. One QR code for the whole bar is enough. Old `?table=` links still work, and the table number is ignored.
- `/bar`       Bartender screen: drink queue, tab per customer name, "Paid, close tab", sold-out switches.
- `/tables`    Asks for the bartender PIN, then shows the customer link (with the secret key) to paste into a QR generator.

## Menu

The first time the server runs it copies `menu.default.json` into `data/menu.json`. Edit
`data/menu.json`, then restart. To go back to the default menu, stop the server, delete
`data/menu.json`, and start it again.

Each item looks like this. Prices are in cents (800 = 8.00):

    { "id": "gin-pegu-club",
      "category": { "en": "Gin", "it": "Gin" },
      "name": "Pegu Club",
      "description": { "en": "Tanqueray, Cointreau, lime juice", "it": "Tanqueray, Cointreau, succo di lime" },
      "price": 800, "available": true }

- `name`, `category`, `description` can be plain text (same in both languages) or `{ "en": "...", "it": "..." }`.
- `description` is optional. `id` must be unique. Items appear grouped by `category`, in file order.
- Sold-out toggles on the bartender screen are saved to the same file.

## Languages

Customers see English first and can switch to Italian with the EN / IT buttons at the top. The
choice is remembered on their phone. A link can force a language: `/?lang=it`.
The bartender screen has its own EN / IT switch for item names.

Menu changes can be made on the bartender screen under **Menu Mgmt**. Categories are listed first; tap one to open its items.
- **Order:** the ▲ ▼ arrows on a category move it (and its items) up or down, on the customer menu too. The arrows on an item move it within its category.
- **Rename a category:** tap Rename, change the English and optional Italian title, and Save name. A name that already exists is refused.
- **Delete a category:** open it and tap "Delete category and its N items" at the bottom. It asks to confirm and cannot be undone.
- **Add an item:** + Add item, pick a category (or "+ New category…"), a name, a price and an optional description.
- **Move an item** to another category with the Category menu on its row (it goes to the end of that category).
- **Edit** an item's name (English, and optional Italian) and price, mark it sold out, or delete it. Deleting removes it from the customer menu; orders already placed keep their original name and price.

## Events

The easy way: on the bartender screen open **Edit events** to add, change or delete events and tap
**Save changes**. They go live on the customer page immediately. The rest of this section
describes the file behind it, if you prefer to edit `data/events.json` by hand.

Edit `data/events.json` (created on first run). Changes show on the customer page right away,
no restart needed. A weekly event uses `weekday`; a one-off event uses `date`.

    [
      { "title": "Paint Night", "weekday": "thursday", "time": "19:00",
        "description": { "en": "Bring a friend.", "it": "Porta un amico." },
        "link": "https://example.com/register", "linkLabel": { "en": "Register", "it": "Iscriviti" } },
      { "title": "Live music", "date": "2026-12-20", "time": "21:00", "link": "" }
    ]

- `weekday`: monday to sunday. Shows "Every Thursday" and the next date.
- `date`: YYYY-MM-DD. The event disappears after that day.
- `title`, `description`, `linkLabel` can be plain text or `{ "en": "...", "it": "..." }`.
- `time`, `description`, `link`, `linkLabel`: optional. Leave `link` empty to hide the button.
- Links must start with http:// or https://.

### Registrations (RSVP)

Every event shows a **Register** button: the customer taps it, a popup asks for name, email and optionally up to 5 additional people
(+1 to +5), and the page shows "N of MAX spots taken" with a bar. Spots count people, so
 a registration with +3 takes 4 spots, and the +N choices shrink as the event fills. Add to an event in `events.json`:

- `"maxAttendees": 20` : capacity. Leave it out for no limit (the page then shows just "N registered").
- `"id": "paint-night"` : optional stable name. Set it if you rename the title and want to keep registrations.
- `"rsvp": false` : turn registration off for that event (the link button still shows).

Registrations are per date: each Thursday starts again from 0. The bartender screen has an
**Event Mgmt** tab listing names and emails, with a remove button and **Copy emails**. Customers only
ever see the count. A customer who registered sees "You're registered" with a **Cancel registration**
button on that phone (instead of Register) and can cancel it; the phone is recognized by a private
code stored in its browser, so a different phone or cleared browser data can't cancel it (ask the
bartender to remove it). One registration per email address; 10 attempts per device per 10 minutes.

Registrations are stored in plain text in `data/rsvps.json`. Emails are personal data (GDPR), so
only use them for the event and delete old ones.

### Luma sync (optional, read-only)

Events can be linked to a Luma event page so Luma registrations count too. In **Event Mgmt** paste
the Luma link (for example `https://luma.com/abcd1234`) into "Luma event link". Every 5 minutes the
server fetches the approved guests from Luma, adds them to the "N of MAX" count, and lists them
(tagged "Luma") under **Event Mgmt → Guests**, where there is also a **Refresh from Luma** button.
The same email on both sites is counted once. Luma guests can only be managed on Luma.

The Luma API key is never stored in a file. Set it when you start the server (Windows):

    set LUMA_API_KEY=your_key_here
    set BAR_PIN=1234
    C:\node\node.exe server.js

If the event is only booked on Luma, untick "Let customers register for this event": the page then
shows the count and your link button, without a Register button.

## HTTPS (optional)

The easiest way to run: edit `start.bat` (PIN, certificate paths, host name) and double-click it.

Set `TLS_CERT` and `TLS_KEY` to the paths of a certificate and private key (PEM files) and the
server runs on `https://` instead of `http://`. Optionally set `PUBLIC_HOST` to the name on the
certificate so the startup message prints the right links. Restart the server after the certificate
is renewed. Use a certificate trusted by phones (see the chat notes); a self-signed one makes every
customer's browser show a security warning.

    set TLS_CERT=C:\certs\fullchain.pem
    set TLS_KEY=C:\certs\privkey.pem
    set PUBLIC_HOST=bar.yourdomain.com
    C:\node\node.exe server.js

## Running on a server (DigitalOcean Droplet)

See `deploy/`. Use a **Droplet**, not App Platform: App Platform wipes local files on every deploy
or restart, which would erase orders, registrations and menu edits. On a Droplet, copy this folder to
`/opt/bar-app`, install `surf-ventura.service` (set `BAR_PIN`), and put Caddy in front using the
`Caddyfile` (set your domain) for automatic HTTPS. Set `TRUST_PROXY=1` behind any proxy, and
`DATA_DIR` to keep the data outside the app folder. After 10 wrong PIN attempts a visitor is locked
out for 10 minutes.

## Names instead of tables

Customers enter their first name and the first letter of their last name (shown as "Anna R."). That
is their tab (case doesn't matter). Two people with the same first name and initial still share one
tab. The name can be changed on the phone until the first order is sent. The name is remembered on the phone, so closing the browser doesn't lose the tab. Anyone who
types the same name can see and add to that tab, so don't treat names as private.

## Data

Open orders live in `data/state.json`. Closing a tab moves it into `closedTabs` in that file.
Back this folder up if you want a sales record. The app does not take payment: the bartender
charges on the card reader or till, then taps "Paid, close tab".

## Network

Run it on a laptop or Raspberry Pi connected to the bar Wi-Fi. Customers must be on that
same network. Use a router/guest network you control, and keep the PIN private.

## Permanent storage on DigitalOcean App Platform (Spaces)

App Platform wipes the container disk on every deploy or restart. To keep orders, tabs, RSVPs, menu and event edits, the app can mirror its data files to a DigitalOcean Space (S3-compatible storage). It restores them at startup and uploads after every change (within about 2 seconds, and again when the app is told to stop).

1. Create a Space (Spaces Object Storage, any region, e.g. `fra1`), keep it private (no file listing).
2. Create a Spaces access key (API, Spaces Keys). Copy the key and the secret.
3. In the App Platform app, Settings, Environment Variables, add (mark the key and secret as Encrypted):

| Variable | Example |
| --- | --- |
| `SPACES_ENDPOINT` | `https://fra1.digitaloceanspaces.com` |
| `SPACES_BUCKET` | your Space name |
| `SPACES_KEY` | access key |
| `SPACES_SECRET` | secret |
| `SPACES_PREFIX` | optional, default `surfventura/` (folder inside the Space) |

4. Redeploy. The log should say `Storage: Spaces sync on`.

If the Space cannot be read at startup (wrong key, network), the app refuses to start instead of starting empty, so it can never overwrite your saved data with defaults. Without the `SPACES_*` variables nothing changes: the app uses the local `data/` folder only.
Keep it at 1 container. Two containers would overwrite each other's data.

## Deleting test orders from the Day report

On the Day report, each customer row has a **Delete** button, and a checkbox for deleting several at once ("Delete selected"). Deleted paid tabs are kept in a collapsed **Deleted** list at the bottom: they no longer count in any total, and can be **Restored** or **Deleted permanently**. Deleting a tab that is still open also puts it in the Deleted list (any drinks waiting leave the queue) and Restore brings it back.

Tip: the report splits days by the server clock. On DigitalOcean (UTC), add the environment variable `TZ` = `Europe/Rome` so a day ends at midnight in Florence.

## "To make" totals

When two or more orders are waiting, a box at the top of the Queue adds up each drink across all of them (for example "7 × Ichnusa, 4 started"), so a batch can be made in one go. Served and cancelled orders drop out automatically.

## Fun mode (light-hearted touches)

The bartender screen has a "Fun mode" button in the header (on by default, saved on the server). When on:
- a greeting with a rotating silly title above the queue, and an "On screen: Hannah / Edo" button to say who is holding the screen (remembered per device), which changes the greeting and jokes;
- a funny line when the queue is empty and a playful label on the pulsing "being made" badge;
- a short toast now and then after "Done, served" (it can mention the customer's name);
- customers see "Hannah is making it" and, once served, "Edo is bringing it" (with a short popup), instead of the generic wording.

Edit the wording in `public/fun.js` (one line per entry; `{name}` is the person on the screen, `{customer}` the customer; add a section under `people` for each person). The names come from the `BARTENDER_NAME` (makes the drinks, default `Hannah`) and `RUNNER_NAME` (brings them, default `Edo`) environment variables. The person-specific jokes in `fun.js` are matched by name.

## "Tonight so far" scoreboard

While the queue is empty, the Queue column shows a small card with today's total drinks and the top three, plus a quip about the leader when Fun mode is on (the lines are in `public/fun.js`, under `board`). It uses the same numbers as the Day report (deleted tabs are left out) and tapping it opens the Day report.

## "Most popular tonight" (customer menu)

Above the menu, customers see the drink (or two tied drinks) ordered most today, in English or Italian. It stays hidden until at least 6 drinks and 3 of the leading drink have been ordered, so a quiet night shows nothing. Only the drink names are shared, never counts or money. It follows the same numbers as the Day report, so deleted test tabs do not count. The thresholds are `MIN_TOTAL` and `MIN_TOP` in `app.js`.

## New-order sound

The bartender screen plays `public/sounds/neworder.mp3` when a new order arrives. To change it, replace that file with another MP3 of the same name. If the file cannot be loaded, a simple beep is used. Browsers (especially iPhone and iPad) only allow sound after the page has been tapped once, so tap anywhere on the bartender screen after opening it. Closing a tab plays a sound: `public/sounds/kaching.mp3` (cash register "ka-ching") for cash and `public/sounds/cardpay.mp3` (card machine beep) for card. Replace a file to change it, same name. Each menu item has a **Sound** dropdown (Menu Mgmt, under the item) that picks the sound a new order containing it plays; tapping a choice plays a preview. Items you have not changed keep the old behaviour: the Homewrecker plays `homewrecker.mp3` (about 32 seconds, a new one cuts off the one still playing), snacks play `gong.mp3`, everything else the chime. If an order has several items, the first one with a non-chime sound wins. **Name announcement** (Menu Mgmt, off by default, shared by all bar screens): speaks each new order with the device's own voice, for example "New order, Jordan M., 3 Guinness, 1 Hemingway" ("Food order, ..." for food; the first four items, then "and N more"). Modes: Off, After sound (waits for the order sound, at most 5 s), Instead of sound. Muting sounds also mutes it. **Test voice** speaks a sample. To add a sound, put the MP3 in `public/sounds/` and add one line to the `SOUNDS` list near the top of `app.js` (id, label, file); it then appears in every dropdown.

## Cheers button

With Fun mode on, a customer who has ordered something sees a "Cheers!" ("Cin cin!") button under their tab, limited to one tap every 30 seconds. The bartender screen shows a tappable toast ("Anna R. says cheers!", or "Anna R. and 2 others say cheers!") for 8 seconds, with a "Cheers back" button. Tapping it shows the customer a popup ("Hannah raises a glass to you"), using the name of the person selected in "On screen". The header shows "Cheers tonight: N" (reset each day). Each new cheers plays `public/sounds/glassclink.mp3` (replace the file to change it). Cheers are not stored, except for the daily count.

## Paying at the bar

Payment is never taken in the app. Customers are told under "Tab so far" (the line above the Send order button and the "Order sent" popup no longer mention payment). The wording is in the `payNote` string in `public/index.html`.

## Running tab on the customer screen

Once a customer has a tab, a line above the Send order button always shows **Your tab · N items · €X ›**. Tapping it (or the "Show tab" button at the top) opens the full tab in a bottom sheet: every line, the total, and, when online payment is on, the Pay my tab button. The sheet updates live and closes itself when the tab closes. The line is a solid pink bar with a large total. When the tab grows after an order it glows briefly and shows "+ N items" for a few seconds (the glow is skipped on devices set to reduce motion). The wording is in the `yourTab`, `tabItems1`, `tabItemsN` and `tabClose` strings in `public/index.html`.

## Payment types in the reports

Closed tabs are counted in three payment types: **Cash**, **Card (bar)** (the bartender closed it with Card, i.e. taken on the SumUp reader) and **Card (online)** (the customer paid with Pay my tab). The Day report, and the Week and Month reports, show a tile for each; Paid and closed is their sum. Each closed tab in the Day report is labelled with how it was paid, and online ones also show the SumUp transaction code to match against SumUp. Tabs paid online cannot be switched to Cash or Card (bar), because the money went through SumUp; bar-closed tabs can still be switched.

## Pay my tab (optional, SumUp)

Set `SUMUP_API_KEY` (the secret key, `sup_sk_...`) and `SUMUP_MERCHANT_CODE` in the DigitalOcean settings, never in the repo. Both are needed; without them nothing changes and customers still pay at the bar. Optional: `PUBLIC_URL` (e.g. `https://bar.surfventura.club`) if the app sits behind a proxy and the address it sees is not the public one.

When on, a customer with a tab sees **Pay my tab · €X** (in the tab sheet and below their order), and the "Order sent" popup offers **Pay now** next to **Keep tab open**. They can pay straight away, even while their drinks are still being made. It creates a SumUp Hosted Checkout for exactly the tab total and sends them to SumUp's payment page (Apple Pay shows there only if SumUp enables it for your account). SumUp sends them back to the app, and also calls `/api/pay/webhook`. The server never trusts either: it asks SumUp for the checkout status and only when it is PAID for the exact tab total does it close the tab as **Card** (recorded as an online payment with the SumUp transaction code, so reports match).

If drinks were still in the queue when the payment went through, the tab closes but those orders stay in the queue marked **✓ PAID online**, so they still get made and nobody asks for payment; once served they disappear a few hours later. They can't be edited, moved or removed from the tab (refund in SumUp instead), and cancelling one raises a refund alert. If anything does not match (the tab changed while paying, the tab was already closed, the amount differs) the tab is left open and a red **"<name> paid €X online"** alert appears at the top of the bar screen with the reason and the SumUp transaction code. Tap it, check the SumUp app (refund or close the tab by hand), then mark it handled. The "Paid. Thank you!" message at the top of the customer screen disappears after 15 seconds (`PAY_BANNER_SECS` in `public/index.html`), or at once if the customer orders something else. Pending checkouts are re-checked every minute for 2 hours, in case the customer closed the browser.

Testing: `SUMUP_API_BASE` points the app at another server (used for a fake SumUp in tests). A real test: pay a one-drink tab with your own card, check it closes as Card, then refund it in the SumUp app.

## Customers online

The bartender header shows "Customers online: N", the number of customer pages open right now (each open page keeps one live connection to the server; bartender screens are not counted). It is approximate: phones that lock their screen or switch apps often drop the connection, and a person with two tabs open counts twice. The Day report also shows "Most customers online" with the time it happened (saved with the other data; only the day's peak is kept).

## Auto-reload after a deploy

The server computes a build id (a hash of the code and `public/` files; override with `BUILD_ID`). Pages learn it on load, then get the current one over the live connection (and a 60 s check). When it changes, the page reloads itself once:

- **Bartender screen**: waits until no popup is open, nothing is being edited or typed, and 5 s without a tap; shows "Updating to the latest version…" for a moment, then reloads.
- **Customer screen**: reloads silently only when idle for 15 s with an empty cart and nothing open.

A one-reload guard per version prevents loops.

## Ordering hours and the open/closed switch

Ordering follows opening hours in bar time (`BAR_TZ`, default `Europe/Rome`): **Wed-Sat, 6 pm until 1 am** (so Thursday-Sunday 00:00-01:00 still count as the night before); closed Sunday, Monday and Tuesday. While closed the server refuses new orders and customers see a disabled button plus the hours (in English or Italian); they can still see their tab. Screens update the moment the hours start or end.

In **Menu Mgmt**, the Ordering button cycles **Auto** (follow the hours), **Closed (forced)** and **Open (forced)** (for a special night). The Orders screen shows a red note while ordering is closed. The choice is saved across restarts.

To change the hours, set environment variables: `ORDER_DAYS` (0=Sun..6=Sat, default `3,4,5,6`), `ORDER_FROM` (`18:00`), `ORDER_TO` (`01:00`), `BAR_TZ`. Set `ORDER_DAYS=""` to turn the schedule off.

## Link previews (WhatsApp, iMessage, etc.)

The customer page has Open Graph tags (title, description, and a 1200x630 image, `public/og.jpg`). The server fills in the full address from the request, so it works on any domain. To change the wording, edit the `og:` lines at the top of `public/index.html`; to change the picture, replace `public/og.png`. Apps cache previews, so a changed preview may take a while to show for links already shared. The bartender page has its own small card (`public/og-bar.png`) and is marked noindex.

## Order size limits

One order can hold at most 8 of any one drink and 12 drinks in total. The + button stops at the limit with a short note (English or Italian), and the server enforces the same limits. Change them with the environment variables `MAX_PER_ITEM` and `MAX_PER_ORDER`.

## New-order flash

When a new order arrives while the bartender screen is open, its card flashes a blue glow for about 10 seconds (alongside the chime). The blue stripe stays until someone taps Start making.

## Bartender screen tabs in the URL

The bartender screen keeps the open tab in the address, so a reload stays on it and it can be bookmarked: `/bar?tab=orders`, `/bar?tab=report`, `/bar?tab=events` (Event Mgmt) and `/bar?tab=menu` (Menu Mgmt). Opening `/bar` with no `tab` goes to the last tab used in that browser session, or Orders and tabs.

## Events list page (/events)

`/events` is a public page titled "Which event are you registering for?" that lists every upcoming event (name, date or weekly day, time, spots left, price, and a "You're registered" tag for people already signed up). Tapping an event opens its own page at `/e/<id>` to register. English and Italian, like the other pages. Good for a QR code at the bar or a link in a bio when there is more than one event.

## Check card payments against SumUp

In Reports (day view), **Check card payments** compares every tab closed as *Card (bar)* with the card-reader payments SumUp has for that day (same amount, taken up to an hour before the tab was marked paid or up to 15 minutes after; each payment is used by only one tab, except one payment that covered an open tab plus unpaid tabs). It lists tabs marked Card with no SumUp payment, and reader payments with no tab. Each unmatched item has a **Dismiss** button (for example a tab that was never paid); dismissed items move to a collapsed *Dismissed* list with **Undo** and stop counting as needing a look. When SumUp's description for a reader payment contains the tab's name, that payment is preferred over others of the same amount, and the description is shown next to each payment on the page. Matched SumUp codes are saved on the tab and appear in the CSV export. Needs the SumUp API key to have the `transactions.history` permission; reader payments can take a few minutes to appear at SumUp.

**Card close needs a SumUp payment:** when a bartender taps *Mark paid · Card*, the server first looks for a card-reader payment of exactly that amount at SumUp (taken up to an hour before, or a few minutes after, and not already used by another tab). If it finds one, the tab closes and a green note confirms it. If not, the tab stays open and a red note offers *Check again* (the reader can take a minute to report); cash is always available. If SumUp itself cannot be asked (offline, or the key lacks the `transactions.history` permission) the tab closes as before and the bar is told. Switching a tab to card from the report is not checked here; the day check on the card check page covers it.

## Unpaid tabs (dormant)

If a tab was closed as card but SumUp never got the payment, move it to **Unpaid tabs**: from the card check page (**Move to unpaid**) or from the red note right after *Mark paid · Card*. The tab leaves the paid sales and waits in a collapsed *Unpaid tabs* section on the Orders screen (count and total in the heading; a search box appears once there are more than five), with **Paid card**, **Paid cash** and **Write off**. Paying it later counts as a sale on the day it is paid, and goes through the same steps as closing a tab: a confirm popup, and for card SumUp must show a matching payment (otherwise it stays unpaid). Reports show it as an *Unpaid, waiting* tile on the day it was originally closed (not in the totals).

When the person comes back, the bar sees "Also owes €X from Dec 6" on their open tab (matched by profile first, then by the exact name), and a **Total owed** line (open tab plus unpaid) under the tab total. The customer banner shows the same combined total once they have an open tab, and the tab area at the bottom of their screen lists the unpaid items, a **Total owed** line, and a **Pay my tab** button for the whole amount (one SumUp payment that closes the open tab and settles the unpaid ones). *Mark paid · Card* and *Mark paid · Cash* on that tab then settle everything in one go (one card payment for the whole amount, checked against SumUp as usual); small *Only this tab* buttons pay just the open tab. Customers with a profile also see an *unpaid tab* banner at the top of the menu with **Pay now** (SumUp checkout; needs SumUp set up). Customers without a profile are only matched by name at the bar.

## Export reports (CSV for Excel and Google Sheets)

On the Reports tab, **Export CSV** downloads one row per sale for the day, week or month currently shown: Date, Time, Customer, Items, Total (EUR), Payment (Cash, Card (bar), Card (online), Remote order, Open (not paid), Paid (type not set)), SumUp code and Type (Tab or Event ticket). Deleted tabs are left out, open tabs show as "Open (not paid)", and paid event tickets get their own rows. The box next to the button picks the format: **Excel (Italy)** uses `;` between columns and `,` for decimals (what Italian Excel expects), **Sheets or Excel (US)** uses `,` and `.`. The choice is remembered on that device. In Google Sheets use File, Import, Upload. Names that start with `=`, `+` or `@` are prefixed with `'` so they cannot run as formulas. Endpoint: `GET /api/bar/report.csv?range=day|week|month&date=YYYY-MM-DD&fmt=it|us` (bar PIN required).

## QR-only ordering (VENUE_KEY)

Set the environment variable `VENUE_KEY` (a long random string, e.g. 16+ letters and digits) on the server. The page, the menu, profiles, the cart and the tally work for everyone. What differs is how an order is sent:

- **Opened from the QR code (`?k=<VENUE_KEY>`):** the order goes straight to the bar screen and is paid at the bar, as before.
- **Opened without the key:** a yellow notice reads "Remote order", and the send button reads "Pay and order · N items · €X". It starts a SumUp checkout (`POST /api/orders` answers `202 {pay: url}`), and **the order only reaches the bar screen after SumUp confirms the payment** (checked with SumUp directly, never trusted from the browser; the 60-second sweep also catches customers who close the page after paying). The order shows on the bar screen already marked PAID with a purple **REMOTE ORDER** tag (queue cards show their tags as one row of same-size colored pills: New, Food, Paid online, Remote order, Added by bar, the "being made" line, and the View complete tab link), and is recorded as a card sale in the reports. In Reports there is a **Remote orders** box (a filter, like the others, with a globe icon; it is part of Card (online), and only shows when there were remote orders) and the week/month view lists it too. If the amount paid does not match, no order is created and a payment alert appears so you can refund it in the SumUp app. This needs SumUp set up (below); without it, ordering without the key is refused and the send button reads "Scan the QR code at the bar to order". A customer without the key cannot see their tab or order status in the page (those need the key), only the "Order sent!" confirmation after paying. Limits: 6 checkouts per 10 minutes per address, and 10 new profiles per hour per address.

Orders (with the key), tabs (`/api/table`), cheers and tab payment still require the key. 
Event pages (`/e/<id>`) and event registration stay public so they can be shared. If `VENUE_KEY` is empty the restriction is off. Changing the key invalidates every printed QR code, so print new ones afterwards.

## Event Mgmt tab (timeline, Guests and Details)

The **Event Mgmt** tab (this replaces the separate Event Registrations and Event Mgmt tabs) opens on a timeline of event cards (date on the left; time, title, location, guest count, avatars and picture on the card), with an Upcoming / Past toggle. Tap a card or "Manage Event" to open that event's editor; "All events" goes back. Past shows one-off events whose date has gone by (guest counts are only shown for upcoming ones).

## Event Mgmt layout

Events show as one compact row each (title, when, registration/max/Luma tags). Tap a row to open its form (one at a time). Rarely used fields (Italian title, link and link button) sit under "More options"; descriptions and the Luma link stay in the main form. Add event opens a new row; Save changes stays pinned at the bottom, with an "Unsaved changes" note.

## Shareable event registration links

Every saved event has its own public page at `/e/<event id>` (for example `/e/paint-night`). It shows the event, spots left and the registration form (name, email, extra people), in English or Italian, and uses the same registrations as the customer page: they appear in Event Registrations, count toward the max, and can be cancelled by the same person from the same phone. Repeating events always show their next date. In **Event Mgmt**, open an event and use **Copy link**. The link is fixed when the event is first saved (renaming the event does not change it). Pasted into WhatsApp it shows a card with the event title, date and description. If an event has passed or doesn't exist, the page says it is no longer open (HTTP 404).

## Event pictures and the event page

In **Event Mgmt**, open an event and tap **Add a picture** (JPG, PNG or WebP; the browser shrinks it to at most 1600 px first, the server accepts up to 3 MB). Tap **Save changes** to publish it. The picture shows at the top of the event's page (`/e/<id>`), on its card on the customer page, and as the preview image when the link is pasted into WhatsApp. Without a picture the page uses a warm sunset header with waves.

Pictures are stored in `data/uploads/` and, when Spaces is configured, copied to the bucket under `uploads/`; after a redeploy they are fetched back from the bucket the first time they are requested. Replaced or removed pictures stay in the bucket (they are tiny) and can be deleted by hand.

The event page shows the date tile, time and place, the description, who is going and spots left, the registration form, a confirmation with **Add to calendar** (.ics) after registering, and **Share**. The venue line is set in `public/event.html` (`PLACE` and the `place` texts).

Each event can have its own **Location** (Event Mgmt → Details, main form). Blank = "Surf Ventura, Florence". When set, the event page shows it in the facts card as a Google Maps link and the calendar (.ics) file uses it as the LOCATION.

## Event page themes

Each event has its own look, set in **Event Mgmt** under "Page theme": Sunset (default), Ocean, Midnight, Charcoal (neutral dark with light grey highlights), Garden, Terracotta or Paper. Optionally pick a custom accent color, which recolors the header, buttons and highlights and tints the background (dark themes keep their dark background). Text colors adjust automatically for contrast. A picture, if the event has one, stays at the top. Save changes, then use Open next to the event's link to preview. The theme is stored on the event as `theme` and `accent` in `events.json`; the palettes are in `public/event.html` (`THEMES`).

## Animated background effects

In **Event Mgmt**, under the theme, each event can have a "Background effect": Binary rain (1s and 0s), Drifting glow, Waves or Stars, with an option to also show it behind the whole page. The effects are drawn on a canvas (no images or libraries), use the theme's colors, run at about 30 frames a second, pause when the tab is hidden, and show a still frame for visitors who have reduced motion turned on in their phone settings. Stored on the event as `fx` and `fxFull`.

## Host and guest list on the event page

Each event page shows "Hosted by" (default `HOST_NAME` env, "Jordan"; override per event under More options) and, under the going count, avatar circles with "Bryan V., David B. and 4 others". Only first name + last initial is shown (no opt-in checkbox for guests), and only if the event's "Show who is going" box is on. Emails are never exposed.

## Event page themes and effects (update)

Themes: Sunset, Ocean, Obsidian (black + champagne gold), Velvet (deep wine + rose gold), Charcoal, Garden, Paper. Events saved with the retired Midnight theme now show Obsidian, and Terracotta shows Sunset.
Effects: Binary rain, Drifting glow, Waves, Stars, Neon sign flicker, Constellations, Aurora, Bubbles, Rain on glass, Paint blobs.

## Customer profiles (recovery code)

Customers can keep a profile so they see their past orders and don't retype their name. There is no password and no email.

- **Sign up:** entering a name and last initial automatically saves a profile (there is no checkbox). A short note in the dialog says so, and the next screen shows the 6-digit recovery code with a "Got it, let me order" button. The phone stores a private token, so it stays signed in. Customers can delete their profile any time under Account options, then Delete account.
- **New phone:** "I have a recovery code" in the name dialog restores the profile and name. After 5 wrong tries from one address the server pauses attempts for 15 minutes.
- **Profile page** (person button in the header; a full page at `#profile`, with a Back to menu button and the browser back button working): photo (resized to 384px on the phone before upload), name and last initial (can only change while the tab has no orders), recovery code with Copy and New code, order history with Order again, a "Your usual" shortcut after two orders, Sign out, and Delete account.
- **History:** an order is logged when the bartender marks it "Done, served". It is removed again if that is undone. The last 100 orders are kept.
- **Privacy:** stored in `profiles.json` (backed up to Spaces like the other data files). Delete account deletes the profile, photo and history. Profiles unused for 365 days are deleted automatically. Photo URLs are public but unguessable. The profile endpoints also need the venue key, like the rest of customer ordering.

## Members tab (bar screen)

The **Members** tab (`/bar?tab=members`) lists everyone with a customer profile, most recently seen first: photo, name, joined and last-seen dates, number of served orders and total spent. Search by name. Tap a member to see their last 10 orders. **Show recovery code** reveals their code so you can help someone who lost it, and **Delete member** removes the profile, photo and history (asks to confirm). It is behind the bar PIN like the rest of the bar screen.

## Profiles and event registrations

A registration made while a phone has a profile is linked to it (new registrations only; earlier ones stay unlinked).

- **Prefilled form:** the event page fills in the name and, once known, the email. The first registration saves its email on the profile. "Delete account" removes it.
- **One registration per profile per event**, as well as one per email. A restored profile on a new phone sees the event as already registered and can cancel it.
- **Profile page, My events:** upcoming registrations with a confirmed Cancel, and the last 10 past events.
- **Bar screen:** the Members tab lists each member's email and event registrations, and shows an event count. In an event's Guests list, profile registrations are tagged "Member".
- **Deleting a profile** (Delete account, the 12-month purge or Delete member) keeps the registration itself but removes the link, so event headcounts do not change.
- `/api/profile/me` works without the venue key, because event pages are opened from shared links. It still needs the profile's private token. Profile creation is rate-limited per address.

## Adding guests from the bar screen

Event Mgmt, then an event's **Guests** pane:

- **Add guest** opens a form. Search the **members** list and tap a name to register them with their profile (it then shows under "My events" on their phone), or type a name for a walk-in. The email is optional for walk-ins. Extra people: 0 to 5.
- If the event is **full**, the form shows how many spots are left and the button becomes **Add anyway**.
- **Walk-ins − / +** is a quick headcount for people without a name. It is one "Walk-ins" entry per event that counts toward capacity and is hidden from the public guest names.
- Bar-added guests are tagged **Added by bar** (or **Member · bar**) in the list and can be removed like any other. "Copy all emails" skips guests without an email.

## Language and profiles

Without a profile the EN/IT switch sits at the top right of the menu. Once a phone has a profile, the switch moves into **Account options** on the profile page. The chosen language is saved on the profile, so it follows the customer to a new phone after a recovery-code restore. A `?lang=` link still overrides it.

## What's being ordered (tonight's tally)

A page at `#feed` (link under the menu header, shown to everyone, no profile needed) is a leaderboard of the most-ordered items of the last 18 hours (trophy header; gold crown, silver and bronze rows for the top three; a count and a bar on each), up to 8. It is anonymous: no names, photos, tabs or prices. Cancelled orders and deleted tabs never count. Endpoint: `GET /api/feed` (venue key required like the menu). Each row has a **+** button that adds one of that drink to the customer's order and returns to the menu (hidden for drinks no longer on the menu). Settings: `TALLY_HOURS` (default 18, never more than `FEED_HOURS`). Closing a tab keeps a slim copy of its orders in `state.json` for `FEED_HOURS` (default 18) so the tally survives closing tabs and midnight.

### Delete account and pending deletion

If a member taps **Delete account** and has no orders on record, the profile, photo and event sign-ups are deleted immediately. If they do have orders (open or served), nothing is deleted: the profile is marked **pending deletion**, sharing is switched off, and the phone is signed out (the recovery code stops working too). The Members tab shows a red "Pending deletion" line. The bartender can then **Delete now** (permanent) or **Keep member** (clears the mark). Pending profiles can't be picked for new tabs.

## Taking orders at the bar

The Orders tab has a **+ New tab** button. The bartender searches members and open tabs, or types a new name (first name and last initial) and the app creates a profile for them, showing the recovery code so they can claim it on their phone later (or picks "Tab only" for a nickname with no profile), taps drinks with +/−, optionally adds a note, and adds it. Members also get a "Same again" button that refills their last served order. The order goes into the normal queue with an "added by bar" label and lands on that person's tab; for members it is linked to their profile like an app order. Endpoint: `POST /api/bar/new-order {memberId | newProfile:{name,init} | name, items:[{id,qty}], note}` (bar PIN required). The older per-tab "+ Add drink" dropdown still works for single drinks.

## Game night theme

A new page theme, **Game night** (deep purple with arcade yellow), and a new background effect, **Dice and cards** (dice and card suits drifting down the header), are in **Event Mgmt**. They work independently, so Dice and cards also suits other themes. In `events.json` use `"theme": "gamenight"` and `"fx": "dice"`.

## Remembered name and email on sign-up forms

Members with a profile already get their name and email filled in. Everyone else gets the name and email they used for their last registration filled in too (kept only in that phone's browser storage, never sent anywhere except with a registration). They can still change both fields.

## Speed

- Pages, scripts and JSON replies are sent gzip-compressed when the browser accepts it (about a quarter of the size).
- Pages and other files carry an ETag, so a returning visitor gets an empty "not modified" reply when nothing changed. Processed pages are kept in memory and rebuilt automatically when a file changes.
- The logo is the porthole: `public/logo-porthole.png` (header), `public/icon-porthole.png` (tab and home-screen icon), `public/og.jpg` and `public/og-bar.jpg` (share previews). The old `logo.png` and `logo-sm.png` are no longer used, but are kept in case anything links to them.

### Fewer refreshes on busy nights

When something changes, the server now bundles changes that arrive within a quarter of a second into one notification, and says what kind of change it was (menu, orders or events). Customer phones only refetch that part: a new order refreshes their order list and popular items, not the whole menu and events. The bartender screen still refreshes everything on any change.

## Short links for events

In **Event Mgmt**, open an event, go to **Details** and use **Short link**. Tap **Make short link** for a random 5-letter one, or type your own name first (for example `trivia`). The link looks like `yourdomain/s/trivia` and sends people to that event's registration page. It keeps working for a weekly event week after week. **Remove** switches it off. If you point a short domain at the same app, the same `/s/<name>` path works there. Short links are kept in `events.json` as `"short": "trivia"`.

## Ingredients in the order queue

Each drink on an order card in the queue shows its ingredients in smaller grey text on the right. They come from the item's menu description, in the bar screen's language, so editing a description in Menu Mgmt changes it. Drinks with no description show nothing.

## Recipes in the bar queue

Each drink in a queue card has a "How to make" toggle (folded by default, and it stays open across refreshes). It shows the method, glass, ice, measured ingredients, how-to and garnish. Default specs live in `recipes.json`, keyed by menu item id, and are merged in at read time, so they apply even to an existing live `menu.json`. A menu item's own `recipe` (set through `POST /api/bar/menu/<id>/edit` with a `recipe` object; `null` clears it) overrides the default. Drinks without a recipe keep the old one-line ingredient text. The recipe is remembered per drink on that device: once you open it for a drink, every order of that drink shows it open (also after a reload) until you fold it. Each time a recipe is opened it is counted (not when it is folded), and the Day, Week and Month reports show a "Recipe lookups" list under Drinks sold, so you can see which recipes the team has to look up most.

## Editing a waiting order

Each queue card has − and + per drink (− at 1 removes it) and an "+ Add drink" button (same picker as tabs). Available while the order is new or being made. `POST /api/bar/orders/<id>/items` takes `{id, delta: 1|-1}` or `{id, remove: true}`; the tab total follows, and an order with no drinks left is cancelled. Limits: 20 of one drink, 30 per order.

## Food and drinks on separate cards

Food (the Snacks category) takes longer than drinks, so a new order is split into a drinks card and a food card (`kind: 'food'`, shown with a Food tag), each started and served on its own. The tab and its total are unchanged. Adding a food item to a drinks card (or the reverse) with "+ Add drink" puts it on the table's matching open card, or creates one.

## Bar screen offline notice

The server knows when a bartender screen is connected (the bar page's live connection, or a recent `/api/bar/state` fetch). If none has been seen for 30 seconds when a customer sends an order, the order is still saved and the response carries `barOffline: true`; the "Order sent" popup then asks the customer to catch a bartender to confirm it. A hook for faster fallback alerts (light, WhatsApp) can key off the same `barOnline()` check.

## Reports (day, week, month)

The "Day Report" tab is now "Reports" with a Day / Week / Month switch and ‹ › arrows. Day is the original report (customers, delete/restore, drinks sold). Week (Monday to Sunday) and Month show total (with the change against the previous period), paid and closed, tabs, average per tab, busiest day, a bar chart of sales per day, the days or weeks inside the period (tap one to open it) and the top 15 drinks. They use the stored closed tabs, leave out deleted tabs, and add today's open tabs to today. API: `GET /api/bar/report?range=week|month&date=YYYY-MM-DD` (day reports keep using `?date=` alone). Day boundaries follow the server clock, as the day report always has.

The flame on a popular drink in the customer menu now also carries a "Popular tonight" label (Italian: "Popolare stasera").

Popular tonight is now the top three sellers of the day (still on the menu, each ordered at least twice, and only once 6 or more drinks have been sold with the top one at 3 or more). A tie for third place does not add a fourth.

## Compact top of the customer page

Smaller logo, a smaller "Surf Ventura" title, no visible "Menu" heading (kept for screen readers). The Upcoming events section keeps its original look (heading with show/hide arrow and the swipeable cards).

Experiment: the category pills sit below the Upcoming events, above the popular line, and stay pinned to the top of the screen once you scroll past the events. To go back, move the `<main class="evmain">` block (events) after the `<nav class="catnav">` in `public/index.html`.

The Snacks category icon is now a box of fries (customer menu, order feed chips and the bar screen), replacing the cookie. Colors: Wine is red and Snacks is purple.

## Costs and margins (owner only)

A **Costs** tab in the bar screen, behind the `OWNER_PIN`. Five wrong owner PINs lock that device out for 10 minutes. The data lives in `costs.json` (backed up to Spaces like the other files).

- **Ingredient prices**: enter what you pay for a bottle or pack and how much is in it (ml, or pieces for lime, sugar cubes, mint). Ingredients are listed automatically from the recipes; unpriced ones show first. Changing a price updates every drink that uses it.
- **Margins**: one row per menu item with price, price without IVA, cost, profit and margin %, lowest margin first (under 70% is amber). Recipe drinks show a cost breakdown and which ingredient prices are missing. Items without a recipe (beer, soda, fries) take a cost typed straight into the row. A typed cost overrides the recipe until you tap "Use recipe cost".
- **Settings**: IVA % on menu prices (default 10, confirm the right rate with your accountant), spillage allowance % added to every cost (default 5), and how many ml "Top" in a recipe counts as (default 100). Dashes count as 1 ml, drops as 0.05 ml, a rinse as 3 ml; pinches and optional lines are ignored.
- Margin = (price without IVA − cost incl. spillage) ÷ price without IVA.

### Running costs (Costs tab, "Running costs")

Regular costs such as rent, staff, electricity, water, insurance and licences. Each has a name, a category (People, Premises, Admin and licences, Other), an amount and how often it is paid (weekly, monthly, every 2 months, quarterly, yearly). They are shown grouped by category with a monthly subtotal. Everything is converted to a per-month figure, and a per-opening-day figure using the "Days open per week" setting (default 6): per day = per month × 12 ÷ (52 × days open). Stored in `costs.json`, owner PIN only.

### Finding and costing snacks and other non-recipe items

The Margins list has a search box and a category filter. Items without a recipe (wings, nuggets, fries, beer) take either a cost typed per portion, or "Work out from purchase": what you pay ÷ servings it makes (for example a €9 bottle making 6 glasses, or a €42 case making 30 portions is €1.40 each). A typed cost and a pack cost replace each other. Spillage is added on top as for every item.

### Starting estimates for ingredient prices

Until you save a real price, each recipe ingredient uses a built-in estimate (Italian wholesale, mid-range brands, ex-IVA). They show "estimate" in Ingredient prices. Saving a price replaces the estimate for that ingredient. Estimates are never written to `costs.json`. Items without a recipe still need their own cost.

### Neat, rocks, wine, beer, soda and snacks

- **Neat and rocks** items are costed as one pour of the spirit named in the item (for example "Jameson"). The pour sizes are the "Neat pour" and "Rocks pour" settings (default 40 ml each). The spirit's bottle price is in Ingredient prices, so a neat and a rocks of the same whisky share one price.
- **Wine, draft and bottled beer, soda, coffee and snacks** start with built-in purchase estimates (what you pay and how many servings it makes; draft assumes 0.4 L large and 0.2 L small glasses). Typing a cost or using "Work out from purchase" replaces the estimate for that item.
- Estimates are in the code, not in `costs.json`.

## Paying by card or cash

Each open tab has a "Close tab" row with two buttons, Card and Cash, each showing the total. Tapping one closes the tab and records how it was paid (`payMethod` on the closed tab). Day, week and month reports show Card and Cash totals next to "Paid and closed", and each closed tab in the day report is tagged. A wrong choice can be fixed there with "Switch to cash/card". Tabs closed before this feature have no method: they count in "Paid and closed" but in neither Card nor Cash until you tag them with the Card or Cash buttons in the day report.

### When a tab was opened

Each open tab shows "opened 9:14 PM · 85 min" next to its name: the time of its first order and the minutes since (it refreshes every 30 seconds) (shown in the time zone of the device viewing the bar screen). It also works for tabs that were already open, because it comes from the orders themselves. After 60 minutes the minutes turn amber, orange at 90 and bold red at 120. Food orders get a bold amber FOOD badge and an amber stripe down the left edge of the card. Tapping Card or Cash on a tab opens a confirmation showing the name, total and payment method (with a warning if drinks are still in the queue); nothing closes until you confirm. When no drinks are waiting, the queue shows a calm night scene (saguaro under a crescent moon) with the message on top of the sky. Each order in the queue has a "View complete tab" link that scrolls the Tabs column to that person's full tab and outlines it briefly. A new order flashes blue with a large glow and a "NEW" badge until someone taps Start making (or serves or cancels it); an order being made keeps a clear pink pulsing glow until it is done. Kitchen-time alert: when a food order has been in "Being made" for 10 minutes (the time it was started is recorded on the order), the card pulses red with a red "Food in the kitchen N min" strip, and a red banner at the top of the bar screen (visible on every tab) says so; tapping the banner jumps to the order. It clears when the order is served or cancelled. Orders already being made before this was added have no start time, so they do not alert. The limit is `FOOD_ALERT_MIN` in `public/bar.html`. On a phone the Running costs list stacks each cost on two lines (name, amount and how often; then the monthly figure and the Edit button) so Edit is always on screen. The Tabs heading shows how many tabs are open, e.g. "Tabs (3)" (it ignores the search box and disappears when there are none). Move items between tabs: each tab card has a "⇄ Move items" button. Tick the lines to move (for a line with several units, use − / + to choose how many), then "Move N items (€X) →" and pick the destination tab (or "+ New tab…" and type a name). Both totals update, the moved lines show "moved from <name>" on the destination, and any drinks still in the queue follow the move without beeping or flashing again. Only the bar can do this; customers cannot. The moves are logged in `state.moves` (last 500). Splitting: when exactly one line is ticked, a "Split…" button appears next to Move. Choose how many units, tap Split, type a name for each person (existing tabs autocomplete; new names create new tabs), adjust each person's count with − / + if it is not 1 each, and tap Move. It is all-or-nothing: if the tab changed in the meantime nothing moves. The server accepts `{splits:[{to, items}]}` on the same move endpoint.

## Paid events (optional, needs SumUp online payment)
In **Event management** each event has a **Price per person (€)** field. Leave it empty or 0 for a free event.
- When a customer registers for a priced event the page sends them to the SumUp payment page. The total is price × (1 + guests); guests pay too.
- The spot is **not held**. The person is added to the guest list only after SumUp confirms the payment (their phone is brought back to the event page, and the server also re-checks pending payments every minute). If the event filled up while they were paying, or the same person registered twice, a **refund alert** appears in the bar's payment alerts. Refund it in the SumUp app, then mark it resolved.
- Paid registrations can't be cancelled by the customer (the page says to contact the bar). If the bar removes a paid guest from the guest list, a refund alert is raised so it isn't forgotten.
- The bar guest list shows "Paid €X" on online-paid guests. Guests added by the bartender (add guest / walk-ins) never go through payment.
- If SumUp isn't configured, registering for a priced event shows "Online payment is not available right now".
- Event ticket money is not yet counted in the reports (it lands in your SumUp account).

## Event tickets in the reports
Online-paid event registrations show up in the day, week and month reports as an **Event tickets (online)** tile (amount and number of registrations; the day report also lists who paid for what). They are counted on the day the payment was confirmed. They are kept separate from the drink totals, so "Day total", "Average per tab" and the card/cash tiles are unchanged.

## Report boxes filter the list
On the day report, the boxes at the top are buttons. Tap **Cash**, **Card (bar)**, **Card (online)**, **Paid and closed** or **Still open** to show only those tabs in the list below; **Event tickets (online)** lists the ticket payments. Tap the highlighted box again (or **Day total**) to show everything. The week and month reports are unchanged.

The report boxes and the tab list rows share one icon per payment type (receipt, check, card, phone, banknote, ticket, clock) so you can match them at a glance.

### Break-even goal (Costs tab and Orders screen)
Under "Running costs" a line shows the **sales needed per opening day to break even**: the per-opening-day running costs divided by the average gross margin, then raised by the IVA % so it matches the menu prices the till shows. The margin is weighted by what was really sold in the last 60 days (closed tabs); with no recent sales it falls back to the plain average of the menu margins. It covers the running costs only, and assumes the costs you entered are before IVA.
The same figure appears at the top of the **Orders and Tabs** screen as tonight's goal, with a progress bar of today's sales (closed and open tabs) plus online event tickets paid today, shown as a separate purple part of the bar and counted at face value. Bartenders see only that one goal figure and the progress, not the costs behind it. If no running costs are entered, the bar is hidden.

## Emails (optional, Resend)
Set two environment variables on DigitalOcean to turn emails on; without them nothing is sent and the email options stay hidden:
- `RESEND_API_KEY`: an API key from resend.com.
- `EMAIL_FROM`: the sender, for example `Surf Ventura <hello@surfventura.club>`. The domain must be verified in Resend (add the DNS records Resend shows you), otherwise Resend refuses to send.

What gets sent (English or Italian, following the language the person registered in):
- **Confirmation** when someone registers for an event or when a paid registration is confirmed (date, time, place, number of people, and the paid amount).
- **Reminder** once, when the event starts within 24 hours. Anyone who registered inside that window is not reminded (they just got a confirmation).
- **Changes**: if you change an event's date, time, place or title in Event management, everyone registered gets an update email. Edits to the description, capacity or price send nothing.
- **Cancellation** when you delete an event: registered guests are emailed, and every paid guest also raises a refund alert for the bar.
- **Sign-in code**: on the profile screen a customer can tap "Sign in with email instead", enter the email on their profile and get a 6-digit code (valid 10 minutes, 5 tries, 3 requests per address per 15 minutes). The reply is the same whether or not the address has a profile. Recovery codes keep working. A profile gets its email from event registration, or the customer can enter it under their profile ("Email").
- Walk-ins added by the bar never get emails. Sends are best-effort and retried once; failures are only logged.
- Settings for tests: `RESEND_API_BASE` points at a stand-in server.

### Recovery code by email
When a customer adds or changes the email on their profile (Profile, "Email"), we email them their recovery code. It is sent only when the address is new or changed, and at most 3 times a day per profile, so the field cannot be used to spam someone else's inbox. An email picked up automatically from an event registration does not trigger it, only the profile field does. Sending needs the email settings above. An email address can belong to only one profile; adding one that another profile already uses is refused ("That email is already used by another profile."). In the profile, the email field is shown on the main page only while no email is saved; once saved, it disappears and the address is edited under Account options (Email, Edit).

## Name filter

Rude or hateful words (English and Italian) are rejected in names: profile create/update, tab names on orders, and event sign-ups. Matching ignores accents, spacing, repeated letters and number/symbol swaps (f*ck, sh1t, cazzzo). Long words match anywhere; short ones only as a whole word, so real names like Dickens or Negroni pass. The customer sees "Please use your real name." and the name dialog stays open. Bartenders adding a tab from the bar are not filtered. The word lists are `BAD_SUB` and `BAD_WORD` in `app.js`. Profile photos are not checked automatically; a bartender can delete a member in the Members tab.
