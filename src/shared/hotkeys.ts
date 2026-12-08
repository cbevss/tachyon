// Hotkey capture: browser key events to Electron accelerators.

const KEY_NAMES: Record<string, string> = {
  Space: 'Space',
  Enter: 'Enter',
  Tab: 'Tab',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
  Insert: 'Insert',
  Delete: 'Delete',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  Pause: 'Pause',
  ScrollLock: 'Scrolllock'
}

/** Turns a key press into an Electron accelerator, such as Ctrl+Shift+G. Null while only modifiers are down. */
export function toAccelerator(e: Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>): string | null {
  let key: string | undefined
  if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3)
  else if (/^Digit\d$/.test(e.code)) key = e.code.slice(5)
  else if (/^Numpad\d$/.test(e.code)) key = `num${e.code.slice(6)}`
  else if (/^F([1-9]|1\d|2[0-4])$/.test(e.code)) key = e.code
  else key = KEY_NAMES[e.code]
  if (!key) return null
  const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(Boolean) as string[]
  // Plain letters and digits would fire while typing in chat, so they need a modifier. Function keys and the like do not.
  if (!mods.length && !/^F\d+$|^Pause$|^Scrolllock$|^Insert$/.test(key)) return null
  return [...mods, key].join('+')
}
