import { deleteAsset } from './assets.js'
import { deletedUserKey, isEmailLoginKey } from './account-db.js'
import { deleteContactMessagesForUser } from './contact-messages.js'
import { planIsActive } from './reminder-dates.js'

export { deletedUserKey }

export const deleteCodeKey = (userId) => `otp:delete:${userId}`

const DELETED_USER_TTL_SECONDS = 45 * 24 * 60 * 60

/** Phone when they sign in by text. Email when they sign in by email. */
export const accountDeleteDestination = (user) => {
  const phone = String(user?.phone_e164 || '').trim()
  if (phone && !isEmailLoginKey(phone)) return { channel: 'phone', to: phone }
  const email = String(user?.email || '').trim() || (isEmailLoginKey(phone) ? phone.slice('email:'.length) : '')
  if (email) return { channel: 'email', to: email }
  return null
}

export const accountPlanUntil = async (db, userId) => {
  if (!db || !userId) return null
  try {
    const row = await db.prepare('SELECT plan_until FROM reminder_settings WHERE user_id = ?').bind(userId).first()
    return planIsActive(row?.plan_until) ? row.plan_until : null
  } catch (error) {
    if (/no such table/i.test(String(error?.message || error))) return null
    throw error
  }
}

const missingTable = (error) => /no such table/i.test(String(error?.message || error))

const run = async (db, sql, userId) => {
  try {
    await db.prepare(sql).bind(userId).run()
  } catch (error) {
    if (!missingTable(error)) throw error
  }
}

const rows = async (db, sql, userId) => {
  try {
    const result = await db.prepare(sql).bind(userId).all()
    return result?.results || []
  } catch (error) {
    if (missingTable(error)) return []
    throw error
  }
}

/** Removes the sign-in and the personal records. Paid charges stay, without the receipt email. */
export const deleteUserAccount = async (env, user) => {
  const userId = String(user?.id || '')
  const db = env.ACCOUNT_DB
  if (!db || !userId) throw new Error('Account storage is not available.')

  const recipients = await rows(db, 'SELECT id, photo_count FROM recipients WHERE user_id = ?', userId)
  for (const recipient of recipients) {
    const count = Number(recipient.photo_count) || 0
    for (let index = 0; index < count; index += 1) {
      await deleteAsset(env, {
        r2Key: `recipient-photos/${recipient.id}/${index}`,
        kvKey: `recipient-photo:${recipient.id}:${index}`,
      })
    }
  }

  const cards = await rows(db, 'SELECT id FROM cards WHERE user_id = ?', userId)
  for (const card of cards) {
    await deleteAsset(env, { r2Key: `thumbs/${card.id}.jpg`, kvKey: `thumb:${card.id}` })
    await env.CARD_STORE?.delete(card.id)
  }

  const clears = [
    'DELETE FROM credit_events WHERE user_id = ?',
    'DELETE FROM reminders WHERE user_id = ?',
    'DELETE FROM reminder_sends WHERE user_id = ?',
    'DELETE FROM reminder_settings WHERE user_id = ?',
    'DELETE FROM deliveries WHERE user_id = ?',
    'DELETE FROM thank_yous WHERE user_id = ?',
    'DELETE FROM cards WHERE user_id = ?',
    'DELETE FROM recipients WHERE user_id = ?',
    'DELETE FROM scheduled_sends WHERE user_id = ?',
    'DELETE FROM account_hidden_cards WHERE user_id = ?',
    'DELETE FROM gcu_sends WHERE user_id = ?',
    'UPDATE payments SET receipt_email = NULL WHERE user_id = ?',
    'UPDATE print_orders SET shopper_email = NULL WHERE user_id = ?',
    'UPDATE testimonials SET user_id = NULL, phone_e164 = NULL, name = NULL WHERE user_id = ?',
  ]
  for (const sql of clears) await run(db, sql, userId)
  try {
    await deleteContactMessagesForUser(db, { userId, email: user.email })
  } catch (error) {
    if (!missingTable(error)) throw error
  }
  await db.prepare('DELETE FROM users WHERE id = ?').bind(userId).run()

  if (env.CARD_STORE) {
    await env.CARD_STORE.put(deletedUserKey(userId), new Date().toISOString(), { expirationTtl: DELETED_USER_TTL_SECONDS })
    const phone = String(user.phone_e164 || '').trim()
    const email = String(user.email || '').trim().toLowerCase()
    if (phone) await env.CARD_STORE.delete(`user:phone:${phone}`)
    if (email) await env.CARD_STORE.delete(`user:email:${email}`)
  }
}
