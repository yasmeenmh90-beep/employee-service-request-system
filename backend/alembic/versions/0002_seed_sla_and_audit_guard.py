"""seed default SLA policies; make activity_logs append-only on PostgreSQL

Revision ID: 0002
Revises: 0001
"""

from collections.abc import Sequence
from datetime import UTC, datetime

import sqlalchemy as sa

from alembic import op

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# (priority, response_hours, resolution_hours) — same defaults for every department.
DEFAULTS = [("critical", 1, 4), ("high", 4, 24), ("medium", 8, 72), ("low", 24, 120)]
CATEGORIES = ["IT", "HR", "FACILITIES"]


def upgrade() -> None:
    sla = sa.table(
        "sla_policies",
        sa.column("category", sa.String),
        sa.column("priority", sa.String),
        sa.column("response_hours", sa.Integer),
        sa.column("resolution_hours", sa.Integer),
        sa.column("updated_at", sa.DateTime(timezone=True)),
    )
    now = datetime.now(UTC)
    op.bulk_insert(
        sla,
        [
            {"category": c, "priority": p, "response_hours": r, "resolution_hours": res, "updated_at": now}
            for c in CATEGORIES
            for p, r, res in DEFAULTS
        ],
    )

    if op.get_bind().dialect.name == "postgresql":
        op.execute("""
            CREATE OR REPLACE FUNCTION activity_logs_append_only() RETURNS trigger AS $$
            BEGIN
                RAISE EXCEPTION 'activity_logs is append-only (% blocked)', TG_OP;
            END;
            $$ LANGUAGE plpgsql;
        """)
        op.execute("""
            CREATE TRIGGER trg_activity_logs_append_only
            BEFORE UPDATE OR DELETE ON activity_logs
            FOR EACH ROW EXECUTE FUNCTION activity_logs_append_only();
        """)


def downgrade() -> None:
    if op.get_bind().dialect.name == "postgresql":
        op.execute("DROP TRIGGER IF EXISTS trg_activity_logs_append_only ON activity_logs")
        op.execute("DROP FUNCTION IF EXISTS activity_logs_append_only()")
    op.execute("DELETE FROM sla_policies")
