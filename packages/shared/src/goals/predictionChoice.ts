// The prediction settings the runner picked, shared by every prediction in the app (Best
// Efforts, the dashboard, a campaign's chart, schemes and weekly paces): changing them in one
// place changes them all. Kept in localStorage where there is one (the web app), else for as
// long as the app runs.
//
// - The method: null until picked; each prediction then uses the first method that can
//   predict it (pickMethod in predictionMethods.ts).
// - Tanda's effect on Personal Riegel and VDOT (tandaFactor in predictionMethods.ts): off
//   until switched on.

import { PREDICTION_METHODS } from './predictionMethods'
import type { PredictionMethod } from './predictionMethods'

const METHOD_KEY = 'kinetic.predictionMethod'
const TANDA_KEY = 'kinetic.tandaEffect'
const listeners = new Set<() => void>()

function read(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null
  } catch {
    // Storage blocked: nothing picked
    return null
  }
}

function write(key: string, value: string): void {
  try {
    globalThis.localStorage?.setItem(key, value)
  } catch {
    // Storage blocked: the pick lasts until the page is left
  }
}

let method: PredictionMethod | null = PREDICTION_METHODS.find((m) => m === read(METHOD_KEY)) ?? null
let tanda = read(TANDA_KEY) === 'on'

const changed = () => listeners.forEach((listener) => listener())

/** The picked method, or null when none was picked yet. */
export const predictionChoice = (): PredictionMethod | null => method

/** Picks a method for every prediction. */
export function setPredictionChoice(next: PredictionMethod): void {
  if (next === method) return
  method = next
  write(METHOD_KEY, next)
  changed()
}

/** Whether Tanda's effect is on for every prediction. */
export const tandaEffect = (): boolean => tanda

/** Switches Tanda's effect on or off for every prediction. */
export function setTandaEffect(on: boolean): void {
  if (on === tanda) return
  tanda = on
  write(TANDA_KEY, on ? 'on' : 'off')
  changed()
}

/** Calls `listener` whenever a setting changes; returns the unsubscribe. */
export function subscribePredictionChoice(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
