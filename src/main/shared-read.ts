/**
 * Lets everyone who needs the same slow reading at the same time wait for one read instead of starting their own.
 * Call changed() when what is being read has changed: a read that is still running is then not handed out any more.
 */
export function shareRead<T>(read: () => Promise<T>): { get(): Promise<T>; changed(): void } {
  let running: Promise<T> | null = null
  return {
    get() {
      if (running) return running
      const mine = read().finally(() => {
        if (running === mine) running = null
      })
      return (running = mine)
    },
    changed() {
      running = null
    }
  }
}
