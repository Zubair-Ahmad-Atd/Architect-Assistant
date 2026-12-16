// The step rail. Requirements (floors, spaces, people and machines) come right after the site;
// the city rules are checked later, on the plans, not at the start.
export const STEPS = [
  { key: "plot", group: "Your site", label: "Plot", hint: "Draw the plot or type its size and shape.", phase: 3 },
  { key: "surroundings", group: "Your site", label: "Surroundings", hint: "What is around the plot: road, school, nala, buildings. Drag them in at real size.", phase: 3 },
  { key: "ground", group: "Your site", label: "Ground", hint: "Soil, slope and water table.", phase: 4 },
  { key: "floors-uses", group: "Your requirements", label: "Floors and uses", hint: "How many floors you want, and what each floor is for: parking, software house, clinic, flats, shops…", phase: 11 },
  { key: "spaces", group: "Your requirements", label: "Spaces on each floor", hint: "Floor by floor, the rooms and spaces you need. Tick from the list, set how many, or type your own.", phase: 11 },
  { key: "load", group: "Your requirements", label: "People and machines", hint: "Floor by floor, how many people will use it and which machines will be there, so the structure is designed for the real load.", phase: 11 },
  { key: "budget-style", group: "Your requirements", label: "Budget and style", hint: "Budget in rupees, modern or traditional, and a photo of a house you like.", phase: 6 },
  { key: "services", group: "Your requirements", label: "Services", hint: "Water tanks, boring, solar, generator.", phase: 4 },
  { key: "generate", group: "Design", label: "Generate", hint: "Make plan options that pass the city rules.", phase: 8 },
  { key: "city-rules", group: "Design", label: "City rules check", hint: "Check the plan against Karachi rules (KBTPR 2002): setbacks, FAR, height, room sizes. You can move rooms and check again.", phase: 5 },
  { key: "plans", group: "Design", label: "2D plans", hint: "Every floor with doors, windows and dimensions. Drag a wall or a door; the city rules are checked again after every change. Columns stay where they are.", phase: 9 },
  { key: "model3d", group: "Design", label: "3D model", hint: "The house in 3D, built from the same plan as the 2D drawings, so every 2D change shows here too. Turn, zoom and pan; Top, Front and Corner views; walk through at eye height; pick a floor and cut away the floors above.", phase: 10 },
  { key: "structure", group: "Design", label: "Structure", hint: "One column grid for all floors, the load on every column (floors, tanks, solar, a floor to add later) and first sizes. Preliminary: a structural engineer must check it.", phase: 7 },
  { key: "download", group: "Hand over", label: "Download", hint: "The PDF set: plans at 1:100, door and window schedule, structure sheet and rules check report, on A3 sheets.", phase: 9 },
] as const;

export type StepKey = (typeof STEPS)[number]["key"];
