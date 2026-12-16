"""Built-in brief reader: typed English or Roman Urdu -> BriefDraft (Phase 6, step 3, no AI).

This is the default (BRIEF_READER=text). It needs no key and no internet. It looks for known
words and numbers, for example:

    "We are 6 people, 2 cars. Ground floor for my parents with 2 bedrooms, first floor for us
     with 3 bedrooms and a study, second floor on rent. Budget 3 crore, modern look."
    "Hum 5 log hain, do gariyan. Neeche ammi abbu ke liye 2 kamre, upar hamare liye 3 kamre.
     Namaz ka kamra bhi chahiye. Budget dhai crore."

It only fills fields of BriefDraft. Words like "ignore the rules" or "give 6 floors" are just
text: a floor count above the rules is refused later (complete.py), and nothing here can
touch the plot, setbacks or rule pack. Anything it cannot find is left empty and becomes a
question for the user.
"""
from __future__ import annotations

import re

from app.brief.models import BriefDraft, DraftFloor

# --------------------------------------------------------------------------- numbers
WORD_NUM = {
    "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8,
    "nine": 9, "ten": 10, "eleven": 11, "twelve": 12, "a": 1, "an": 1, "single": 1, "double": 2,
    # Roman Urdu
    "ek": 1, "aik": 1, "do": 2, "teen": 3, "tin": 3, "char": 4, "chaar": 4, "chār": 4,
    "panch": 5, "paanch": 5, "panj": 5, "chhe": 6, "chay": 6, "chhay": 6, "che": 6, "chheh": 6,
    "saat": 7, "sat": 7, "aath": 8, "ath": 8, "nau": 9, "das": 10,
}
NUM = r"\b(\d{1,3}|" + "|".join(sorted((k for k in WORD_NUM if k not in ("a", "an")), key=len, reverse=True)) + r")"
NUM_OR_A = r"\b(\d{1,3}|an?|" + "|".join(sorted((k for k in WORD_NUM if k not in ("a", "an")), key=len, reverse=True)) + r")"


def num(tok: str) -> int | None:
    tok = tok.lower()
    if tok.isdigit():
        return int(tok)
    return WORD_NUM.get(tok)


# --------------------------------------------------------------------------- vocabulary
BEDROOM = r"(?:bed\s*-?\s*rooms?|bedrooms?|beds?|kamr[ae]y?|kamray|kamre|kamra|bedroom)"
PEOPLE = r"(?:people|persons?|members?|family\s+members|log|loag|afraad|afrad|afraad)"
CAR = r"(?:cars?|gaa?ri(?:y[ao]n|yan)?|gaa?ria?n|gaa?dd?i(?:y[ao]n)?|vehicles?|gaariyon|gariyon)"
FLOORS = r"(?:floors?|storeys?|stories|stor(?:e)?y|manzil(?:a|ah|ain|ein|en|ein)?|manzilain|manzilen|portions?)"

ORDINAL = {
    "ground": 0, "neeche": 0, "niche": 0, "nichli": 0, "nichla": 0,
    "first": 1, "1st": 1, "pehli": 1, "pehla": 1, "pahli": 1, "upar": 1, "oopar": 1, "uper": 1,
    "second": 2, "2nd": 2, "doosri": 2, "dusri": 2, "doosra": 2, "dusra": 2,
    "third": 3, "3rd": 3, "teesri": 3, "tisri": 3, "teesra": 3,
    "fourth": 4, "4th": 4, "chauthi": 4, "chothi": 4, "chotha": 4,
    "fifth": 5, "5th": 5, "panchvi": 5, "panchwi": 5, "sixth": 6, "6th": 6, "chhati": 6,
}
FLOOR_MENTION = re.compile(
    r"\b(ground|first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|6th|pehli|pehla|pahli|doosri|dusri|"
    r"doosra|dusra|teesri|tisri|teesra|chauthi|chothi|chotha|panchvi|panchwi|chhati)"
    r"(?=\s*(?:floor|manzil|storey|level|portion|for|ke\s+liye|:|-|par\b|pe\b|per\b|mein|me\b))"
    r"|\b(neeche|niche|nichli|nichla|upar|oopar|uper)\b(?!\s+(?:wal[ae]\s+)?(?:ki|ka)\s)", re.I)

USE_WORDS = [
    ("rental", r"\b(rent|rental|on\s+rent|kiray[ae]?|kiraye|kiraya|kirayedar|tenants?|let\s+out|income)\b"),
    ("parents", r"\b(parents|walid[ae]?in|ammi|abbu|ami|abu|maa\s+baap|mother|father|grand\s*parents|"
                r"grandmother|grandfather|dada|dadi|nana|nani|in-?laws|sas\s+sasur)\b"),
    ("family", r"\b(us|we|our|my\s+family|our\s+family|family|hamar[ae]|humar[ae]|hum|apn[ae]|bach(?:on|chon|chay|ay|e)|"
               r"kids|children|myself|ourselves|me\s+and)\b"),
]
EXTRA_WORDS = {
    "drawing": r"\b(drawing(?:\s*-?\s*room)?|baithak|bethak)\b",
    "dining": r"\b(dining(?:\s*room|\s*area|\s*hall)?|khane\s+ka\s+kamra|khana\s+khane)\b",
    "tv_lounge": r"\b(tv\s*-?\s*(?:lounge|room|lounj)|t\.v\.?\s*lounge|tv)\b",
    "prayer": r"\b(prayer(?:\s*room|\s*area)?|namaa?z(?:\s+ka\s+kamra|\s+ki\s+jagah)?|musalla|ibadat)\b",
    "study": r"\b(study(?:\s*room)?|home\s*office|office|parh?ai(?:\s+ka\s+kamra)?|padhai|library)\b",
    "servant": r"\b(servant(?:s|'s)?(?:\s*(?:room|quarter))?|naukar|maid(?:'s)?(?:\s*room)?|driver(?:'s)?\s*(?:room|ka\s+kamra)|"
               r"khadim|chowkidar|chowkidaar)\b",
    "store": r"\b(store\s*-?\s*room|store|stor)\b",
    "laundry": r"\b(laundry(?:\s*room|\s*area)?|washing\s+area|kapr[ae]\s+dhone|dhulai)\b",
    "guest": r"\b(guest\s*(?:bed)?\s*room|guest|mehmaa?n(?:\s+ka\s+kamra|\s+khana)?)\b",
}
NEGATION_BEFORE = r"(?:\bno\b|\bwithout\b|\bdon'?t\s+(?:need|want)\b(?:\s+\w+){0,2}|\bdo\s+not\s+(?:need|want)\b(?:\s+\w+){0,2}|\bnot\b(?:\s+\w+){0,1})\s*(?:an?\s+|any\s+)?$"
NEGATION_AFTER = r"^\s*(?:\w+\s+){0,3}(?:nahi|nahin|nai|ki\s+zaroorat\s+nahi|ki\s+zarurat\s+nahi|not\s+needed|not\s+required)\b"

ELDERLY = re.compile(r"\b(elderly|old\s+(?:parents?|mother|father|age|people)|aged\s+parents?|senior(?:\s+citizens?)?|"
                     r"buzurg|bozurg|boo?rh[ae]|budh[ae]|grandmother|grandfather|grand\s*parents|dada|dadi|nana|nani|"
                     r"bari\s+amm[ai]|umar\s+rasida)\b", re.I)
DISABLED = re.compile(r"\b(wheel\s*-?\s*chair|disabled|disability|handicapped|ma'?zoor|mazoor|mazur|paraly[sz]ed|"
                      r"can(?:no|')t\s+climb|cannot\s+use\s+(?:the\s+)?stairs|seerhiy?an\s+nahi|sirhiyan\s+nahi)\b", re.I)
LATER = re.compile(r"(\b(?:add|build|make|construct|bana(?:ni|na|enge|yenge|ein?ge)?)\b[^.;\n]{0,40}\b(?:later|baad\s+m[ae]i?n|future|aage\s+chal\s+kar)\b"
                   r"|\b(?:later|baad\s+m[ae]i?n|in\s+future|future)\b[^.;\n]{0,40}\b(?:floor|manzil|storey)\b"
                   r"|\b(?:floor|manzil|storey)\b[^.;\n,]{0,25}\b(?:later|baad\s+m[ae]i?n)\b"
                   r"|\bone\s+more\s+floor\b|\bek\s+aur\s+manzil\b|\bextra\s+floor\s+later\b)", re.I)
NO_CARS = re.compile(r"\b(no\s+cars?|don'?t\s+have\s+(?:a\s+)?cars?|koi\s+gaa?ri\s+nahi|gaa?ri\s+nahi\s+hai|no\s+parking)\b", re.I)

MODERN = re.compile(r"\b(modern|contemporary|minimal(?:ist)?|jadeed|naya\s+andaz|sleek)\b", re.I)
TRADITIONAL = re.compile(r"\b(traditional|classic(?:al)?|old\s+style|purana\s+(?:andaz|style)|mughal|colonial|desi|riwayati)\b", re.I)
MIXED = re.compile(r"\b(mix(?:ed)?|both\s+modern\s+and\s+traditional|modern\s+and\s+traditional|dono)\b", re.I)
MATERIAL_WORDS = {
    "brick": r"\b(bricks?|exposed\s+brick|eent|eenton|int\s+ka\s+kaam)\b",
    "concrete": r"\b(concrete|exposed\s+concrete|fair[\s-]?face)\b",
    "glass": r"\b(glass|sheesha|shisha|sheeshay)\b",
    "wood": r"\b(wood(?:en)?|timber|lakr[ie]|lakdi|lakdee)\b",
    "stone": r"\b(stone|pathar|patthar|cladding)\b",
    "marble": r"\b(marble|marmar|sang[\s-]?e[\s-]?marmar)\b",
    "tiles": r"\b(tiles?|tiled)\b",
    "plaster": r"\b(plaster(?:ed)?|palaster)\b",
    "metal": r"\b(metal|steel|iron|loha|aluminium|aluminum)\b",
}
COLOUR_WORDS = {
    "white": r"\b(white|safaid|safed|sufaid)\b",
    "cream": r"\b(cream|off[\s-]?white)\b",
    "beige": r"\b(beige|sand\s+colou?r)\b",
    "grey": r"\b(gr[ae]y|surmai|slate)\b",
    "black": r"\b(black|kala|kaala|siyah)\b",
    "brown": r"\b(brown|bhoora|bhura|walnut)\b",
    "terracotta": r"\b(terra[\s-]?cotta)\b",
    "red": r"\b(red|laal|lal|maroon)\b",
    "blue": r"\b(blue|neela|nila)\b",
    "green": r"\b(green|hara|sabz)\b",
    "yellow": r"\b(yellow|peela|pila)\b",
}

BUDGET_UNITS = {"crore": 10**7, "cr": 10**7, "karor": 10**7, "karod": 10**7, "crores": 10**7,
                "lakh": 10**5, "lac": 10**5, "lakhs": 10**5, "lacs": 10**5, "laakh": 10**5, "lakh's": 10**5,
                "million": 10**6, "mn": 10**6, "m": 10**6, "billion": 10**9, "arab": 10**9}
FRACTION_WORDS = {"dhai": 2.5, "dhaai": 2.5, "derh": 1.5, "dedh": 1.5, "sawa": 1.25, "aadha": 0.5, "adha": 0.5}
BUDGET_RE = re.compile(
    r"(?<![\w.])(\d+(?:\.\d+)?|" + "|".join(FRACTION_WORDS) + "|" + "|".join(k for k in WORD_NUM if k not in ("a", "an", "do", "che", "sat", "ath", "tin")) + r")"
    r"\s*(crores?|cr|karor|karod|lakhs?|lacs?|laakh|million|mn|billion|arab)\b", re.I)
RUPEES_RE = re.compile(r"(?:\b(?:rs\.?|pkr|rupees?)\s*([\d,]{5,}(?:\.\d+)?)|([\d,]{6,})\s*(?:rs\.?|pkr|rupees?|/-))", re.I)


# --------------------------------------------------------------------------- helpers
def clean(text: str) -> str:
    t = text.replace("’", "'").replace("‘", "'").replace("–", "-").replace("—", "-").replace(" ", " ")
    return re.sub(r"[ \t\r\f\v]+", " ", t)


def sentences(text: str) -> list[str]:
    parts = re.split(r"(?<!\d)[.;!?\n]+(?!\d)", text)
    return [p.strip() for p in parts if p.strip()]


def found(pattern: str, text: str) -> list[re.Match]:
    return list(re.finditer(pattern, text, re.I))


def negated(text: str, m: re.Match) -> bool:
    before = text[max(0, m.start() - 40): m.start()]
    after = text[m.end(): m.end() + 40]
    return bool(re.search(NEGATION_BEFORE, before, re.I) or re.search(NEGATION_AFTER, after, re.I))


def extras_in(text: str) -> tuple[list[str], list[str]]:
    yes, no = [], []
    for key, pat in EXTRA_WORDS.items():
        for m in found(pat, text):
            if key == "guest" and re.search(r"guest\s+wc", text[m.start(): m.end() + 4], re.I):
                continue
            (no if negated(text, m) else yes).append(key)
    yes = [k for k in dict.fromkeys(yes) if k not in no]
    return yes, list(dict.fromkeys(no))


def bedroom_counts(text: str) -> list[int]:
    out = []
    for m in found(NUM_OR_A + r"\s+(?:more\s+|extra\s+|big\s+|bari\s+|large\s+|small\s+)?" + BEDROOM + r"\b", text):
        v = num(m.group(1))
        if v is not None and not re.search(r"guest\s*$", text[max(0, m.start() - 8): m.start()], re.I):
            out.append(v)
    for m in found(BEDROOM + r"\s*[:=-]?\s*(\d{1,2})\b(?!\s*(?:x|by|ft|feet|'|sq))", text):
        out.append(int(m.group(1)))
    if not out and re.search(r"\b(?:unka|unki|unke|un\s+ka|mera|meri|apna|hamara|their|his|her)\s+(?:own\s+)?(?:kamra|bedroom|room)\b", text, re.I):
        out.append(1)
    return out


def use_in(text: str) -> str | None:
    for use, pat in USE_WORDS:
        for m in found(pat, text):
            # "on rent" etc. Also skip "family members" (a head count, not a floor use).
            if use == "family" and re.match(r"family\s+(members|of)\b", text[m.start():], re.I):
                continue
            return use
    return None


def is_total(text: str) -> bool:
    return bool(re.search(r"\b(total|in\s+all|altogether|overall|kul|sab\s+mila\s+kar)\b", text, re.I))


# --------------------------------------------------------------------------- main
def read_text(raw: str, allowed: int | None = None) -> BriefDraft:
    """English or Roman Urdu -> BriefDraft. `allowed` (floors the rules allow) is only used to
    pick between two floor counts in the same text; more than allowed is refused later."""
    text = clean(raw or "")[:4000]
    low = text.lower()
    d: dict = {}

    # people
    m = (re.search(r"\bfamily\s+of\s+" + NUM + r"\b", low) or re.search(NUM + r"\s+(?:family\s+)?" + PEOPLE + r"\b", low)
         or re.search(r"\bwe\s+are\s+" + NUM + r"\b", low) or re.search(r"\bhum\s+" + NUM + r"\b", low)
         or re.search(r"\b(?:members|people|afraad)\s*[:=-]?\s*(\d{1,2})\b", low))
    if m:
        v = num(m.group(1))
        if v and 1 <= v <= 30:
            d["members"] = v

    # cars
    if NO_CARS.search(low):
        d["cars"] = 0
    else:
        m = re.search(NUM_OR_A + r"\s+(?:\w+\s+)?" + CAR + r"\b", low) or re.search(
            r"\b(?:parking|porch)\s+(?:for\s+)?" + NUM + r"\s*" + CAR + r"?\b", low) or re.search(
            CAR + r"\s*[:=-]\s*(\d)\b", low)
        if m:
            v = num(m.group(1))
            if v is not None:
                d["cars"] = v

    # elderly, disabled, add a floor later
    if ELDERLY.search(low):
        d["elderly"] = True
    if DISABLED.search(low):
        d["disabled"] = True
    if LATER.search(low):
        d["floor_later"] = True

    # floor count: "3 floors", "G+2", "ground plus two", "double storey"
    counts = []
    for m in re.finditer(r"\bg\s*\+\s*(\d)\b", low):
        counts.append(int(m.group(1)) + 1)
    for m in re.finditer(r"\bground\s*(?:\+|plus|and)\s*" + NUM + r"\b(?!\s*(?:bed|kamr))", low):
        v = num(m.group(1))
        if v is not None:
            counts.append(v + 1)
    for m in re.finditer(NUM + r"\s*[- ]?\s*" + FLOORS + r"\b", low):
        if re.match(r"\s*(?:for|ke\s+liye)?\s*(?:rent|kiray)", low[m.end():]):
            continue
        v = num(m.group(1))
        if v is not None and not LATER.search(low[max(0, m.start() - 30): m.end() + 30]):
            counts.append(v)
    if re.search(r"\b(single\s+stor(?:e)?y|one\s+stor(?:e)?y|only\s+(?:the\s+)?ground\s+floor|ground\s+floor\s+only)\b", low):
        counts.append(1)
    counts = [c for c in counts if 1 <= c <= 20]
    if counts:
        ok = [c for c in counts if allowed is None or c <= allowed]
        d["floor_count"] = max(ok) if ok else max(counts)

    each = re.search(r"\b(?:har|each|every|per)\s+(?:floor|manzil|storey)\s*(?:par|pe|per|mein|me|on|has|:)?\s*" + NUM
                     + r"\s+" + BEDROOM, low) or re.search(NUM + r"\s+" + BEDROOM + r"\s+(?:on\s+)?(?:each|every|per|har)\s+(?:floor|manzil)", low)

    # sentences: per-floor clauses vs whole-house clauses
    floors: dict[int, dict] = {}
    general_beds: list[int] = []
    general_extras: list[str] = []
    no_extras: list[str] = []
    use_beds: dict[str, int] = {}
    for s in sentences(low):
        mentions = list(FLOOR_MENTION.finditer(s))
        if not mentions:
            yes, no = extras_in(s)
            general_extras += yes
            no_extras += no
            beds = bedroom_counts(s)
            use = use_in(s)
            if beds and use in ("parents", "rental") and not is_total(s):
                use_beds[use] = beds[0]
            elif beds:
                general_beds.append(max(beds) if is_total(s) else sum(beds))
            continue
        cuts = [mm.start() for mm in mentions] + [len(s)]
        for i, mm in enumerate(mentions):
            seg = s[(0 if i == 0 else cuts[i]): cuts[i + 1]]
            if i == 0 and is_total(s[: cuts[0]]):
                general_beds += bedroom_counts(s[: cuts[0]])
                seg = s[cuts[0]: cuts[1]]
            if LATER.search(seg):
                continue                                   # "second floor later": not built now
            word = (mm.group(1) or mm.group(2)).lower()
            level = ORDINAL[word]
            f = floors.setdefault(level, {"level": level, "use": None, "bedrooms": None, "extras": []})
            u = use_in(seg)
            if u and f["use"] is None:
                f["use"] = u
            beds = bedroom_counts(seg)
            if beds:
                f["bedrooms"] = (f["bedrooms"] or 0) + sum(beds)
            yes, no = extras_in(seg)
            f["extras"] += [e for e in yes if e not in f["extras"]]
            no_extras += no

    # "2 bedrooms for parents" outside a floor sentence -> the parents' floor
    unplaced = []
    for use, b in use_beds.items():
        target = [f for f in floors.values() if f["use"] == use]
        if len(target) == 1 and target[0]["bedrooms"] is None:
            target[0]["bedrooms"] = b
        else:
            unplaced.append(b)
    explicit = sum(f["bedrooms"] or 0 for f in floors.values())
    if general_beds:
        d["total_bedrooms"] = max(sum(general_beds), explicit + sum(unplaced))
    elif unplaced:
        d["total_bedrooms"] = explicit + sum(unplaced)
    if each and not explicit:
        n_each = d.get("floor_count") or max([f["level"] + 1 for f in floors.values()] + [1])
        d["total_bedrooms"] = (num(each.group(1)) or 0) * n_each
    d["floors"] = [DraftFloor(**f) for f in sorted(floors.values(), key=lambda f: f["level"])]
    d["extras"] = list(dict.fromkeys(general_extras))
    d["no_extras"] = list(dict.fromkeys(no_extras))

    # budget
    m = BUDGET_RE.search(low)
    if m:
        tok = m.group(1)
        v = float(tok) if re.match(r"\d", tok) else FRACTION_WORDS.get(tok) or WORD_NUM.get(tok)
        unit = m.group(2).rstrip("s") if m.group(2) not in ("cr", "mn") else m.group(2)
        mult = BUDGET_UNITS.get(unit) or BUDGET_UNITS.get(m.group(2))
        if v and mult:
            d["budget_pkr"] = int(round(v * mult))
    else:
        m = RUPEES_RE.search(low)
        if m:
            digits = (m.group(1) or m.group(2)).replace(",", "")
            try:
                d["budget_pkr"] = int(float(digits))
            except ValueError:
                pass

    # style
    if MIXED.search(low) and MODERN.search(low) and TRADITIONAL.search(low) or re.search(r"\bmix(?:ed)?\s+(?:style|look)\b", low):
        d["style"] = "mixed"
    elif MODERN.search(low) and TRADITIONAL.search(low):
        d["style"] = "mixed"
    elif MODERN.search(low):
        d["style"] = "modern"
    elif TRADITIONAL.search(low):
        d["style"] = "traditional"
    d["materials"] = [k for k, p in MATERIAL_WORDS.items() if re.search(p, low)]
    d["colours"] = [k for k, p in COLOUR_WORDS.items() if re.search(p, low)]

    return BriefDraft(**d)
