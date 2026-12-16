# Phase 7 hand calculations (10 cases, 2 to 4 storeys)

> **Needs the engineer's review.** These were worked out by the software author the way an
> engineer does it on paper (rectangles, half bays, 1.2D + 1.6L), not by a licensed engineer.
> Please check every case. Where you get a different number, write yours into
> `hand_calcs.json` (and your name in `reviewed_by`); the test then compares the app with your
> numbers. The app must stay within 10%.

## Loads used

| Item | Value | Where from |
|---|---|---|
| Load factors | 1.2 dead + 1.6 live; water 1.2 | ACI 318-19 5.3.1 |
| Slab | 5 in = 62.5 psf (150 pcf) | 5 in minimum; ACI 8.3.1.2 gives less for these bays |
| Floor finish | 25 psf | assumed |
| Roof treatment | 40 psf | assumed (Karachi roof insulation + tiles) |
| Live load | 40 psf floors, 40 psf roof | ASCE 7 residential; roof assumed used |
| Inside walls | 4.5 in brick, 55 psf of wall x 9.5 ft, spread over the floor | assumed |
| Outside walls | 9 in brick, 100 psf of wall x 9.5 ft = 950 lb per ft, on the edge columns | assumed |
| Parapet | 3 ft of 4.5 in brick = 165 lb per ft | assumed |
| Beams | depth = span / 12 (at least 12 in), 9 in wide; weight below the slab, half to each end | roadmap |
| Column weight | 9 x 12 in = 112.5 lb per ft x 10.5 ft storey | assumed size for the hand check |
| Tank | 10 lb per gallon + 15%, over the stair, shared by the 4 columns of that bay | assumed |
| Solar | 5 psf x 70 sq ft per kW, spread over the roof | assumed |
| Generator on roof | 400 + 60 lb per kVA, middle of the roof, shared by that bay's columns | assumed |

How a column load is found, storey by storey from the top: tributary area (half way to the next
grid line each side) x floor or roof load, plus outside wall or parapet length inside that
rectangle x its weight per foot, plus half of every beam that frames into the column, plus the
column's own weight. Ground-floor walls sit on plinth beams and go to the footing, not the column.

Inside wall length of a floor = (sum of all room perimeters − outside perimeter) / 2.


## Case 01-120-20x54-G+1

120 sq yd, 20 x 54 ft, ground + 1, 2 bays across.

Grid lines x: [0, 10, 20] ft, y: [10, 23, 36, 49] ft. Storeys: 2. Services: {"overhead_tank_gal": 400}.

**Slab loads (per storey, the slab on top of it):**

| Over storey | Floor part sq ft | Roof part sq ft | Floor dead psf | Roof dead psf | Inside walls | Outside wall lb/ft |
|---|---|---|---|---|---|---|
| Ground floor | 780 | 0 | 140.4 (62.5 + 25 + 52.9) | 102.5 | 79 ft x 55 x 9.5 / area = 52.9 psf | 950 |
| First floor | 0 | 780 | 87.5 (62.5 + 25 + 0.0) | 102.5 | 0 ft x 55 x 9.5 / area = 0.0 psf | 0 |

**Column loads (factored, at the ground storey):**

| Column | Tributary rectangle (x0, y0, x1, y1) | Dead kips | Live kips | Water kips | Pu = 1.2D + 1.6L + 1.2W kips |
|---|---|---|---|---|---|
| A1 | (0, 10, 5.0, 16.5) | 24.71 | 2.6 | 0.0 | **33.8** |
| A2 | (5.0, 10, 15.0, 16.5) | 31.59 | 5.2 | 0.0 | **46.2** |
| A3 | (15.0, 10, 20, 16.5) | 24.71 | 2.6 | 0.0 | **33.8** |
| B1 | (0, 16.5, 5.0, 29.5) | 35.25 | 5.2 | 0.0 | **50.6** |
| B2 | (5.0, 16.5, 15.0, 29.5) | 37.2 | 10.4 | 1.15 | **62.7** |
| B3 | (15.0, 16.5, 20, 29.5) | 35.25 | 5.2 | 1.15 | **52.0** |
| C1 | (0, 29.5, 5.0, 42.5) | 35.25 | 5.2 | 0.0 | **50.6** |
| C2 | (5.0, 29.5, 15.0, 42.5) | 37.2 | 10.4 | 1.15 | **62.7** |
| C3 | (15.0, 29.5, 20, 42.5) | 35.25 | 5.2 | 1.15 | **52.0** |
| D1 | (0, 42.5, 5.0, 49) | 24.71 | 2.6 | 0.0 | **33.8** |
| D2 | (5.0, 42.5, 15.0, 49) | 31.59 | 5.2 | 0.0 | **46.2** |
| D3 | (15.0, 42.5, 20, 49) | 24.71 | 2.6 | 0.0 | **33.8** |

**Worked in full: column B2 (the heaviest).**

- Ground floor: floor part 130.0 sq ft, roof part 0.0 sq ft, outside wall 0.0 ft, parapet 0 ft, beams 1,631 lb → dead 19,886 lb, live 5,200 lb; column weight 1,181 lb
- First floor: floor part 0.0 sq ft, roof part 130.0 sq ft, outside wall 0.0 ft, parapet 0.0 ft, beams 1,631 lb → dead 14,956 lb, live 5,200 lb; column weight 1,181 lb + tank 1,150 lb (water)
- Total: D = 37.2 k, L = 10.4 k, W = 1.15 k → Pu = 1.2 x 37.2 + 1.6 x 10.4 + 1.2 x 1.15 = **62.7 kips**

## Case 02-120-20x54-G+2

Same house, ground + 2, tank 500 gal, solar 2 kW, high water table.

Grid lines x: [0, 10, 20] ft, y: [10, 23, 36, 49] ft. Storeys: 3. Services: {"overhead_tank_gal": 500, "solar_kw": 2}.

**Slab loads (per storey, the slab on top of it):**

| Over storey | Floor part sq ft | Roof part sq ft | Floor dead psf | Roof dead psf | Inside walls | Outside wall lb/ft |
|---|---|---|---|---|---|---|
| Ground floor | 780 | 0 | 140.4 (62.5 + 25 + 52.9) | 102.5 | 79 ft x 55 x 9.5 / area = 52.9 psf | 950 |
| First floor | 780 | 0 | 140.4 (62.5 + 25 + 52.9) | 102.5 | 79 ft x 55 x 9.5 / area = 52.9 psf | 950 |
| Second floor | 0 | 780 | 87.5 (62.5 + 25 + 0.0) | 103.4 | 0 ft x 55 x 9.5 / area = 0.0 psf | 0 |

**Column loads (factored, at the ground storey):**

| Column | Tributary rectangle (x0, y0, x1, y1) | Dead kips | Live kips | Water kips | Pu = 1.2D + 1.6L + 1.2W kips |
|---|---|---|---|---|---|
| A1 | (0, 10, 5.0, 16.5) | 42.23 | 3.9 | 0.0 | **56.9** |
| A2 | (5.0, 10, 15.0, 16.5) | 52.6 | 7.8 | 0.0 | **75.6** |
| A3 | (15.0, 10, 20, 16.5) | 42.23 | 3.9 | 0.0 | **56.9** |
| B1 | (0, 16.5, 5.0, 29.5) | 59.27 | 7.8 | 0.0 | **83.6** |
| B2 | (5.0, 16.5, 15.0, 29.5) | 58.39 | 15.6 | 1.44 | **96.8** |
| B3 | (15.0, 16.5, 20, 29.5) | 59.27 | 7.8 | 1.44 | **85.3** |
| C1 | (0, 29.5, 5.0, 42.5) | 59.27 | 7.8 | 0.0 | **83.6** |
| C2 | (5.0, 29.5, 15.0, 42.5) | 58.39 | 15.6 | 1.44 | **96.8** |
| C3 | (15.0, 29.5, 20, 42.5) | 59.27 | 7.8 | 1.44 | **85.3** |
| D1 | (0, 42.5, 5.0, 49) | 42.23 | 3.9 | 0.0 | **56.9** |
| D2 | (5.0, 42.5, 15.0, 49) | 52.6 | 7.8 | 0.0 | **75.6** |
| D3 | (15.0, 42.5, 20, 49) | 42.23 | 3.9 | 0.0 | **56.9** |

**Worked in full: column B2 (the heaviest).**

- Ground floor: floor part 130.0 sq ft, roof part 0.0 sq ft, outside wall 0.0 ft, parapet 0 ft, beams 1,631 lb → dead 19,886 lb, live 5,200 lb; column weight 1,181 lb
- First floor: floor part 130.0 sq ft, roof part 0.0 sq ft, outside wall 0.0 ft, parapet 0 ft, beams 1,631 lb → dead 19,886 lb, live 5,200 lb; column weight 1,181 lb
- Second floor: floor part 0.0 sq ft, roof part 130.0 sq ft, outside wall 0.0 ft, parapet 0.0 ft, beams 1,631 lb → dead 15,073 lb, live 5,200 lb; column weight 1,181 lb + tank 1,438 lb (water)
- Total: D = 58.39 k, L = 15.6 k, W = 1.44 k → Pu = 1.2 x 58.39 + 1.6 x 15.6 + 1.2 x 1.44 = **96.8 kips**

## Case 03-120-30x36-G+1

120 sq yd, 30 x 36 ft, ground + 1, no soil test (clay presumed).

Grid lines x: [0, 15, 30] ft, y: [5, 18, 31] ft. Storeys: 2. Services: {"overhead_tank_gal": 300}.

**Slab loads (per storey, the slab on top of it):**

| Over storey | Floor part sq ft | Roof part sq ft | Floor dead psf | Roof dead psf | Inside walls | Outside wall lb/ft |
|---|---|---|---|---|---|---|
| Ground floor | 780 | 0 | 125.0 (62.5 + 25 + 37.5) | 102.5 | 56 ft x 55 x 9.5 / area = 37.5 psf | 950 |
| First floor | 0 | 780 | 87.5 (62.5 + 25 + 0.0) | 102.5 | 0 ft x 55 x 9.5 / area = 0.0 psf | 0 |

**Column loads (factored, at the ground storey):**

| Column | Tributary rectangle (x0, y0, x1, y1) | Dead kips | Live kips | Water kips | Pu = 1.2D + 1.6L + 1.2W kips |
|---|---|---|---|---|---|
| A1 | (0, 5, 7.5, 11.5) | 31.45 | 3.9 | 0.0 | **44.0** |
| A2 | (7.5, 5, 22.5, 11.5) | 45.06 | 7.8 | 0.0 | **66.5** |
| A3 | (22.5, 5, 30, 11.5) | 31.45 | 3.9 | 0.0 | **44.0** |
| B1 | (0, 11.5, 7.5, 24.5) | 42.4 | 7.8 | 0.0 | **63.4** |
| B2 | (7.5, 11.5, 22.5, 24.5) | 51.49 | 15.6 | 0.86 | **87.8** |
| B3 | (22.5, 11.5, 30, 24.5) | 42.4 | 7.8 | 0.86 | **64.4** |
| C1 | (0, 24.5, 7.5, 31) | 31.45 | 3.9 | 0.0 | **44.0** |
| C2 | (7.5, 24.5, 22.5, 31) | 45.06 | 7.8 | 0.86 | **67.6** |
| C3 | (22.5, 24.5, 30, 31) | 31.45 | 3.9 | 0.86 | **45.0** |

**Worked in full: column B2 (the heaviest).**

- Ground floor: floor part 195.0 sq ft, roof part 0.0 sq ft, outside wall 0.0 ft, parapet 0 ft, beams 2,381 lb → dead 26,759 lb, live 7,800 lb; column weight 1,181 lb
- First floor: floor part 0.0 sq ft, roof part 195.0 sq ft, outside wall 0.0 ft, parapet 0.0 ft, beams 2,381 lb → dead 22,369 lb, live 7,800 lb; column weight 1,181 lb + tank 862 lb (water)
- Total: D = 51.49 k, L = 15.6 k, W = 0.86 k → Pu = 1.2 x 51.49 + 1.6 x 15.6 + 1.2 x 0.86 = **87.8 kips**

## Case 04-240-36x60-G+2

240 sq yd, 36 x 60 ft, ground + 2, 3 x 3 bays, tank 500, solar 3 kW.

Grid lines x: [0, 12, 24, 36] ft, y: [10, 24, 40, 55] ft. Storeys: 3. Services: {"overhead_tank_gal": 500, "solar_kw": 3}.

**Slab loads (per storey, the slab on top of it):**

| Over storey | Floor part sq ft | Roof part sq ft | Floor dead psf | Roof dead psf | Inside walls | Outside wall lb/ft |
|---|---|---|---|---|---|---|
| Ground floor | 1620 | 0 | 139.8 (62.5 + 25 + 52.2) | 102.5 | 162 ft x 55 x 9.5 / area = 52.2 psf | 950 |
| First floor | 1620 | 0 | 139.8 (62.5 + 25 + 52.2) | 102.5 | 162 ft x 55 x 9.5 / area = 52.2 psf | 950 |
| Second floor | 0 | 1620 | 87.5 (62.5 + 25 + 0.0) | 103.1 | 0 ft x 55 x 9.5 / area = 0.0 psf | 0 |

**Column loads (factored, at the ground storey):**

| Column | Tributary rectangle (x0, y0, x1, y1) | Dead kips | Live kips | Water kips | Pu = 1.2D + 1.6L + 1.2W kips |
|---|---|---|---|---|---|
| A1 | (0, 10, 6.0, 17.0) | 49.41 | 5.04 | 0.0 | **67.4** |
| A2 | (6.0, 10, 18.0, 17.0) | 64.6 | 10.08 | 0.0 | **93.6** |
| A3 | (18.0, 10, 30.0, 17.0) | 64.6 | 10.08 | 0.0 | **93.6** |
| A4 | (30.0, 10, 36, 17.0) | 49.41 | 5.04 | 0.0 | **67.4** |
| B1 | (0, 17.0, 6.0, 32.0) | 74.39 | 10.8 | 0.0 | **106.5** |
| B2 | (6.0, 17.0, 18.0, 32.0) | 79.03 | 21.6 | 1.44 | **131.1** |
| B3 | (18.0, 17.0, 30.0, 32.0) | 79.03 | 21.6 | 1.44 | **131.1** |
| B4 | (30.0, 17.0, 36, 32.0) | 74.39 | 10.8 | 0.0 | **106.5** |
| C1 | (0, 32.0, 6.0, 47.5) | 76.9 | 11.16 | 0.0 | **110.1** |
| C2 | (6.0, 32.0, 18.0, 47.5) | 81.66 | 22.32 | 1.44 | **135.4** |
| C3 | (18.0, 32.0, 30.0, 47.5) | 81.66 | 22.32 | 1.44 | **135.4** |
| C4 | (30.0, 32.0, 36, 47.5) | 76.9 | 11.16 | 0.0 | **110.1** |
| D1 | (0, 47.5, 6.0, 55) | 51.93 | 5.4 | 0.0 | **71.0** |
| D2 | (6.0, 47.5, 18.0, 55) | 67.23 | 10.8 | 0.0 | **98.0** |
| D3 | (18.0, 47.5, 30.0, 55) | 67.23 | 10.8 | 0.0 | **98.0** |
| D4 | (30.0, 47.5, 36, 55) | 51.93 | 5.4 | 0.0 | **71.0** |

**Worked in full: column C2 (the heaviest).**

- Ground floor: floor part 186.0 sq ft, roof part 0.0 sq ft, outside wall 0.0 ft, parapet 0 ft, beams 2,316 lb → dead 28,309 lb, live 7,440 lb; column weight 1,181 lb
- First floor: floor part 186.0 sq ft, roof part 0.0 sq ft, outside wall 0.0 ft, parapet 0 ft, beams 2,316 lb → dead 28,309 lb, live 7,440 lb; column weight 1,181 lb
- Second floor: floor part 0.0 sq ft, roof part 186.0 sq ft, outside wall 0.0 ft, parapet 0.0 ft, beams 2,316 lb → dead 21,501 lb, live 7,440 lb; column weight 1,181 lb + tank 1,438 lb (water)
- Total: D = 81.66 k, L = 22.32 k, W = 1.44 k → Pu = 1.2 x 81.66 + 1.6 x 22.32 + 1.2 x 1.44 = **135.4 kips**

## Case 05-240-40x54-G+1-later

240 sq yd, 40 x 54 ft, ground + 1 and a floor to add later (3 storeys).

Grid lines x: [0, 13, 27, 40] ft, y: [10, 24, 36, 49] ft. Storeys: 3 (the top one is the floor to add later). Services: {"overhead_tank_gal": 600}.

**Slab loads (per storey, the slab on top of it):**

| Over storey | Floor part sq ft | Roof part sq ft | Floor dead psf | Roof dead psf | Inside walls | Outside wall lb/ft |
|---|---|---|---|---|---|---|
| Ground floor | 1560 | 0 | 140.4 (62.5 + 25 + 52.9) | 102.5 | 158 ft x 55 x 9.5 / area = 52.9 psf | 950 |
| First floor | 1560 | 0 | 140.4 (62.5 + 25 + 52.9) | 102.5 | 158 ft x 55 x 9.5 / area = 52.9 psf | 950 |
| Second floor | 0 | 1560 | 87.5 (62.5 + 25 + 0.0) | 102.5 | 0 ft x 55 x 9.5 / area = 0.0 psf | 0 |

**Column loads (factored, at the ground storey):**

| Column | Tributary rectangle (x0, y0, x1, y1) | Dead kips | Live kips | Water kips | Pu = 1.2D + 1.6L + 1.2W kips |
|---|---|---|---|---|---|
| A1 | (0, 10, 6.5, 17.0) | 52.1 | 5.46 | 0.0 | **71.3** |
| A2 | (6.5, 10, 20.0, 17.0) | 72.65 | 11.34 | 0.0 | **105.3** |
| A3 | (20.0, 10, 33.5, 17.0) | 72.65 | 11.34 | 0.0 | **105.3** |
| A4 | (33.5, 10, 40, 17.0) | 52.1 | 5.46 | 0.0 | **71.3** |
| B1 | (0, 17.0, 6.5, 30.0) | 67.2 | 10.14 | 0.0 | **96.9** |
| B2 | (6.5, 17.0, 20.0, 30.0) | 77.01 | 21.06 | 1.73 | **128.2** |
| B3 | (20.0, 17.0, 33.5, 30.0) | 77.01 | 21.06 | 1.73 | **128.2** |
| B4 | (33.5, 17.0, 40, 30.0) | 67.2 | 10.14 | 0.0 | **96.9** |
| C1 | (0, 30.0, 6.5, 42.5) | 64.61 | 9.75 | 0.0 | **93.1** |
| C2 | (6.5, 30.0, 20.0, 42.5) | 74.11 | 20.25 | 1.73 | **123.4** |
| C3 | (20.0, 30.0, 33.5, 42.5) | 74.11 | 20.25 | 1.73 | **123.4** |
| C4 | (33.5, 30.0, 40, 42.5) | 64.61 | 9.75 | 0.0 | **93.1** |
| D1 | (0, 42.5, 6.5, 49) | 49.51 | 5.07 | 0.0 | **67.5** |
| D2 | (6.5, 42.5, 20.0, 49) | 69.76 | 10.53 | 0.0 | **100.6** |
| D3 | (20.0, 42.5, 33.5, 49) | 69.76 | 10.53 | 0.0 | **100.6** |
| D4 | (33.5, 42.5, 40, 49) | 49.51 | 5.07 | 0.0 | **67.5** |

**Worked in full: column B2 (the heaviest).**

- Ground floor: floor part 175.5 sq ft, roof part 0.0 sq ft, outside wall 0.0 ft, parapet 0 ft, beams 2,062 lb → dead 26,706 lb, live 7,020 lb; column weight 1,181 lb
- First floor: floor part 175.5 sq ft, roof part 0.0 sq ft, outside wall 0.0 ft, parapet 0 ft, beams 2,062 lb → dead 26,706 lb, live 7,020 lb; column weight 1,181 lb
- Second floor: floor part 0.0 sq ft, roof part 175.5 sq ft, outside wall 0.0 ft, parapet 0.0 ft, beams 2,062 lb → dead 20,051 lb, live 7,020 lb; column weight 1,181 lb + tank 1,725 lb (water)
- Total: D = 77.01 k, L = 21.06 k, W = 1.73 k → Pu = 1.2 x 77.01 + 1.6 x 21.06 + 1.2 x 1.73 = **128.2 kips**

## Case 06-400-50x72-G+1-later

400 sq yd, 50 x 72 ft, ground + 1 + later, 3 x 4 bays, tank 1000, solar 5 kW.

Grid lines x: [5, 18.5, 31.5, 45] ft, y: [15, 29, 43, 57, 67] ft. Storeys: 3 (the top one is the floor to add later). Services: {"overhead_tank_gal": 1000, "solar_kw": 5}.

**Slab loads (per storey, the slab on top of it):**

| Over storey | Floor part sq ft | Roof part sq ft | Floor dead psf | Roof dead psf | Inside walls | Outside wall lb/ft |
|---|---|---|---|---|---|---|
| Ground floor | 2080 | 0 | 143.8 (62.5 + 25 + 56.3) | 102.5 | 224 ft x 55 x 9.5 / area = 56.3 psf | 950 |
| First floor | 2080 | 0 | 143.8 (62.5 + 25 + 56.3) | 102.5 | 224 ft x 55 x 9.5 / area = 56.3 psf | 950 |
| Second floor | 0 | 2080 | 87.5 (62.5 + 25 + 0.0) | 103.3 | 0 ft x 55 x 9.5 / area = 0.0 psf | 0 |

**Column loads (factored, at the ground storey):**

| Column | Tributary rectangle (x0, y0, x1, y1) | Dead kips | Live kips | Water kips | Pu = 1.2D + 1.6L + 1.2W kips |
|---|---|---|---|---|---|
| A1 | (5, 15, 11.75, 22.0) | 53.89 | 5.67 | 0.0 | **73.7** |
| A2 | (11.75, 15, 25.0, 22.0) | 72.1 | 11.13 | 0.0 | **104.3** |
| A3 | (25.0, 15, 38.25, 22.0) | 72.1 | 11.13 | 0.0 | **104.3** |
| A4 | (38.25, 15, 45, 22.0) | 53.89 | 5.67 | 0.0 | **73.7** |
| B1 | (5, 22.0, 11.75, 36.0) | 74.64 | 11.34 | 0.0 | **107.7** |
| B2 | (11.75, 22.0, 25.0, 36.0) | 82.77 | 22.26 | 2.88 | **138.4** |
| B3 | (25.0, 22.0, 38.25, 36.0) | 82.77 | 22.26 | 2.88 | **138.4** |
| B4 | (38.25, 22.0, 45, 36.0) | 74.64 | 11.34 | 0.0 | **107.7** |
| C1 | (5, 36.0, 11.75, 50.0) | 74.64 | 11.34 | 0.0 | **107.7** |
| C2 | (11.75, 36.0, 25.0, 50.0) | 82.77 | 22.26 | 2.88 | **138.4** |
| C3 | (25.0, 36.0, 38.25, 50.0) | 82.77 | 22.26 | 2.88 | **138.4** |
| C4 | (38.25, 36.0, 45, 50.0) | 74.64 | 11.34 | 0.0 | **107.7** |
| D1 | (5, 50.0, 11.75, 62.0) | 64.45 | 9.72 | 0.0 | **92.9** |
| D2 | (11.75, 50.0, 25.0, 62.0) | 71.62 | 19.08 | 0.0 | **116.5** |
| D3 | (25.0, 50.0, 38.25, 62.0) | 71.62 | 19.08 | 0.0 | **116.5** |
| D4 | (38.25, 50.0, 45, 62.0) | 64.45 | 9.72 | 0.0 | **92.9** |
| E1 | (5, 62.0, 11.75, 67) | 43.69 | 4.05 | 0.0 | **58.9** |
| E2 | (11.75, 62.0, 25.0, 67) | 60.96 | 7.95 | 0.0 | **85.9** |
| E3 | (25.0, 62.0, 38.25, 67) | 60.96 | 7.95 | 0.0 | **85.9** |
| E4 | (38.25, 62.0, 45, 67) | 43.69 | 4.05 | 0.0 | **58.9** |

**Worked in full: column B2 (the heaviest).**

- Ground floor: floor part 185.5 sq ft, roof part 0.0 sq ft, outside wall 0.0 ft, parapet 0 ft, beams 2,238 lb → dead 28,907 lb, live 7,420 lb; column weight 1,181 lb
- First floor: floor part 185.5 sq ft, roof part 0.0 sq ft, outside wall 0.0 ft, parapet 0 ft, beams 2,238 lb → dead 28,907 lb, live 7,420 lb; column weight 1,181 lb
- Second floor: floor part 0.0 sq ft, roof part 185.5 sq ft, outside wall 0.0 ft, parapet 0.0 ft, beams 2,238 lb → dead 21,408 lb, live 7,420 lb; column weight 1,181 lb + tank 2,875 lb (water)
- Total: D = 82.77 k, L = 22.26 k, W = 2.88 k → Pu = 1.2 x 82.77 + 1.6 x 22.26 + 1.2 x 2.88 = **138.4 kips**

## Case 07-240-36x60-G+2-later

240 sq yd, ground + 2 + later = 4 storeys, tank 1000, solar 5 kW, 10 kVA generator on the roof.

Grid lines x: [0, 12, 24, 36] ft, y: [10, 24, 40, 55] ft. Storeys: 4 (the top one is the floor to add later). Services: {"overhead_tank_gal": 1000, "solar_kw": 5, "generator_kva": 10}, generator on the roof.

**Slab loads (per storey, the slab on top of it):**

| Over storey | Floor part sq ft | Roof part sq ft | Floor dead psf | Roof dead psf | Inside walls | Outside wall lb/ft |
|---|---|---|---|---|---|---|
| Ground floor | 1620 | 0 | 139.8 (62.5 + 25 + 52.2) | 102.5 | 162 ft x 55 x 9.5 / area = 52.2 psf | 950 |
| First floor | 1620 | 0 | 139.8 (62.5 + 25 + 52.2) | 102.5 | 162 ft x 55 x 9.5 / area = 52.2 psf | 950 |
| Second floor | 1620 | 0 | 139.8 (62.5 + 25 + 52.2) | 102.5 | 162 ft x 55 x 9.5 / area = 52.2 psf | 950 |
| Third floor | 0 | 1620 | 87.5 (62.5 + 25 + 0.0) | 103.6 | 0 ft x 55 x 9.5 / area = 0.0 psf | 0 |

**Column loads (factored, at the ground storey):**

| Column | Tributary rectangle (x0, y0, x1, y1) | Dead kips | Live kips | Water kips | Pu = 1.2D + 1.6L + 1.2W kips |
|---|---|---|---|---|---|
| A1 | (0, 10, 6.0, 17.0) | 69.82 | 6.72 | 0.0 | **94.5** |
| A2 | (6.0, 10, 18.0, 17.0) | 90.34 | 13.44 | 0.0 | **129.9** |
| A3 | (18.0, 10, 30.0, 17.0) | 90.34 | 13.44 | 0.0 | **129.9** |
| A4 | (30.0, 10, 36, 17.0) | 69.82 | 6.72 | 0.0 | **94.5** |
| B1 | (0, 17.0, 6.0, 32.0) | 104.24 | 14.4 | 0.0 | **148.1** |
| B2 | (6.0, 17.0, 18.0, 32.0) | 107.9 | 28.8 | 2.88 | **179.0** |
| B3 | (18.0, 17.0, 30.0, 32.0) | 107.9 | 28.8 | 2.88 | **179.0** |
| B4 | (30.0, 17.0, 36, 32.0) | 104.24 | 14.4 | 0.0 | **148.1** |
| C1 | (0, 32.0, 6.0, 47.5) | 107.77 | 14.88 | 0.0 | **153.1** |
| C2 | (6.0, 32.0, 18.0, 47.5) | 111.48 | 29.76 | 2.88 | **184.8** |
| C3 | (18.0, 32.0, 30.0, 47.5) | 111.48 | 29.76 | 2.88 | **184.8** |
| C4 | (30.0, 32.0, 36, 47.5) | 107.77 | 14.88 | 0.0 | **153.1** |
| D1 | (0, 47.5, 6.0, 55) | 73.34 | 7.2 | 0.0 | **99.5** |
| D2 | (6.0, 47.5, 18.0, 55) | 93.92 | 14.4 | 0.0 | **135.7** |
| D3 | (18.0, 47.5, 30.0, 55) | 93.92 | 14.4 | 0.0 | **135.7** |
| D4 | (30.0, 47.5, 36, 55) | 73.34 | 7.2 | 0.0 | **99.5** |

**Worked in full: column C2 (the heaviest).**

- Ground floor: floor part 186.0 sq ft, roof part 0.0 sq ft, outside wall 0.0 ft, parapet 0 ft, beams 2,316 lb → dead 28,309 lb, live 7,440 lb; column weight 1,181 lb
- First floor: floor part 186.0 sq ft, roof part 0.0 sq ft, outside wall 0.0 ft, parapet 0 ft, beams 2,316 lb → dead 28,309 lb, live 7,440 lb; column weight 1,181 lb
- Second floor: floor part 186.0 sq ft, roof part 0.0 sq ft, outside wall 0.0 ft, parapet 0 ft, beams 2,316 lb → dead 28,309 lb, live 7,440 lb; column weight 1,181 lb
- Third floor: floor part 0.0 sq ft, roof part 186.0 sq ft, outside wall 0.0 ft, parapet 0.0 ft, beams 2,316 lb → dead 21,832 lb, live 7,440 lb; column weight 1,181 lb + tank 2,875 lb (water) + generator 250 lb
- Total: D = 111.48 k, L = 29.76 k, W = 2.88 k → Pu = 1.2 x 111.48 + 1.6 x 29.76 + 1.2 x 2.88 = **184.8 kips**

## Case 08-240-36x60-G+2-terrace

240 sq yd, ground + 2, second floor covers only the front two rows (rear terrace).

Grid lines x: [0, 12, 24, 36] ft, y: [10, 24, 40, 55] ft. Storeys: 3. Services: {"overhead_tank_gal": 500}.

**Slab loads (per storey, the slab on top of it):**

| Over storey | Floor part sq ft | Roof part sq ft | Floor dead psf | Roof dead psf | Inside walls | Outside wall lb/ft |
|---|---|---|---|---|---|---|
| Ground floor | 1620 | 0 | 139.8 (62.5 + 25 + 52.2) | 102.5 | 162 ft x 55 x 9.5 / area = 52.2 psf | 950 |
| First floor | 1080 | 540 | 133.9 (62.5 + 25 + 46.4) | 102.5 | 96 ft x 55 x 9.5 / area = 46.4 psf | 950 |
| Second floor | 0 | 1080 | 87.5 (62.5 + 25 + 0.0) | 102.5 | 0 ft x 55 x 9.5 / area = 0.0 psf | 0 |

**Column loads (factored, at the ground storey):**

| Column | Tributary rectangle (x0, y0, x1, y1) | Dead kips | Live kips | Water kips | Pu = 1.2D + 1.6L + 1.2W kips |
|---|---|---|---|---|---|
| A1 | (0, 10, 6.0, 17.0) | 49.14 | 5.04 | 0.0 | **67.0** |
| A2 | (6.0, 10, 18.0, 17.0) | 64.06 | 10.08 | 0.0 | **93.0** |
| A3 | (18.0, 10, 30.0, 17.0) | 64.06 | 10.08 | 0.0 | **93.0** |
| A4 | (30.0, 10, 36, 17.0) | 49.14 | 5.04 | 0.0 | **67.0** |
| B1 | (0, 17.0, 6.0, 32.0) | 73.8 | 10.8 | 0.0 | **105.8** |
| B2 | (6.0, 17.0, 18.0, 32.0) | 77.87 | 21.6 | 1.44 | **129.7** |
| B3 | (18.0, 17.0, 30.0, 32.0) | 77.87 | 21.6 | 1.44 | **129.7** |
| B4 | (30.0, 17.0, 36, 32.0) | 73.8 | 10.8 | 0.0 | **105.8** |
| C1 | (0, 32.0, 6.0, 47.5) | 69.14 | 9.36 | 0.0 | **97.9** |
| C2 | (6.0, 32.0, 18.0, 47.5) | 81.08 | 18.72 | 1.44 | **129.0** |
| C3 | (18.0, 32.0, 30.0, 47.5) | 81.08 | 18.72 | 1.44 | **129.0** |
| C4 | (30.0, 32.0, 36, 47.5) | 69.14 | 9.36 | 0.0 | **97.9** |
| D1 | (0, 47.5, 6.0, 55) | 30.51 | 3.6 | 0.0 | **42.4** |
| D2 | (6.0, 47.5, 18.0, 55) | 40.53 | 7.2 | 0.0 | **60.2** |
| D3 | (18.0, 47.5, 30.0, 55) | 40.53 | 7.2 | 0.0 | **60.2** |
| D4 | (30.0, 47.5, 36, 55) | 30.51 | 3.6 | 0.0 | **42.4** |

**Worked in full: column B2 (the heaviest).**

- Ground floor: floor part 180.0 sq ft, roof part 0.0 sq ft, outside wall 0.0 ft, parapet 0 ft, beams 2,203 lb → dead 27,358 lb, live 7,200 lb; column weight 1,181 lb
- First floor: floor part 180.0 sq ft, roof part 0.0 sq ft, outside wall 0.0 ft, parapet 0.0 ft, beams 2,203 lb → dead 26,313 lb, live 7,200 lb; column weight 1,181 lb
- Second floor: floor part 0.0 sq ft, roof part 180.0 sq ft, outside wall 0.0 ft, parapet 0.0 ft, beams 2,203 lb → dead 20,653 lb, live 7,200 lb; column weight 1,181 lb + tank 1,438 lb (water)
- Total: D = 77.87 k, L = 21.6 k, W = 1.44 k → Pu = 1.2 x 77.87 + 1.6 x 21.6 + 1.2 x 1.44 = **129.7 kips**

## Case 09-200-28x48-G+2-bathstrip

28 ft wide, ground + 2, a 5 ft bath strip: the wall at 11 ft gets no columns.

Grid lines x: [0, 16, 28] ft, y: [10, 24, 38] ft. Storeys: 3. Services: {"overhead_tank_gal": 400}.

**Slab loads (per storey, the slab on top of it):**

| Over storey | Floor part sq ft | Roof part sq ft | Floor dead psf | Roof dead psf | Inside walls | Outside wall lb/ft |
|---|---|---|---|---|---|---|
| Ground floor | 784 | 0 | 143.5 (62.5 + 25 + 56.0) | 102.5 | 84 ft x 55 x 9.5 / area = 56.0 psf | 950 |
| First floor | 784 | 0 | 143.5 (62.5 + 25 + 56.0) | 102.5 | 84 ft x 55 x 9.5 / area = 56.0 psf | 950 |
| Second floor | 0 | 784 | 87.5 (62.5 + 25 + 0.0) | 102.5 | 0 ft x 55 x 9.5 / area = 0.0 psf | 0 |

**Column loads (factored, at the ground storey):**

| Column | Tributary rectangle (x0, y0, x1, y1) | Dead kips | Live kips | Water kips | Pu = 1.2D + 1.6L + 1.2W kips |
|---|---|---|---|---|---|
| A1 | (0, 10, 8.0, 17.0) | 60.58 | 6.72 | 0.0 | **83.4** |
| A2 | (8.0, 10, 22.0, 17.0) | 76.05 | 11.76 | 0.0 | **110.1** |
| A3 | (22.0, 10, 28, 17.0) | 49.7 | 5.04 | 0.0 | **67.7** |
| B1 | (0, 17.0, 8.0, 31.0) | 82.09 | 13.44 | 1.15 | **121.4** |
| B2 | (8.0, 17.0, 22.0, 31.0) | 87.08 | 23.52 | 1.15 | **143.5** |
| B3 | (22.0, 17.0, 28, 31.0) | 69.89 | 10.08 | 0.0 | **100.0** |
| C1 | (0, 31.0, 8.0, 38) | 60.58 | 6.72 | 1.15 | **84.8** |
| C2 | (8.0, 31.0, 22.0, 38) | 76.05 | 11.76 | 1.15 | **111.5** |
| C3 | (22.0, 31.0, 28, 38) | 49.7 | 5.04 | 0.0 | **67.7** |

**Worked in full: column B2 (the heaviest).**

- Ground floor: floor part 196.0 sq ft, roof part 0.0 sq ft, outside wall 0.0 ft, parapet 0 ft, beams 2,400 lb → dead 30,522 lb, live 7,840 lb; column weight 1,181 lb
- First floor: floor part 196.0 sq ft, roof part 0.0 sq ft, outside wall 0.0 ft, parapet 0 ft, beams 2,400 lb → dead 30,522 lb, live 7,840 lb; column weight 1,181 lb
- Second floor: floor part 0.0 sq ft, roof part 196.0 sq ft, outside wall 0.0 ft, parapet 0.0 ft, beams 2,400 lb → dead 22,490 lb, live 7,840 lb; column weight 1,181 lb + tank 1,150 lb (water)
- Total: D = 87.08 k, L = 23.52 k, W = 1.15 k → Pu = 1.2 x 87.08 + 1.6 x 23.52 + 1.2 x 1.15 = **143.5 kips**

## Case 10-160-32x48-G+1-wide-room

A 20 x 20 ft lounge: the 20 ft bays are split, one column stands inside the lounge.

Grid lines x: [0, 10, 20, 32] ft, y: [10, 20, 30, 42] ft. Storeys: 2. Services: {"overhead_tank_gal": 400}.

**Slab loads (per storey, the slab on top of it):**

| Over storey | Floor part sq ft | Roof part sq ft | Floor dead psf | Roof dead psf | Inside walls | Outside wall lb/ft |
|---|---|---|---|---|---|---|
| Ground floor | 1024 | 0 | 120.2 (62.5 + 25 + 32.7) | 102.5 | 64 ft x 55 x 9.5 / area = 32.7 psf | 950 |
| First floor | 0 | 1024 | 87.5 (62.5 + 25 + 0.0) | 102.5 | 0 ft x 55 x 9.5 / area = 0.0 psf | 0 |

**Column loads (factored, at the ground storey):**

| Column | Tributary rectangle (x0, y0, x1, y1) | Dead kips | Live kips | Water kips | Pu = 1.2D + 1.6L + 1.2W kips |
|---|---|---|---|---|---|
| A1 | (0, 10, 5.0, 15.0) | 20.39 | 2.0 | 0.0 | **27.7** |
| A2 | (5.0, 10, 15.0, 15.0) | 26.61 | 4.0 | 0.0 | **38.3** |
| A3 | (15.0, 10, 26.0, 15.0) | 28.97 | 4.4 | 0.0 | **41.8** |
| A4 | (26.0, 10, 32, 15.0) | 22.75 | 2.4 | 0.0 | **31.1** |
| B1 | (0, 15.0, 5.0, 25.0) | 26.61 | 4.0 | 0.0 | **38.3** |
| B2 | (5.0, 15.0, 15.0, 25.0) | 27.25 | 8.0 | 0.0 | **45.5** |
| B3 | (15.0, 15.0, 26.0, 25.0) | 29.61 | 8.8 | 0.0 | **49.6** |
| B4 | (26.0, 15.0, 32, 25.0) | 28.97 | 4.8 | 0.0 | **42.4** |
| C1 | (0, 25.0, 5.0, 36.0) | 28.97 | 4.4 | 0.0 | **41.8** |
| C2 | (5.0, 25.0, 15.0, 36.0) | 29.61 | 8.8 | 0.0 | **49.6** |
| C3 | (15.0, 25.0, 26.0, 36.0) | 32.19 | 9.68 | 1.15 | **55.5** |
| C4 | (26.0, 25.0, 32, 36.0) | 31.55 | 5.28 | 1.15 | **47.7** |
| D1 | (0, 36.0, 5.0, 42) | 22.75 | 2.4 | 0.0 | **31.1** |
| D2 | (5.0, 36.0, 15.0, 42) | 28.97 | 4.8 | 0.0 | **42.4** |
| D3 | (15.0, 36.0, 26.0, 42) | 31.55 | 5.28 | 1.15 | **47.7** |
| D4 | (26.0, 36.0, 32, 42) | 25.33 | 2.88 | 1.15 | **36.4** |

**Worked in full: column C3 (the heaviest).**

- Ground floor: floor part 121.0 sq ft, roof part 0.0 sq ft, outside wall 0.0 ft, parapet 0 ft, beams 1,444 lb → dead 15,983 lb, live 4,840 lb; column weight 1,181 lb
- First floor: floor part 0.0 sq ft, roof part 121.0 sq ft, outside wall 0.0 ft, parapet 0.0 ft, beams 1,444 lb → dead 13,846 lb, live 4,840 lb; column weight 1,181 lb + tank 1,150 lb (water)
- Total: D = 32.19 k, L = 9.68 k, W = 1.15 k → Pu = 1.2 x 32.19 + 1.6 x 9.68 + 1.2 x 1.15 = **55.5 kips**
