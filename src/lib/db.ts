import Dexie, { type Table } from 'dexie'
import type { Era, GroupBy, Mapping, NotifySettings, PoRecord, Reminder, Shipment, Theme } from '../types'
import { isTheme } from './theme'
import { DEFAULT_TONES, migrateToneColor, type ToneSetting } from './tones'
import type { Season } from './buddy'
import { grandfather, ITEMS, streak, type BuddyStats } from './buddyUnlocks'

export { DEFAULT_TONES }
export type { ToneSetting }
import type { Tone } from './group'

// 4k+ rows exceed the ~5MB localStorage quota, so data lives in IndexedDB
// (still browser-local, no backend). localStorage holds only small settings.
class AppDB extends Dexie {
  shipments!: Table<Shipment, string>
  reminders!: Table<Reminder, string>
  /** ids of rows the user deleted, so re-importing the same ERP file does not bring them back */
  deleted!: Table<{ id: string }, string>
  /** imported purchase-order PDFs (Focus-PO); the file itself is kept so it can be opened beside the plan */
  pos!: Table<PoRecord, string>
  constructor() {
    super('reminder')
    this.version(1).stores({ shipments: 'id,date,so,customerCode' })
    this.version(2).stores({ shipments: 'id,date,so,customerCode', reminders: 'id,at' })
    this.version(3).stores({ shipments: 'id,date,so,customerCode', reminders: 'id,at', deleted: 'id' })
    this.version(4).stores({ shipments: 'id,date,so,customerCode', reminders: 'id,at', deleted: 'id', pos: 'id' })
  }
}
export const db = new AppDB()

/** statusColors is the master switch; each tone can also be hidden or recoloured. */
export type DisplaySettings = { statusColors: boolean; tones: Record<Tone, ToneSetting> }

/** the app cat (เปี๊ยก): shown or hidden, and whether it meows when poked */
export type BuddySettings = { visible: boolean; sound: boolean; skin: string; outfit: string; toy: string }

/** where the detail panel sits on wide screens: under the calendar, or beside it (right) */
export type PanelLayout = 'bottom' | 'side'

export type Settings = { era: Era; groupBy: GroupBy; theme: Theme; layout: PanelLayout; notify: NotifySettings; display: DisplaySettings; buddy: BuddySettings }
export const DEFAULT_SETTINGS: Settings = {
  era: 'BE',
  groupBy: 'customer',
  theme: 'system',
  layout: 'side',
  notify: { enabled: false, time: '08:00', today: true, daysAhead: 1, sound: true },
  display: { statusColors: true, tones: DEFAULT_TONES },
  buddy: { visible: true, sound: false, skin: 'calico', outfit: 'none', toy: 'notoy' },
}
const SETTINGS_KEY = 'reminder.settings.v1'
const MAPPING_KEY = 'reminder.mapping.v1'
const DIGEST_KEY = 'reminder.lastDigest.v1'

function read<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key)
    return v ? { ...fallback, ...JSON.parse(v) } : fallback
  } catch {
    return fallback
  }
}
function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* storage blocked or full: settings just won't persist */
  }
}

export function loadSettings(): Settings {
  const s = read<Settings>(SETTINGS_KEY, DEFAULT_SETTINGS)
  const tones = Object.fromEntries(
    (Object.keys(DEFAULT_TONES) as Tone[]).map((t) => {
      const saved = s.display?.tones?.[t]
      return [t, { ...DEFAULT_TONES[t], ...saved, color: migrateToneColor(t, saved?.color) }]
    }),
  ) as Record<Tone, ToneSetting>
  // older versions stored `tomorrow: boolean` instead of `daysAhead`
  const { tomorrow, ...savedNotify } = (s.notify ?? {}) as Partial<NotifySettings> & { tomorrow?: boolean }
  const notify = { ...DEFAULT_SETTINGS.notify, ...savedNotify }
  if (savedNotify.daysAhead === undefined && tomorrow === false) notify.daysAhead = 0
  return {
    ...s,
    theme: isTheme(s.theme) ? s.theme : 'system',
    layout: s.layout === 'side' ? 'side' : 'bottom',
    notify,
    display: { statusColors: s.display?.statusColors ?? true, tones },
    buddy: { ...DEFAULT_SETTINGS.buddy, ...s.buddy },
  }
}
const PANEL_KEY = 'reminder.panel.v1'
export function loadPanelSize(): { w: number | null; h: number | null } {
  const v = read<{ w: unknown; h: unknown }>(PANEL_KEY, { w: null, h: null })
  const ok = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null)
  return { w: ok(v.w), h: ok(v.h) }
}
const BUDDY_KEY = 'reminder.buddy.v1'
/** progress toward the cat's unlockable skins, outfits and moves; every field is validated on the way in */
export function loadBuddyStats(now: Date = new Date()): BuddyStats {
  const raw = read<Record<string, unknown>>(BUDDY_KEY, {})
  const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0)
  const dayRe = /^\d{4}-\d{2}-\d{2}$/
  const day = (v: unknown) => (typeof v === 'string' && dayRe.test(v) ? v : '')
  const known = new Set(ITEMS.map((i) => i.id))
  const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && known.has(x)))] : [])
  const seasons: Season[] = ['songkran', 'newyear', 'krathong', 'halloween', 'christmas']
  const today = (raw.petsToday ?? {}) as Record<string, unknown>
  const filterToday = (raw.filterToday ?? {}) as Record<string, unknown>
  const days = Array.isArray(raw.days) ? raw.days.filter((x): x is string => typeof x === 'string' && dayRe.test(x)).slice(-120) : []
  const stats: BuddyStats = {
    pets: count(raw.pets),
    petsToday: { day: day(today.day), n: count(today.n) },
    days,
    // records from before these counters existed: start them from what the day list already shows
    totalDays: Math.max(count(raw.totalDays), days.length),
    bestStreak: Math.max(count(raw.bestStreak), streak(days, now)),
    remindersDone: count(raw.remindersDone),
    imports: count(raw.imports),
    nightOwl: raw.nightOwl === true,
    nightVisits: count(raw.nightVisits),
    lastNight: day(raw.lastNight),
    perfectDays: count(raw.perfectDays),
    lastPerfect: day(raw.lastPerfect),
    wakes: count(raw.wakes),
    rowsImported: count(raw.rowsImported),
    maxCustomers: count(raw.maxCustomers),
    maxSOs: count(raw.maxSOs),
    maxDayRows: count(raw.maxDayRows),
    maxMonths: count(raw.maxMonths),
    exports: count(raw.exports),
    backupDays: count(raw.backupDays),
    lastBackup: day(raw.lastBackup),
    assigned: count(raw.assigned),
    edits: count(raw.edits),
    filterUses: count(raw.filterUses),
    filterToday: { day: day(filterToday.day), n: count(filterToday.n) },
    seasons: Array.isArray(raw.seasons) ? seasons.filter((x) => (raw.seasons as unknown[]).includes(x)) : [],
    earned: ids(raw.earned),
    seen: ids(raw.seen),
  }
  // no earned list yet = saved by an older version: keep what its rules had already given out
  return Array.isArray(raw.earned) ? stats : grandfather(stats, now)
}
export const saveBuddyStats = (s: BuddyStats) => write(BUDDY_KEY, s)

const FULL_KEY = 'reminder.detailFull.v1'
/** the detail panel fills the whole window (calendar hidden behind a date popover) */
export const loadDetailFull = (): boolean => read<unknown>(FULL_KEY, false) === true
export const saveDetailFull = (v: boolean) => write(FULL_KEY, v)

export const savePanelSize = (s: { w: number | null; h: number | null }) => write(PANEL_KEY, s)

export const saveSettings = (s: Settings) => write(SETTINGS_KEY, s)

export function lastDigestDate(): string | null {
  try {
    return localStorage.getItem(DIGEST_KEY)
  } catch {
    return null
  }
}
export function setLastDigestDate(d: string) {
  try {
    localStorage.setItem(DIGEST_KEY, d)
  } catch {
    /* ignore */
  }
}

const sig = (headers: string[]) => headers.join('\u0001')
export function loadMapping(headers: string[]): Mapping | null {
  const all = read<Record<string, Mapping>>(MAPPING_KEY, {})
  return all[sig(headers)] ?? null
}
export function saveMapping(headers: string[], mapping: Mapping) {
  const all = read<Record<string, Mapping>>(MAPPING_KEY, {})
  all[sig(headers)] = mapping
  write(MAPPING_KEY, all)
}

/**
 * Merge keeps rows the user edited in the app (their ids match even if the date was moved),
 * everything else is overwritten by the file. Replace wipes the table first.
 */
export async function commitImport(items: Shipment[], mode: 'merge' | 'replace'): Promise<{ kept: number; removed: number; added: number }> {
  let kept = 0
  let removed = 0
  let added = 0
  await db.transaction('rw', db.shipments, db.deleted, async () => {
    const ids = items.map((i) => i.id)
    const [existing, gone] = await Promise.all([db.shipments.bulkGet(ids), db.deleted.bulkGet(ids)])
    if (mode === 'replace') {
      // rows that were not in the app before; re-importing the same file adds none
      added = existing.filter((e) => !e).length
      await db.shipments.clear()
      await db.deleted.clear()
      await db.shipments.bulkPut(items)
      return
    }
    removed = gone.filter(Boolean).length
    added = items.filter((_, i) => !gone[i] && !existing[i]).length
    const toWrite = items.filter((_, i) => !gone[i] && !existing[i]?.editedAt)
    kept = items.filter((_, i) => !gone[i] && existing[i]?.editedAt).length
    await db.shipments.bulkPut(toWrite)
  })
  return { kept, removed, added }
}

export async function restoreBackup(data: { shipments: Shipment[]; reminders: Reminder[] }, mode: 'merge' | 'replace') {
  await db.transaction('rw', db.shipments, db.reminders, db.deleted, async () => {
    if (mode === 'replace') {
      await db.shipments.clear()
      await db.deleted.clear()
      await db.reminders.clear()
    }
    await db.shipments.bulkPut(data.shipments)
    await db.reminders.bulkPut(data.reminders)
  })
}

/** Apply an edit to rows; moving the date records it as the confirmed ship date. */
export async function editShipments(ids: string[], patch: Partial<Shipment>): Promise<Shipment[]> {
  const rows = (await db.shipments.bulkGet(ids)).filter((r): r is Shipment => !!r)
  const updated = rows.map((r) => ({
    ...r,
    ...patch,
    ...(patch.date && patch.date !== r.date ? { confirmedDate: patch.date } : {}),
    editedAt: Date.now(),
  }))
  await db.shipments.bulkPut(updated)
  return updated
}

/** Delete rows for good. Their ids are remembered so a merge import skips them; replace import or a
 * replace-restore forgets them. */
export async function deleteShipments(ids: string[]): Promise<void> {
  await db.transaction('rw', db.shipments, db.deleted, async () => {
    await db.shipments.bulkDelete(ids)
    await db.deleted.bulkPut(ids.map((id) => ({ id })))
  })
}
