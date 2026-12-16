"""The Phase 9 migration sits on top of Phase 8; the Requirements migration sits on top of it.
(Quotes: single or double both pass, like Alembic's own template.)"""
import re
from pathlib import Path

API = Path(__file__).resolve().parents[2]
Q = r"""["']"""
SRC = API / "alembic" / "versions" / "p9_0001_drawing_exports.py"


def test_migration_chains_from_phase8():
    src = SRC.read_text(encoding="utf-8")
    assert re.search(rf"^revision\s*(:\s*str\s*)?=\s*{Q}p9_0001_drawing_exports{Q}", src, re.M)
    assert re.search(rf"^down_revision\s*(:[^=]*)?=\s*{Q}p8_0001_layout{Q}", src, re.M)
    from alembic.config import Config
    from alembic.script import ScriptDirectory
    cfg = Config()
    cfg.set_main_option("script_location", str(API / "alembic"))
    # Requirements (rq_0001_requirements) now sits on top of Phase 9 and is the head.
    assert ScriptDirectory.from_config(cfg).get_heads() == ["rq_0001_requirements"]


def test_migration_adds_drawing_and_exports():
    src = SRC.read_text(encoding="utf-8")
    assert "add_column" in src and "drawing" in src and "create_table" in src and "exports" in src
    assert "drop_table" in src and "drop_column" in src           # downgrade undoes both
