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
    legacy_revisions = list(scripts.iterate_revisions("fe56fa70289e", "base"))
    admin_id, member_id, inactive_id = uuid4(), uuid4(), uuid4()

    with engine.connect() as connection:
        # Build the real legacy schema in a transaction that rolls back on close.
        schema = f"rbac_migration_{uuid4().hex}"
        connection.exec_driver_sql(f'CREATE SCHEMA "{schema}"')
        connection.exec_driver_sql(f'SET LOCAL search_path TO "{schema}", public')
        with Operations.context(MigrationContext.configure(connection)):
            for legacy in reversed(legacy_revisions):
                legacy.module.upgrade()

        connection.execute(
            text(
                """INSERT INTO "user"
                       (id, email, is_active, is_superuser, hashed_password)
                   VALUES (:admin, 'admin@example.com', true, true, 'admin-hash'),
                          (:member, 'member@example.com', true, false, 'member-hash'),
                          (:inactive, 'inactive@example.com', false, true, 'inactive-hash')"""
            ),
            {"admin": admin_id, "member": member_id, "inactive": inactive_id},
        )
        connection.execute(
            text(
                "INSERT INTO item (id, owner_id, title) VALUES (:id, :owner_id, 'Item')"
            ),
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
                        """INSERT INTO "user" (id, email, is_active, hashed_password)
                           VALUES (:id, 'new@example.com', true, 'new-hash') RETURNING role"""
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
