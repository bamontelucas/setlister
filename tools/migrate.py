#!/usr/bin/env python3
"""Migra setlist.xlsx e Repertório Missing Call.xlsx para os JSONs em data/.

Uso: python3 tools/migrate.py
Somente stdlib. ATENÇÃO: sobrescreve data/ do zero — desfaz todas as
limpezas/edições feitas no app. Só rode para regenerar do zero.
"""
import json
import re
import unicodedata
import zipfile
import xml.etree.ElementTree as ET
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
R_NS = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"

SETLIST_XLSX = ROOT / "tools" / "setlist.xlsx"
REPERTORIO_XLSX = ROOT / "tools" / "Repertório Missing Call.xlsx"
DATA_DIR = ROOT / "data"
SETLISTS_DIR = DATA_DIR / "setlists"

SHEET_RE = re.compile(r"^(.+?)\s+-\s+(\d{2})(\d{2})(\d{4})$")
# obs que representam afinação (vs avisos como "apresentar", "versão estendida", nomes de pessoas)
TUNING_RE = re.compile(r"(tom|drop|capo|½|1\+½|vs\b)", re.IGNORECASE)


def col_to_idx(ref: str) -> int:
    n = 0
    for ch in re.match(r"[A-Z]+", ref).group():
        n = n * 26 + (ord(ch) - 64)
    return n - 1


def load_xlsx(path: Path):
    z = zipfile.ZipFile(path)
    ss = []
    if "xl/sharedStrings.xml" in z.namelist():
        root = ET.fromstring(z.read("xl/sharedStrings.xml"))
        for si in root.findall(NS + "si"):
            ss.append("".join(t.text or "" for t in si.iter(NS + "t")))
    wb = ET.fromstring(z.read("xl/workbook.xml"))
    rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
    rid2t = {r.get("Id"): r.get("Target") for r in rels}
    sheets = []
    for s in wb.find(NS + "sheets"):
        rid = s.get(R_NS + "id")
        tgt = rid2t[rid]
        spath = tgt if tgt.startswith("xl/") else "xl/" + tgt.lstrip("/")
        sheets.append((s.get("name"), spath))
    return z, ss, sheets


def sheet_rows(z, ss, path: str):
    root = ET.fromstring(z.read(path))
    rows = []
    for row in root.iter(NS + "row"):
        vals = {}
        for c in row.findall(NS + "c"):
            idx = col_to_idx(c.get("r"))
            v = c.find(NS + "v")
            if v is None:
                continue
            val = v.text or ""
            if c.get("t") == "s":
                val = ss[int(val)]
            vals[idx] = val.strip()
        if vals:
            rows.append(vals)
    return rows


def norm(s: str) -> str:
    s = unicodedata.normalize("NFD", s or "")
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    return re.sub(r"\s+", " ", s).strip().lower()


def slugify(s: str) -> str:
    s = unicodedata.normalize("NFD", s)
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    s = re.sub(r"[^a-zA-Z0-9]+", "-", s).strip("-").lower()
    return s or "setlist"


def main():
    # ---- catálogo base: Repertório Completo ----
    z, ss, sheets = load_xlsx(REPERTORIO_XLSX)
    rep = dict(sheets).get("Repertório Completo") or dict(sheets).get("Cópia de Repertório Completo")
    rep_rows = sheet_rows(z, ss, rep)

    # ---- setlists ordenadas da mais recente para a mais antiga ----
    z2, ss2, sheets2 = load_xlsx(SETLIST_XLSX)
    parsed = []
    for name, path in sheets2:
        m = SHEET_RE.match(name.strip())
        if not m:
            continue
        local, d, mo, y = m.groups()
        dt = datetime(int(y), int(mo), int(d))
        parsed.append((dt, local.strip(), name, path))
    parsed.sort(key=lambda t: t[0], reverse=True)

    # ---- coleta de músicas e tuning ----
    # key normalizada -> {artist, title, tuning, first_seen_date}
    musics = {}
    order = []  # ordem de criação (catálogo primeiro, depois setlists recentes->antigas)

    def add_music(artist, title, dt=None, obs=None):
        key = (norm(artist), norm(title))
        if key not in musics:
            musics[key] = {"artist": artist.strip(), "title": title.strip(), "tuning": ""}
            order.append(key)
        if obs and TUNING_RE.search(obs):
            cur = musics[key]
            # como iteramos do mais recente p/ o mais antigo, o primeiro tuning vence
            if not cur["tuning"]:
                cur["tuning"] = obs.strip()
        return musics[key]

    # 1) catálogo do Repertório (sem tuning — não tem obs de afinação confiável)
    for r in rep_rows[3:]:  # pula título, "Última atualização" e header
        title, artist = r.get(0, ""), r.get(1, "")
        if title and artist:
            add_music(artist, title)

    # 2) setlists: cria músicas faltantes e define tuning pelo obs mais recente
    setlist_data = []
    for dt, local, name, path in parsed:
        rows = sheet_rows(z2, ss2, path)
        entries = []
        for r in rows[1:]:  # pula header
            artist, title = r.get(0, ""), r.get(1, "")
            obs, color, extra = r.get(2, ""), r.get(3, ""), r.get(4, "")
            if artist and not title:
                entries.append({"type": "separator", "label": artist})
                continue
            if not (artist and title):
                continue
            add_music(artist, title, dt, obs)
            entries.append({
                "type": "music",
                "ref": (norm(artist), norm(title)),
                "obs": obs,
                "extra": bool(extra),
                **({"color": color} if color else {}),
            })
        sid = f"{slugify(local)}-{dt:%Y-%m-%d}"
        setlist_data.append({
            "id": sid,
            "local": local,
            "date": dt.date().isoformat(),
            "entries": entries,
        })

    # resolve refs -> musicId
    key_to_id = {}
    musics_out = []
    for i, key in enumerate(order, 1):
        mid = f"m{i:03d}"
        key_to_id[key] = mid
        m = musics[key]
        musics_out.append({"id": mid, "artist": m["artist"], "title": m["title"], "tuning": m["tuning"]})

    for sl in setlist_data:
        for e in sl["entries"]:
            if e["type"] == "music":
                e["musicId"] = key_to_id[e.pop("ref")]

    # ---- escrita ----
    SETLISTS_DIR.mkdir(parents=True, exist_ok=True)
    (DATA_DIR / "musics.json").write_text(
        json.dumps(musics_out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    index = [{"id": s["id"], "local": s["local"], "date": s["date"]} for s in setlist_data]
    (DATA_DIR / "setlists" / "index.json").write_text(
        json.dumps(index, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    for sl in setlist_data:
        (SETLISTS_DIR / f"{sl['id']}.json").write_text(
            json.dumps(sl, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(f"musics: {len(musics_out)}  setlists: {len(setlist_data)}")
    print(f"setlists dir: {SETLISTS_DIR}")


if __name__ == "__main__":
    main()
