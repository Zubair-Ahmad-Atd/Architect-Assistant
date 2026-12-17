# Plotwise

AI building planner for Karachi plots. You draw the plot, fill in what you want on each floor, and Plotwise checks the city rules, sizes the structure, generates 5 layout options, and gives you 2D drawings (PDF), a 3D model and a walkthrough.

This guide gets the project running on a **Windows** laptop, fully local. No Docker and no online accounts are needed.

## What is inside

```
plotwise/
├── api/          Backend: FastAPI, SQLAlchemy, Alembic, OR-Tools solver, RQ worker
│   ├── app/          the code
│   ├── alembic/      database migrations
│   ├── rules/packs/  Karachi building rules (YAML)
│   ├── tests/
│   └── storage/      uploaded files (created on first run, not in Git)
└── web/          Frontend: Next.js, React, Konva (2D), three.js (3D)
```

When it runs you have 5 things going at once:

| Part | What it does | Port |
|------|--------------|------|
| PostgreSQL + PostGIS | the database | 5432 |
| Redis | job queue and login rate limits | 6379 |
| API (uvicorn) | the backend | 8000 |
| Worker (RQ) | runs the layout solver in the background | none |
| Web (Next.js) | the website you open | 3000 |

---

## 1. Install the tools (one time)

| Tool | Why | Where |
|------|-----|-------|
| Git | clone the repo | https://git-scm.com/download/win |
| uv | installs Python 3.13 and all backend libraries | see command below |
| Node.js LTS (22 or newer) | frontend | https://nodejs.org |
| PostgreSQL 16 or newer | database | https://www.postgresql.org/download/windows/ |
| PostGIS | geometry in the database | Stack Builder, see below |
| Redis for Windows | queue | see below |

**uv** (open PowerShell):

```powershell
powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
```

Close and reopen PowerShell, then check: `uv --version`. You do not need to install Python yourself; uv downloads the right version.

**PostgreSQL:** during install, remember the password you give the `postgres` user. Keep port 5432.

**PostGIS:** after PostgreSQL finishes, open **Stack Builder** (Start menu) → pick your PostgreSQL on port 5432 → **Spatial Extensions** → tick **PostGIS 3.x Bundle** → install.

**Redis:** run once in PowerShell:

```powershell
mkdir D:\redis -Force
Invoke-WebRequest -Uri "https://github.com/tporadowski/redis/releases/download/v5.0.14.1/Redis-x64-5.0.14.1.zip" -OutFile "D:\redis\redis.zip"
Expand-Archive D:\redis\redis.zip -DestinationPath D:\redis -Force
```

(Memurai, https://www.memurai.com, also works. It runs as a Windows service, so you can skip starting Redis by hand.)

**PowerShell scripts:** if `npm` later says "running scripts is disabled", run once:

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

---

## 2. Clone the repo

```powershell
cd D:\
git clone https://github.com/<OWNER>/<REPO>.git plotwise
cd plotwise
```

---

## 3. Create the database

Open **pgAdmin** → right-click **Databases** → **Create → Database** → name it `naqsha` → Save.

(Or in PowerShell: `& "C:\Program Files\PostgreSQL\16\bin\createdb.exe" -U postgres naqsha`.)

The PostGIS extension is switched on by the migrations in step 4, you do not need to do it by hand. The tests make their own database `naqsha_test` the first time they run.

---

## 4. Backend setup

```powershell
cd api
uv sync
```

`uv sync` reads `pyproject.toml` and `uv.lock`, downloads Python 3.13 if needed, makes `api\.venv`, and installs every library (FastAPI, FastAPI-Users, SQLAlchemy, GeoAlchemy2, asyncpg, psycopg, Alembic, Shapely, OR-Tools, RQ, Redis, ReportLab, pypdf, Pillow, PyYAML, pytest and the rest) at the exact versions we use.

### Make your `.env`

Copy the example file:

```powershell
copy .env.example .env
```

Open `api\.env` and change two things:

1. `YOUR_PASSWORD` in `DATABASE_URL` → your Postgres password.
   If the password contains `@`, write it as `%40` (`abc@123` → `abc%40123`).
2. `AUTH_SECRET` → a long random string. Make one with:

   ```powershell
   uv run python -c "import secrets; print(secrets.token_urlsafe(32))"
   ```

`.env` is never pushed to GitHub. Everybody makes their own.

### Create the tables

```powershell
uv run alembic upgrade head
```

You should see a list of `Running upgrade ...` lines and no error.

---

## 5. Frontend setup

```powershell
cd ..\web
npm install
```

This reads `package.json` and `package-lock.json` and installs Next.js, React, Konva / react-konva (2D plan), three.js and @react-three/fiber (3D), Vitest and Playwright.

Only if you want to run the browser (end-to-end) tests:

```powershell
npx playwright install chromium
```

---

## 6. Run it

Open **4 terminals** (PowerShell or VS Code terminals) and keep them all open. PostgreSQL already runs by itself as a Windows service.

**Terminal 1, Redis** (skip if you use Memurai):

```powershell
D:\redis\redis-server.exe
```

**Terminal 2, API** (in `api`):

```powershell
cd D:\plotwise\api
uv run uvicorn app.main:app --reload --port 8000
```

**Terminal 3, worker** (in `api`):

```powershell
cd D:\plotwise\api
uv run rq worker --worker-class app.layout.worker.NaqshaWorker --url redis://localhost:6379 layout default
```

The worker must use `NaqshaWorker` on Windows (the normal RQ worker needs Linux). Without the worker, **Generate** stays on "queued" forever.

**Terminal 4, website** (in `web`):

```powershell
cd D:\plotwise\web
npm run dev
```

Open **http://localhost:3000**, sign up, make a project, and go through the steps: Plot → Surroundings → Ground → Services → Requirements → Generate → Drawings → 3D.

Stop anything with `Ctrl+C`.

---

## 7. Check it works

- http://localhost:8000/api/health → `postgres`, `postgis`, `redis` and `storage` should all say `ok`.
- http://localhost:8000/docs → list of all API routes.
- Backend tests (Postgres and Redis must be running):

  ```powershell
  cd api
  uv run pytest -m "not slow"     # quick run, a few minutes
  uv run pytest                   # everything, includes the slow solver tests (15+ minutes)
  ```

- Frontend tests:

  ```powershell
  cd web
  npm test                        # Vitest
  npx playwright test             # browser tests (needs API, worker and Redis running)
  npm run build                   # checks the site builds with no type errors
  ```

---

## Keeping up to date (sync)

When someone pushes new code:

```powershell
cd D:\plotwise
git pull

cd api
uv sync                       # new Python libraries, if any
uv run alembic upgrade head   # new database tables or columns, if any

cd ..\web
npm install                   # new npm packages, if any
```

Then restart the API, the worker and `npm run dev`.

Before you push your own work:

```powershell
git checkout -b my-change
git add .
git commit -m "What I changed"
git push -u origin my-change
```

and open a pull request on GitHub.

If you add a library, use `uv add <name>` (backend) or `npm install <name>` (web), and commit the changed `pyproject.toml` + `uv.lock` or `package.json` + `package-lock.json` too, so everyone else gets it with `uv sync` / `npm install`.

---

## Settings in `api/.env`

Only the first four are needed. Everything else has a sensible default.

| Name | Default | What it is |
|------|---------|------------|
| `DATABASE_URL` | (required) | `postgresql+psycopg://postgres:PASSWORD@localhost:5432/naqsha` |
| `AUTH_SECRET` | (required) | long random string, signs logins and download links |
| `REDIS_URL` | `redis://localhost:6379` | Redis address |
| `STORAGE_DIR` | `storage` | folder for uploads, inside `api` |
| `CORS_ORIGINS` | `http://localhost:3000` | sites allowed to call the API, comma separated |
| `COOKIE_SECURE` | `true` | set `false` only if your browser drops the login cookie on localhost |
| `LAYOUT_THREADS` | `8` | solver threads; lower to `4` on a slow laptop |
| `LAYOUT_SOLVER_S` | `30` | seconds the solver may think |
| `LAYOUT_JOB_S` | `60` | a layout job is killed after this |
| `BRIEF_READER`, `SOIL_READER` | `text` | `llm` = also ask Claude (needs `ANTHROPIC_API_KEY` and `uv add anthropic`); `text` works offline and free |
| `STRUCTURE_FC_PSI`, `STRUCTURE_FY_PSI` | `3000`, `60000` | concrete and steel strength for the structure sheet |

---

## Troubleshooting

| Problem | Fix |
|---------|-----|
| `redis: error` in health, or login says too many tries | start `D:\redis\redis-server.exe` |
| Generate stays on "queued" | the worker (terminal 3) is not running |
| `driver://user:pass` error from Alembic | `api\.env` is missing or not saved |
| password / host error from Alembic | password has `@`; write it as `%40` |
| `type "geometry" does not exist` | PostGIS is not installed; do the Stack Builder step, then `uv run alembic upgrade head` again |
| `AUTH_SECRET field required` | add `AUTH_SECRET=...` to `api\.env` |
| login works but you are logged out at once | set `COOKIE_SECURE=false` in `api\.env` and restart the API |
| `npm.ps1 cannot be loaded` | `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` |
| website shows "Failed to fetch" | the API (terminal 2) is not running on port 8000 |
| port 3000 or 8000 already in use | close the old terminal running it, or restart the laptop |
| yellow import lines in VS Code | Ctrl+Shift+P → *Python: Select Interpreter* → pick `api\.venv` |
