import * as Popover from '@radix-ui/react-popover'
import { useMemo, useState } from 'react'
import { DayPicker, type DayButtonProps } from 'react-day-picker'
import { th } from 'react-day-picker/locale'
import 'react-day-picker/style.css'
import dayjs from 'dayjs'
import { buildGroups, type Tone } from '../lib/group'
import { fmtDate } from '../lib/format'
import { localDate } from '../lib/reminders'
import type { Era, GroupBy, Shipment } from '../types'

type Props = {
  date: string
  shipments: Shipment[]
  groupBy: GroupBy
  era: Era
  toneVisible: Record<Tone, boolean>
  onPick: (date: string) => void
}

type Info = { n: number; tone: Tone }

/** Month popover for the full-screen detail panel: every day with rows carries its count in the day's most urgent tone. */
export default function MiniCalendar({ date, shipments, groupBy, era, toneVisible, onPick }: Props) {
  const [open, setOpen] = useState(false)
  const selected = new Date(`${date}T00:00:00`)
  const [month, setMonth] = useState<Date>(selected)
  const perDay = useMemo(() => {
    const rank: Record<Tone, number> = { pending: 2, unassigned: 1, assigned: 0 }
    const m = new Map<string, Info>()
    for (const g of buildGroups(shipments, groupBy)) {
      const cur = m.get(g.date)
      m.set(g.date, { n: (cur?.n ?? 0) + g.rows.length, tone: !cur || rank[g.tone] > rank[cur.tone] ? g.tone : cur.tone })
    }
    return m
  }, [shipments, groupBy])

  // keyed by the DayPicker button's date; defined inline so it can see perDay
  const DayButton = ({ day, modifiers: _m, children, ...rest }: DayButtonProps) => {
    const info = perDay.get(localDate(day.date))
    return (
      <button {...rest}>
        {children}
        {info && <span className={`mini-count tone-${toneVisible[info.tone] ? info.tone : 'none'}`}>{info.n}</span>}
      </button>
    )
  }

  return (
    <Popover.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o)
        if (o) setMonth(selected)
      }}
    >
      <Popover.Trigger aria-label="เลือกวันจากปฏิทิน" className="whitespace-nowrap">
        📅 {fmtDate(date, era, 'D MMM YYYY')}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={4}
          collisionPadding={8}
          className="z-[70] w-max max-w-[calc(100vw-16px)] max-h-[var(--radix-popover-content-available-height)] overflow-auto rounded-lg border border-line bg-card p-3 text-ink shadow-xl outline-none"
        >
          <DayPicker
            mode="single"
            locale={th}
            weekStartsOn={1}
            showOutsideDays
            month={month}
            onMonthChange={setMonth}
            selected={selected}
            onSelect={(d) => {
              if (!d) return
              onPick(dayjs(d).format('YYYY-MM-DD'))
              setOpen(false)
            }}
            components={{ DayButton }}
            formatters={{ formatCaption: (m) => fmtDate(localDate(m), era, 'MMMM YYYY') }}
            style={
              {
                '--rdp-accent-color': 'var(--accent-fill)',
                '--rdp-accent-background-color': 'color-mix(in srgb, var(--accent) 18%, transparent)',
                '--rdp-day-height': '44px',
                '--rdp-day-width': '44px',
                '--rdp-day_button-height': '42px',
                '--rdp-day_button-width': '42px',
              } as React.CSSProperties
            }
          />
          <button className="mt-2 w-full" onClick={() => { onPick(dayjs().format('YYYY-MM-DD')); setOpen(false) }}>
            วันนี้
          </button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
