import type { Metadata } from "next";

import LandingHero from "./landing/LandingHero";

export const metadata: Metadata = {
  title: "Plotwise | Design your floor plan in 2D and 3D",
  description: "Draw your plot, check the city rules, generate floor plans and structure, and walk through your house in 3D.",
};

export default function Home() {
  return <LandingHero />;
}
