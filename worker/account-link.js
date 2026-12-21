import { emailLoginPhoneKey, isEmailLoginKey } from './account-db.js'

const isoNow = () => new Date().toISOString()

const missingTable = (error) => /no such table/i.test(String(error?.message || error))

const digitsPhone = (value) => {
  const digits = String(value || '').replace(/\D/g, '')
  const ten = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits
  return ten.length === 10 ? ten : ''
}

const e164FromNotify = (value) => {
  const ten = digitsPhone(value)
  return ten ? `+1${ten}` : ''
}

const cleanEmail = (value) => String(value || '').trim().toLowerCase()

const run = async (db, sql, ...params) => {
  try {
    return await db.prepare(sql).bind(...params).run()
  } catch (error) {
    if (missingTable(error)) return null
    throw error
  }
}

const first = async (db, sql, ...params) => {
  try {
    return await db.prepare(sql).bind(...params).first()
  } catch (error) {
    if (missingTable(error)) return null
    throw error
  }
}

const all = async (db, sql, ...params) => {
  try {
    const result = await db.prepare(sql).bind(...params).all()
    return result?.results || []
  } catch (error) {
    if (missingTable(error)) return []
    throw error
  }
}

const getUser = (db, userId) => first(db, 'SELECT * FROM users WHERE id = ?', userId)

const getUserByPhone = (db, phoneE164) => first(db, 'SELECT * FROM users WHERE phone_e164 = ?', phoneE164)

const getSettings = (db, userId) => first(db, 'SELECT * FROM reminder_settings WHERE user_id = ?', userId)

const usable = (row) => row && row.status !== 'blocked' && row.status !== 'test_retired'

const phoneAccountEmail = (user, settings) => cleanEmail(user?.email) || cleanEmail(settings?.notify_email)

const canMergePair = (phoneUser, phoneSettings, emailUser, emailSettings) => {
  if (!usable(phoneUser) || !usable(emailUser)) return false
  if (isEmailLoginKey(phoneUser.phone_e164) || !isEmailLoginKey(emailUser.phone_e164)) return false
  const email = cleanEmail(emailUser.email) || cleanEmail(String(emailUser.phone_e164 || '').slice('email:'.length))
  if (!email) return false
  if (cleanEmail(phoneUser.email) === email) return true
  const phone = digitsPhone(phoneUser.phone_e164)
  return Boolean(phone) && phoneAccountEmail(phoneUser, phoneSettings) === email && digitsPhone(emailSettings?.notify_phone) === phone
}

const findPhoneAccountForEmail = async (db, email) => {
  const normalized = cleanEmail(email)
  if (!normalized) return null
  const byEmail = await first(
    db,
    `SELECT * FROM users
     WHERE lower(email) = ? AND phone_e164 NOT LIKE 'email:%' AND status != 'test_retired'
     ORDER BY created_at ASC`,
    normalized,
  )
  if (byEmail) return byEmail
  return first(
    db,
    `SELECT u.* FROM users u
     JOIN reminder_settings s ON s.user_id = u.id
     WHERE lower(s.notify_email) = ? AND u.phone_e164 NOT LIKE 'email:%' AND u.status != 'test_retired'
     ORDER BY u.created_at ASC`,
    normalized,
  )
}

const findEmailAccount = async (db, email) => {
  const normalized = cleanEmail(email)
  if (!normalized) return null
  return first(
    db,
    `SELECT * FROM users
     WHERE phone_e164 = ? AND status != 'test_retired'`,
    emailLoginPhoneKey(normalized),
  )
}

const findEmailAccountByNotifyPhone = async (db, phoneE164) => {
  const ten = digitsPhone(phoneE164)
  if (!ten) return null
  return first(
    db,
    `SELECT u.* FROM users u
     JOIN reminder_settings s ON s.user_id = u.id
     WHERE u.phone_e164 LIKE 'email:%' AND u.status != 'test_retired'
       AND (s.notify_phone = ? OR s.notify_phone = ?)
     ORDER BY u.created_at ASC`,
    ten,
    phoneE164,
  )
}

const saveAccountEmail = async (db, user, email) => {
  const normalized = cleanEmail(email)
  if (!user?.id || !normalized || cleanEmail(user.email) === normalized) return user
  const taken = await first(
    db,
    `SELECT id FROM users WHERE lower(email) = ? AND id != ? AND status != 'test_retired'`,
    normalized,
    user.id,
  )
  if (taken) return user
  const now = isoNow()
  await db.prepare(`UPDATE users SET email = ?, email_updated_at = ?, updated_at = ? WHERE id = ?`).bind(normalized, now, now, user.id).run()
  return { ...user, email: normalized, email_updated_at: now }
}

const attachPhoneToEmailAccount = async (db, emailUser, phoneE164) => {
  if (!emailUser?.id || !phoneE164 || !isEmailLoginKey(emailUser.phone_e164)) return emailUser
  const taken = await getUserByPhone(db, phoneE164)
  if (taken) return emailUser
  const now = isoNow()
  await db.prepare(`UPDATE users SET phone_e164 = ?, updated_at = ? WHERE id = ?`).bind(phoneE164, now, emailUser.id).run()
  return { ...emailUser, phone_e164: phoneE164 }
}

const moveRows = async (db, table, fromId, toId) => {
  await run(db, `UPDATE ${table} SET user_id = ? WHERE user_id = ?`, toId, fromId)
}

const mergeReminderSettings = async (db, survivorId, sourceId) => {
  const survivor = (await getSettings(db, survivorId)) || null
  const source = (await getSettings(db, sourceId)) || null
  if (!source) return
  if (!survivor) {
    await run(db, `UPDATE reminder_settings SET user_id = ? WHERE user_id = ?`, survivorId, sourceId)
    return
  }
  const survivorUntil = Date.parse(survivor.plan_until || '') || 0
  const sourceUntil = Date.parse(source.plan_until || '') || 0
  const sourcePlanBetter =
    sourceUntil > Date.now() &&
    (survivorUntil <= Date.now() ||
      Number(source.plan_limit || 0) > Number(survivor.plan_limit || 0) ||
      (Number(source.plan_limit || 0) === Number(survivor.plan_limit || 0) && sourceUntil > survivorUntil))
  const plan = sourcePlanBetter ? source : survivor
  const now = isoNow()
  await db
    .prepare(
      `UPDATE reminder_settings
       SET notify_email = ?, notify_phone = ?, plan_until = ?, plan_limit = ?, plan_payment_intent = ?,
           text_enabled = ?, updated_at = ?
       WHERE user_id = ?`,
    )
    .bind(
      survivor.notify_email || source.notify_email || null,
      survivor.notify_phone || source.notify_phone || null,
      plan.plan_until || null,
      plan.plan_limit || null,
      plan.plan_payment_intent || null,
      plan.text_enabled ? 1 : 0,
      now,
      survivorId,
    )
    .run()
  await run(db, `DELETE FROM reminder_settings WHERE user_id = ?`, sourceId)
}

const mergeCredits = async (db, survivor, source) => {
  const add = (key) => Math.max(0, Number(source?.[key]) || 0)
  const now = isoNow()
  await db
    .prepare(
      `UPDATE users
       SET credit_balance = credit_balance + ?,
           paid_credit_balance = COALESCE(paid_credit_balance, 0) + ?,
           credits_granted = credits_granted + ?,
           credits_purchased = credits_purchased + ?,
           credits_spent = credits_spent + ?,
           credits_refunded = COALESCE(credits_refunded, 0) + ?,
           amount_paid_cents = COALESCE(amount_paid_cents, 0) + ?,
           amount_refunded_cents = COALESCE(amount_refunded_cents, 0) + ?,
           updated_at = ?
       WHERE id = ?`,
    )
    .bind(
      add('credit_balance'),
      add('paid_credit_balance'),
      add('credits_granted'),
      add('credits_purchased'),
      add('credits_spent'),
      add('credits_refunded'),
      add('amount_paid_cents'),
      add('amount_refunded_cents'),
      now,
      survivor.id,
    )
    .run()
  if (add('credit_balance') > 0) {
    await run(
      db,
      `INSERT INTO credit_events (
        id, user_id, created_at, kind, reason, credits_delta, balance_after, actor_type, note
      ) VALUES (?, ?, ?, 'adjustment', 'account_merge', ?, ?, 'system', 'Joined a second sign-in')`,
      crypto.randomUUID(),
      survivor.id,
      now,
      add('credit_balance'),
      (Number(survivor.credit_balance) || 0) + add('credit_balance'),
    )
  }
}

const moveReminders = async (db, fromId, toId) => {
  const sourceRows = await all(db, `SELECT id, name, occasion, month, day FROM reminders WHERE user_id = ?`, fromId)
  const kept = await all(db, `SELECT name, occasion, month, day FROM reminders WHERE user_id = ?`, toId)
  const seen = new Set(kept.map((row) => `${String(row.name).toLowerCase()}|${String(row.occasion).toLowerCase()}|${row.month}|${row.day}`))
  for (const row of sourceRows) {
    const key = `${String(row.name).toLowerCase()}|${String(row.occasion).toLowerCase()}|${row.month}|${row.day}`
    if (seen.has(key)) {
      await run(db, `DELETE FROM reminders WHERE id = ?`, row.id)
    } else {
      seen.add(key)
      await run(db, `UPDATE reminders SET user_id = ? WHERE id = ?`, toId, row.id)
    }
  }
}

export const mergeAccounts = async (env, survivorId, sourceId) => {
  const db = env.ACCOUNT_DB
  if (!db || !survivorId || !sourceId || survivorId === sourceId) return getUser(db, survivorId)
  const survivor = await getUser(db, survivorId)
  const source = await getUser(db, sourceId)
  if (!survivor || !source) return survivor
  await moveReminders(db, sourceId, survivorId)
  await mergeReminderSettings(db, survivorId, sourceId)
  for (const table of [
    'reminder_sends',
    'credit_events',
    'deliveries',
    'thank_yous',
    'cards',
    'recipients',
    'scheduled_sends',
    'account_hidden_cards',
    'gcu_sends',
    'payments',
    'print_orders',
    'testimonials',
    'contact_messages',
    'refunds',
    'ad_conversions',
  ]) {
    await moveRows(db, table, sourceId, survivorId)
  }
  await mergeCredits(db, survivor, source)
  const email = cleanEmail(survivor.email) || cleanEmail(source.email)
  await db.prepare(`DELETE FROM users WHERE id = ?`).bind(sourceId).run()
  if (email) await saveAccountEmail(db, { ...survivor, email: survivor.email }, email)
  if (env.CARD_STORE) {
    const sourceEmail = cleanEmail(source.email) || (isEmailLoginKey(source.phone_e164) ? source.phone_e164.slice(6) : '')
    if (sourceEmail) await env.CARD_STORE.delete(`user:email:${sourceEmail}`)
    if (source.phone_e164 && !isEmailLoginKey(source.phone_e164)) await env.CARD_STORE.delete(`user:phone:${source.phone_e164}`)
    await env.CARD_STORE.put(deletedUserKeySafe(sourceId), isoNow(), { expirationTtl: 45 * 24 * 60 * 60 })
  }
  return getUser(db, survivorId)
}

const deletedUserKeySafe = (userId) => `deleted-user:${userId}`

const mergeIfLinked = async (env, phoneUser, emailUser) => {
  if (!phoneUser || !emailUser || phoneUser.id === emailUser.id) return phoneUser || emailUser
  const phoneSettings = await getSettings(env.ACCOUNT_DB, phoneUser.id)
  const emailSettings = await getSettings(env.ACCOUNT_DB, emailUser.id)
  if (!canMergePair(phoneUser, phoneSettings, emailUser, emailSettings)) return null
  return mergeAccounts(env, phoneUser.id, emailUser.id)
}

export const resolveEmailLoginAccount = async (env, email) => {
  const db = env.ACCOUNT_DB
  if (!db) return null
  const normalized = cleanEmail(email)
  const phoneUser = await findPhoneAccountForEmail(db, normalized)
  const emailUser = await findEmailAccount(db, normalized)
  if (phoneUser && emailUser) {
    const merged = await mergeIfLinked(env, phoneUser, emailUser)
    if (merged) return saveAccountEmail(db, merged, normalized)
    if (cleanEmail(phoneUser.email) === normalized) return phoneUser
    return emailUser
  }
  if (phoneUser) return saveAccountEmail(db, phoneUser, normalized)
  return emailUser
}

export const resolvePhoneLoginAccount = async (env, phoneE164) => {
  const db = env.ACCOUNT_DB
  if (!db || !phoneE164) return null
  let phoneUser = await getUserByPhone(db, phoneE164)
  const emailUser = await findEmailAccountByNotifyPhone(db, phoneE164)
  if (phoneUser && emailUser) {
    const merged = await mergeIfLinked(env, phoneUser, emailUser)
    return merged || phoneUser
  }
  if (!phoneUser && emailUser) {
    phoneUser = await attachPhoneToEmailAccount(db, emailUser, phoneE164)
  }
  return phoneUser
}

export const linkSignedInAccount = async (env, userId) => {
  const db = env.ACCOUNT_DB
  if (!db || !userId) return { userId, merged: false }
  let user = await getUser(db, userId)
  if (!user) return { userId, merged: false }
  const settings = await getSettings(db, userId)
  if (isEmailLoginKey(user.phone_e164)) {
    const phoneE164 = e164FromNotify(settings?.notify_phone)
    if (phoneE164) {
      const phoneUser = await getUserByPhone(db, phoneE164)
      if (phoneUser) {
        const merged = await mergeIfLinked(env, phoneUser, user)
        if (merged) return { userId: merged.id, merged: true, user: merged }
      } else {
        user = await attachPhoneToEmailAccount(db, user, phoneE164)
      }
    }
    return { userId: user.id, merged: false, user }
  }

  const email = phoneAccountEmail(user, settings)
  if (email) {
    user = await saveAccountEmail(db, user, email)
    const emailUser = await findEmailAccount(db, email)
    if (emailUser) {
      const merged = await mergeIfLinked(env, user, emailUser)
      if (merged) return { userId: merged.id, merged: true, user: merged }
    }
  }
  return { userId: user.id, merged: false, user }
}

export const rewriteSessionUser = async (env, token, user) => {
  if (!env.CARD_STORE || !token || !user?.id) return
  const session = await env.CARD_STORE.get(`session:${token}`, 'json')
  if (!session) return
  const next = {
    ...session,
    userId: user.id,
    phoneE164: isEmailLoginKey(user.phone_e164) ? '' : user.phone_e164 || session.phoneE164 || '',
    email: user.email || session.email || '',
  }
  await env.CARD_STORE.put(`session:${token}`, JSON.stringify(next), { expirationTtl: 30 * 24 * 60 * 60 })
  if (next.email) {
    await env.CARD_STORE.put(
      `user:email:${next.email}`,
      JSON.stringify({ id: user.id, phoneE164: next.phoneE164, email: next.email, creditBalance: user.credit_balance ?? 0 }),
    )
  }
  if (next.phoneE164) {
    await env.CARD_STORE.put(
      `user:phone:${next.phoneE164}`,
      JSON.stringify({ id: user.id, phoneE164: next.phoneE164, email: next.email || '', creditBalance: user.credit_balance ?? 0 }),
    )
  }
}
