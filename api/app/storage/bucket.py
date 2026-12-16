"""Private file storage with the security layer 8 checks (Phase 4, step 3).

Now: a private folder on this computer (STORAGE_DIR). After the Phase 16 deploy this file
is the only one that changes, to put the bytes in a private bucket instead.

Checks, in order (any failure = the file is refused and nothing is written):
1. Size: more than UPLOAD_MAX_MB (10 MB) is refused while it is still being read.
2. Type from the bytes, never from the name or the browser's content type:
   PDF starts with %PDF-, PNG with 89 50 4E 47, JPEG with FF D8 FF. A renamed .exe starts
   with "MZ" and is refused.
3. PDF: must open, must not be encrypted, must not hold JavaScript, launch actions or
   embedded files.
4. Images: opened with Pillow and saved again (re-encoded), which drops anything hidden in
   the file and all metadata (camera, GPS). Huge pixel counts are refused.
5. Stored under a random name inside STORAGE_DIR/uploads/<user id>/. The user's file name is
   never used as a path.

Downloads: only through a signed link that ends after LINK_TTL_S (10 minutes), and only for
the logged-in owner.
"""
from __future__ import annotations

import hashlib
import hmac
import io
import re
import time
import uuid
from dataclasses import dataclass
from pathlib import Path

from fastapi import HTTPException, UploadFile

from app.storage.settings import get_phase4_settings

PDF, PNG, JPEG = "application/pdf", "image/png", "image/jpeg"
EXT = {PDF: ".pdf", PNG: ".png", JPEG: ".jpg"}
MAX_IMAGE_PIXELS = 40_000_000           # about 8000 x 5000
CHUNK = 64 * 1024
PDF_BAD = (b"/JavaScript", b"/JS", b"/Launch", b"/EmbeddedFile", b"/RichMedia")


class FileRefused(HTTPException):
    def __init__(self, status: int, message: str):
        super().__init__(status_code=status, detail=message)


@dataclass
class CheckedFile:
    data: bytes
    content_type: str
    original_name: str
    sha256: str


def max_bytes() -> int:
    return get_phase4_settings().upload_max_mb * 1024 * 1024


def sniff(head: bytes) -> str | None:
    """What the file really is, from its first bytes."""
    if head.startswith(b"%PDF-"):
        return PDF
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return PNG
    if head.startswith(b"\xff\xd8\xff"):
        return JPEG
    return None


def safe_name(name: str | None) -> str:
    """For display only. Keeps letters, digits, space, dot, dash, underscore; max 120 chars."""
    base = (name or "file").replace("\\", "/").rsplit("/", 1)[-1]
    base = re.sub(r"[^\w .\-]", "_", base).strip(" .") or "file"
    return base[:120]


async def read_limited(upload: UploadFile) -> bytes:
    limit = max_bytes()
    buf = bytearray()
    while True:
        chunk = await upload.read(CHUNK)
        if not chunk:
            break
        buf.extend(chunk)
        if len(buf) > limit:
            raise FileRefused(413, f"The file is larger than {limit // (1024 * 1024)} MB.")
    return bytes(buf)


def check_pdf(data: bytes) -> None:
    for bad in PDF_BAD:
        # match the name exactly ("/JS" must not match "/JSomething")
        if re.search(re.escape(bad) + rb"(?![A-Za-z])", data):
            raise FileRefused(415, "This PDF holds scripts or embedded files, so it is refused.")
    from pypdf import PdfReader
    from pypdf.errors import PdfReadError
    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            raise FileRefused(415, "This PDF is password protected. Upload an unlocked copy.")
        if len(reader.pages) == 0:
            raise FileRefused(415, "This PDF has no pages.")
    except FileRefused:
        raise
    except (PdfReadError, ValueError, KeyError, TypeError, OSError, IndexError):
        raise FileRefused(415, "This PDF cannot be opened. It may be damaged.")


def reencode_image(data: bytes, content_type: str) -> bytes:
    from PIL import Image
    Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS
    try:
        with Image.open(io.BytesIO(data)) as im:
            im.verify()
        with Image.open(io.BytesIO(data)) as im:
            if im.width * im.height > MAX_IMAGE_PIXELS:
                raise FileRefused(415, "The image is too large (too many pixels).")
            im.load()
            out = io.BytesIO()
            if content_type == PNG:
                im.save(out, format="PNG", optimize=True)
            else:
                im.convert("RGB").save(out, format="JPEG", quality=90)
            return out.getvalue()
    except FileRefused:
        raise
    except Exception:  # Pillow raises many kinds; any of them means "not a real image"
        raise FileRefused(415, "This image cannot be opened. It may be damaged.")


async def check_upload(upload: UploadFile, allowed: tuple[str, ...]) -> CheckedFile:
    data = await read_limited(upload)
    if not data:
        raise FileRefused(422, "The file is empty.")
    kind = sniff(data[:16])
    if kind is None or kind not in allowed:
        names = ", ".join(EXT[a].lstrip(".").upper() for a in allowed)
        raise FileRefused(415, f"Only {names} files are accepted. This file is something else, whatever its name says.")
    if kind == PDF:
        check_pdf(data)
    else:
        data = reencode_image(data, kind)
        if len(data) > max_bytes():
            raise FileRefused(413, "The file is too large after re-encoding.")
    return CheckedFile(data=data, content_type=kind, original_name=safe_name(upload.filename),
                       sha256=hashlib.sha256(data).hexdigest())


# --------------------------------------------------------------------------- storage folder
def root() -> Path:
    return Path(get_phase4_settings().storage_dir).resolve() / "uploads"


def path_for(owner_id: uuid.UUID, stored_name: str) -> Path:
    if not re.fullmatch(r"[0-9a-f]{32}\.(pdf|png|jpg)", stored_name):
        raise FileRefused(404, "File not found")
    p = (root() / str(owner_id) / stored_name).resolve()
    if root() not in p.parents:
        raise FileRefused(404, "File not found")
    return p


def save_bytes(owner_id: uuid.UUID, f: CheckedFile) -> str:
    stored = uuid.uuid4().hex + EXT[f.content_type]
    p = path_for(owner_id, stored)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(f.data)
    return stored


def load_bytes(owner_id: uuid.UUID, stored_name: str) -> bytes:
    p = path_for(owner_id, stored_name)
    if not p.is_file():
        raise FileRefused(404, "File not found")
    return p.read_bytes()


def delete_bytes(owner_id: uuid.UUID, stored_name: str) -> None:
    try:
        path_for(owner_id, stored_name).unlink(missing_ok=True)
    except HTTPException:
        pass


# --------------------------------------------------------------------------- signed links
def _sig(file_id: str, user_id: str, exp: int) -> str:
    key = get_phase4_settings().auth_secret.encode()
    msg = f"download:{file_id}:{user_id}:{exp}".encode()
    return hmac.new(key, msg, hashlib.sha256).hexdigest()


def sign(file_id: uuid.UUID, user_id: uuid.UUID, now: float | None = None) -> tuple[int, str]:
    exp = int((now if now is not None else time.time()) + get_phase4_settings().link_ttl_s)
    return exp, _sig(str(file_id), str(user_id), exp)


def check_signature(file_id: uuid.UUID, user_id: uuid.UUID, exp: int, sig: str, now: float | None = None) -> None:
    """403 for a link that has ended or was changed. The link is also tied to the user."""
    good = _sig(str(file_id), str(user_id), exp)
    if not hmac.compare_digest(good, sig or ""):
        raise FileRefused(403, "This download link is not valid.")
    if (now if now is not None else time.time()) > exp:
        raise FileRefused(403, "This download link has expired. Ask for a new one.")
