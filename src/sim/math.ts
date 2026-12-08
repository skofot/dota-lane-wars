// Math helpers for the sim.
//
// The sim must give bit-identical results in every browser (lockstep multiplayer depends on it).
// Math.sqrt is required to be exactly rounded by the JS spec; Math.hypot, Math.sin, Math.cos etc. are
// not, and differ between engines. So the sim measures distances with this, never Math.hypot.

/** Length of the vector (dx, dy). */
export function length(dx: number, dy: number): number {
  return Math.sqrt(dx * dx + dy * dy);
}
