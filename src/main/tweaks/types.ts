import type { TweakMeta } from '@shared/types'

export type RegKind = 'DWord' | 'QWord' | 'String' | 'Binary'

export interface RegOp {
  path: string
  name: string
  kind: RegKind
  value: number | string
  /** Windows default used to revert when no backup exists. undefined = delete the value. */
  def?: number | string
}

export interface SvcOp {
  name: string
  /** 2 automatic, 3 manual, 4 disabled */
  start: 2 | 3 | 4
  /** Used to revert when no backup exists. */
  def: 2 | 3 | 4
  /** Left alone while this other service is installed, because that one needs it and Windows would switch it back on. */
  unless?: string
}

/**
 * Script contract (PowerShell, prelude helpers available):
 *  check      -> returns $true when the tweak is in effect
 *  apply      -> makes the change and returns a state object that is saved as the backup
 *  revert     -> receives the saved state as $State ($null when there is none) and undoes the change
 *  applicable -> optional; returns $false when the tweak does not apply to this PC
 */
export interface ScriptOp {
  check: string
  apply: string
  revert: string
}

export interface NativeImpl {
  applicable(): Promise<boolean>
  check(): Promise<boolean>
  apply(): Promise<unknown>
  revert(state: unknown): Promise<void>
}

export interface TweakDef extends TweakMeta {
  reg?: RegOp[]
  services?: SvcOp[]
  script?: ScriptOp
  applicable?: string
  native?: NativeImpl
  after?: { apply?: () => void; revert?: () => void }
  /** How long turning it on or off may take, in ms, when Windows has to download or build something. */
  timeout?: number
  /**
   * Windows or the driver usually has this on already and there is no safe value to put back.
   * Without a backup of something different, it is shown as already on and cannot be turned off.
   */
  inherent?: boolean
}
