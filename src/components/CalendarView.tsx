import { useEffect, useMemo, useRef, useState } from 'react'
import FullCalendar from '@fullcalendar/react'
import dayGridPlugin from '@fullcalendar/daygrid'
import listPlugin from '@fullcalendar/list'
import interactionPlugin from '@fullcalendar/interaction'
import thLocale from '@fullcalendar/core/locales/th'
import dayjs from 'dayjs'
import { buildGroups, type Group, type Tone } from '../lib/group'
import { fmtDate, fmtQty, shortName } from '../lib/format'
import { poMarks } from '../lib/poMatch'
import type { Era, GroupBy, Shipment } from '../types'

type Props = {
  shipments: Shipment[]
  era: Era
  groupBy: GroupBy
  /** tones whose colour is shown; hidden ones render as a neutral chip */
  toneVisible: Record<Tone, boolean>
  focusDate: string | null
  /** numbers of imported POs (Focus-PO); days and chips whose plan rows carry one get a 📋 mark */
  poNos: string[]
  /** phone layout: no chips, each day shows its row count and the day opens in the bottom sheet */
  compact: boolean
  /** the day open in the detail panel; its cell gets an outline */
  selectedDate?: string | null
  onSelectGroup: (g: Group) => void
  onSelectDate: (date: string) => void
}

/** calendar width (px) under which the month grid shows day counts instead of chips */
const NARROW_PX = 560

type TitleArg = { date: { year: number; month: number; day: number } }

export default function CalendarView({ shipments, era, groupBy, toneVisible, focusDate, poNos, compact, selectedDate, onSelectGroup, onSelectDate }: Props) {
  const ref = useRef<FullCalendar>(null)
  const host = useRef<HTMLDivElement>(null)
  const [viewType, setViewType] = useState('dayGridMonth')
  // phone: the month grid is too narrow for chips, so it shows counts; week and schedule are lists with the details
  // a calendar squeezed beside the detail panel is as cramped as a phone: below this width chips give way to count badges
  const [narrow, setNarrow] = useState(false)
  const monthCounts = (compact || narrow) && viewType === 'dayGridMonth'
  const groups = useMemo(() => buildGroups(shipments, groupBy), [shipments, groupBy])
  const byId = useMemo(() => new Map(groups.map((g) => [g.id, g])), [groups])
  // per-day totals for the compact layout; the badge takes the most urgent tone of the day
  const perDay = useMemo(() => {
    const rank: Record<Tone, number> = { pending: 2, unassigned: 1, assigned: 0 }
    const m = new Map<string, { n: number; tone: Tone }>()
    for (const g of groups) {
      const cur = m.get(g.date)
      m.set(g.date, { n: (cur?.n ?? 0) + g.rows.length, tone: !cur || rank[g.tone] > rank[cur.tone] ? g.tone : cur.tone })
    }
    return m
  }, [groups])
  const marks = useMemo(() => poMarks(poNos, shipments), [poNos, shipments])
  const events = useMemo(
    () =>
      (monthCounts ? [] : groups).map((g) => {
        const pos = [...new Set(g.rows.map((r) => marks.byRow.get(r.id)).filter((x): x is string => !!x))]
        return {
        id: g.id,
        title: `${pos.length ? '📋 ' : ''}${groupBy === 'customer' ? shortName(g.label) : g.label} (${g.rows.length})`,
        extendedProps: { full: `${g.label} · ${g.rows.length} รายการ${pos.length ? ` · PO ${pos.join(', ')}` : ''}` },
        start: g.date,
        allDay: true,
        classNames: [`tone-${toneVisible[g.tone] ? g.tone : 'none'}`],
        }
      }),
    [groups, toneVisible, groupBy, monthCounts, marks],
  )

  // The "+more" popover is positioned by FullCalendar from its cell and can run past the bottom of the
  // screen; lift it back inside the viewport and let it scroll in whatever room is left (see .fc-popover in styles.css)
  useEffect(() => {
    const el = host.current
    if (!el) return
    const fit = (pop: HTMLElement) => {
      const margin = 8
      let r = pop.getBoundingClientRect()
      const over = r.bottom - (window.innerHeight - margin)
      if (over > 0) {
        const shift = Math.min(over, Math.max(0, r.top - margin))
        pop.style.top = `${(parseFloat(pop.style.top) || pop.offsetTop) - shift}px`
        r = pop.getBoundingClientRect()
      }
      pop.style.maxHeight = `${Math.max(140, Math.min(r.height, window.innerHeight - r.top - margin))}px`
    }
    const mo = new MutationObserver(() => {
      const pop = el.querySelector<HTMLElement>('.fc-popover')
      if (pop && !pop.dataset.fitted) {
        pop.dataset.fitted = '1'
        fit(pop)
      }
    })
    mo.observe(el, { childList: true, subtree: true })
    return () => mo.disconnect()
  }, [])

  useEffect(() => {
    const el = host.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      setNarrow(el.clientWidth < NARROW_PX)
      ref.current?.getApi().updateSize()
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // a week grid cannot be read on a phone; go to the week list when the layout turns compact
  useEffect(() => {
    if (compact && ref.current?.getApi().view.type === 'dayGridWeek') ref.current.getApi().changeView('listWeek')
  }, [compact])

  useEffect(() => {
    if (focusDate) ref.current?.getApi().gotoDate(focusDate)
  }, [focusDate])

  // FullCalendar's built-in Thai locale would force Buddhist years; format titles ourselves
  // so the era follows the user's setting.
  const title = ({ date }: TitleArg) => fmtDate(dayjs(new Date(date.year, date.month, date.day)).format('YYYY-MM-DD'), era, 'MMMM YYYY')

  return (
    <div className={monthCounts ? 'fc-host compact' : 'fc-host'} ref={host}>
    <FullCalendar
      ref={ref}
      plugins={[dayGridPlugin, listPlugin, interactionPlugin]}
      locales={[thLocale]}
      locale="th"
      initialView="dayGridMonth"
      headerToolbar={{ left: 'prev,next today', center: 'title', right: compact ? 'dayGridMonth,listWeek,listMonth' : 'dayGridMonth,dayGridWeek,listMonth' }}
      buttonText={{ listWeek: 'สัปดาห์', listMonth: 'กำหนดการ' }}
      datesSet={(arg) => setViewType(arg.view.type)}
      eventContent={
        compact && viewType.startsWith('list')
          ? (arg) => {
              const g = byId.get(arg.event.id)
              if (!g) return undefined
              const shown = g.rows.slice(0, 6)
              return (
                <div className="list-detail">
                  <b>{arg.event.title}</b>
                  {shown.map((r) => (
                    <div key={r.id} className="list-row">
                      {[r.so, r.description, r.qty ? `${fmtQty(r.qty)} ${r.unit ?? ''}`.trim() : '', r.status].filter(Boolean).join(' · ')}
                    </div>
                  ))}
                  {g.rows.length > shown.length && <div className="list-row">… อีก {g.rows.length - shown.length} รายการ</div>}
                </div>
              )
            }
          : undefined
      }
      titleFormat={title as never}
      events={events}
      dayMaxEvents={4}
      dayCellClassNames={(arg) => (selectedDate && dayjs(arg.date).format('YYYY-MM-DD') === selectedDate ? ['day-selected'] : [])}
      // always a function: FullCalendar keeps the old custom content when dayCellContent goes from a function back to
      // undefined (it then drew the day number twice with a stale badge after the detail panel was closed)
      dayCellContent={(arg) => {
        const date = dayjs(arg.date).format('YYYY-MM-DD')
        const d = monthCounts ? perDay.get(date) : undefined
        const pos = marks.byDate.get(date)
        return (
          <>
            {pos && (
              <span className="po-mark" title={`PO ที่ตรงกับ plan วันนี้: ${pos.join(', ')}`}>
                📋{monthCounts ? '' : ` ${pos.length > 1 ? pos.length : pos[0]}`}
              </span>
            )}
            <span>{arg.dayNumberText}</span>
            {d && <span className={`day-count tone-${toneVisible[d.tone] ? d.tone : 'none'}`}>{d.n}</span>}
          </>
        )
      }}
      height="100%"
      eventDidMount={(info) => {
        // full name on hover; the chip itself is truncated in narrow cells
        info.el.title = String(info.event.extendedProps.full ?? '')
      }}
      eventClick={(info) => {
        const g = byId.get(info.event.id)
        if (g) onSelectGroup(g)
      }}
      dateClick={(info) => onSelectDate(info.dateStr)}
    />
    </div>
  )
}
