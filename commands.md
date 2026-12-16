# Running Naqsha locally (Phase 0)

Run **4 services**, each in its own terminal (PowerShell or VS Code terminal). Keep all 4 open while you work.

> **Note:** PostgreSQL runs by itself as a Windows service, so it needs no terminal.

## Daily start order

| # | Service | Purpose | Port |
|---|---------|---------|------|
| 1 | Redis | Job queue memory | 6379 |
| 2 | Backend API (FastAPI) | Server for `/api/...` calls | 8000 |
| 3 | Worker (RQ) | Runs background jobs | n/a |
| 4 | Frontend (Next.js) | Website in the browser | 3000 |

To stop any service, press `Ctrl+C` in its terminal.

---

## 1. Redis (job queue memory)

Holds background jobs until the worker picks them up. Start it first.

```powershell
D:\redis\redis-server.exe
```

Expected: `Ready to accept connections`

**Test** (in another terminal):

```powershell
D:\redis\redis-cli.exe ping
```

Expected: `PONG`

---

## 2. Backend API (FastAPI)

The server. It talks to the database and Redis and answers `/api/...` calls.

```powershell
cd "D:\Sayalani Internship\House Architectire Produc\projects\naqsha\api"
uv run uvicorn app.main:app --reload --port 8000
```

**Check:** open <http://localhost:8000/api/health>. All four values should be `ok`.

---

## 3. Worker (RQ)

Runs slow background jobs (later, plan generation). For now it only runs the test job.

```powershell
cd "D:\Sayalani Internship\House Architectire Produc\projects\naqsha\api"
uv run rq worker --worker-class rq.worker.SimpleWorker --url redis://localhost:6379 # now not in use
uv run rq worker --worker-class app.layout.worker.NaqshaWorker --url redis://localhost:6379 layout default
```

> **Windows:** `SimpleWorker` is required, because the default worker does not run on Windows.

---

## 4. Frontend (Next.js)

The website you see in the browser.

```powershell
cd "D:\Sayalani Internship\House Architectire Produc\projects\naqsha\web"
npm run dev
```

**Check:** open <http://localhost:3000>. The health result should show. Click **Run test job**, and it should say `finished`.

---

## Occasional commands (not daily)

| Command | When to run it |
|---------|----------------|
| `uv run alembic upgrade head` | Only when the database structure changes |
| `uv run pytest` | Whenever you want to check everything still works |