"""Helpers for the Phase 4 tests: a tiny PDF writer (so the sample reports are real PDFs
that go through pypdf), and site bodies for the API."""
import json
from pathlib import Path

GOLDEN = Path(__file__).resolve().parents[1] / "golden"


def make_pdf(text: str, extra: str = "") -> bytes:
    """A one-page PDF with the text in Helvetica, one line per text line."""
    lines = text.splitlines() or [""]
    esc = [ln.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)") for ln in lines]
    ops = ["BT", "/F1 10 Tf", "14 TL", "40 800 Td"] + [f"({ln}) '" for ln in esc] + ["ET"]
    stream = "\n".join(ops).encode("latin-1", "replace")
    objs = [
        b"<< /Type /Catalog /Pages 2 0 R " + extra.encode() + b">>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for i, o in enumerate(objs, 1):
        offsets.append(len(out))
        out += f"{i} 0 obj\n".encode() + o + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode()
    for off in offsets:
        out += f"{off:010d} 00000 n \n".encode()
    out += f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    return bytes(out)


def upload_report(client, project_id, data: bytes, name="report.pdf", mime="application/pdf"):
    return client.post(f"/api/projects/{project_id}/ground/report", files={"file": (name, data, mime)})


def rect_site(w, d, front_road=30, corner_road=None, tags=None):
    edges = [{"tag": "road", "road_width_ft": front_road, "is_front": True}, {}, {}, {}]
    if corner_road:
        edges[1] = {"tag": "road", "road_width_ft": corner_road}
    for i, t in (tags or {}).items():
        edges[i] = {"tag": t}
    return {"plot": {"mode": "rect", "width_ft": w, "depth_ft": d}, "edges": edges}


def golden_good():
    return [(p.name, json.loads(p.read_text())) for p in sorted((GOLDEN / "good").glob("*.json"))]
