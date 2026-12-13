# WhatsUpArno: Florence markets and events

One page that shows what is on in Florence, day by day: weekly markets, Christmas markets, and events read from
a few public listings. English and Italian. No dependencies; needs Node 18 or newer.

## Run it

    node server.js

Then open http://localhost:3000/ (`/florence` shows the same page).

Settings (all optional):

- `PORT`: default 3000.
- `DATA_DIR`: where the data files live. Default `./data`.
- `FLORENCE_SYNC_HOURS`: how often the event sources are read. Default 6.
- `SYNC_TOKEN`: turns on a manual refresh. `curl -X POST -H "Authorization: Bearer <token>" https://<site>/api/florence/sync` re-reads every source now. Each deploy or restart also runs a sync a few seconds after start.
- `TZ`: set `Europe/Rome` on a server so server logs match Florence time (the page itself always uses Florence time).
- `TLS_CERT`, `TLS_KEY`: paths to PEM files to serve HTTPS directly. Usually a proxy (see `deploy/Caddyfile`) does this instead.

## Markets

The markets and their schedules are in `florence.default.json`. On first run it is copied to `data/florence.json`;
edit that copy to change what the live site shows (no restart needed). Entries in the default file marked
`"sync": true` are added to an existing saved copy automatically.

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
- `surfventura`: Surf Ventura's own events, read from the bar site's public list (`https://bar.surfventura.club/api/upcoming`).
  They show with an "At Surf Ventura" tag and link to each event's sign-up page on the bar site.

Optional fields: `kind` (`event` or `market`), `category` (`music`, `theatre`, `exhibition`, `film`, `talks`,
`festival`), `hideSource` (do not show "via <name>").

## Permanent storage on DigitalOcean App Platform (Spaces)

App Platform wipes local files on every deploy. To keep the data files, set `SPACES_ENDPOINT`
(for example `https://fra1.digitaloceanspaces.com`), `SPACES_BUCKET`, `SPACES_KEY` and `SPACES_SECRET`.
The files are restored from the bucket at startup and copied back after every change. They are stored under
the `whatsuparno/` prefix; set `SPACES_PREFIX` to change it. Optional: `SPACES_REGION`, `SPACES_PATH_STYLE=1`.

## Running on a server

`deploy/whatsuparno.service` is a systemd unit (copy the repo to `/opt/whatsuparno`), and `deploy/Caddyfile`
puts HTTPS in front of it. Change the domain name in the Caddyfile to yours.
