"""Phase 2 to 9 wiring, plus Requirements (Phases 3 to 9 only added routers below, so main.py needs no change).

Phase 2 wiring. In app/main.py add these two lines after `app = FastAPI(...)`:

    from app.wiring import add_phase2
    add_phase2(app)

and remove any CORSMiddleware you added earlier (this adds it, from CORS_ORIGINS in .env).
"""
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.accounts.routes import router as accounts_router
from app.accounts.settings import get_settings
from app.projects.routes import router as projects_router
from app.security.errors import add_validation_handler
from app.security.headers import add_security_headers
from app.site.routes import router as site_router
# Phase 4
from app.envelope.routes import router as envelope_router
from app.ground.routes import router as ground_router
from app.building_services.routes import router as services_router
from app.storage.routes import router as files_router
import app.envelope.models  # noqa: E402,F401  (registers the floor_envelopes table)
import app.storage.models  # noqa: E402,F401  (registers the uploads table)
# Phase 5
from app.rules.routes import router as checker_router
import app.rules.models  # noqa: E402,F401  (registers the rule_checks table)
# Phase 6
from app.brief.routes import router as brief_router
# Phase 7
from app.structure.routes import router as structure_router
# Phase 8
from app.layout.routes import router as layout_router
import app.layout.models  # noqa: E402,F401  (registers the jobs and layout_options tables)
# Phase 9
from app.layout.edit_routes import router as drawing_router
from app.export.routes import router as exports_router
import app.export.models  # noqa: E402,F401  (registers the exports table)
# Requirements (floor-by-floor wish list)
from app.requirements.routes import router as requirements_router


def add_phase2(app: FastAPI) -> None:
    origins = get_settings().cors_origin_list
    if "*" in origins:
        raise RuntimeError("CORS_ORIGINS must list real websites, not *, because cookies are sent")

    app.include_router(accounts_router)
    app.include_router(projects_router)
    app.include_router(site_router)          # Phase 3
    add_validation_handler(app)              # Phase 3: 422 never turns into a 500
    app.include_router(ground_router)        # Phase 4
    app.include_router(services_router)      # Phase 4
    app.include_router(files_router)         # Phase 4
    app.include_router(envelope_router)      # Phase 4
    app.include_router(checker_router)       # Phase 5
    app.include_router(brief_router)         # Phase 6
    app.include_router(structure_router)     # Phase 7
    app.include_router(layout_router)        # Phase 8
    app.include_router(drawing_router)       # Phase 9: 2D plan, doors, windows, edits
    app.include_router(exports_router)       # Phase 9: PDF set
    app.include_router(requirements_router)  # Requirements: floors, uses, spaces, load

    # Order matters: the last one added runs first, so headers also land on CORS answers.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "DELETE"],
        allow_headers=["Content-Type"],
        max_age=600,
    )
    add_security_headers(app, origins)
