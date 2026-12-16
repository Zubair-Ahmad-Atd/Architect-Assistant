"""users and access_tokens tables (FastAPI-Users)."""
import uuid

from fastapi_users_db_sqlalchemy import SQLAlchemyBaseUserTableUUID
from fastapi_users_db_sqlalchemy.generics import GUID
from fastapi_users_db_sqlalchemy.access_token import SQLAlchemyBaseAccessTokenTableUUID

from sqlalchemy import ForeignKey
from sqlalchemy.orm import Mapped, mapped_column

from app.accounts.db import Base


class User(SQLAlchemyBaseUserTableUUID, Base):
    __tablename__ = "users"
    # Columns from FastAPI-Users: id (UUID), email, hashed_password (argon2),
    # is_active, is_superuser, is_verified.


class AccessToken(SQLAlchemyBaseAccessTokenTableUUID, Base):
    """One row per logged-in browser. Logout deletes the row, so an old cookie stops working."""
    __tablename__ = "access_tokens"

    # The library points this at a table named "user"; ours is "users".
    user_id: Mapped[uuid.UUID] = mapped_column(
        GUID, ForeignKey("users.id", ondelete="cascade"), nullable=False, index=True
    )
