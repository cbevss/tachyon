import type { Bridge } from '../shared/api'
declare global {
  interface Window {
    tachyon?: Bridge
  }
}
export {}
