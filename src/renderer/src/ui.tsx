import { useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { LoaderCircle, X } from 'lucide-react'
import { useApp } from './state'

export function Toggle({
  on,
  onChange,
  busy,
  disabled,
  label
}: {
  on: boolean
  onChange(v: boolean): void
  busy?: boolean
  disabled?: boolean
  label: string
}): React.JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      aria-busy={busy}
      disabled={disabled || busy}
      className={`toggle${on ? ' on' : ''}${busy ? ' busy' : ''}`}
      onClick={() => onChange(!on)}
    >
      <span className="knob">{busy && <LoaderCircle size={11} className="spin" />}</span>
    </button>
  )
}

export function Button({
  variant = 'quiet',
  busy,
  icon,
  children,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'quiet' | 'danger' | 'ghost'; busy?: boolean; icon?: ReactNode }): React.JSX.Element {
  return (
    <button type="button" {...rest} disabled={rest.disabled || busy} className={`btn ${variant}${className ? ` ${className}` : ''}`}>
      {busy ? <LoaderCircle size={15} className="spin" /> : icon}
      {children && <span>{children}</span>}
    </button>
  )
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label
}: {
  value: T
  options: { id: T; label: string }[]
  onChange(v: T): void
  label: string
}): React.JSX.Element {
  const box = useRef<HTMLDivElement>(null)
  const [thumb, setThumb] = useState<{ x: number; w: number } | null>(null)
  useLayoutEffect(() => {
    const el = box.current?.querySelector<HTMLElement>('button.sel')
    setThumb(el ? { x: el.offsetLeft, w: el.offsetWidth } : null)
  }, [value, options.length])
  return (
    <div className="seg" role="radiogroup" aria-label={label} ref={box}>
      {thumb && <span className="seg-thumb" aria-hidden style={{ transform: `translateX(${thumb.x}px)`, width: thumb.w }} />}
      {options.map((o) => (
        <button type="button" key={o.id} role="radio" aria-checked={value === o.id} className={value === o.id ? 'sel' : ''} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Select<T extends string>({
  value,
  options,
  onChange,
  label
}: {
  value: T
  options: { id: T; label: string }[]
  onChange(v: T): void
  label: string
}): React.JSX.Element {
  return (
    <select className="select" aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

export function PageHead({ title, lede, actions }: { title: string; lede?: ReactNode; actions?: ReactNode }): React.JSX.Element {
  return (
    <header className="page-head">
      <div>
        <h1>{title}</h1>
        {lede && <p className="lede">{lede}</p>}
      </div>
      {actions && <div className="head-actions">{actions}</div>}
    </header>
  )
}

export function Section({ title, aside, children, id }: { title: string; aside?: ReactNode; children: ReactNode; id?: string }): React.JSX.Element {
  return (
    <section className="section" id={id}>
      <div className="section-head">
        <h2>{title}</h2>
        {aside && <div className="section-aside">{aside}</div>}
      </div>
      {children}
    </section>
  )
}

/** A setting row: label and help on the left, control on the right. */
export function SettingRow({ title, help, children }: { title: ReactNode; help?: ReactNode; children: ReactNode }): React.JSX.Element {
  return (
    <div className="row setting">
      <div className="row-text">
        <div className="row-title">{title}</div>
        {help && <div className="row-help">{help}</div>}
      </div>
      <div className="row-control">{children}</div>
    </div>
  )
}

export function Modal({ title, onClose, children, footer, wide }: { title: string; onClose(): void; children: ReactNode; footer?: ReactNode; wide?: boolean }): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    const first = ref.current?.querySelector<HTMLElement>('input, textarea, button:not(.modal-x)')
    first?.focus()
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('keydown', key)
      prev?.focus()
    }
  }, [onClose])
  return (
    <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="modal-x" aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  )
}

export function ConfirmHost(): React.JSX.Element | null {
  const { pendingConfirm: c } = useApp()
  if (!c) return null
  return (
    <Modal
      title={c.title}
      onClose={() => c.resolve('cancel')}
      footer={
        <>
          <Button onClick={() => c.resolve('cancel')}>Cancel</Button>
          {c.alt ? (
            <>
              <Button variant={c.danger ? 'danger' : 'quiet'} onClick={() => c.resolve('confirm')}>
                {c.confirm}
              </Button>
              <Button variant="primary" onClick={() => c.resolve('alt')}>
                {c.alt}
              </Button>
            </>
          ) : (
            <Button variant={c.danger ? 'danger' : 'primary'} onClick={() => c.resolve('confirm')}>
              {c.confirm}
            </Button>
          )}
        </>
      }
    >
      <div className="confirm-body">{c.body}</div>
    </Modal>
  )
}

export function Toasts(): React.JSX.Element {
  const { toasts } = useApp()
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`} style={{ '--life': t.kind === 'error' ? '7s' : '3.8s' } as React.CSSProperties}>
          <span className="toast-text">{t.text}</span>
          <i className="toast-life" aria-hidden />
        </div>
      ))}
    </div>
  )
}

/** Impact shown as three ticks, filled by level. */
export function Impact({ level }: { level: 1 | 2 | 3 }): React.JSX.Element {
  const label = ['Small', 'Noticeable', 'Large'][level - 1]
  return (
    <span className="impact" title={`${label} impact`} aria-label={`${label} impact`}>
      {[1, 2, 3].map((i) => (
        <i key={i} className={i <= level ? 'f' : ''} />
      ))}
    </span>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }): React.JSX.Element {
  return (
    <div className="empty">
      <div className="empty-title">{title}</div>
      {children && <div className="empty-body">{children}</div>}
    </div>
  )
}
