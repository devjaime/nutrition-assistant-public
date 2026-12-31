# Nutrition assistant

Builds a 28-day menu and weekly grocery lists for a family in Chile, from each person's body, health conditions and tastes, one monthly budget and supermarket prices. The budget can change over time and set money aside to eat out or order in.

**The prices in this repository are examples**, rounded and not from any store. Real ones are loaded from outside it: see [prices](docs/data.md). Everything a person reads is available in English and Spanish.

This repository holds the engine, the backend, the phone app (PWA), a read-only backoffice, a command line tool (CLI) and an MCP server.

**No nutritionist has reviewed the rules yet.** This is not medical advice. See [docs/engine.md](docs/engine.md) and the [cases for review](docs/cases.md).

## Start

Needs Node 22.18 or newer.

```
npm install                          # also builds the screens, the CLI and the MCP server
npm run demo                         # the app and the backoffice with made-up households, nothing is saved
./assistant plan family --lang en    # an example, without the backend
npm run backend                      # your own data: http://127.0.0.1:4600, backoffice at /backoffice
./assistant admin overview           # in another terminal
```

The backend creates its own local database in `local-data/`. Nothing else needs to be installed and nothing is published.

## Where things are

| Folder | What it holds |
|---|---|
| `engine/` | Deterministic menu engine, with no dependencies. The same input always gives the same plan |
| `backend/` | JSON API and database. Also serves the screens |
| `deploy/` | Build for Vercel and the made-up family for the online trial |
| `web/` | Phone app and backoffice, built into `dist/web` |
| `tools/` | CLI, MCP server and the audit that checks plans |
| `collector/`, `data/` | Python scripts that read supermarket sites, and the folder where they leave it. Git ignores what they collect |
| `examples/` | Made-up households |
| `households/` | Your own households. Git ignores them |
| `tests/` | Tests |

## Documentation

- [Journeys](docs/journeys.md): every flow of the app, the backoffice, the CLI and the MCP server, with diagrams
- [How the engine decides](docs/engine.md), with sources and limits
- [App and backoffice](docs/screens.md), including how to open them on a phone
- [CLI and MCP server](docs/tools.md), including administration
- [Backend and API](docs/backend.md), including what the backoffice reads
- [Accounts, privacy, encryption and backups](docs/security.md)
- [Free and Family plans](docs/plans.md)
- [Online: Vercel and Neon](docs/deploy.md)
- [Price and recipe collection](docs/data.md)
- [Ideas](docs/ideas.md) for later

## Tests

```
npm test             # Node tests, then the collector's Python tests
npm run check        # types
```

Set `TEST_DATABASE_URL` to an empty Postgres database to run the backend tests there too.
