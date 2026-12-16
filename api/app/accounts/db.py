"""Async database engine and session, used by accounts and projects.

Your existing sync setup (Alembic, health check) stays as it is.
"""
from collections.abc import AsyncGenerator

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.accounts.settings import get_settings


class Base(DeclarativeBase):
    pass


engine = create_async_engine(get_settings().async_database_url, pool_pre_ping=True)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False)


async def get_async_session() -> AsyncGenerator[AsyncSession, None]:
    async with SessionLocal() as session:
        yield session
