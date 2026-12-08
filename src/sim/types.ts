import type { UnitTypeId } from '../config';

/** 0 = Light (bottom-left), 1 = Dark (top-right). Anything per-player is an array indexed by Side. */
export type Side = 0 | 1;
export const SIDES: readonly Side[] = [0, 1];
export const SIDE_NAMES = ['Light', 'Dark'] as const;

export type LaneId = 0 | 1 | 2;
export const LANES: readonly LaneId[] = [0, 1, 2];
export const LANE_NAMES = ['Top', 'Mid', 'Bot'] as const;

export interface Vec {
  x: number;
  y: number;
}

export interface Unit {
  id: number;
  side: Side;
  type: UnitTypeId;
  lane: LaneId;
  x: number;
  y: number;
  /** Position at the previous tick; the renderer interpolates between prev and current. */
  prevX: number;
  prevY: number;
  hp: number;
  maxHp: number;
  /** Index into this side's waypoint list for the lane: the point the unit is walking toward. */
  waypoint: number;
  /** Sideways offset from the lane centre, fixed at spawn. */
  offset: number;
}

export type StructureKind = 'tower' | 'ancient';

export interface Structure {
  id: number;
  side: Side;
  kind: StructureKind;
  /** null for the Ancient. */
  lane: LaneId | null;
  /** 0 = outer, 1 = inner. Unused for the Ancient. */
  tier: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  radius: number;
}

export interface GameState {
  tick: number;
  /** Internal state of the seeded RNG; part of the game state so it can be saved/synced. */
  rngState: number;
  nextId: number;
  units: Unit[];
  structures: Structure[];
}
