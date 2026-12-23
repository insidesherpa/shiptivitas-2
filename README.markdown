# Shiptivitas shipping requests

The React board in `frontend/` loads all 20 shipping requests from the Express API. The included SQLite database starts with 11 cards in Backlog, 5 in In Progress and 4 in Complete. Changes persist in the database across page reloads and server restarts.

## Installation

Use Node 24 for the API and Node 11.10.0 with npm 6.7.0 for the legacy React toolchain. The API uses the built-in `node:sqlite` module to avoid the starter driver's Python 2 build dependency. Both lockfiles use npm 6 format.

From the repository root, install both sets of packages with npm 6. The following PowerShell session uses the NVM for Windows installation layout. If Node 11 is already active, skip the first line.

```powershell
$env:Path = "$env:NVM_HOME\installs\v11.10.0;$env:Path"
npm.cmd ci --no-audit
cd frontend
npm.cmd ci --no-audit
```

## Run locally

In a separate terminal with Node 24 active, start the API from the repository root.

```sh
node -v
npm start
```

The default address is http://127.0.0.1:3001. Set `CLIENTS_DB` to the path of a copy of `clients.db` before starting to keep the sample database unchanged. The file must contain the clients table. Set `PORT` to override the API port.

In the Node 11 terminal, from `frontend/`, run `npm start`. Open http://localhost:3000. The development server proxies API requests to port 3001. For a different API host or port, adjust the proxy or set `REACT_APP_API_BASE_URL` before starting or building. A separate origin needs CORS support at the gateway. For production, serve `frontend/build` and route `/api` to Express on the same origin.

## Clients API

Examples use a POSIX shell.

```sh
api=http://127.0.0.1:3001/api/v1/clients
curl "$api"
curl "$api?status=backlog"
curl "$api/1"
curl -X PUT "$api/1" -H 'Content-Type: application/json' -d '{"status":"complete","priority":3}'
curl -X PUT "$api/1" -H 'Content-Type: application/json' -d '{"priority":1}'
curl -X PUT "$api/1" -H 'Content-Type: application/json' -d '{"status":"backlog"}'
```

Valid statuses are `backlog`, `in-progress` and `complete`. Priority 1 is the top card. Each lane has consecutive, unique priorities. A new status alone appends the card. Priority alone reorders within the current lane. Oversized priorities append. An empty object or the current status alone leaves the board unchanged. Invalid IDs, statuses and priorities return 400. Missing clients return 404.

Each PUT locks the database before reading the board, removes the card from its previous position, inserts it and renumbers the affected lanes in one transaction. A failure rolls back the whole move. Successful updates return the full board in lane and priority order.

Dragula supplies the destination and position. React displays the last confirmed board until the PUT succeeds. During a save, further moves are disabled. If a request fails, select **Reload board** to fetch the latest saved state before trying again.

## Tests and builds

From the repository root with Node 24, run `npm test` and `npm run build`. API tests use temporary SQLite files seeded from `clients.sql`. They include a forced write failure and a separate database read. The build emits `build/server.js`.

From `frontend/` with Node 11, run `npm test -- --watchAll=false --runInBand` and `npm run build`. To check persistence manually, drag a card into another lane, reorder it, then reload the page and compare its position.
