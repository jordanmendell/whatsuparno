# DanteKnows: Florence markets and events

One page that shows what is on in Florence, day by day: weekly markets, Christmas markets, and events read from
a few public listings. English and Italian. Two dependencies (the Anthropic SDK, for translations, and sharp, for small copies of card photos at `/thumb`; run `npm install`); needs Node 18 or newer.

## Run it

    node server.js

Then open http://localhost:3000/ (`/florence` shows the same page).

Settings (all optional):

- `PORT`: default 3000.
- `DATA_DIR`: where the data files live. Default `./data`.
- `FLORENCE_SYNC_HOURS`: how often the event sources are read. Default 6.
- `SYNC_TOKEN`: turns on a manual refresh. `curl -X POST -H "Authorization: Bearer <token>" https://<site>/api/florence/sync` re-reads every source now. Each deploy or restart also runs a sync a few seconds after start.
- `ANTHROPIC_API_KEY`: turns on English versions of Italian listings. At each feed refresh, titles and descriptions not seen
  before are translated with Claude (`claude-opus-5-5`) and kept in `data/florence-translations.json` (backed up with the
  other files), so each listing is translated once. Without the key the page shows listings as the sources write them.
- `TZ`: set `Europe/Rome` on a server so server logs match Florence time (the page itself always uses Florence time).
- `TLS_CERT`, `TLS_KEY`: paths to PEM files to serve HTTPS directly. Usually a proxy (see `deploy/Caddyfile`) does this instead.

## Admin and suggestions

Set `ADMIN_PASSWORD` to turn on the admin at `/admin` (without it the admin is off). Signing in keeps you signed in
for 30 days on that device; changing the password signs everyone out. Eight wrong tries lock that address out for 15 minutes.

- **Events**: add events by hand (`data/florence-events.json`), and edit or hide any event from the feeds. Feed edits
  are kept in `data/florence-overrides.json` by the event's id, so they survive every feed refresh; fields you did
  not change keep following the feed. "Undo edits" goes back to the feed's version.
- **Markets**: add, edit or delete the markets in `data/florence.json`, including their schedules.
- **Suggestions**: visitors can send "Suggest an event" (link at the bottom of the page) or "Suggest an edit" (on any
  listing's page). They wait in `data/florence-suggestions.json` until you open one, check it in the editor and save
  (approves it), or reject it. Spam checks: a hidden field bots fill in, a minimum time to fill in the form, a limit of
  5 suggestions an hour per address, a cap on links, and at most 300 waiting.

All three files are backed up to Spaces with the others.

## Reminder emails ("Remind me")

Every listing with dates ahead has a bell on its card and a "Remind me" button on its page. The visitor picks a date
(any open day for museums and long exhibitions, otherwise one of the next dates), when to be emailed (a week before,
the day before or the evening before, the morning of at 8:00, 3 hours or 1 hour before; only times still ahead are
offered) and their email. At that time they get one email in the language they used, with the title, date, place,
directions and links. Right after setting it they get a confirmation email (same look, their language) saying when the
reminder will arrive, with a button that cancels just that reminder. Code: `remind.js` (server, scheduler, email) and `WASuggest.remind` in `public/suggest.js` (form).

- `RESEND_API_KEY`: turns sending on (Resend REST API, no extra dependency). Without it reminders are still stored and
  wait, and the admin page says email is off. A reminder whose listing has already started is dropped, never sent late.
- `EMAIL_FROM`: the sender, e.g. `DanteKnows <hello@danteknows.com>` (the domain must be verified in Resend).
- `EMAIL_TO` (optional): gets a short note when a reminder is dropped after repeated send failures.
- `SITE_URL` (optional): the address used for links in emails. Default `https://danteknows.com`.

Reminders are kept in `data/florence-reminders.json` (backed up to Spaces) and checked every minute. A sent reminder
is deleted with its address; only counts are kept. Each send uses the reminder's id as Resend's Idempotency-Key, so a
restart mid-send never emails twice. **My reminders** (`/reminders`, linked from the page footer, the form and every email): with no token it lists the
reminders set from this browser (the browser keeps each reminder's id and signed token in localStorage, and the email
address only in localStorage) and offers "Email me my link", which emails a signed link for the address only if it has
reminders, at most once per 15 minutes per address and 5 tries an hour per IP, and answers the same either way. With
`?t=<address token>` (in every email) it lists every reminder for that address with Remove buttons and Remove all;
`?r=<id>&t=<token>` shows one reminder. Nothing is ever listed from a typed address alone. Every email also carries a
one-click List-Unsubscribe header to the address link. Spam limits: a hidden field, a minimum fill time,
10 reminders an hour per IP, 5 new reminders (so 5 confirmations) an hour per address, 20 waiting per address,
5000 waiting in all; a confirmation is sent once per reminder (Idempotency-Key `dk-confirm-<id>`). The admin Events tab shows waiting, sent,
cancelled and missed counts.

## Markets

The markets and their schedules are in `florence.default.json`. On first run it is copied to `data/florence.json`;
edit that copy to change what the live site shows (no restart needed). Entries in the default file marked
`"sync": true` are added to an existing saved copy automatically.

The museums are in `florence-museums.json` (all marked `sync`). Hours come from the Comune di Firenze tourist
office sheet (destinationflorence.com, "Orario musei") and the museums' own sites. Besides `days`, `from`/`to`
and `exceptDates` (`"12-25"`), a schedule can carry `season: ["MM-DD", "MM-DD"]` (every year, may wrap past
New Year) and `exceptNth: [[weekday, n]]` (closed on the nth such weekday of the month; -1 is the last).
Under All (no search) the museums are folded into one "Museums open" box after the day's markets and events.

## Event sources

The event feed reads the sources in `data/florence-sources.json` (copied from `florence-sources.default.json` on
first run) when the server starts and every few hours, and saves the result to `data/florence-feed.json`. If every
source fails, the last good list is kept. A source added to the default file later is added to the saved list
once; if you remove it by hand it stays removed.

A source looks like `{ "name": "...", "url": "...", "type": "..." }`. Types:

- `ics`: an iCal feed. A `{YYYY-MM}` in the address is filled in for this month and the next `months - 1`.
- `rss`: an RSS or Atom feed with event dates.
- `jsonld`: a web page that marks up its events with schema.org Event data.
- `auto` (default): works out which of the three above the address returns.
- `destinationflorence`, `firenzeonstage`: readers made for those two sites.
- `artecalendario`: arte.it's exhibition calendar for a city (`https://www.arte.it/calendario-arte/firenze`). Exhibitions can run
  for months; they are listed after the day's one-off events with "Until <date>" instead of a time.
- `lacompagnia`: Cinema La Compagnia's programme page (this week and the next two). Concerts there go under Music.
- `giuntiodeon`: Giunti Odeon's cinema page: each film's run, one show a night at the time the page states.
- `spazioalfieri`: Spazio Alfieri's daily cinema posts ("Fjord, 14.15 (ita) e 21.15 (vos); ..."), one listing per screening.
- `mec`: a WordPress site using Modern Events Calendar (Palazzo Strozzi): reads the event list from the WordPress API and
  each event's iCal file. Optional `where` fills in the venue when an event has none.
- `surfventura`: Surf Ventura's own events, read from the bar site's public list (`https://bar.surfventura.club/api/upcoming`).
  They show with an "At Surf Ventura" tag and link to each event's sign-up page on the bar site.

Optional fields: `kind` (`event` or `market`), `category` (`music`, `theatre`, `exhibition`, `film`, `talks`,
`festival`), `hideSource` (do not show "via <name>").

## Permanent storage on DigitalOcean App Platform (Spaces)

App Platform wipes local files on every deploy. To keep the data files, set `SPACES_ENDPOINT`
(for example `https://fra1.digitaloceanspaces.com`), `SPACES_BUCKET`, `SPACES_KEY` and `SPACES_SECRET`.
The files are restored from the bucket at startup and copied back after every change. They are stored under
the `whatsuparno/` prefix; set `SPACES_PREFIX` to change it. Optional: `SPACES_REGION`, `SPACES_PATH_STYLE=1`.
Set the four variables with **runtime** scope (build-time only is not enough).

Every change is saved within a second, and on SIGTERM the server saves anything still waiting before it exits.
During a deploy the old and the new server run side by side: each one reads the people files (subscribers,
reminders, votes, suggestions, admin edits) back from the bucket every 10 seconds for 15 minutes after start, then
every minute, and merges the other server's changes (by record id; an unsubscribe stays) before every save.
If saving fails, the log says `Storage: ERROR` and the admin Subscribers tab shows it in red; with the variables
missing, the log says `Spaces backup is OFF`. `npm run test:deploy` simulates deploys against a fake bucket.

## Running on a server

`deploy/whatsuparno.service` is a systemd unit (copy the repo to `/opt/whatsuparno`), and `deploy/Caddyfile`
puts HTTPS in front of it. Change the domain name in the Caddyfile to yours.

## iPhone app

`app/` holds the DanteKnows iPhone app (Capacitor), which opens the live site with a native share sheet, calendar
sheet and offline screen. See [app/README.md](app/README.md) for building it and putting it on the App Store.
The site is also installable from Safari (Share > Add to Home Screen): `public/manifest.webmanifest` and `public/sw.js`.
