import { ExternalLink } from 'lucide-react'
import { USEFUL_TOOLS } from '@shared/catalog-meta'
import { api } from '../bridge'
import { Button, PageHead, Section, SettingRow } from '../ui'

export function Tools(): React.JSX.Element {
  return (
    <div className="tools">
      <PageHead title="Useful tools" lede="Free programs that do jobs Tachyon leaves to specialists. Each button opens the publisher’s own page in your browser; Tachyon downloads and installs nothing." />
      <Section title="Measure and monitor">
        {USEFUL_TOOLS.slice(0, 3).map((t) => (
          <Row key={t.name} {...t} />
        ))}
      </Section>
      <Section title="Graphics drivers and displays">
        {USEFUL_TOOLS.slice(3, 7).map((t) => (
          <Row key={t.name} {...t} />
        ))}
      </Section>
      <Section title="Clean up">
        {USEFUL_TOOLS.slice(7).map((t) => (
          <Row key={t.name} {...t} />
        ))}
      </Section>
      <p className="footnote">Interrupt mode for devices, which other tools hand to a separate utility, is built in: see Devices under Optimize.</p>
    </div>
  )
}

function Row({ name, by, what, url }: { name: string; by: string; what: string; url: string }): React.JSX.Element {
  return (
    <SettingRow
      title={
        <>
          {name} <span className="muted small">by {by}</span>
        </>
      }
      help={what}
    >
      <Button icon={<ExternalLink size={15} />} onClick={() => void api.openExternal(url)}>
        Open page
      </Button>
    </SettingRow>
  )
}
