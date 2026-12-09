from pathlib import Path
from uuid import uuid4

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from alembic.script import ScriptDirectory
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.core.db import engine


def test_user_role_migration_preserves_existing_accounts() -> None:
    scripts = ScriptDirectory(str(Path(__file__).resolve().parents[1] / "app/alembic"))
    revision = scripts.get_revision("6bb0b4f6d09c")
    assert revision is not None
    admin_id, member_id, inactive_id = uuid4(), uuid4(), uuid4()

    with engine.connect() as connection:
        # Use the legacy table shape without changing the application's tables.
        connection.exec_driver_sql("SET LOCAL search_path TO pg_temp")
        connection.exec_driver_sql(
            """CREATE TEMP TABLE "user" (
                id uuid PRIMARY KEY,
                is_active boolean NOT NULL,
                is_superuser boolean NOT NULL,
                hashed_password varchar NOT NULL
            )"""
        )
        connection.exec_driver_sql(
            """CREATE TEMP TABLE item (
                id uuid PRIMARY KEY,
                owner_id uuid NOT NULL REFERENCES "user" (id)
            )"""
        )
        connection.execute(
            text(
                """INSERT INTO "user" (id, is_active, is_superuser, hashed_password)
                   VALUES (:admin, true, true, 'admin-hash'),
                          (:member, true, false, 'member-hash'),
                          (:inactive, false, true, 'inactive-hash')"""
            ),
            {"admin": admin_id, "member": member_id, "inactive": inactive_id},
        )
        connection.execute(
            text("INSERT INTO item (id, owner_id) VALUES (:id, :owner_id)"),
            {"id": uuid4(), "owner_id": member_id},
        )

        with Operations.context(MigrationContext.configure(connection)):
            revision.module.upgrade()
            assert set(
                connection.exec_driver_sql(
                    'SELECT id, role, is_active, hashed_password FROM "user"'
                )
            ) == {
                (admin_id, "admin", True, "admin-hash"),
                (member_id, "member", True, "member-hash"),
                (inactive_id, "admin", False, "inactive-hash"),
            }
            assert (
                connection.exec_driver_sql("SELECT owner_id FROM item").scalar_one()
                == member_id
            )
            assert (
                connection.execute(
                    text(
                        """INSERT INTO "user" (id, is_active, hashed_password)
                       VALUES (:id, true, 'new-hash') RETURNING role"""
                    ),
                    {"id": uuid4()},
                ).scalar_one()
                == "member"
            )
            with pytest.raises(IntegrityError), connection.begin_nested():
                connection.exec_driver_sql("UPDATE \"user\" SET role = 'owner'")

            connection.execute(
                text("UPDATE \"user\" SET role = 'manager' WHERE id = :id"),
                {"id": member_id},
            )
            revision.module.downgrade()
            assert set(
                connection.exec_driver_sql(
                    'SELECT id FROM "user" WHERE is_superuser'
                ).scalars()
            ) == {admin_id, inactive_id}
