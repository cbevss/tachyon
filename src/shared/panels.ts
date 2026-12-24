/** Windows' own settings windows that are hard to find in Settings. Opened by the main process, by id only. */
export const PANELS: { id: string; title: string }[] = [
  { id: 'control', title: 'Control Panel' },
  { id: 'computer', title: 'Computer Management' },
  { id: 'devices', title: 'Device Manager' },
  { id: 'services', title: 'Services' },
  { id: 'system', title: 'System properties' },
  { id: 'power', title: 'Power options' },
  { id: 'sound', title: 'Sound' },
  { id: 'mouse', title: 'Mouse' },
  { id: 'network', title: 'Network connections' },
  { id: 'firewall', title: 'Firewall' },
  { id: 'security', title: 'Security and maintenance' },
  { id: 'programs', title: 'Installed programs' },
  { id: 'features', title: 'Windows features' },
  { id: 'printers', title: 'Printers' },
  { id: 'region', title: 'Region' },
  { id: 'time', title: 'Date and time' },
  { id: 'users', title: 'User accounts' },
  { id: 'restore', title: 'System Restore' }
]
