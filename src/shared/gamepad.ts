/** Stick and dead zone math for the controller check. Pure, so it is unit tested. */

/** How far a stick is from centre, 0 (centred) to 1 (pushed all the way). */
export function stickMagnitude(x = 0, y = 0): number {
  return Math.min(1, Math.hypot(x, y))
}

export interface DriftAdvice {
  level: 'ok' | 'mild' | 'drift'
  /** Offset at rest, in percent. */
  offset: number
  /** Suggested in-game dead zone, in percent. */
  deadzone: number
  text: string
}

/** What to set in game for a stick that rests at `offset` (0-1) from centre. */
export function driftAdvice(offset: number): DriftAdvice {
  const pct = Math.round(Math.max(0, Math.min(1, offset)) * 100)
  if (pct <= 5) {
    const deadzone = Math.max(3, pct + 3)
    return { level: 'ok', offset: pct, deadzone, text: `Rests centred. Games often default to a 10-15% dead zone; about ${deadzone}% is enough for this stick and makes small aim adjustments register sooner.` }
  }
  if (pct <= 12) {
    const deadzone = pct + 3
    return { level: 'mild', offset: pct, deadzone, text: `Slight drift. Set the in-game dead zone to about ${deadzone}% so the camera does not creep on its own.` }
  }
  const deadzone = Math.min(100, pct + 5)
  const fixIt = 'cleaning the stick with contact cleaner or replacing the stick module fixes it'
  return {
    level: 'drift',
    offset: pct,
    deadzone,
    text:
      pct > 30
        ? `Heavy stick drift, too much for a dead zone to hide without losing most of the stick's range; ${fixIt}.`
        : `Stick drift. A ${deadzone}% dead zone hides it at the cost of fine aim; ${fixIt}.`
  }
}
