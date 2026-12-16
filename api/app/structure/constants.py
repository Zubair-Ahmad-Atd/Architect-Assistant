"""Every number the structure step uses, in one place, with where it comes from (Phase 7).

Read this file with the engineer. "ASSUMED" means it is our choice for a first estimate,
not a code value; the engineer should confirm or change it. Units: feet, inches, pounds,
kips (1 kip = 1000 lb), psf (pounds per square foot), psi.
"""

NOTICE = (
    "PRELIMINARY ONLY - NOT FOR CONSTRUCTION. These sizes are a first estimate made by software "
    "from gravity loads (1.2 dead + 1.6 live). Earthquake and wind are NOT designed. A licensed "
    "structural engineer (PEC registered) must check and design the structure before any "
    "construction or SBCA submission."
)

# ------------------------------------------------------------------ grid (step 1)
BAY_MIN_FT = 10.0            # roadmap: bays about 10 to 16 ft
BAY_MAX_FT = 16.0
BAY_HARD_MIN_FT = 6.0        # closer than this is two columns almost touching
MERGE_FT = 1.5               # wall lines closer than this share one grid line
CORE_TYPES = ("stair", "wc", "bath", "bath_wc")   # plus rooms named "lift"

# ------------------------------------------------------------------ loads (step 2)
LOAD_FACTOR_DEAD = 1.2       # ACI 318-19 eq. 5.3.1b: 1.2D + 1.6L
LOAD_FACTOR_LIVE = 1.6
LOAD_FACTOR_WATER = 1.2      # ACI 318-19 5.3.1: fluid load F takes the dead-load factor

CONCRETE_PCF = 150.0         # reinforced concrete
FLOOR_FINISH_PSF = 25.0      # ASSUMED: screed + tiles/marble
ROOF_FINISH_PSF = 40.0       # ASSUMED: Karachi roof treatment (mud phuska / insulation + brick tiles)
LIVE_FLOOR_PSF = 40.0        # ASCE 7-16 Table 4.3-1 residential (BCP-SP 2007 uses ASCE 7)
LIVE_ROOF_PSF = 40.0         # ASSUMED: roofs in Karachi are used (drying, gatherings); ASCE 7 ordinary roof is 20
WALL_9IN_PSF = 100.0         # ASSUMED: 9 in brick (120 pcf) + plaster both sides, per sq ft of wall face
WALL_4_5IN_PSF = 55.0        # ASSUMED: 4.5 in brick + plaster both sides
PARAPET_HEIGHT_FT = 3.0      # ASSUMED: 3 ft roof parapet of 4.5 in brick
WATER_LB_PER_GAL = 10.0      # 1 imperial gallon of water = 10 lb (gallons as on Pakistani tank labels)
TANK_SHELL_FACTOR = 1.15     # ASSUMED: +15% for the tank itself and its stand
SOLAR_PSF = 5.0              # ASSUMED: panels + frame
SOLAR_SQFT_PER_KW = 70.0     # same as Phase 4 services note
GENERATOR_LB = (400.0, 60.0) # ASSUMED: weight = 400 lb + 60 lb per kVA (with canopy)

# ------------------------------------------------------------------ sizing (step 3)
PHI_COLUMN = 0.65            # ACI 318-19 Table 21.2.2, tied column
COLUMN_RHO = 0.01            # 1% steel, ACI 318-19 10.6.1.1 minimum
# Preliminary allowance for bending in edge and corner columns (common practice, ASSUMED)
COLUMN_MOMENT_FACTOR = {"interior": 1.10, "edge": 1.25, "corner": 1.50}
COLUMN_MIN_IN = (9, 12)      # ASSUMED: smallest column, hides in a 9 in wall (common for houses)
COLUMN_SIZES_IN = [(9, 12), (9, 15), (9, 18), (12, 12), (12, 15), (12, 18), (15, 15), (12, 24),
                   (15, 18), (18, 18), (15, 24), (18, 24), (24, 24)]
BAR_AREA_SQIN = {"#5": 0.31, "#6": 0.44}

BEAM_SPAN_OVER_DEPTH = 12    # roadmap: depth about span / 12
BEAM_MIN_IN = (9, 12)        # width x depth; 9 in to match the walls
BEAM_WIDE_ABOVE_IN = 18      # beams deeper than this get 12 in width

SLAB_MIN_IN = 5.0            # ASSUMED minimum (Karachi practice); ACI 318-19 8.3.1.2 gives less for these spans

FOOTING_MIN_FT = 3.0         # smallest isolated footing side
FOOTING_MIN_THICK_IN = 12.0
FOOTING_COVER_IN = 4.0       # 3 in cover + half a bar, ACI 318-19 20.5.1.3.1
FOOTING_EXTRA = 1.10         # +10% for footing and soil weight
PHI_SHEAR = 0.75
TSF_TO_PSF = 2000.0          # 1 ton per sq ft = 2000 lb per sq ft
# Presumed bearing (tsf) when there is no soil test: the LOW end of Phase 4's soil list
PRESUMED_TSF = {"rock": 4.0, "gravel": 2.0, "sand": 1.0, "silt": 0.5, "clay": 0.5, "fill": 0.5, "unknown": 0.5}
HIGH_WATER_TABLE_FT = 12.0   # ASSUMED: a 10 ft basement + 2 ft
