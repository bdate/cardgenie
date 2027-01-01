import {
  FREE_REMINDER_LIMIT,
  PAID_REMINDER_LIMIT,
  PLUS_REMINDER_LIMIT,
  REMINDER_PLAN_CENTS,
  REMINDER_PLUS_CENTS,
  REMINDER_ZONES,
  resolveReminderZone,
  TEXT_HOURS,
  enabledOffsets,
  isRealMonthDay,
  monthDaysDue,
  planIsActive,
  reminderPhrase,
  sendingIds,
  storageLimit,
  textLeadOffset,
  zoneWindows,
} from './reminder-dates.js'
import { buildReminderEmail } from './reminder-email.js'
import { reminderRenewalNote, renewalDetails, renewalState } from './reminder-renewal.js'

const nowIso = () => new Date().toISOString()

const defaultSettings = () => ({
  notifyEmail: '',
  notifyPhone: '',
  leadDayOf: 0,
  leadDayBefore: 1,
  leadWeekBefore: 0,
  textEnabled: 0,
  textHour: 9,
  textLead: 1,
  planLimit: null,
  timeZone: 'America/Los_Angeles',
  planUntil: null,
  planPaymentIntent: null,
  emailOptOut: 0,
  textOptOut: 0,
})

const cleanEmail = (value) => {
  const email = String(value || '').trim().toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : ''
}

const cleanPhone = (value) => {
  const digits = String(value || '').replace(/\D/g, '')
  const ten = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits
  return ten.length === 10 ? ten : ''
}

export const cleanReminderInput = (raw) => {
  const name = String(raw?.name || '').trim().replace(/\s+/g, ' ').slice(0, 80)
  const occasion = String(raw?.occasion || '').trim().replace(/\s+/g, ' ').slice(0, 60)
  const month = Math.floor(Number(raw?.month))
  const day = Math.floor(Number(raw?.day))
  const yearNumber = Math.floor(Number(raw?.year))
  const year = Number.isFinite(yearNumber) && yearNumber >= 1900 && yearNumber <= 2100 ? yearNumber : null
  if (!name || !occasion || !isRealMonthDay(month, day)) return null
  return {
    name,
    occasion,
    month,
    day,
    year,
    email: cleanEmail(raw?.email),
    phone: cleanPhone(raw?.phone),
    paused: raw?.paused ? 1 : 0,
  }
}

const sameDate = (left, right) =>
  left.name.toLowerCase() === right.name.toLowerCase() &&
  left.occasion.toLowerCase() === right.occasion.toLowerCase() &&
  left.month === right.month &&
  left.day === right.day

const publicReminder = (row, sending) => ({
  id: row.id,
  name: row.name,
  occasion: row.occasion,
  month: row.month,
  day: row.day,
  year: row.year || null,
  email: row.email || '',
  phone: row.phone || '',
  paused: Boolean(row.paused),
  sending,
  createdAt: row.createdAt,
})

const publicSettings = (settings, reminders, payment = null) => {
  const active = planIsActive(settings.planUntil)
  const limit = storageLimit(settings.planUntil, settings.planLimit)
  const sending = sendingIds(reminders, limit)
  const details = renewalDetails({ reminders, settings, payment })
  return {
    settings: {
      notifyEmail: settings.notifyEmail || '',
      notifyPhone: settings.notifyPhone || '',
      leadDayOf: Boolean(settings.leadDayOf),
      leadDayBefore: Boolean(settings.leadDayBefore),
      leadWeekBefore: Boolean(settings.leadWeekBefore),
      textEnabled: Boolean(settings.textEnabled) && active && !settings.textOptOut,
      textHour: TEXT_HOURS.includes(Number(settings.textHour)) ? Number(settings.textHour) : 9,
      textLead: textLeadOffset(settings),
      timeZone: resolveReminderZone(settings.timeZone) || 'America/Los_Angeles',
      emailOptOut: Boolean(settings.emailOptOut),
      textOptOut: Boolean(settings.textOptOut),
    },
    planActive: active,
    planUntil: active ? settings.planUntil : null,
    renewal: renewalState(settings, new Date(), details),
    limit,
    freeLimit: FREE_REMINDER_LIMIT,
    paidLimit: PAID_REMINDER_LIMIT,
    plusLimit: PLUS_REMINDER_LIMIT,
    priceCents: REMINDER_PLAN_CENTS,
    plusPriceCents: REMINDER_PLUS_CENTS,
    reminders: reminders.map((row) => publicReminder(row, sending.has(row.id))),
  }
}

const cleanSettings = (raw, current) => {
  const next = { ...current }
  if ('notifyEmail' in raw) next.notifyEmail = cleanEmail(raw.notifyEmail)
  if ('notifyPhone' in raw && planIsActive(current.planUntil)) next.notifyPhone = cleanPhone(raw.notifyPhone)
  if ('leadDayOf' in raw) next.leadDayOf = raw.leadDayOf ? 1 : 0
  if ('leadDayBefore' in raw) next.leadDayBefore = raw.leadDayBefore ? 1 : 0
  if ('leadWeekBefore' in raw) next.leadWeekBefore = raw.leadWeekBefore ? 1 : 0
  if (!next.leadDayOf && !next.leadDayBefore && !next.leadWeekBefore) {
    return { error: 'Pick at least one day to be reminded.' }
  }
  if ('timeZone' in raw) {
    const zone = resolveReminderZone(raw.timeZone)
    if (!zone) return { error: 'Choose a time zone from the list.' }
    next.timeZone = zone
  }
  if ('textHour' in raw) {
    const hour = Number(raw.textHour)
    if (!TEXT_HOURS.includes(hour)) return { error: 'Choose morning, afternoon, or early evening.' }
    next.textHour = hour
  }
  if ('textLead' in raw) {
    const lead = Number(raw.textLead)
    if (lead !== 0 && lead !== 1 && lead !== 7) return { error: 'Pick one day for text reminders.' }
    next.textLead = lead
  }
  if ('textEnabled' in raw) {
    const turningOn = Boolean(raw.textEnabled) && !current.textEnabled
    if (turningOn && !planIsActive(current.planUntil)) {
      return { error: 'Text reminders are part of a yearly plan.' }
    }
    if (turningOn && !raw.textConsent) {
      return { error: 'Check the box to agree to reminder texts before turning them on.' }
    }
    next.textEnabled = raw.textEnabled ? 1 : 0
    if (raw.textEnabled) next.textOptOut = 0
    if (!raw.textEnabled && raw.stop) next.textOptOut = 1
  }
  if ('emailOptOut' in raw) next.emailOptOut = raw.emailOptOut ? 1 : 0
  return { settings: next }
}

export const createMemoryReminderDb = () => {
  const settings = new Map()
  const reminders = []
  const sends = new Set()
  const users = new Map()
  const payments = new Map()
  return {
    async rememberUser(user) {
      users.set(user.id, { email: user.email || '', phone: user.phone || '' })
    },
    async rememberPlanPayment(userId, payment) {
      payments.set(userId, payment)
    },
    async lastPlanPayment(userId) {
      return payments.get(userId) || null
    },
    async getSettings(userId) {
      return settings.get(userId) || null
    },
    async saveSettings(userId, row) {
      settings.set(userId, { ...row })
    },
    async listReminders(userId) {
      return reminders.filter((row) => row.userId === userId).map((row) => ({ ...row }))
    },
    async insertReminder(row) {
      reminders.push({ ...row })
    },
    async updateReminder(userId, id, patch) {
      const row = reminders.find((item) => item.userId === userId && item.id === id)
      if (!row) return false
      Object.assign(row, patch)
      return true
    },
    async applyReminderWrites({ inserts = [], updates = [], settings: settingsWrite }) {
      for (const update of updates) {
        const row = reminders.find((item) => item.userId === update.userId && item.id === update.id)
        if (row) Object.assign(row, update.patch)
      }
      for (const row of inserts) reminders.push({ ...row })
      if (settingsWrite) settings.set(settingsWrite.userId, { ...settingsWrite.row })
    },
    async deleteReminder(userId, id) {
      const index = reminders.findIndex((item) => item.userId === userId && item.id === id)
      if (index < 0) return false
      reminders.splice(index, 1)
      return true
    },
    async claimSend(id) {
      if (sends.has(id)) return false
      sends.add(id)
      return true
    },
    async findPlan(paymentIntent) {
      for (const [userId, row] of settings) {
        if (row.planPaymentIntent === paymentIntent) return userId
      }
      return null
    },
    async releaseSend(id) {
      sends.delete(id)
    },
    async remindersOnDays(pairs) {
      return reminders.filter((row) => pairs.some((pair) => row.month === pair.month && row.day === pair.day)).map((row) => ({ ...row }))
    },
    async userContacts(userIds) {
      return userIds.map((id) => ({ id, ...(users.get(id) || { email: '', phone: '' }) }))
    },
  }
}

const mapSettings = (row) =>
  row
    ? {
        notifyEmail: row.notify_email || '',
        notifyPhone: row.notify_phone || '',
        leadDayOf: row.lead_day_of,
        leadDayBefore: row.lead_day_before,
        leadWeekBefore: row.lead_week_before,
        textEnabled: row.text_enabled,
        textHour: row.text_hour,
        textLead: row.text_lead,
        planLimit: row.plan_limit,
        timeZone: row.time_zone,
        planUntil: row.plan_until || null,
        planPaymentIntent: row.plan_payment_intent || null,
        emailOptOut: row.email_opt_out,
        textOptOut: row.text_opt_out,
      }
    : null

const mapReminder = (row) => ({
  id: row.id,
  userId: row.user_id,
  name: row.name,
  occasion: row.occasion,
  month: row.month,
  day: row.day,
  year: row.year || null,
  email: row.contact_email || '',
  phone: row.contact_phone || '',
  paused: row.paused,
  pauseReason: row.pause_reason || row.pauseReason || null,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

export const createD1ReminderDb = (d1) => ({
  async ensure() {
    await d1.prepare(
      `CREATE TABLE IF NOT EXISTS reminder_settings (
        user_id TEXT PRIMARY KEY,
        notify_email TEXT,
        notify_phone TEXT,
        lead_day_of INTEGER NOT NULL DEFAULT 0,
        lead_day_before INTEGER NOT NULL DEFAULT 1,
        lead_week_before INTEGER NOT NULL DEFAULT 0,
        text_enabled INTEGER NOT NULL DEFAULT 0,
        text_hour INTEGER NOT NULL DEFAULT 9,
        text_lead INTEGER NOT NULL DEFAULT 1,
        time_zone TEXT NOT NULL DEFAULT 'America/Los_Angeles',
        plan_until TEXT,
        plan_limit INTEGER,
        plan_payment_intent TEXT,
        email_opt_out INTEGER NOT NULL DEFAULT 0,
        text_opt_out INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      )`,
    ).run()
    await d1.prepare(`ALTER TABLE reminder_settings ADD COLUMN notify_phone TEXT`).run().catch(() => {})
    await d1.prepare(`ALTER TABLE reminder_settings ADD COLUMN text_lead INTEGER NOT NULL DEFAULT 1`).run().catch(() => {})
    await d1.prepare(`ALTER TABLE reminder_settings ADD COLUMN plan_limit INTEGER`).run().catch(() => {})
    await d1.prepare(
      `CREATE TABLE IF NOT EXISTS reminders (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        occasion TEXT NOT NULL,
        month INTEGER NOT NULL,
        day INTEGER NOT NULL,
        year INTEGER,
        contact_email TEXT,
        contact_phone TEXT,
        paused INTEGER NOT NULL DEFAULT 0,
        source TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    ).run()
    await d1.prepare(`ALTER TABLE reminders ADD COLUMN source TEXT`).run().catch(() => {})
    await d1.prepare(`ALTER TABLE reminders ADD COLUMN pause_reason TEXT`).run().catch(() => {})
    await d1.prepare(`CREATE INDEX IF NOT EXISTS idx_reminders_user ON reminders (user_id, created_at)`).run()
    await d1.prepare(`CREATE INDEX IF NOT EXISTS idx_reminders_month_day ON reminders (month, day)`).run()
    await d1.prepare(
      `CREATE TABLE IF NOT EXISTS reminder_sends (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        reminder_id TEXT NOT NULL,
        channel TEXT NOT NULL,
        created_at TEXT NOT NULL
      )`,
    ).run()
  },
  async getSettings(userId) {
    return mapSettings(await d1.prepare(`SELECT * FROM reminder_settings WHERE user_id = ?`).bind(userId).first())
  },
  settingsStatement(userId, row) {
    return d1.prepare(
      `INSERT INTO reminder_settings (
        user_id, notify_email, notify_phone, lead_day_of, lead_day_before, lead_week_before, text_enabled, text_hour, text_lead,
        time_zone, plan_until, plan_limit, plan_payment_intent, email_opt_out, text_opt_out, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        notify_email = excluded.notify_email,
        notify_phone = excluded.notify_phone,
        lead_day_of = excluded.lead_day_of,
        lead_day_before = excluded.lead_day_before,
        lead_week_before = excluded.lead_week_before,
        text_enabled = excluded.text_enabled,
        text_hour = excluded.text_hour,
        text_lead = excluded.text_lead,
        time_zone = excluded.time_zone,
        plan_until = excluded.plan_until,
        plan_limit = excluded.plan_limit,
        plan_payment_intent = excluded.plan_payment_intent,
        email_opt_out = excluded.email_opt_out,
        text_opt_out = excluded.text_opt_out,
        updated_at = excluded.updated_at`,
    )
      .bind(
        userId,
        row.notifyEmail || null,
        row.notifyPhone || null,
        row.leadDayOf ? 1 : 0,
        row.leadDayBefore ? 1 : 0,
        row.leadWeekBefore ? 1 : 0,
        row.textEnabled ? 1 : 0,
        row.textHour,
        textLeadOffset(row),
        row.timeZone,
        row.planUntil || null,
        Number(row.planLimit) === PLUS_REMINDER_LIMIT ? PLUS_REMINDER_LIMIT : Number(row.planLimit) === PAID_REMINDER_LIMIT ? PAID_REMINDER_LIMIT : null,
        row.planPaymentIntent || null,
        row.emailOptOut ? 1 : 0,
        row.textOptOut ? 1 : 0,
        nowIso(),
      )
  },
  async saveSettings(userId, row) {
    await this.settingsStatement(userId, row).run()
  },
  async listReminders(userId) {
    const result = await d1.prepare(`SELECT * FROM reminders WHERE user_id = ? ORDER BY created_at, id`).bind(userId).all()
    return (result.results || []).map(mapReminder)
  },
  insertStatement(row) {
    return d1.prepare(
      `INSERT INTO reminders (
        id, user_id, name, occasion, month, day, year, contact_email, contact_phone, paused, pause_reason, source, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(row.id, row.userId, row.name, row.occasion, row.month, row.day, row.year, row.email || null, row.phone || null, row.paused ? 1 : 0, row.paused ? (row.pauseReason || 'limit') : null, row.source === 'import' ? 'import' : 'add', row.createdAt, row.updatedAt)
  },
  updateStatement(userId, id, patch) {
    return d1.prepare(
      `UPDATE reminders SET name = ?, occasion = ?, month = ?, day = ?, year = ?, contact_email = ?, contact_phone = ?, paused = ?, pause_reason = ?, updated_at = ?
       WHERE user_id = ? AND id = ?`,
    )
      .bind(patch.name, patch.occasion, patch.month, patch.day, patch.year, patch.email || null, patch.phone || null, patch.paused ? 1 : 0, patch.paused ? (patch.pauseReason || 'shopper') : null, nowIso(), userId, id)
  },
  async insertReminder(row) {
    await this.insertStatement(row).run()
  },
  async updateReminder(userId, id, patch) {
    const result = await this.updateStatement(userId, id, patch).run()
    return Boolean(result.meta?.changes)
  },
  async applyReminderWrites({ inserts = [], updates = [], settings: settingsWrite }) {
    const statements = [
      ...updates.map((update) => this.updateStatement(update.userId, update.id, update.patch)),
      ...inserts.map((row) => this.insertStatement(row)),
    ]
    if (settingsWrite) statements.push(this.settingsStatement(settingsWrite.userId, settingsWrite.row))
    if (statements.length) await d1.batch(statements)
  },
  async deleteReminder(userId, id) {
    const result = await d1.prepare(`DELETE FROM reminders WHERE user_id = ? AND id = ?`).bind(userId, id).run()
    return Boolean(result.meta?.changes)
  },
  async claimSend(id, userId, reminderId, channel) {
    try {
      await d1.prepare(
        `INSERT INTO reminder_sends (id, user_id, reminder_id, channel, created_at) VALUES (?, ?, ?, ?, ?)`,
      )
        .bind(id, userId, reminderId, channel, nowIso())
        .run()
      return true
    } catch {
      return false
    }
  },
  async releaseSend(id) {
    await d1.prepare(`DELETE FROM reminder_sends WHERE id = ?`).bind(id).run()
  },
  async remindersOnDays(pairs) {
    if (!pairs.length) return []
    const clause = pairs.map(() => '(month = ? AND day = ?)').join(' OR ')
    const statement = d1.prepare(`SELECT * FROM reminders WHERE paused = 0 AND (${clause})`)
    const bound = statement.bind(...pairs.flatMap((pair) => [pair.month, pair.day]))
    const result = await bound.all()
    return (result.results || []).map(mapReminder)
  },
  async userContacts(userIds) {
    if (!userIds.length) return []
    const marks = userIds.map(() => '?').join(', ')
    const result = await d1.prepare(`SELECT id, email, phone_e164 FROM users WHERE id IN (${marks})`).bind(...userIds).all()
    return (result.results || []).map((row) => ({ id: row.id, email: row.email || '', phone: row.phone_e164 || '' }))
  },
  async findPlan(paymentIntent) {
    const row = await d1.prepare(`SELECT user_id FROM reminder_settings WHERE plan_payment_intent = ?`).bind(paymentIntent).first()
    return row?.user_id || null
  },
  async lastPlanPayment(userId) {
    const row = await d1.prepare(
      `SELECT paid_at, created_at, amount_cents, credits_purchased, status, amount_refunded_cents
         FROM payments
        WHERE user_id = ?
          AND status = 'paid'
          AND COALESCE(amount_refunded_cents, 0) < amount_cents
          AND (
            (credits_purchased = 5 AND amount_cents IN (1000, 2400))
            OR (credits_purchased = 0 AND amount_cents > 0 AND amount_cents < 2400)
          )
        ORDER BY COALESCE(paid_at, created_at) DESC
        LIMIT 1`,
    ).bind(userId).first()
    if (!row) return null
    return {
      paidAt: row.paid_at || row.created_at || '',
      amountCents: Number(row.amount_cents) || 0,
    }
  },
})

const loadOwned = async (db, userId) => {
  const saved = await db.getSettings(userId)
  const settings = { ...defaultSettings(), ...(saved || {}) }
  const reminders = await db.listReminders(userId)
  return { settings, reminders, hasSettings: Boolean(saved) }
}

export const getReminderState = async (db, userId) => {
  const { settings, reminders, hasSettings } = await loadOwned(db, userId)
  const payment = db.lastPlanPayment ? await db.lastPlanPayment(userId) : null
  return { ...publicSettings(settings, reminders, payment), settingsSaved: hasSettings }
}

export const saveReminderSettings = async (db, userId, raw) => {
  const { settings } = await loadOwned(db, userId)
  const cleaned = cleanSettings(raw || {}, settings)
  if (cleaned.error) return { error: cleaned.error }
  await db.saveSettings(userId, cleaned.settings)
  return getReminderState(db, userId)
}

const remindCap = (settings) => storageLimit(settings.planUntil, settings.planLimit)

const remindCapError = (settings) =>
  planIsActive(settings.planUntil)
    ? `This plan reminds you about ${remindCap(settings)} dates. Pause one to turn another on.`
    : 'The free plan reminds you about 25 dates. Pause one, or get a yearly plan for 100 or 500.'

export const addReminder = async (db, userId, raw) => {
  const item = cleanReminderInput(raw)
  if (!item) return { error: 'Enter a name, an occasion, and a real date.' }
  const { settings, reminders } = await loadOwned(db, userId)
  if (reminders.some((row) => sameDate(row, item))) return { error: 'That date is already on your list.' }
  const active = reminders.filter((row) => !row.paused).length
  const paused = active >= remindCap(settings) ? 1 : 0
  const stamp = nowIso()
  await db.insertReminder({ id: crypto.randomUUID(), userId, ...item, paused, pauseReason: paused ? 'limit' : null, source: 'add', createdAt: stamp, updatedAt: stamp })
  if (!(await db.getSettings(userId))) await db.saveSettings(userId, settings)
  return getReminderState(db, userId)
}

export const updateReminder = async (db, userId, raw) => {
  const id = String(raw?.id || '')
  const item = cleanReminderInput(raw)
  if (!id || !item) return { error: 'Enter a name, an occasion, and a real date.' }
  const { settings, reminders } = await loadOwned(db, userId)
  const current = reminders.find((row) => row.id === id)
  if (!current) return { error: 'That date is no longer on your list.' }
  if (reminders.some((row) => row.id !== id && sameDate(row, item))) return { error: 'That date is already on your list.' }
  if (!item.paused && current.paused && reminders.filter((row) => row.id !== id && !row.paused).length >= remindCap(settings)) {
    return { error: remindCapError(settings) }
  }
  await db.updateReminder(userId, id, { ...item, pauseReason: item.paused ? 'shopper' : null })
  return getReminderState(db, userId)
}

export const deleteReminder = async (db, userId, id) => {
  if (!(await db.deleteReminder(userId, String(id || '')))) return { error: 'That date is no longer on your list.' }
  return getReminderState(db, userId)
}

export const importReminders = async (db, userId, rawItems) => {
  const items = (Array.isArray(rawItems) ? rawItems : []).map(cleanReminderInput).filter(Boolean)
  const { settings, reminders, hasSettings } = await loadOwned(db, userId)
  const cap = remindCap(settings)
  let added = 0
  let already = 0
  let active = reminders.filter((row) => !row.paused).length
  const owned = reminders.map((row) => ({ ...row }))
  const inserts = []
  const updates = []
  for (const item of items) {
    const existing = owned.find((row) => sameDate(row, item))
    let turnOn = !item.paused
    if (existing) {
      already += 1
      if (!existing.email && item.email) existing.email = item.email
      if (!existing.phone && item.phone) existing.phone = item.phone
      if (!existing.year && item.year) existing.year = item.year
      if (turnOn && existing.paused && active >= cap) turnOn = false
      if (turnOn && existing.paused) active += 1
      if (!turnOn && !existing.paused) active -= 1
      existing.paused = turnOn ? 0 : 1
      existing.pauseReason = turnOn ? null : item.paused ? 'shopper' : 'limit'
      updates.push({ userId, id: existing.id, patch: existing })
      continue
    }
    const heldByLimit = turnOn && active >= cap
    if (heldByLimit) turnOn = false
    if (turnOn) active += 1
    const stamp = nowIso()
    const row = { id: crypto.randomUUID(), userId, ...item, paused: turnOn ? 0 : 1, pauseReason: turnOn ? null : heldByLimit ? 'limit' : 'shopper', source: 'import', createdAt: stamp, updatedAt: stamp }
    inserts.push(row)
    owned.push(row)
    added += 1
  }
  await db.applyReminderWrites({
    inserts,
    updates,
    settings: hasSettings ? null : { userId, row: settings },
  })
  return { ...(await getReminderState(db, userId)), added, already, leftOut: 0 }
}

export const turnOnWaitingReminders = async (db, userId, previousLimit) => {
  const { settings, reminders } = await loadOwned(db, userId)
  const limit = remindCap(settings)
  let active = reminders.filter((row) => !row.paused).length
  const waiting = reminders
    .filter((row) => row.paused && (row.pauseReason === 'limit' || (!row.pauseReason && active >= previousLimit)))
    .sort((left, right) => String(left.createdAt).localeCompare(String(right.createdAt)) || String(left.id).localeCompare(String(right.id)))
  for (const row of waiting) {
    if (active >= limit) break
    row.paused = 0
    row.pauseReason = null
    await db.updateReminder(userId, row.id, row)
    active += 1
  }
}

export const upgradeReminderPlan = async (db, userId) => {
  const { settings } = await loadOwned(db, userId)
  const previousLimit = remindCap(settings)
  settings.planLimit = PLUS_REMINDER_LIMIT
  await db.saveSettings(userId, settings)
  await turnOnWaitingReminders(db, userId, previousLimit)
  return settings.planUntil
}

export const dropReminderUpgrade = async (db, userId) => {
  if (!userId) return
  const { settings } = await loadOwned(db, userId)
  if (Number(settings.planLimit) !== PLUS_REMINDER_LIMIT) return
  settings.planLimit = PAID_REMINDER_LIMIT
  await db.saveSettings(userId, settings)
}

export const activateReminderPlan = async (db, userId, paymentIntent, planLimit = PAID_REMINDER_LIMIT) => {
  const { settings } = await loadOwned(db, userId)
  const previousLimit = remindCap(settings)
  const start = Math.max(Date.now(), Date.parse(settings.planUntil || '') || 0)
  const until = new Date(start)
  until.setUTCFullYear(until.getUTCFullYear() + 1)
  settings.planUntil = until.toISOString()
  settings.planLimit = Number(planLimit) === PLUS_REMINDER_LIMIT ? PLUS_REMINDER_LIMIT : PAID_REMINDER_LIMIT
  settings.planPaymentIntent = paymentIntent || settings.planPaymentIntent
  await db.saveSettings(userId, settings)
  await turnOnWaitingReminders(db, userId, previousLimit)
  return settings.planUntil
}

export const endReminderPlan = async (db, paymentIntent) => {
  if (!paymentIntent || !db.findPlan) return
  const userId = await db.findPlan(paymentIntent)
  if (!userId) return
  const { settings } = await loadOwned(db, userId)
  if (settings.planPaymentIntent !== paymentIntent) return
  settings.planUntil = nowIso()
  settings.textEnabled = 0
  await db.saveSettings(userId, settings)
}

export const collectDueReminders = async (db, now, { cardUrl, unsubscribeUrl, assetBase }) => {
  const due = []
  const seenUsers = new Map()
  for (const window of zoneWindows(now)) {
    const offsets = [0, 1, 7]
    const pairs = []
    const pairOffsets = []
    for (const offset of offsets) {
      for (const pair of monthDaysDue(window.today, offset)) {
        pairs.push(pair)
        pairOffsets.push({ ...pair, offset })
      }
    }
    const rows = await db.remindersOnDays(pairs)
    const userIds = [...new Set(rows.map((row) => row.userId))]
    for (const userId of userIds) {
      if (!seenUsers.has(userId)) {
        const owned = await loadOwned(db, userId)
        owned.payment = db.lastPlanPayment ? await db.lastPlanPayment(userId) : null
        seenUsers.set(userId, owned)
      }
    }
    const contacts = new Map((await db.userContacts(userIds)).map((user) => [user.id, user]))
    for (const row of rows) {
      const owned = seenUsers.get(row.userId)
      if (!owned || owned.settings.timeZone !== window.timeZone) continue
      const offsets = window.channel === 'text' ? [textLeadOffset(owned.settings)] : enabledOffsets(owned.settings)
      const match = pairOffsets.find((pair) => pair.month === row.month && pair.day === row.day && offsets.includes(pair.offset))
      if (!match) continue
      if (row.year && row.year > match.eventYear) continue
      const active = planIsActive(owned.settings.planUntil, now.getTime())
      const allowed = sendingIds(owned.reminders, storageLimit(owned.settings.planUntil, owned.settings.planLimit, now.getTime()))
      if (!allowed.has(row.id)) continue
      const phrase = reminderPhrase(row, match.offset, match.eventYear)
      const link = cardUrl(row)
      const claimId = `${row.id}:${match.eventYear}-${match.month}-${match.day}:${match.offset}:${window.channel}`
      if (window.channel === 'email') {
        if (owned.settings.emailOptOut) continue
        const to = owned.settings.notifyEmail || contacts.get(row.userId)?.email || ''
        if (!to) continue
        const stop = unsubscribeUrl ? await unsubscribeUrl(row.userId) : ''
        const mail = buildReminderEmail({
          reminder: row,
          offset: match.offset,
          eventYear: match.eventYear,
          link,
          stop,
          assetBase,
          planCredits: active,
          renewalNote: reminderRenewalNote(
            owned.settings,
            now,
            renewalDetails({ reminders: owned.reminders, settings: owned.settings, payment: owned.payment, now }),
          ),
        })
        due.push({
          claimId,
          userId: row.userId,
          reminderId: row.id,
          channel: 'email',
          to,
          subject: mail.subject,
          text: mail.text,
          html: mail.html,
        })
      } else if (active && owned.settings.textEnabled && !owned.settings.textOptOut && (owned.settings.textHour === window.today.hour || owned.settings.textHour === window.today.hour - 1)) {
        const to = owned.settings.notifyPhone || contacts.get(row.userId)?.phone || ''
        if (!to) continue
        due.push({
          claimId,
          userId: row.userId,
          reminderId: row.id,
          channel: 'text',
          to,
          text: `${phrase.charAt(0).toUpperCase() + phrase.slice(1)}.${active ? ' Your plan includes credits to send a card.' : ''} Make a card: ${link}`,
        })
      }
    }
  }
  return due
}

export const lockDueReminders = async (db, now, options) => {
  const due = await collectDueReminders(db, now, options)
  const locked = []
  for (const item of due) {
    if (locked.length >= 30) break
    if (await db.claimSend(item.claimId, item.userId, item.reminderId, item.channel)) locked.push(item)
  }
  return locked
}

export const performReminderAction = async (db, userId, action, body = {}) => {
  if (action === 'list') return { status: 200, body: await getReminderState(db, userId) }
  if (action === 'open') {
    const state = await getReminderState(db, userId)
    const row = state.reminders.find((reminder) => reminder.id === String(body.id || ''))
    if (!row) return { status: 404, body: { error: 'That date is not on your account.' } }
    return { status: 200, body: { name: row.name, occasion: row.occasion, email: row.email, phone: row.phone } }
  }
  const result =
    action === 'settings' ? await saveReminderSettings(db, userId, body)
    : action === 'add' ? await addReminder(db, userId, body)
    : action === 'update' ? await updateReminder(db, userId, body)
    : action === 'delete' ? await deleteReminder(db, userId, body.id)
    : action === 'import' ? await importReminders(db, userId, body.items)
    : null
  if (!result) return { status: 404, body: { error: 'Unknown reminder action.' } }
  return result.error ? { status: 400, body: result } : { status: 200, body: result }
}
