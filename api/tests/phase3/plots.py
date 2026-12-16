"""Hand-calculated plots for the area tests. Each area is worked out by hand in the comment."""

# (name, how to build it, arguments, area in sq ft by hand)
HAND_PLOTS = [
    # 45 x 54 = 2430, minus the 15 x 18 cut = 270  ->  2160 sq ft = 240 sq yd
    ("L 240 sq yd corner", "l_shape", (45, 54, 15, 18), 2160.0),
    # 60 x 60 = 3600, minus 20 x 20 = 400  ->  3200
    ("L 60x60 cut 20x20", "l_shape", (60, 60, 20, 20), 3200.0),
    # 30 x 60 = 1800, minus 10 x 25 = 250  ->  1550
    ("L 30x60 cut 10x25", "l_shape", (30, 60, 10, 25), 1550.0),
    # the same 240 sq yd L, typed as sides and angles (270 at the inner corner)
    ("L 240 sq yd by sides", "from_sides", ([45, 36, 15, 18, 30, 54], [90, 90, 90, 270, 90, 90]), 2160.0),
    # trapezoid: (40 + 35) / 2 x 60 = 2250
    ("trapezoid", "from_corners", ([(0, 0), (40, 0), (35, 60), (0, 60)],), 2250.0),
    # 40 x 50 = 2000, minus a 10 x 10 triangle = 50  ->  1950
    ("pentagon, cut corner", "from_corners", ([(0, 0), (40, 0), (40, 40), (30, 50), (0, 50)],), 1950.0),
    # 40 x 54 = 2160, minus a 5 x 5 chamfer triangle = 12.5  ->  2147.5
    ("corner plot with chamfer", "from_corners", ([(0, 0), (35, 0), (40, 5), (40, 54), (0, 54)],), 2147.5),
    # parallelogram: 40 x 50 x sin 60 = 1732.05
    ("parallelogram by sides", "from_sides", ([40, 50, 40, 50], [60, 120, 60, 120]), 1732.0508),
    # L drawn clockwise (order should not matter): 2160
    ("L drawn clockwise", "from_corners", ([(0, 0), (0, 54), (30, 54), (30, 36), (45, 36), (45, 0)],), 2160.0),
    # one straight side split in two (half road, half park): still 40 x 60 = 2400
    ("rectangle with split side", "from_sides", ([20, 20, 60, 40, 60], [90, 180, 90, 90, 90]), 2400.0),
]
