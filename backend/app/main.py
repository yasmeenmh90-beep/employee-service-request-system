import logging

from fastapi import APIRouter, Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.routes import audit, auth, dashboard, requests, sla, users
from app.core.config import get_settings
from app.core.errors import register_error_handlers
from app.core.logging import RequestContextMiddleware, configure_logging
from app.db.session import get_db

settings = get_settings()
settings.validate_for_production()
configure_logging(settings.log_level)

app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    description="Internal portal for raising, routing and tracking IT / HR / Facilities service requests.",
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
)
app.add_middleware(RequestContextMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"],
    allow_headers=["Authorization", "Content-Type", "X-Request-ID"],
    expose_headers=["X-Request-ID"],
)
register_error_handlers(app)

api = APIRouter(prefix="/api/v1")
for r in (auth.router, users.router, requests.router, sla.router, audit.router, dashboard.router):
    api.include_router(r)
app.include_router(api)


@app.get("/health", tags=["ops"])
def health():
    """Liveness: the process is up."""
    return {"status": "ok"}


@app.get("/ready", tags=["ops"])
def ready(db: Session = Depends(get_db)):
    """Readiness: the database is reachable."""
    db.execute(text("SELECT 1"))
    return {"status": "ready"}


logging.getLogger("app").info("started", extra={})
