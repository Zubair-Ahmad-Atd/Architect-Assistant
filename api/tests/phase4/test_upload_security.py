"""Check (security layer 8): a renamed .exe, an 11 MB file and an expired download link are all
refused. Plus the other file checks: type from the bytes, scripts in PDFs, images re-encoded,
random stored names, owner-only downloads."""
import io
import time
import uuid
from pathlib import Path

import pytest
from PIL import Image, PngImagePlugin

from app.storage import bucket

from .helpers import make_pdf, upload_report

EXE = b"MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00\xff\xff\x00\x00" + b"\x00" * 200 + b"This program cannot be run in DOS mode."


def upload(client, project, data, name, mime, kind="soil_report"):
    return client.post(f"/api/projects/{project}/files", files={"file": (name, data, mime)}, data={"kind": kind})


def files_on_disk(storage_dir):
    return [p for p in Path(storage_dir).rglob("*") if p.is_file()]


# ---------------------------------------------------------------- the three checks
@pytest.mark.parametrize("name,mime", [("soil-report.pdf", "application/pdf"), ("photo.jpg", "image/jpeg"),
                                       ("plan.png", "image/png")])
def test_renamed_exe_is_refused(client, project, storage_dir, name, mime):
    before = len(files_on_disk(storage_dir))
    r = upload(client, project, EXE, name, mime)
    assert r.status_code == 415, r.text
    assert "whatever its name says" in r.json()["detail"]
    r = upload_report(client, project, EXE, name=name, mime=mime)
    assert r.status_code == 415
    assert len(files_on_disk(storage_dir)) == before          # nothing was written
    assert client.get(f"/api/projects/{project}/files").json() == []


def test_11_mb_file_is_refused(client, project, storage_dir):
    big = make_pdf("Allowable bearing capacity 1.5 tsf") + b"%" + b"0" * (11 * 1024 * 1024)
    before = len(files_on_disk(storage_dir))
    r = upload(client, project, big, "big.pdf", "application/pdf")
    assert r.status_code == 413, r.text
    assert "10 MB" in r.json()["detail"]
    assert len(files_on_disk(storage_dir)) == before


def test_just_under_10_mb_is_fine(client, project):
    ok = make_pdf("Allowable bearing capacity 1.5 tsf") + b"%" + b"0" * (9 * 1024 * 1024)
    assert upload(client, project, ok, "ok.pdf", "application/pdf").status_code == 201


def test_expired_download_link_is_refused(client, project):
    pdf = make_pdf("Allowable bearing capacity 1.5 tsf")
    f = upload(client, project, pdf, "r.pdf", "application/pdf").json()
    link = client.get(f"/api/files/{f['id']}/link").json()
    assert link["expires_at"] - time.time() <= 600 + 2           # 10 minutes
    assert client.get(link["url"]).content == pdf               # a fresh link works

    user_id = client.get("/api/users/me").json()["id"]
    exp, sig = bucket.sign(uuid.UUID(f["id"]), uuid.UUID(user_id), now=time.time() - 601)   # made 10 min + 1 s ago
    r = client.get(f"/api/files/{f['id']}/download?exp={exp}&sig={sig}")
    assert r.status_code == 403 and "expired" in r.json()["detail"]


# ---------------------------------------------------------------- the rest of layer 8
def test_link_cannot_be_stretched_or_forged(client, project):
    f = upload(client, project, make_pdf("x" * 30), "r.pdf", "application/pdf").json()
    url = client.get(f"/api/files/{f['id']}/link").json()["url"]
    exp = int(url.split("exp=")[1].split("&")[0])
    stretched = url.replace(f"exp={exp}", f"exp={exp + 86400}")
    assert client.get(stretched).status_code == 403
    assert client.get(url[:-1] + ("0" if url[-1] != "0" else "1")).status_code == 403


def test_another_user_cannot_download_even_with_the_link(client, project, user_client):
    f = upload(client, project, make_pdf("x" * 30), "r.pdf", "application/pdf").json()
    url = client.get(f"/api/files/{f['id']}/link").json()["url"]
    other, _ = user_client()
    assert other.get(url).status_code == 404
    assert other.get(f"/api/files/{f['id']}/link").status_code == 404


def test_no_cookie_no_file(client, project, make_client):
    f = upload(client, project, make_pdf("x" * 30), "r.pdf", "application/pdf").json()
    url = client.get(f"/api/files/{f['id']}/link").json()["url"]
    anon = make_client()
    assert anon.get(url).status_code == 401
    assert anon.get(f"/api/files/{f['id']}/link").status_code == 401


def test_pdf_with_javascript_is_refused(client, project):
    bad = make_pdf("hello there, a normal looking report", extra="/OpenAction << /S /JavaScript /JS (app.alert(1)) >> ")
    r = upload(client, project, bad, "r.pdf", "application/pdf")
    assert r.status_code == 415 and "scripts" in r.json()["detail"]


def test_broken_pdf_is_refused(client, project):
    r = upload(client, project, b"%PDF-1.4\n this is not really a pdf", "r.pdf", "application/pdf")
    assert r.status_code == 415


def test_empty_file_is_refused(client, project):
    assert upload(client, project, b"", "r.pdf", "application/pdf").status_code == 422


def test_text_file_is_refused(client, project):
    r = upload(client, project, b"Allowable bearing capacity 1.5 tsf", "r.txt", "text/plain")
    assert r.status_code == 415


def test_png_is_re_encoded_and_metadata_dropped(client, project):
    info = PngImagePlugin.PngInfo()
    info.add_text("Comment", "secret GPS 24.86N 67.00E")
    buf = io.BytesIO()
    Image.new("RGB", (40, 30), "red").save(buf, format="PNG", pnginfo=info)
    f = upload(client, project, buf.getvalue(), "p.png", "image/png", kind="style_photo").json()
    data = client.get(client.get(f"/api/files/{f['id']}/link").json()["url"]).content
    assert data.startswith(b"\x89PNG") and b"secret GPS" not in data
    assert Image.open(io.BytesIO(data)).size == (40, 30)


def test_stored_under_a_random_name_never_the_users_name(client, project, storage_dir):
    f = upload(client, project, make_pdf("x" * 30), "../../../evil<script>.pdf", "application/pdf").json()
    assert "/" not in f["name"] and "<" not in f["name"]
    names = [p.name for p in files_on_disk(storage_dir)]
    assert all("evil" not in n for n in names)
    for p in files_on_disk(storage_dir):
        assert Path(storage_dir).resolve() in p.resolve().parents


def test_download_headers(client, project):
    f = upload(client, project, make_pdf("x" * 30), "r.pdf", "application/pdf").json()
    r = client.get(client.get(f"/api/files/{f['id']}/link").json()["url"])
    assert r.headers["content-type"] == "application/pdf"
    assert r.headers["content-disposition"].startswith("attachment")
    assert r.headers["x-content-type-options"] == "nosniff"


def test_style_photo_must_be_an_image(client, project):
    r = upload(client, project, make_pdf("x" * 30), "r.pdf", "application/pdf", kind="style_photo")
    assert r.status_code == 415


def test_unknown_kind_is_422(client, project):
    assert upload(client, project, make_pdf("x" * 30), "r.pdf", "application/pdf", kind="virus").status_code == 422
