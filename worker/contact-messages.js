// Keep a copy of each contact-form note, with the same details the email includes.

const ready = new WeakMap()

const addColumn = async (db, sql) => {
  try {
    await db.prepare(sql).run()
  } catch {
    // Column already exists.
  }
}

export const ensureContactMessages = async (db) => {
  if (!db) return
  if (!ready.has(db)) {
    ready.set(db, (async () => {
      await db.prepare(`CREATE TABLE IF NOT EXISTS contact_messages (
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
      )`).run()
      await addColumn(db, 'ALTER TABLE contact_messages ADD COLUMN reply_token TEXT')
      await addColumn(db, 'ALTER TABLE contact_messages ADD COLUMN draft_subject TEXT')
      await addColumn(db, 'ALTER TABLE contact_messages ADD COLUMN draft_text TEXT')
      await addColumn(db, 'ALTER TABLE contact_messages ADD COLUMN draft_created_at TEXT')
      await addColumn(db, 'ALTER TABLE contact_messages ADD COLUMN answered_at TEXT')
      await addColumn(db, 'ALTER TABLE contact_messages ADD COLUMN sent_at TEXT')
      await addColumn(db, 'ALTER TABLE contact_messages ADD COLUMN status TEXT')
      await addColumn(db, 'ALTER TABLE contact_messages ADD COLUMN credits_granted INTEGER')
      await addColumn(db, 'ALTER TABLE contact_messages ADD COLUMN credits_granted_at TEXT')
      await addColumn(db, 'ALTER TABLE contact_messages ADD COLUMN credits_grant_user_id TEXT')
      await addColumn(db, 'ALTER TABLE contact_messages ADD COLUMN credits_grant_balance INTEGER')
    })().catch((error) => {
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
  const replyToken = crypto.randomUUID()
  await env.ACCOUNT_DB.prepare(
    `INSERT INTO contact_messages (
      id, created_at, name, email, topic, message, signed_in, user_id, card_id, page, browser, country,
      reply_token, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
    replyToken,
    'open',
  ).run()
  return { id, createdAt, replyToken }
}

export const listContactMessages = async (env, { limit = 50 } = {}) => {
  if (!env.ACCOUNT_DB) return []
  await ensureContactMessages(env.ACCOUNT_DB)
  const cap = Math.min(100, Math.max(1, Math.floor(Number(limit) || 50)))
  const result = await env.ACCOUNT_DB.prepare(
    `SELECT id, created_at, name, email, topic, message, signed_in, user_id, card_id, page, browser, country,
            draft_subject, draft_text, draft_created_at, answered_at, sent_at, status,
            credits_granted, credits_granted_at, credits_grant_user_id, credits_grant_balance
     FROM contact_messages
     ORDER BY created_at DESC
     LIMIT ?`,
  ).bind(cap).all()
  return result.results || []
}

export const getContactMessageByToken = async (env, token) => {
  if (!env.ACCOUNT_DB || !token) return null
  await ensureContactMessages(env.ACCOUNT_DB)
  return env.ACCOUNT_DB.prepare(
    `SELECT id, created_at, name, email, topic, message, signed_in, user_id, card_id, page, browser, country,
            reply_token, draft_subject, draft_text, draft_created_at, answered_at, sent_at, status,
            credits_granted, credits_granted_at, credits_grant_user_id, credits_grant_balance
     FROM contact_messages
     WHERE reply_token = ?`,
  ).bind(token).first()
}

export const saveContactDraft = async (env, { id, subject, text }) => {
  if (!env.ACCOUNT_DB || !id) return
  await ensureContactMessages(env.ACCOUNT_DB)
  await env.ACCOUNT_DB.prepare(
    `UPDATE contact_messages
     SET draft_subject = ?, draft_text = ?, draft_created_at = ?, status = CASE WHEN sent_at IS NULL THEN 'drafted' ELSE status END
     WHERE id = ?`,
  ).bind(subject, text, new Date().toISOString(), id).run()
}

export const markContactMessageSent = async (env, id) => {
  if (!env.ACCOUNT_DB || !id) return
  await ensureContactMessages(env.ACCOUNT_DB)
  const now = new Date().toISOString()
  await env.ACCOUNT_DB.prepare(
    `UPDATE contact_messages
     SET answered_at = ?, sent_at = ?, status = 'sent'
     WHERE id = ? AND sent_at IS NULL`,
  ).bind(now, now, id).run()
}

export const markContactCreditsGranted = async (env, { id, amount, userId, balance }) => {
  if (!env.ACCOUNT_DB || !id) return
  await ensureContactMessages(env.ACCOUNT_DB)
  await env.ACCOUNT_DB.prepare(
    `UPDATE contact_messages
     SET credits_granted = ?, credits_granted_at = ?, credits_grant_user_id = ?, credits_grant_balance = ?
     WHERE id = ? AND credits_granted_at IS NULL`,
  ).bind(amount, new Date().toISOString(), userId, balance, id).run()
}

export const markContactMessageHandled = async (env, id) => {
  if (!env.ACCOUNT_DB || !id) return
  await ensureContactMessages(env.ACCOUNT_DB)
  const now = new Date().toISOString()
  await env.ACCOUNT_DB.prepare(
    `UPDATE contact_messages
     SET answered_at = ?, status = 'handled'
     WHERE id = ? AND sent_at IS NULL`,
  ).bind(now, id).run()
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
