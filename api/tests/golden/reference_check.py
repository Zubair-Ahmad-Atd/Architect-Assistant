import json, sys, yaml
from pathlib import Path
pack = yaml.safe_load(open(sys.argv[1]))
R = {r["id"]: r for r in pack["rules"]}
def band(prefix, area):
    for r in pack["rules"]:
        if r["id"].startswith(prefix) and "plot_band" in r and "abutting" not in r["id"]:
            lo, hi = r["plot_band"]; hi = 1e9 if hi is None else hi
            if lo <= area <= hi: return r
HAB = {"bedroom","living","drawing","dining","lounge"}
def check(p):
    v = []; a = p["plot"]["area_sqyd"]; sqft = a*9
    if p["plot"]["width_ft"] < R["plot.min_width"]["value"]: v.append("plot.min_width")
    sb = p["setbacks_ft"]; side = min(sb["left"], sb["right"])
    for k, val in (("front", sb["front"]), ("rear", sb["rear"]), ("side", side)):
        r = band(f"setback.{k}.", a)
        if r and val < r["value"]: v.append(r["id"])
    r = band("coverage.footprint_max.", a)
    if r and p["footprint_sqft"] > r["value"]/100*sqft: v.append(r["id"])
    total = sum(f["covered_area_sqft"] for f in p["floors"])
    r = band("far.max.", a)
    if r and total > r["value"]*sqft + 1e-6: v.append(r["id"])
    h = sum(f["floor_height_ft"] for f in p["floors"]); n = len(p["floors"])
    r = band("height.house_max.", a)
    if r and h > r["value"]: v.append(r["id"])
    r = band("height.house_max_storeys.", a)
    if r and n > r["value"]: v.append(r["id"])
    for f in p["floors"]:
        for rm in f["rooms"]:
            t, ar = rm["type"], rm["width_ft"]*rm["length_ft"]; w = min(rm["width_ft"], rm["length_ft"])
            if t in HAB:
                if ar < R["room.habitable.min_area"]["value"]: v.append("room.habitable.min_area")
                if w < R["room.habitable.min_width"]["value"]: v.append("room.habitable.min_width")
                if rm["window_sqft"] < R["vent.habitable.opening_min"]["value"]/100*ar: v.append("vent.habitable.opening_min")
                if f["clear_height_ft"] < R["room.habitable.min_clear_height"]["value"]: v.append("room.habitable.min_clear_height")
            elif t == "kitchen":
                if ar < R["room.kitchen.min_area"]["value"]: v.append("room.kitchen.min_area")
                if w < R["room.kitchen.min_width"]["value"]: v.append("room.kitchen.min_width")
                if rm["window_sqft"] < R["vent.kitchen.permanent_opening_min"]["value"]/100*ar: v.append("vent.kitchen.permanent_opening_min")
            elif t in ("wc","bath","bath_wc"):
                k = "bath_wc_combined" if t == "bath_wc" else ("wc" if t == "wc" else "shower")
                if ar < R[f"room.{k}.min_area"]["value"]: v.append(f"room.{k}.min_area")
                if w < R[f"room.{k}.min_width"]["value"]: v.append(f"room.{k}.min_width")
                if rm["window_sqft"] < R["vent.wc_bath.opening_min"]["value"]: v.append("vent.wc_bath.opening_min")
    s = p["stair"]
    if s["riser_in"] > R["stair.house.riser_max"]["value"]: v.append("stair.house.riser_max")
    if s["tread_in"] < R["stair.house.tread_min"]["value"]: v.append("stair.house.tread_min")
    if s["width_ft"] < R["stair.house.min_width"]["value"]: v.append("stair.house.min_width")
    r = band("parking.house.min_spaces", a)
    if r and p["parking_spaces"] < r["value"]: v.append(r["id"])
    return sorted(set(v))
def sanity(p):
    e = []; pl = p["plot"]; sb = p["setbacks_ft"]
    if abs(pl["width_ft"]*pl["depth_ft"] - pl["area_sqyd"]*9) > 1: e.append("w*d != area")
    bw = pl["width_ft"]-sb["left"]-sb["right"]; bd = pl["depth_ft"]-sb["front"]-sb["rear"]
    if p["footprint_sqft"] > bw*bd: e.append(f"footprint {p['footprint_sqft']} > buildable {bw*bd}")
    for f in p["floors"]:
        if f["covered_area_sqft"] > p["footprint_sqft"]: e.append("floor > footprint")
        ra = sum(r["width_ft"]*r["length_ft"] for r in f["rooms"])
        if ra > 0.85*f["covered_area_sqft"]: e.append(f"L{f['level']} rooms {ra} > 85% of {f['covered_area_sqft']}")
        for r in f["rooms"]:
            if min(r["width_ft"], r["length_ft"]) > bw: e.append("room wider than building")
    return e
bad = 0; root = Path(sys.argv[2])
for f in sorted((root/"good").glob("*.json")):
    p = json.load(open(f)); v = check(p); s = sanity(p)
    if v or s: bad += 1; print("GOOD FAIL", f.name, v, s)
for f in sorted((root/"broken").glob("*.json")):
    p = json.load(open(f)); v = check(p)
    if v != [p["expected_violation"]]: bad += 1; print("BROKEN FAIL", f.name, v)
print("problems:", bad)
