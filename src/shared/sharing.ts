// What Tachyon shares when "Share anonymous results" is on, and where it goes. This file is the whole
// list: the server refuses anything that does not look exactly like this.

/** The server that receives reports. Empty in builds without one: those share nothing and hide the setting. */
export const SHARING_SERVER = { url: '', key: '' }

/** A PC described so roughly that thousands of others look the same. */
export interface PcGroup {
  disk: 'SSD' | 'HDD' | 'Unknown'
  cores: '1-4' | '5-8' | '9-16' | '17+'
  ram: '0-8' | '9-16' | '17-32' | '33+'
  gpu: 'nvidia' | 'amd' | 'intel' | 'other'
  laptop: boolean
  win: 10 | 11
}

export interface Report {
  v: 1
  app: string
  pc: PcGroup
  /** Boost-Up steps: how long they took, how long Tachyon expected, and whether they worked. */
  boosts: { id: string; ms: number; expected: number; ok: boolean }[]
  /** Changes turned on or off, and whether that worked. */
  changes: { id: string; on: boolean; ok: boolean }[]
  /** Kinds of Checkup repairs, and whether they worked. */
  repairs: { kind: string; ok: boolean }[]
}

export interface SharingState {
  /** This build has a server to send to. */
  available: boolean
  /** The notice about sharing still has to be shown or answered. */
  notice: boolean
  /** What goes out next, exactly as it is sent. */
  next: Report | null
  last: { at: number; report: Report } | null
}
