# Naqsha

AI building planner. This README covers running the project locally on **Windows** (Phase 0 setup: backend, worker, frontend, database, queue). No Docker or online accounts needed.

## Project structure

```
naqsha/
├── api/        # Backend: FastAPI, SQLAlchemy, Alembic, RQ worker
│   ├── app/
│   ├── alembic/
│   ├── tests/
│   └── storage/   # local uploads (not in Git)
└── web/        # Frontend: Next.js
```

## 1. Install prerequisites (one time)

| Tool | Why | How |
|------|-----|-----|
| Git | Clone the repo | https://git-scm.com/download/win |
| Python + uv | Backend packages | `powershell -c "irm https://astral.sh/uv/install.ps1 \| iex"` |
| Node.js (LTS) | Frontend | https://nodejs.org |
| PostgreSQL 16 | Database | https://www.postgresql.org/download/windows/ |
| PostGIS | Map/geometry support | Stack Builder (see below) |
| Redis for Windows | Job queue | See below |

**PostGIS:** after installing PostgreSQL, open **Stack Builder** → pick *PostgreSQL 16 on port 5432* → **Spatial Extensions** → tick **PostGIS 3.x Bundle** → install.

**Redis:** run once in PowerShell:

```powershell
mkdir D:\redis -Force
Invoke-WebRequest -Uri "https://github.com/tporadowski/redis/releases/download/v5.0.14.1/Redis-x64-5.0.14.1.zip" -OutFile "D:\redis\redis.zip"
Expand-Archive D:\redis\redis.zip -DestinationPath D:\redis -Force
```

**PowerShell scripts:** if `npm` says "running scripts is disabled", run once:

```powershell
Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
```

## 2. Clone the repo

```powershell
git clone <REPO_URL> naqsha
cd naqsha
```

## 3. Create the database

Open **pgAdmin** → right-click *Databases* → **Create → Database** → name it `naqsha`.

## 4. Set up the backend

```powershell
cd api
uv sync
```

Create `api\.env` (this file is **not** in Git, each person makes their own):

```
DATABASE_URL=postgresql+psycopg://postgres:YOUR_PASSWORD@localhost:5432/naqsha
REDIS_URL=redis://localhost:6379
STORAGE_DIR=storage
```

> If your Postgres password contains `@`, write it as `%40` (e.g. `abc@123` → `abc%40123`).

Create the database tables and enable PostGIS:

```powershell
uv run alembic upgrade head
```

## 5. Set up the frontend

```powershell
cd ..\web
npm install
```

## 6. Run the project

Run each service in its **own terminal** (PowerShell or VS Code terminal) and keep all four open. PostgreSQL runs by itself as a Windows service.

| # | Service | Command | Folder |
|---|---------|---------|--------|
| 1 | Redis | `D:\redis\redis-server.exe` | any |
| 2 | Backend API | `uv run uvicorn app.main:app --reload --port 8000` | `api` |
| 3 | Worker | `uv run rq worker --worker-class rq.worker.SimpleWorker --url redis://localhost:6379` | `api` |
| 4 | Frontend | `npm run dev` | `web` |

> `SimpleWorker` is required on Windows.

Stop any service with `Ctrl+C`.

## 7. Check it works

- http://localhost:8000/api/health → `postgres`, `postgis`, `redis`, `storage` should all be `ok`.
- http://localhost:3000 → shows the health result. Click **Run test job**; it should say `finished`.
- Tests (Redis must be running):

```powershell
cd api
uv run pytest
```

## Troubleshooting

| Problem | Fix |
|---------|-----|
| `redis: error` in health | Start `D:\redis\redis-server.exe` |
| `driver://user:pass` error in Alembic | `api\.env` missing or not saved |
| Password/host error in Alembic | Password has `@`; use `%40` |
| `npm.ps1 cannot be loaded` | `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` |
| Yellow import lines in VS Code | Ctrl+Shift+P → *Python: Select Interpreter* → pick `api\.venv` |
