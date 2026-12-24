# Glass Lines

A browser game about running a small internet provider in Millbrook County, the same world as
[Sixty Hertz](https://turds.biz/60hertz). Keep enough bandwidth in the right place at the right
time, without buying so much that you go broke.

**Status: phase 3 of 6.** The control room (95th-percentile billing, traffic shaping, a phone that
rings, and Dale), the coverage map (24 zones, five ways to reach them, crews, rings, line cuts,
loans), and customers: named people with moods, plans you design, a usage monitor, limits, standing
rules, reviews and churn.

## Run it

```bash
npm install
npm run dev          # local dev server
npm test             # billing, latency, saves, same result at 1x and 8x, scripted players
npm run balance      # headless scripted players (--week, --patch, --bot=name, --seeds=n, --long, --offers)
npm run build        # static files in dist/, relative paths, works from any subfolder
npm run build:single # one self-contained HTML file in dist-single/
```

## Layout

- `src/data/`: every balance number, event, call, ticket, line of dialogue and explanation
- `src/sim/`: the simulation. No DOM, fixed 10-second timestep, seeded randomness kept in the save
  - `engine.ts` steps the game. `apply(game, command)` is the only way to change it from outside,
    which leaves room for co-op later
  - `traffic.ts` is demand and forecast, `latency.ts` the queue curve, `billing.ts` the 95th percentile
  - `county.ts` is the road graph and radio reach, `expand.ts` build costs and forecasts, `network.ts`
    which way traffic goes when a line is cut
  - `people.ts` is individual customers: usage, plans, limits, rules, moods. Traffic is still added up
    per segment; people are looked at a few times a game day
  - `bots.ts` holds the scripted players used by the tests and `npm run balance`
- `src/ui/`: the control room, DOM plus Canvas 2D, no framework

Changing the shape of the `Game` type means raising `SAVE_VERSION` in `engine.ts` and adding a
migration in `src/ui/save.ts`.

## Deploy to turds.biz

On the server, once:

```bash
sudo mkdir -p /opt/glasslines && sudo chown "$USER" /opt/glasslines
```

Then run `deploy/deploy.sh` each time you want to publish `main` to `/var/www/html/glasslines`.
