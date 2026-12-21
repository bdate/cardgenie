// Keep a copy of each contact-form note, with the same details the email includes.

const ready = new WeakMap()

export const ensureContactMessages = async (db) => {
  if (!db) return
  if (!ready.has(db)) {
    ready.set(db, db.prepare(`CREATE TABLE IF NOT EXISTS contact_messages (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      topic TEXT NOT NULL,
      message TEXT NOT NULL,
      signed_in TEXT NOT NULL,
      user_id TEXT,
      card_id TEXT,
      page TEXT,
      browser TEXT,
      country TEXT
    )`).run().catch((error) => {
      ready.delete(db)
      throw error
    }))
  }
  await ready.get(db)
}

export const saveContactMessage = async (env, row) => {
  if (!env.ACCOUNT_DB) return null
  await ensureContactMessages(env.ACCOUNT_DB)
  const id = crypto.randomUUID()
  const createdAt = new Date().toISOString()
  await env.ACCOUNT_DB.prepare(
    `INSERT INTO contact_messages (
      id, created_at, name, email, topic, message, signed_in, user_id, card_id, page, browser, country
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    id,
    createdAt,
    row.name,
    row.email,
    row.topic,
    row.message,
    row.signedIn,
    row.userId || null,
    row.cardId || null,
    row.page || null,
    row.browser || null,
    row.country || null,
  ).run()
  return { id, createdAt }
}

export const listContactMessages = async (env, { limit = 50 } = {}) => {
  if (!env.ACCOUNT_DB) return []
  await ensureContactMessages(env.ACCOUNT_DB)
  const cap = Math.min(100, Math.max(1, Math.floor(Number(limit) || 50)))
  const result = await env.ACCOUNT_DB.prepare(
    `SELECT id, created_at, name, email, topic, message, signed_in, user_id, card_id, page, browser, country
     FROM contact_messages
     ORDER BY created_at DESC
     LIMIT ?`,
  ).bind(cap).all()
  return result.results || []
}

export const deleteContactMessagesForUser = async (db, { userId, email }) => {
  if (!db) return
  await ensureContactMessages(db)
  if (userId) {
    await db.prepare('DELETE FROM contact_messages WHERE user_id = ?').bind(userId).run()
  }
  const cleanEmail = String(email || '').trim().toLowerCase()
  if (cleanEmail) {
    await db.prepare('DELETE FROM contact_messages WHERE lower(email) = ?').bind(cleanEmail).run()
  }
}
