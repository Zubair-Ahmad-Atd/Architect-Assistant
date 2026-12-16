# Golden set (SAMPLE plans)

These are made-up but realistic Karachi house plans, NOT real SBCA-approved plans.
Every file has `"sample": true`. Replace them with real approved plans when you get them.

- `good/` 20 plans (7 x 120, 7 x 240, 6 x 400 sq yd). Each passes every rule in
  `rules/packs/karachi_sbca.yaml` that applies to it.
- `broken/` 10 plans. Each is a copy of a good plan with exactly ONE rule broken.
  `expected_violation` is the rule id; `broken_from` names the good file; `what_is_wrong` explains it.
- `malformed/` 5 files your API must reject (each JSON file has `expected_error`; `invalid_json.json` and `empty.json` do not).

Notes
- 240 sq yd: the PDF has no footprint/FAR/setback for 200-399 sq yd. These plans follow the
  ASSUMED rules in the pack (footprint 65%, FAR 1:1.75, front 5 ft, rear 5 ft, side 0) and are
  checked against them. Change the plans if the architect gives different values.
- 400 sq yd plans are all G+1, because the pack allows max 2 storeys / 25 ft from 400 sq yd.
  120 and 240 go up to G+2 (max 3 storeys / 35 ft). G+3 is not allowed for houses under the pack.
- `floor_height_ft` is floor-to-floor (used for building height), `clear_height_ft` is room clear height.
- Room `width_ft` x `length_ft` gives area; the smaller side is checked against minimum width.

Check the set (from the `api` folder):
    uv run python tests/golden/reference_check.py rules/packs/karachi_sbca.yaml tests/golden
Expected last line: `problems: 0`
