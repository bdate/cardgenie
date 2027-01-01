// A new web account gets the phone bonus only. Two credits is below the 3-credit cost of one send.
const starterCredits = 0
export const TEST_LOGIN_PHONE = '+19255551234'
const phoneVerifyBonusCredits = 2
const newAccountCredits = starterCredits + phoneVerifyBonusCredits

const isoNow = () => new Date().toISOString()

const shortClient = (request) => String(request?.headers?.get?.('user-agent') || '').slice(0, 180)

const shortError = (error) => {
  const message = error instanceof Error ? error.message : String(error || 'error')
  return message.replace(/\s+/g, ' ').slice(0, 120)
}

const parseMailingAddressJson = (raw) => {
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw || '{}') : raw
    if (!parsed || typeof parsed !== 'object') {
      return null
    }
    const name = String(parsed.name || '').trim()
    const line1 = String(parsed.line1 || '').trim()
    const line2 = String(parsed.line2 || '').trim()
    const city = String(parsed.city || '').trim()
    const state = String(parsed.state || '').trim().toUpperCase()
    const zip = String(parsed.zip || '').trim().replace(/\s+/g, '')
    if (!name && !line1 && !city && !state && !zip) {
      return null
    }
    return {
      name,
      line1,
      line2,
      city,
      state,
      zip,
      country: 'US',
    }
  } catch {
    return null
  }
}

const ensureUserProfileColumns = async (db) => {
  if (!db) {
    return
  }
  try {
    await db.prepare(`ALTER TABLE users ADD COLUMN mailing_address_json TEXT`).run()
  } catch {
    // Column already exists.
  }
  try {
    await db.prepare(`ALTER TABLE users ADD COLUMN preferred_name TEXT`).run()
  } catch {
    // Column already exists.
  }
  try {
    await db.prepare(`ALTER TABLE users ADD COLUMN paid_credit_balance INTEGER NOT NULL DEFAULT 0`).run()
    // First run only: assume free credits were spent before purchased ones.
    await db
      .prepare(
        `UPDATE users SET paid_credit_balance = MAX(0, MIN(credit_balance, credits_purchased,
           credit_balance - MAX(0, credits_granted - credits_spent)))
         WHERE credits_purchased > 0`,
      )
      .run()
  } catch {
    // Column already exists.
  }
}

const DEFAULT_PROFILE_MAIL_FROM = {
  name: 'Card Genie',
  line1: '154 East Prospect Ave',
  line2: '',
  city: 'Danville',
  state: 'CA',
  zip: '94526',
  country: 'US',
}

const normalizeAddressComparePart = (value) => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ')

const isDefaultProfileMailFrom = (address) => {
  if (!address || typeof address !== 'object') {
    return true
  }
  return (
    normalizeAddressComparePart(address.name) === normalizeAddressComparePart(DEFAULT_PROFILE_MAIL_FROM.name) &&
    normalizeAddressComparePart(address.line1) === normalizeAddressComparePart(DEFAULT_PROFILE_MAIL_FROM.line1) &&
    normalizeAddressComparePart(address.line2) === normalizeAddressComparePart(DEFAULT_PROFILE_MAIL_FROM.line2) &&
    normalizeAddressComparePart(address.city) === normalizeAddressComparePart(DEFAULT_PROFILE_MAIL_FROM.city) &&
    normalizeAddressComparePart(address.state) === normalizeAddressComparePart(DEFAULT_PROFILE_MAIL_FROM.state) &&
    String(address.zip || '').trim().replace(/\s+/g, '') === DEFAULT_PROFILE_MAIL_FROM.zip
  )
}

const isCompleteMailingAddress = (address) =>
  Boolean(
    address &&
      String(address.name || '').trim() &&
      String(address.line1 || '').trim() &&
      String(address.city || '').trim() &&
      String(address.state || '').trim() &&
      String(address.zip || '').trim(),
  )

/** Fill missing profile email / mailing address from past sender-copies and print orders. */
const backfillAccountProfileFromActivity = async (env, userId) => {
  if (!env.ACCOUNT_DB || !userId) {
    return null
  }

  await ensureUserProfileColumns(env.ACCOUNT_DB)
  const user = await getUserById(env.ACCOUNT_DB, userId)
  if (!user) {
    return null
  }

  let nextEmail = String(user.email || '').trim().toLowerCase()
  let nextMailing = parseMailingAddressJson(user.mailing_address_json)
  let emailUpdatedAt = user.email_updated_at || null
  let changed = false
  const now = isoNow()

  if (!nextEmail) {
    try {
      const senderCopy = await env.ACCOUNT_DB.prepare(
        `SELECT destination
         FROM deliveries
         WHERE user_id = ? AND is_sender_copy = 1 AND method = 'email' AND destination LIKE '%@%'
         ORDER BY created_at DESC
         LIMIT 1`,
      )
        .bind(userId)
        .first()
      const fromCopy = String(senderCopy?.destination || '')
        .trim()
        .toLowerCase()
      if (fromCopy.includes('@')) {
        nextEmail = fromCopy
        emailUpdatedAt = now
        changed = true
      }
    } catch {
      // Table may be unavailable.
    }
  }

  if (!nextEmail) {
    try {
      await ensurePrintOrderTables(env.ACCOUNT_DB)
      const printEmail = await env.ACCOUNT_DB.prepare(
        `SELECT shopper_email
         FROM print_orders
         WHERE user_id = ? AND shopper_email IS NOT NULL AND TRIM(shopper_email) != ''
         ORDER BY created_at DESC
         LIMIT 1`,
      )
        .bind(userId)
        .first()
      const fromPrint = String(printEmail?.shopper_email || '')
        .trim()
        .toLowerCase()
      if (fromPrint.includes('@')) {
        nextEmail = fromPrint
        emailUpdatedAt = now
        changed = true
      }
    } catch {
      // Print tables may be unavailable.
    }
  }

  if (!isCompleteMailingAddress(nextMailing)) {
    try {
      await ensurePrintOrderTables(env.ACCOUNT_DB)
      const printAddresses = await env.ACCOUNT_DB.prepare(
        `SELECT mail_from_json
         FROM print_orders
         WHERE user_id = ?
         ORDER BY created_at DESC
         LIMIT 20`,
      )
        .bind(userId)
        .all()

      for (const row of printAddresses.results || []) {
        const candidate = parseMailingAddressJson(row.mail_from_json)
        if (candidate && isCompleteMailingAddress(candidate) && !isDefaultProfileMailFrom(candidate)) {
          nextMailing = candidate
          changed = true
          break
        }
      }
    } catch {
      // Print tables may be unavailable.
    }
  }

  // If we still only have a blank mailing address, seed the name from the latest card signature.
  if (!nextMailing || !String(nextMailing.name || '').trim()) {
    try {
      const card = await env.ACCOUNT_DB.prepare(
        `SELECT sender_name
         FROM cards
         WHERE user_id = ? AND sender_name IS NOT NULL AND TRIM(sender_name) != ''
         ORDER BY created_at DESC
         LIMIT 1`,
      )
        .bind(userId)
        .first()
      const senderName = String(card?.sender_name || '').trim()
      if (senderName) {
        nextMailing = {
          ...(nextMailing || {
            name: '',
            line1: '',
            line2: '',
            city: '',
            state: '',
            zip: '',
            country: 'US',
          }),
          name: senderName,
        }
        changed = true
      }
    } catch {
      // Cards table may be unavailable.
    }
  }

  if (!changed) {
    return mapUser(user)
  }

  const mailingJson = nextMailing ? JSON.stringify(nextMailing) : null
  await env.ACCOUNT_DB.prepare(
    `UPDATE users
     SET email = ?,
         email_updated_at = ?,
         mailing_address_json = ?,
         updated_at = ?
     WHERE id = ?`,
  )
    .bind(nextEmail || null, emailUpdatedAt, mailingJson, now, userId)
    .run()

  return mapUser({
    ...user,
    email: nextEmail,
    email_updated_at: emailUpdatedAt,
    mailing_address_json: mailingJson,
    updated_at: now,
  })
}

const mapUser = (row) => {
  if (!row) {
    return null
  }

  return {
    id: row.id,
    phoneE164: publicPhone(row.phone_e164),
    email: row.email || '',
    preferredName: String(row.preferred_name || '').trim(),
    mailingAddress: parseMailingAddressJson(row.mailing_address_json),
    creditBalance: row.credit_balance ?? 0,
    paidCreditBalance: Math.max(0, Math.min(row.paid_credit_balance ?? 0, row.credit_balance ?? 0)),
    creditsGranted: row.credits_granted ?? 0,
    creditsPurchased: row.credits_purchased ?? 0,
    creditsSpent: row.credits_spent ?? 0,
    status: row.status,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
  }
}

/** Storage key for an email-only account. The users table requires a unique phone column. */
export const emailLoginPhoneKey = (email) => `email:${String(email || '').trim().toLowerCase()}`

export const isEmailLoginKey = (phone) => String(phone || '').startsWith('email:')

export const deletedUserKey = (userId) => `deleted-user:${userId}`

/** Phone when they signed in by text. Email when they signed in by email. */
export const contactSignInValue = (session) => {
  const phone = String(session?.phoneE164 || '').trim()
  if (phone && !isEmailLoginKey(phone)) return phone
  const email = String(session?.email || '').trim()
  if (email) return email
  if (isEmailLoginKey(phone)) return phone.slice('email:'.length)
  return 'Not signed in'
}

const publicPhone = (phone) => (isEmailLoginKey(phone) ? '' : phone || '')

const getUserByPhone = async (db, phoneE164) =>
  db.prepare('SELECT * FROM users WHERE phone_e164 = ?').bind(phoneE164).first()

const getUserById = async (db, userId) => db.prepare('SELECT * FROM users WHERE id = ?').bind(userId).first()

export const accountDbReady = (env) => Boolean(env.ACCOUNT_DB)

export const findUserByPhone = async (env, phoneE164) => {
  if (!env.ACCOUNT_DB || !phoneE164) {
    return null
  }

  return mapUser(await getUserByPhone(env.ACCOUNT_DB, phoneE164))
}

export const upsertUserOnLogin = async (env, { phoneE164, request, existingUserId, signupSource = 'web' }) => {
  if (!env.ACCOUNT_DB) {
    return null
  }

  const now = isoNow()
  const client = shortClient(request)
  const existing = await getUserByPhone(env.ACCOUNT_DB, phoneE164)

  if (existing?.status === 'blocked') {
    throw new Error('This number cannot send cards right now. Email support@card-genie.com.')
  }

  if (existing) {
    await env.ACCOUNT_DB.prepare(
      `UPDATE users
       SET last_login_at = ?, last_used_at = ?, last_client = ?, updated_at = ?
       WHERE id = ?`,
    )
      .bind(now, now, client, now, existing.id)
      .run()

    return { ...mapUser({ ...existing, last_login_at: now, last_used_at: now }), isNew: false }
  }

  const userId = existingUserId || crypto.randomUUID()
  // Greeting Card Universe sign-ups and the test login number start with no free credits.
  if (signupSource === 'gcu' || phoneE164 === TEST_LOGIN_PHONE) {
    await env.ACCOUNT_DB.prepare(
      `INSERT INTO users (
        id, phone_e164, created_at, last_used_at, last_login_at, status, signup_source,
        credit_balance, credits_granted, last_client, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'active', ?, 0, 0, ?, ?)`,
    )
      .bind(userId, phoneE164, now, now, now, signupSource === 'gcu' ? 'gcu' : 'test', client, now)
      .run()
    return {
      ...mapUser({
        id: userId,
        phone_e164: phoneE164,
        email: '',
        credit_balance: 0,
        credits_granted: 0,
        credits_purchased: 0,
        credits_spent: 0,
        status: 'active',
        created_at: now,
        last_used_at: now,
      }),
      isNew: true,
      phoneVerifyBonusCredits: 0,
    }
  }

  await env.ACCOUNT_DB.batch([
    env.ACCOUNT_DB.prepare(
      `INSERT INTO users (
        id, phone_e164, created_at, last_used_at, last_login_at, status, signup_source,
        credit_balance, credits_granted, last_client, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'active', 'web', ?, ?, ?, ?)`,
    ).bind(userId, phoneE164, now, now, now, newAccountCredits, newAccountCredits, client, now),
    ...(starterCredits > 0
      ? [
          env.ACCOUNT_DB.prepare(
            `INSERT INTO credit_events (
              id, user_id, created_at, kind, reason, credits_delta, balance_after, actor_type, note
            ) VALUES (?, ?, ?, 'grant', 'signup_starter', ?, ?, 'system', 'Starter credits')`,
          ).bind(crypto.randomUUID(), userId, now, starterCredits, starterCredits),
        ]
      : []),
    env.ACCOUNT_DB.prepare(
      `INSERT INTO credit_events (
        id, user_id, created_at, kind, reason, credits_delta, balance_after, actor_type, note
      ) VALUES (?, ?, ?, 'grant', 'phone_verify_bonus', ?, ?, 'system', 'Bonus for confirming your mobile number')`,
    ).bind(
      crypto.randomUUID(),
      userId,
      now,
      phoneVerifyBonusCredits,
      newAccountCredits,
    ),
  ])

  return {
    ...mapUser({
      id: userId,
      phone_e164: phoneE164,
      email: '',
      credit_balance: newAccountCredits,
      credits_granted: newAccountCredits,
      credits_purchased: 0,
      credits_spent: 0,
      status: 'active',
      created_at: now,
      last_used_at: now,
    }),
    isNew: true,
    phoneVerifyBonusCredits,
  }
}

const getUsersByEmail = async (db, email) => {
  const result = await db
    .prepare(
      `SELECT * FROM users
       WHERE lower(email) = ? AND status != 'test_retired'
       ORDER BY created_at ASC`,
    )
    .bind(email)
    .all()
  return result?.results || []
}

/** Signs in with an emailed code. An address already on a phone account opens that account. */
export const upsertUserOnEmailLogin = async (env, { email, request }) => {
  if (!env.ACCOUNT_DB) {
    return null
  }

  const normalized = String(email || '').trim().toLowerCase()
  const now = isoNow()
  const client = shortClient(request)
  const matches = await getUsersByEmail(env.ACCOUNT_DB, normalized)
  const usable = matches.filter((row) => row.status !== 'blocked')
  if (matches.length && !usable.length) {
    throw new Error('This email cannot sign in right now. Email support@card-genie.com.')
  }

  const existing = usable.find((row) => !isEmailLoginKey(row.phone_e164)) || usable[0]
  if (existing) {
    await env.ACCOUNT_DB.prepare(
      `UPDATE users
       SET last_login_at = ?, last_used_at = ?, last_client = ?, updated_at = ?
       WHERE id = ?`,
    )
      .bind(now, now, client, now, existing.id)
      .run()
    return { ...mapUser({ ...existing, last_login_at: now, last_used_at: now }), isNew: false, phoneVerifyBonusCredits: 0 }
  }

  const userId = crypto.randomUUID()
  const phoneKey = emailLoginPhoneKey(normalized)
  await env.ACCOUNT_DB.batch([
    env.ACCOUNT_DB.prepare(
      `INSERT INTO users (
        id, phone_e164, email, email_updated_at, created_at, last_used_at, last_login_at, status, signup_source,
        credit_balance, credits_granted, last_client, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 'web', ?, ?, ?, ?)`,
    ).bind(
      userId,
      phoneKey,
      normalized,
      now,
      now,
      now,
      now,
      newAccountCredits,
      newAccountCredits,
      client,
      now,
    ),
    env.ACCOUNT_DB.prepare(
      `INSERT INTO credit_events (
        id, user_id, created_at, kind, reason, credits_delta, balance_after, actor_type, note
      ) VALUES (?, ?, ?, 'grant', 'email_verify_bonus', ?, ?, 'system', 'Bonus for confirming your email')`,
    ).bind(crypto.randomUUID(), userId, now, phoneVerifyBonusCredits, newAccountCredits),
  ])

  return {
    ...mapUser({
      id: userId,
      phone_e164: phoneKey,
      email: normalized,
      credit_balance: newAccountCredits,
      credits_granted: newAccountCredits,
      credits_purchased: 0,
      credits_spent: 0,
      status: 'active',
      created_at: now,
      last_used_at: now,
    }),
    isNew: true,
    phoneVerifyBonusCredits,
  }
}

/** Creates an account ahead of first sign-in so admin-granted credits wait for that number. */
export const createGiftAccount = async (env, { phoneE164, preferredName = '' }) => {
  if (!env.ACCOUNT_DB || !phoneE164) return null
  const existing = await getUserByPhone(env.ACCOUNT_DB, phoneE164)
  if (existing) return mapUser(existing)
  const now = isoNow()
  const userId = crypto.randomUUID()
  await env.ACCOUNT_DB.prepare(
    `INSERT INTO users (
      id, phone_e164, created_at, last_used_at, last_login_at, status, signup_source,
      credit_balance, credits_granted, updated_at, preferred_name
    ) VALUES (?, ?, ?, ?, ?, 'active', 'admin_grant', 0, 0, ?, ?)`,
  )
    .bind(userId, phoneE164, now, now, now, now, String(preferredName || '').trim().slice(0, 60) || null)
    .run()
  return mapUser(await getUserByPhone(env.ACCOUNT_DB, phoneE164))
}

export const ensureAccountUser = async (env, { userId, phoneE164 }) => {
  if (!env.ACCOUNT_DB || !userId) {
    return null
  }

  if (env.CARD_STORE && (await env.CARD_STORE.get(deletedUserKey(userId)))) {
    return null
  }

  const existing = await getUserById(env.ACCOUNT_DB, userId)
  if (existing) {
    return mapUser(existing)
  }

  if (phoneE164) {
    const byPhone = await getUserByPhone(env.ACCOUNT_DB, phoneE164)
    if (byPhone) {
      return mapUser(byPhone)
    }
  }

  const now = isoNow()
  const isTestPhone = phoneE164 === TEST_LOGIN_PHONE
  const grant = isTestPhone ? 0 : starterCredits
  await env.ACCOUNT_DB.batch([
    env.ACCOUNT_DB.prepare(
      `INSERT INTO users (
        id, phone_e164, created_at, last_used_at, last_login_at, status, signup_source,
        credit_balance, credits_granted, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`,
    ).bind(userId, phoneE164 || '', now, now, now, isTestPhone ? 'test' : 'web', grant, grant, now),
    ...(grant > 0
      ? [
          env.ACCOUNT_DB.prepare(
            `INSERT INTO credit_events (
              id, user_id, created_at, kind, reason, credits_delta, balance_after, actor_type, note
            ) VALUES (?, ?, ?, 'grant', 'signup_starter', ?, ?, 'system', 'Starter credits')`,
          ).bind(crypto.randomUUID(), userId, now, grant, grant),
        ]
      : []),
  ])

  return mapUser({
    id: userId,
    phone_e164: phoneE164 || '',
    email: '',
    credit_balance: grant,
    credits_granted: grant,
    credits_purchased: 0,
    credits_spent: 0,
    status: 'active',
    created_at: now,
    last_used_at: now,
  })
}

const creditReasonLabel = (reason) => {
  const labels = {
    signup_starter: 'Starter credits',
    phone_verify_bonus: 'Phone confirmation bonus',
    email_verify_bonus: 'Email confirmation bonus',
    demo_purchase: 'Credit purchase',
    stripe_purchase: 'Credit purchase',
    balance_sync: 'Credits added',
    cover_revise: 'Cover change',
    ai_copy: 'AI text change',
    card_send: 'Card sent',
    card_send_scheduled: 'Card scheduled',
    card_send_scheduled_refund: 'Scheduled card refund',
    dev_set: 'Balance adjusted',
  }
  return labels[reason] || reason || 'Credit change'
}

export const getAccountHistory = async (env, userId, phoneE164, { includeHidden = false } = {}) => {
  if (!env.ACCOUNT_DB || !userId) {
    return null
  }

  await ensureUserProfileColumns(env.ACCOUNT_DB)
  await ensureAccountUser(env, { userId, phoneE164 })
  const byPhone = phoneE164 ? await getUserByPhone(env.ACCOUNT_DB, phoneE164) : null
  let user = byPhone || (await getUserById(env.ACCOUNT_DB, userId))
  if (!user) {
    return null
  }

  userId = user.id
  const hydrated = await backfillAccountProfileFromActivity(env, userId)
  if (hydrated?.id) {
    user = await getUserById(env.ACCOUNT_DB, userId)
  }

  await ensureDeliveryOpenColumns(env.ACCOUNT_DB)
  const [events, cards, deliveries] = await Promise.all([
    env.ACCOUNT_DB.prepare(
      `SELECT created_at, kind, reason, credits_delta, balance_after, note
       FROM credit_events
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 50`,
    )
      .bind(userId)
      .all(),
    env.ACCOUNT_DB.prepare(
      `SELECT id, created_at, status, recipient_name, occasion, sender_name
       FROM cards
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 50`,
    )
      .bind(userId)
      .all(),
    env.ACCOUNT_DB.prepare(
      `SELECT id, card_id, created_at, method, destination, is_sender_copy, status,
              open_token, first_opened_at, last_opened_at, open_count
       FROM deliveries
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 50`,
    )
      .bind(userId)
      .all(),
  ])

  let thankYous = { results: [] }
  try {
    thankYous = await env.ACCOUNT_DB.prepare(
      `SELECT card_id, created_at, preset_id, message, method, status, recipient_name
       FROM thank_yous
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 50`,
    )
      .bind(userId)
      .all()
  } catch {
    thankYous = { results: [] }
  }

  let printOrders = { results: [] }
  try {
    await ensurePrintOrderTables(env.ACCOUNT_DB)
    printOrders = await env.ACCOUNT_DB.prepare(
      `SELECT *
       FROM print_orders
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 50`,
    )
      .bind(userId)
      .all()
  } catch {
    printOrders = { results: [] }
  }

  let scheduledSends = []
  try {
    scheduledSends = await listScheduledSends(env, userId)
  } catch (error) {
    console.error('scheduled sends lookup failed', error)
  }

  const hiddenCardIds = includeHidden ? new Set() : await getHiddenCardIds(env.ACCOUNT_DB, userId)
  const visible = (cardId) => !cardId || !hiddenCardIds.has(cardId)
  cards.results = (cards.results || []).filter((row) => visible(row.id))
  deliveries.results = (deliveries.results || []).filter((row) => visible(row.card_id))
  thankYous.results = (thankYous.results || []).filter((row) => visible(row.card_id))
  printOrders.results = (printOrders.results || []).filter((row) => visible(row.card_id))

  return {
    account: mapUser(user),
    creditEvents: (events.results || []).map((row) => ({
      createdAt: row.created_at,
      kind: row.kind,
      reason: row.reason,
      label: creditReasonLabel(row.reason),
      creditsDelta: row.credits_delta,
      balanceAfter: row.balance_after,
      note: row.note || '',
    })),
    cards: (cards.results || []).map((row) => ({
      id: row.id,
      createdAt: row.created_at,
      status: row.status,
      recipientName: row.recipient_name || '',
      occasion: row.occasion || '',
      senderName: row.sender_name || '',
    })),
    deliveries: (deliveries.results || []).map((row) => ({
      id: row.id,
      cardId: row.card_id,
      createdAt: row.created_at,
      method: row.method,
      destination: row.destination,
      isSenderCopy: Boolean(row.is_sender_copy),
      status: row.status,
      openTracked: Boolean(row.open_token || row.first_opened_at),
      firstOpenedAt: row.first_opened_at || null,
      lastOpenedAt: row.last_opened_at || null,
      openCount: Number(row.open_count) || 0,
    })),
    thankYous: (thankYous.results || []).map((row) => ({
      id: row.card_id,
      cardId: row.card_id,
      createdAt: row.created_at,
      presetId: row.preset_id,
      message: row.message || '',
      method: row.method,
      status: row.status,
      recipientName: row.recipient_name || '',
    })),
    printOrders: (printOrders.results || []).map(mapPrintOrderRow),
    scheduledSends: scheduledSends.map(({ userId: _owner, phoneE164: _phone, ...scheduled }) => scheduled),
  }
}

export const getThankYouForCard = async (env, cardId) => {
  if (!env.ACCOUNT_DB || !cardId) {
    return null
  }

  return env.ACCOUNT_DB.prepare('SELECT * FROM thank_yous WHERE card_id = ?').bind(cardId).first()
}

export const getSenderContactForCard = async (env, cardId) => {
  if (!env.ACCOUNT_DB || !cardId) {
    return null
  }

  const card = await env.ACCOUNT_DB.prepare(
    `SELECT id, user_id, recipient_name, sender_name, status
     FROM cards
     WHERE id = ?`,
  )
    .bind(cardId)
    .first()

  if (!card?.user_id) {
    return null
  }

  const user = await getUserById(env.ACCOUNT_DB, card.user_id)
  if (!user) {
    return null
  }

  const senderCopy = await env.ACCOUNT_DB.prepare(
    `SELECT destination
     FROM deliveries
     WHERE card_id = ? AND is_sender_copy = 1 AND status = 'sent'
     ORDER BY created_at DESC
     LIMIT 1`,
  )
    .bind(cardId)
    .first()

  const phoneE164 = user.phone_e164 || ''
  const email = user.email || senderCopy?.destination || ''

  if (!phoneE164 && !email) {
    return null
  }

  return {
    cardId: card.id,
    userId: user.id,
    recipientName: card.recipient_name || '',
    senderName: card.sender_name || '',
    phoneE164,
    email,
  }
}

export const recordThankYou = async (
  env,
  { cardId, userId, presetId, message, method, destination, recipientName },
) => {
  if (!env.ACCOUNT_DB || !cardId || !userId) {
    return null
  }

  const now = isoNow()
  try {
    await env.ACCOUNT_DB.prepare(
      `INSERT INTO thank_yous (
        card_id, user_id, created_at, preset_id, message, method, destination, status, recipient_name
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'sent', ?)`,
    )
      .bind(cardId, userId, now, presetId, message, method, destination, recipientName || '')
      .run()
  } catch (error) {
    const existing = await getThankYouForCard(env, cardId)
    if (existing) {
      const conflict = new Error('A thank-you was already sent for this card.')
      conflict.code = 'already_sent'
      throw conflict
    }
    throw error
  }

  return { cardId, createdAt: now }
}

/** Releases a card's thank-you when sending it failed, so the recipient can try again. */
export const clearThankYou = async (env, cardId) => {
  if (!env.ACCOUNT_DB || !cardId) {
    return
  }
  await env.ACCOUNT_DB.prepare('DELETE FROM thank_yous WHERE card_id = ?').bind(cardId).run()
}

export const getAccountForSession = async (env, userId) => {
  if (!env.ACCOUNT_DB || !userId) {
    return null
  }

  await ensureUserProfileColumns(env.ACCOUNT_DB)
  const hydrated = await backfillAccountProfileFromActivity(env, userId)
  if (hydrated) {
    return hydrated
  }
  return mapUser(await getUserById(env.ACCOUNT_DB, userId))
}

const ensureCard = async (env, { userId, record, now }) => {
  const existing = await env.ACCOUNT_DB.prepare('SELECT id FROM cards WHERE id = ?').bind(record.id).first()
  const details = record.details || {}

  if (existing) {
    await env.ACCOUNT_DB.prepare(
      `UPDATE cards
       SET updated_at = ?, recipient_name = ?, occasion = ?, sender_name = ?, status = 'sent'
       WHERE id = ?`,
    )
      .bind(
        now,
        details.recipientName || '',
        details.occasion || '',
        details.senderName || record.signature || '',
        record.id,
      )
      .run()
    return false
  }

  await env.ACCOUNT_DB.prepare(
    `INSERT INTO cards (
      id, user_id, created_at, updated_at, status, recipient_name, occasion, sender_name
    ) VALUES (?, ?, ?, ?, 'sent', ?, ?, ?)`,
  )
    .bind(
      record.id,
      userId,
      record.createdAt || now,
      now,
      details.recipientName || '',
      details.occasion || '',
      details.senderName || record.signature || '',
    )
    .run()

  return true
}

let deliveryOpenColumnsReady = false

export const ensureDeliveryOpenColumns = async (db) => {
  if (!db || deliveryOpenColumnsReady) {
    return
  }
  for (const sql of [
    `ALTER TABLE deliveries ADD COLUMN open_token TEXT`,
    `ALTER TABLE deliveries ADD COLUMN first_opened_at TEXT`,
    `ALTER TABLE deliveries ADD COLUMN last_opened_at TEXT`,
    `ALTER TABLE deliveries ADD COLUMN open_count INTEGER NOT NULL DEFAULT 0`,
    `ALTER TABLE cards ADD COLUMN first_opened_at TEXT`,
    `CREATE INDEX IF NOT EXISTS idx_deliveries_open_token ON deliveries (open_token)`,
  ]) {
    try {
      await db.prepare(sql).run()
    } catch {
      // Column or index already exists.
    }
  }
  deliveryOpenColumnsReady = true
}

const openTokenAlphabet = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export const createDeliveryOpenToken = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(10))
  return Array.from(bytes, (byte) => openTokenAlphabet[byte % openTokenAlphabet.length]).join('')
}

/**
 * Records that a recipient opened their card. Opens by the sending account are ignored by the caller.
 * Links without a token (sent before open tracking) count for the card's only delivery when there is one.
 */
export const recordDeliveryOpen = async (env, { cardId, token }) => {
  if (!env.ACCOUNT_DB || !cardId) {
    return { recorded: false, reason: 'unavailable' }
  }
  await ensureDeliveryOpenColumns(env.ACCOUNT_DB)
  const db = env.ACCOUNT_DB
  const card = await db.prepare('SELECT id, user_id FROM cards WHERE id = ?').bind(cardId).first()
  if (!card) {
    return { recorded: false, reason: 'unknown_card' }
  }

  let deliveryId = ''
  const cleanToken = String(token || '').trim().slice(0, 40)
  if (cleanToken) {
    const row = await db
      .prepare('SELECT id, is_sender_copy FROM deliveries WHERE open_token = ? AND card_id = ? LIMIT 1')
      .bind(cleanToken, cardId)
      .first()
    if (row?.is_sender_copy) {
      return { recorded: false, reason: 'sender_copy', ownerUserId: card.user_id }
    }
    deliveryId = row?.id || ''
  }
  if (!deliveryId && !cleanToken) {
    const rows = await db
      .prepare(`SELECT id FROM deliveries WHERE card_id = ? AND is_sender_copy = 0 AND status = 'sent' LIMIT 2`)
      .bind(cardId)
      .all()
    const list = rows.results || []
    if (list.length === 1) {
      deliveryId = list[0].id
    }
  }

  const now = isoNow()
  const statements = [
    db.prepare('UPDATE cards SET first_opened_at = COALESCE(first_opened_at, ?) WHERE id = ?').bind(now, cardId),
  ]
  if (deliveryId) {
    statements.push(
      db
        .prepare(
          `UPDATE deliveries
           SET first_opened_at = COALESCE(first_opened_at, ?), last_opened_at = ?, open_count = COALESCE(open_count, 0) + 1
           WHERE id = ?`,
        )
        .bind(now, now, deliveryId),
    )
  }
  await db.batch(statements)
  return { recorded: true, deliveryId, ownerUserId: card.user_id }
}

export const getCardOwnerId = async (env, cardId) => {
  if (!env.ACCOUNT_DB || !cardId) {
    return ''
  }
  const row = await env.ACCOUNT_DB.prepare('SELECT user_id FROM cards WHERE id = ?').bind(cardId).first()
  return row?.user_id || ''
}

export const recordSuccessfulDelivery = async (
  env,
  { userId, phoneE164, record, method, destination, senderCopyEmail, openToken, senderCopyOpenToken },
) => {
  if (!env.ACCOUNT_DB || !userId || !record?.id) {
    return
  }

  await ensureAccountUser(env, { userId, phoneE164 })
  await ensureDeliveryOpenColumns(env.ACCOUNT_DB)
  const now = isoNow()
  const createdCard = await ensureCard(env, { userId, record, now })
  const copyEmail = senderCopyEmail ? String(senderCopyEmail).trim() : ''
  const statements = [
    env.ACCOUNT_DB.prepare(
      `INSERT INTO deliveries (
        id, user_id, card_id, created_at, method, destination, is_sender_copy, status, open_token
      ) VALUES (?, ?, ?, ?, ?, ?, 0, 'sent', ?)`,
    ).bind(crypto.randomUUID(), userId, record.id, now, method, destination, openToken || null),
  ]

  if (copyEmail) {
    statements.push(
      env.ACCOUNT_DB.prepare(
        `INSERT INTO deliveries (
          id, user_id, card_id, created_at, method, destination, is_sender_copy, status, open_token
        ) VALUES (?, ?, ?, ?, 'email', ?, 1, 'sent', ?)`,
      ).bind(crypto.randomUUID(), userId, record.id, now, copyEmail, senderCopyOpenToken || null),
    )
  }

  statements.push(
    env.ACCOUNT_DB.prepare(
      `UPDATE users
       SET last_used_at = ?,
           updated_at = ?,
           last_card_sent_at = ?,
           first_card_sent_at = COALESCE(first_card_sent_at, ?),
           last_card_created_at = CASE WHEN ? = 1 THEN ? ELSE last_card_created_at END,
           first_card_created_at = CASE WHEN ? = 1 THEN COALESCE(first_card_created_at, ?) ELSE first_card_created_at END,
           cards_created_count = cards_created_count + ?,
           cards_sent_count = cards_sent_count + 1,
           copy_to_self_count = copy_to_self_count + ?,
           email = CASE WHEN ? != '' THEN ? ELSE email END,
           email_updated_at = CASE WHEN ? != '' THEN ? ELSE email_updated_at END
       WHERE id = ?`,
    ).bind(
      now,
      now,
      now,
      now,
      createdCard ? 1 : 0,
      now,
      createdCard ? 1 : 0,
      now,
      createdCard ? 1 : 0,
      copyEmail ? 1 : 0,
      copyEmail,
      copyEmail,
      copyEmail,
      now,
      userId,
    ),
  )

  await env.ACCOUNT_DB.batch(statements)
}

export const applyCreditChange = async (
  env,
  { userId, phoneE164, balance, delta, reason, kind, note, paymentId, amountPaidCents },
) => {
  if (!env.ACCOUNT_DB || !userId) {
    return null
  }

  await ensureAccountUser(env, { userId, phoneE164 })
  const user = await getUserById(env.ACCOUNT_DB, userId)
  if (!user) {
    return null
  }

  const isAbsolute = Number.isFinite(balance)
  const current = Number(user.credit_balance) || 0
  const creditsDelta = isAbsolute ? Math.max(0, Math.floor(balance)) - current : Math.floor(delta || 0)
  const now = isoNow()
  const eventKind = kind || (creditsDelta >= 0 ? 'grant' : 'adjustment')
  const paidCents = Number.isFinite(Number(amountPaidCents)) ? Math.max(0, Math.floor(Number(amountPaidCents))) : 0
  const isPurchase = eventKind === 'purchase' || reason === 'stripe_purchase' || reason === 'balance_sync'
  const isRefund = creditsDelta > 0 && /_refund$/.test(reason || '')
  // A refunded Stripe purchase takes back purchased credits; it is not spending.
  const isStripeRefund = reason === 'stripe_refund' && creditsDelta < 0
  const markPurchase = isPurchase && creditsDelta > 0 ? 1 : 0
  const paidAdded =
    (eventKind === 'purchase' || reason === 'stripe_purchase') && creditsDelta > 0 ? creditsDelta : isStripeRefund ? creditsDelta : 0

  // Delta changes are applied relative to the stored balance in one statement, and a spend that would
  // take the balance below zero changes nothing (returns null), so parallel requests can't overspend.
  const updated = await env.ACCOUNT_DB.prepare(
    // Free credits are used up first, so purchased credits only drop once the balance falls below them.
    `UPDATE users
     SET paid_credit_balance = MAX(0, MIN(MIN(paid_credit_balance, credit_balance) + ?, credit_balance + ?)),
         credit_balance = credit_balance + ?,
         credits_granted = credits_granted + ?,
         credits_purchased = credits_purchased + ?,
         credits_spent = MAX(0, credits_spent + ?),
         amount_paid_cents = amount_paid_cents + ?,
         first_purchase_at = CASE WHEN ? = 1 THEN COALESCE(first_purchase_at, ?) ELSE first_purchase_at END,
         last_purchase_at = CASE WHEN ? = 1 THEN ? ELSE last_purchase_at END,
         last_used_at = ?,
         updated_at = ?
     WHERE id = ? AND (? = 1 OR ? >= 0 OR credit_balance + ? >= 0)
     RETURNING credit_balance`,
  )
    .bind(
      paidAdded,
      creditsDelta,
      creditsDelta,
      creditsDelta > 0 && !isPurchase && !isRefund ? creditsDelta : 0,
      creditsDelta > 0 && isPurchase ? creditsDelta : 0,
      creditsDelta < 0 && !isStripeRefund ? Math.abs(creditsDelta) : isRefund ? -creditsDelta : 0,
      markPurchase ? paidCents : 0,
      markPurchase,
      now,
      markPurchase,
      now,
      now,
      now,
      userId,
      isAbsolute ? 1 : 0,
      creditsDelta,
      creditsDelta,
    )
    .first()
  if (!updated) {
    return null
  }
  const nextBalance = Number(updated.credit_balance) || 0

  await env.ACCOUNT_DB.prepare(
    `INSERT INTO credit_events (
      id, user_id, created_at, kind, reason, credits_delta, balance_after, actor_type, payment_id, note
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'user', ?, ?)`,
  )
    .bind(crypto.randomUUID(), userId, now, eventKind, reason || 'adjustment', creditsDelta, nextBalance, paymentId || null, note || '')
    .run()
    .catch((error) => console.error('Unable to record credit event.', error))

  return nextBalance
}

export const findPaymentByStripeCheckoutId = async (env, stripeCheckoutId) => {
  if (!env.ACCOUNT_DB || !stripeCheckoutId) {
    return null
  }

  return (
    (await env.ACCOUNT_DB.prepare(
      `SELECT id, status, credits_purchased, user_id, amount_cents
       FROM payments
       WHERE stripe_checkout_id = ?
       LIMIT 1`,
    )
      .bind(stripeCheckoutId)
      .first()) || null
  )
}

export const recordStripeCreditPurchase = async (
  env,
  {
    userId,
    phoneE164,
    credits,
    amountCents,
    currency = 'usd',
    stripeCheckoutId,
    stripePaymentIntentId,
    stripeCustomerId,
    receiptEmail,
    packId,
    priceId,
  },
) => {
  if (!env.ACCOUNT_DB || !userId || !stripeCheckoutId) {
    return null
  }

  const existing = await findPaymentByStripeCheckoutId(env, stripeCheckoutId)
  if (existing) {
    return { alreadyProcessed: true, paymentId: existing.id, creditBalance: null }
  }

  const paymentId = crypto.randomUUID()
  const now = isoNow()
  const creditAmount = Math.max(0, Math.floor(Number(credits) || 0))
  const paidCents = Math.max(0, Math.floor(Number(amountCents) || 0))

  try {
    await env.ACCOUNT_DB.prepare(
      `INSERT INTO payments (
        id, user_id, created_at, paid_at, status, credits_purchased, amount_cents,
        amount_refunded_cents, currency, stripe_checkout_id, stripe_payment_intent_id,
        stripe_customer_id, receipt_email, failure_code
      ) VALUES (?, ?, ?, ?, 'paid', ?, ?, 0, ?, ?, ?, ?, ?, NULL)`,
    )
      .bind(
        paymentId,
        userId,
        now,
        now,
        creditAmount,
        paidCents,
        currency || 'usd',
        stripeCheckoutId,
        stripePaymentIntentId || null,
        stripeCustomerId || null,
        receiptEmail || null,
      )
      .run()
  } catch (error) {
    const raced = await findPaymentByStripeCheckoutId(env, stripeCheckoutId)
    if (raced) {
      return { alreadyProcessed: true, paymentId: raced.id, creditBalance: null }
    }
    throw error
  }

  const dollars = (paidCents / 100).toLocaleString('en-US', {
    style: 'currency',
    currency: (currency || 'usd').toUpperCase(),
  })
  const note =
    creditAmount > 0
      ? `${creditAmount} credit pack · ${dollars}`
      : `Credit pack · ${dollars}`
  const creditBalance = await applyCreditChange(env, {
    userId,
    phoneE164,
    delta: creditAmount,
    reason: 'stripe_purchase',
    kind: 'purchase',
    note,
    paymentId,
    amountPaidCents: paidCents,
  })

  return { alreadyProcessed: false, paymentId, creditBalance }
}

/**
 * Takes back credits for a refunded or disputed Stripe credit purchase. `refundedCents` is the payment's
 * total refunded so far; only the newly refunded part is processed, so repeated webhooks change nothing.
 * Credits already spent can't be taken back, so at most the account's current balance is removed.
 */
export const applyStripeRefund = async (env, { paymentIntentId, refundedCents }) => {
  if (!env.ACCOUNT_DB || !paymentIntentId) {
    return null
  }
  const db = env.ACCOUNT_DB
  const payment = await db
    .prepare(
      `SELECT id, user_id, credits_purchased, amount_cents, COALESCE(amount_refunded_cents, 0) AS refunded, currency
       FROM payments WHERE stripe_payment_intent_id = ?`,
    )
    .bind(paymentIntentId)
    .first()
  if (!payment) {
    return null
  }

  const totalRefunded = Math.min(Math.max(0, Math.floor(Number(refundedCents) || 0)), payment.amount_cents)
  const newlyRefunded = totalRefunded - payment.refunded
  if (newlyRefunded <= 0) {
    return { alreadyProcessed: true }
  }
  const claimed = await db
    .prepare(
      `UPDATE payments
       SET amount_refunded_cents = ?, status = CASE WHEN ? >= amount_cents THEN 'refunded' ELSE 'partially_refunded' END
       WHERE id = ? AND COALESCE(amount_refunded_cents, 0) = ?`,
    )
    .bind(totalRefunded, totalRefunded, payment.id, payment.refunded)
    .run()
  if (!claimed.meta?.changes) {
    return { alreadyProcessed: true }
  }

  const share = payment.amount_cents > 0 ? newlyRefunded / payment.amount_cents : 1
  const creditsToRemove = Math.round(payment.credits_purchased * share)
  const user = await getUserById(db, payment.user_id)
  const creditsRemoved = Math.min(creditsToRemove, Math.max(0, Number(user?.credit_balance) || 0))
  const dollars = (newlyRefunded / 100).toLocaleString('en-US', {
    style: 'currency',
    currency: (payment.currency || 'usd').toUpperCase(),
  })
  if (creditsRemoved > 0) {
    await applyCreditChange(env, {
      userId: payment.user_id,
      delta: -creditsRemoved,
      reason: 'stripe_refund',
      kind: 'adjustment',
      note: `Refund · ${dollars}`,
      paymentId: payment.id,
    })
  }
  await db
    .prepare(
      `UPDATE users
       SET credits_refunded = credits_refunded + ?, amount_refunded_cents = amount_refunded_cents + ?, last_refund_at = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(creditsRemoved, newlyRefunded, isoNow(), isoNow(), payment.user_id)
    .run()

  return { alreadyProcessed: false, userId: payment.user_id, creditsRemoved, creditsAlreadySpent: creditsToRemove - creditsRemoved }
}

const ensureAdConversionsTable = async (db) => {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS ad_conversions (
        payment_id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        value_cents INTEGER NOT NULL,
        currency TEXT NOT NULL,
        created_at TEXT NOT NULL,
        reported_at TEXT
      )`,
    )
    .run()
}

/** Queues a Google Ads purchase conversion for a verified, paid Stripe credit purchase. */
export const queueAdConversion = async (env, { paymentId, userId, valueCents, currency = 'usd' }) => {
  const cents = Math.floor(Number(valueCents) || 0)
  if (!env.ACCOUNT_DB || !paymentId || !userId || cents <= 0) {
    return false
  }
  await ensureAdConversionsTable(env.ACCOUNT_DB)
  await env.ACCOUNT_DB.prepare(
    `INSERT OR IGNORE INTO ad_conversions (payment_id, user_id, value_cents, currency, created_at)
     VALUES (?, ?, ?, ?, ?)`,
  )
    .bind(paymentId, userId, cents, String(currency || 'usd').toLowerCase(), isoNow())
    .run()
  return true
}

/** Unreported conversions from the last 30 days whose payment is still recorded as paid. */
export const listPendingAdConversions = async (env, userId) => {
  if (!env.ACCOUNT_DB || !userId) {
    return []
  }
  await ensureAdConversionsTable(env.ACCOUNT_DB)
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
  const rows = await env.ACCOUNT_DB.prepare(
    `SELECT c.payment_id, c.value_cents, c.currency
     FROM ad_conversions c
     JOIN payments p ON p.id = c.payment_id
     WHERE c.user_id = ? AND c.reported_at IS NULL AND c.created_at >= ?
       AND p.status = 'paid' AND p.amount_cents > 0 AND COALESCE(p.amount_refunded_cents, 0) = 0
     ORDER BY c.created_at ASC
     LIMIT 10`,
  )
    .bind(userId, since)
    .all()
  return (rows.results || []).map((row) => ({
    transactionId: row.payment_id,
    value: Math.round(Number(row.value_cents)) / 100,
    currency: String(row.currency || 'usd').toUpperCase(),
  }))
}

export const markAdConversionsReported = async (env, userId, paymentIds = []) => {
  const ids = [...new Set(paymentIds.map((id) => String(id || '').trim()).filter(Boolean))].slice(0, 10)
  if (!env.ACCOUNT_DB || !userId || !ids.length) {
    return 0
  }
  await ensureAdConversionsTable(env.ACCOUNT_DB)
  const now = isoNow()
  let marked = 0
  for (const id of ids) {
    const result = await env.ACCOUNT_DB.prepare(
      'UPDATE ad_conversions SET reported_at = ? WHERE payment_id = ? AND user_id = ? AND reported_at IS NULL',
    )
      .bind(now, id, userId)
      .run()
    marked += Number(result?.meta?.changes || 0)
  }
  return marked
}

export const createTestimonial = async (
  env,
  { name, rating, comment, source, userId, phoneE164 },
) => {
  if (!env.ACCOUNT_DB || !comment) {
    return null
  }

  const id = crypto.randomUUID()
  const now = isoNow()
  await env.ACCOUNT_DB.prepare(
    `INSERT INTO testimonials (
      id, created_at, name, rating, comment, status, user_id, phone_e164, source
    ) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
  )
    .bind(
      id,
      now,
      name || null,
      rating == null ? null : rating,
      comment,
      userId || null,
      phoneE164 || null,
      source,
    )
    .run()

  return { id, createdAt: now, status: 'pending' }
}

export const recordFailedDelivery = async (env, { userId, cardId, method, destination, error }) => {
  if (!env.ACCOUNT_DB || !userId) {
    return
  }

  const now = isoNow()
  const errorCode = shortError(error)
  const statements = [
    env.ACCOUNT_DB.prepare(
      `UPDATE users
       SET last_used_at = ?, updated_at = ?, send_failure_count = send_failure_count + 1,
           last_error_at = ?, last_error_code = ?
       WHERE id = ?`,
    ).bind(now, now, now, errorCode, userId),
  ]

  if (cardId && destination) {
    statements.push(
      env.ACCOUNT_DB.prepare(
        `INSERT INTO deliveries (
          id, user_id, card_id, created_at, method, destination, is_sender_copy, status, error_code
        ) VALUES (?, ?, ?, ?, ?, ?, 0, 'failed', ?)`,
      ).bind(crypto.randomUUID(), userId, cardId, now, method || 'email', destination, errorCode),
    )
  }

  await env.ACCOUNT_DB.batch(statements)
}

const adminPhoneNumbers = new Set(['+19259637453', '+19254511586'])

export const isAdminPhone = (phoneE164) => Boolean(phoneE164 && adminPhoneNumbers.has(phoneE164))

export const METRICS_TIME_ZONE = 'America/Los_Angeles'
export const METRICS_EARLIEST_DAY = '2026-09-13'

export const pacificDayKeyFromDate = (value = new Date()) => {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) {
    return String(value || '').slice(0, 10)
  }
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: METRICS_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

const buildDayRangeEndingOn = (endDayKey, dayCount) => {
  const count = Math.max(1, Number(dayCount) || 1)
  const [year, month, day] = String(endDayKey)
    .split('-')
    .map((part) => Number(part))
  if (!year || !month || !day) {
    return [pacificDayKeyFromDate()]
  }

  const keys = []
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const date = new Date(Date.UTC(year, month - 1, day - offset))
    keys.push(date.toISOString().slice(0, 10))
  }
  return keys.filter((day) => day >= METRICS_EARLIEST_DAY)
}

const resolveMetricsPeriod = (period) => {
  const today = pacificDayKeyFromDate()
  const [year, month, day] = today.split('-').map((part) => Number(part))
  const normalized = String(period || '7d').trim().toLowerCase()

  if (normalized === 'today') {
    return { period: 'today', today, dayKeys: buildDayRangeEndingOn(today, 1) }
  }
  if (normalized === '30d') {
    return { period: '30d', today, dayKeys: buildDayRangeEndingOn(today, 30) }
  }
  if (normalized === 'ytd') {
    const startDay = `${year}-01-01` < METRICS_EARLIEST_DAY ? METRICS_EARLIEST_DAY : `${year}-01-01`
    const [startYear, startMonth, startDayNum] = startDay.split('-').map((part) => Number(part))
    const start = Date.UTC(startYear, startMonth - 1, startDayNum)
    const end = Date.UTC(year, month - 1, day)
    const days = Math.max(1, Math.floor((end - start) / 86400000) + 1)
    return { period: 'ytd', today, dayKeys: buildDayRangeEndingOn(today, days) }
  }
  return { period: '7d', today, dayKeys: buildDayRangeEndingOn(today, 7) }
}

const querySinceIso = (firstDayKey) => {
  const boundedDay = firstDayKey < METRICS_EARLIEST_DAY ? METRICS_EARLIEST_DAY : firstDayKey
  const [year, month, day] = String(boundedDay)
    .split('-')
    .map((part) => Number(part))
  // Start of METRICS_EARLIEST_DAY in Pacific (PDT, UTC-7).
  if (boundedDay === METRICS_EARLIEST_DAY) {
    return '2026-09-13T07:00:00.000Z'
  }
  // Pull a small buffer so Pacific-day edges near UTC midnight are included.
  return new Date(Date.UTC(year, month - 1, day - 2, 0, 0, 0)).toISOString()
}

const countByPacificDay = (rows, timestampField = 'created_at') => {
  const map = new Map()
  for (const row of rows || []) {
    const raw = row[timestampField] || row.day || row.created_at
    if (!raw) continue
    const key = String(raw).includes('T') ? pacificDayKeyFromDate(raw) : String(raw).slice(0, 10)
    if (!key) continue
    const amount = Number(row.n ?? row.count ?? row.amount ?? 1)
    map.set(key, (map.get(key) || 0) + (Number.isFinite(amount) ? amount : 0))
  }
  return map
}

const seriesFromMap = (dayKeys, map) => dayKeys.map((day) => ({ day, count: map.get(day) || 0 }))

const sumMapRange = (map, dayKeys) =>
  (dayKeys || []).reduce((sum, day) => sum + Number(map.get(day) || 0), 0)

const formatCentsAsDollars = (cents) => {
  const amount = Number(cents) || 0
  return Math.round(amount) / 100
}

const safeCount = async (db, sql, binds = []) => {
  try {
    const row = await db.prepare(sql).bind(...binds).first()
    return Number(row?.n || 0)
  } catch {
    return 0
  }
}

const safeAll = async (db, sql, binds = []) => {
  try {
    const result = await db.prepare(sql).bind(...binds).all()
    return result?.results || []
  } catch {
    return []
  }
}

const sumMapDay = (map, day) => Number(map.get(day) || 0)

export const getAdminMetrics = async (env, { period = '7d' } = {}) => {
  if (!env.ACCOUNT_DB) {
    return null
  }

  const resolved = resolveMetricsPeriod(period)
  const dayKeysOldestFirst = resolved.dayKeys
  const dayKeys = dayKeysOldestFirst.slice().reverse()
  const today = resolved.today
  const since = querySinceIso(dayKeysOldestFirst[0])
  const db = env.ACCOUNT_DB

  const [
    accountsTotal,
    cardsTotal,
    sendsTotal,
    failedSendsTotal,
    thankYousTotal,
    testimonialsTotal,
    testimonialsPending,
    activeUsers7,
    activeUsers30,
    creditsPurchasedTotal,
    creditsSpentTotal,
    amountPaidTotalCents,
    accountRows,
    cardRows,
    sendRows,
    thankYouRows,
    loginRows,
    testimonialRows,
    creditPurchaseRows,
    creditSpendRows,
    paymentRows,
    printsTotal,
    printRows,
  ] = await Promise.all([
    safeCount(db, `SELECT COUNT(*) AS n FROM users`),
    safeCount(db, `SELECT COUNT(*) AS n FROM cards WHERE status != 'created'`),
    safeCount(
      db,
      `SELECT COUNT(*) AS n FROM deliveries WHERE is_sender_copy = 0 AND status = 'sent'`,
    ),
    safeCount(
      db,
      `SELECT COUNT(*) AS n FROM deliveries WHERE is_sender_copy = 0 AND status = 'failed'`,
    ),
    safeCount(db, `SELECT COUNT(*) AS n FROM thank_yous`),
    safeCount(db, `SELECT COUNT(*) AS n FROM testimonials`),
    safeCount(db, `SELECT COUNT(*) AS n FROM testimonials WHERE status = 'pending'`),
    safeCount(
      db,
      `SELECT COUNT(*) AS n FROM users WHERE last_used_at >= ?`,
      [new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()],
    ),
    safeCount(
      db,
      `SELECT COUNT(*) AS n FROM users WHERE last_used_at >= ?`,
      [new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()],
    ),
    safeCount(
      db,
      `SELECT COALESCE(SUM(CASE WHEN credits_delta > 0 AND kind = 'purchase' THEN credits_delta ELSE 0 END), 0) AS n
       FROM credit_events`,
    ),
    safeCount(
      db,
      `SELECT COALESCE(SUM(CASE WHEN credits_delta < 0 THEN ABS(credits_delta) ELSE 0 END), 0) AS n
       FROM credit_events`,
    ),
    safeCount(
      db,
      `SELECT COALESCE(SUM(amount_cents - COALESCE(amount_refunded_cents, 0)), 0) AS n
       FROM payments
       WHERE status = 'paid'`,
    ),
    safeAll(db, `SELECT created_at FROM users WHERE created_at >= ?`, [since]),
    safeAll(db, `SELECT created_at FROM cards WHERE status != 'created' AND created_at >= ?`, [since]),
    safeAll(
      db,
      `SELECT created_at FROM deliveries
       WHERE is_sender_copy = 0 AND status = 'sent' AND created_at >= ?`,
      [since],
    ),
    safeAll(db, `SELECT created_at FROM thank_yous WHERE created_at >= ?`, [since]),
    safeAll(db, `SELECT last_login_at AS created_at FROM users WHERE last_login_at >= ?`, [since]),
    safeAll(db, `SELECT created_at FROM testimonials WHERE created_at >= ?`, [since]),
    safeAll(
      db,
      `SELECT created_at, credits_delta AS amount FROM credit_events
       WHERE created_at >= ? AND credits_delta > 0 AND kind = 'purchase'`,
      [since],
    ),
    safeAll(
      db,
      `SELECT created_at, ABS(credits_delta) AS amount FROM credit_events
       WHERE created_at >= ? AND credits_delta < 0`,
      [since],
    ),
    safeAll(
      db,
      `SELECT COALESCE(paid_at, created_at) AS created_at,
              (amount_cents - COALESCE(amount_refunded_cents, 0)) AS amount
       FROM payments
       WHERE status = 'paid' AND COALESCE(paid_at, created_at) >= ?`,
      [since],
    ),
    safeCount(db, `SELECT COUNT(*) AS n FROM print_orders`),
    safeAll(db, `SELECT created_at FROM print_orders WHERE created_at >= ?`, [since]),
  ])

  const accountsByDay = countByPacificDay(accountRows)
  const cardsByDay = countByPacificDay(cardRows)
  const sendsByDay = countByPacificDay(sendRows)
  const thankYousByDay = countByPacificDay(thankYouRows)
  const loginsByDay = countByPacificDay(loginRows)
  const testimonialsByDay = countByPacificDay(testimonialRows)
  const creditsPurchasedByDay = countByPacificDay(creditPurchaseRows)
  const creditsSpentByDay = countByPacificDay(creditSpendRows)
  const amountPaidByDay = countByPacificDay(paymentRows)
  const printsByDay = countByPacificDay(printRows)

  return {
    generatedAt: isoNow(),
    today,
    period: resolved.period,
    timezone: METRICS_TIME_ZONE,
    days: dayKeysOldestFirst.length,
    rangeStart: dayKeysOldestFirst[0],
    rangeEnd: today,
    totals: {
      accounts: accountsTotal,
      cards: cardsTotal,
      sends: sendsTotal,
      prints: printsTotal,
      failedSends: failedSendsTotal,
      thankYous: thankYousTotal,
      testimonials: testimonialsTotal,
      testimonialsPending,
      activeUsers7,
      activeUsers30,
      creditsPurchased: creditsPurchasedTotal,
      creditsSpent: creditsSpentTotal,
      amountPaidCents: amountPaidTotalCents,
      amountPaid: formatCentsAsDollars(amountPaidTotalCents),
    },
    todayStats: {
      accounts: sumMapDay(accountsByDay, today),
      cards: sumMapDay(cardsByDay, today),
      sends: sumMapDay(sendsByDay, today),
      prints: sumMapDay(printsByDay, today),
      thankYous: sumMapDay(thankYousByDay, today),
      testimonials: sumMapDay(testimonialsByDay, today),
      logins: sumMapDay(loginsByDay, today),
      creditsPurchased: sumMapDay(creditsPurchasedByDay, today),
      creditsSpent: sumMapDay(creditsSpentByDay, today),
      amountPaidCents: sumMapDay(amountPaidByDay, today),
      amountPaid: formatCentsAsDollars(sumMapDay(amountPaidByDay, today)),
    },
    periodStats: {
      accounts: sumMapRange(accountsByDay, dayKeysOldestFirst),
      cards: sumMapRange(cardsByDay, dayKeysOldestFirst),
      sends: sumMapRange(sendsByDay, dayKeysOldestFirst),
      prints: sumMapRange(printsByDay, dayKeysOldestFirst),
      thankYous: sumMapRange(thankYousByDay, dayKeysOldestFirst),
      testimonials: sumMapRange(testimonialsByDay, dayKeysOldestFirst),
      logins: sumMapRange(loginsByDay, dayKeysOldestFirst),
      creditsPurchased: sumMapRange(creditsPurchasedByDay, dayKeysOldestFirst),
      creditsSpent: sumMapRange(creditsSpentByDay, dayKeysOldestFirst),
      amountPaidCents: sumMapRange(amountPaidByDay, dayKeysOldestFirst),
      amountPaid: formatCentsAsDollars(sumMapRange(amountPaidByDay, dayKeysOldestFirst)),
    },
    daily: {
      accounts: seriesFromMap(dayKeys, accountsByDay),
      cards: seriesFromMap(dayKeys, cardsByDay),
      sends: seriesFromMap(dayKeys, sendsByDay),
      prints: seriesFromMap(dayKeys, printsByDay),
      thankYous: seriesFromMap(dayKeys, thankYousByDay),
      logins: seriesFromMap(dayKeys, loginsByDay),
      testimonials: seriesFromMap(dayKeys, testimonialsByDay),
      creditsPurchased: seriesFromMap(dayKeys, creditsPurchasedByDay),
      creditsSpent: seriesFromMap(dayKeys, creditsSpentByDay),
      amountPaidCents: seriesFromMap(dayKeys, amountPaidByDay),
    },
  }
}

const ensureTestimonialThankedColumn = async (db) => {
  await db.prepare('ALTER TABLE testimonials ADD COLUMN thanked_at TEXT').run().catch(() => {})
}

export const listTestimonials = async (env, { status = 'pending', limit = 50, includeContact = false } = {}) => {
  if (!env.ACCOUNT_DB) {
    return []
  }

  const allowed = new Set(['pending', 'approved', 'rejected'])
  const cleanStatus = allowed.has(status) ? status : 'pending'
  const cleanLimit = Math.min(Math.max(Number(limit) || 50, 1), 100)

  try {
    if (includeContact) await ensureTestimonialThankedColumn(env.ACCOUNT_DB)
    const result = await env.ACCOUNT_DB.prepare(
      includeContact
        ? `SELECT t.id, t.created_at, t.name, t.rating, t.comment, t.status, t.source, t.phone_e164, t.thanked_at,
                  u.email, u.preferred_name
           FROM testimonials t LEFT JOIN users u ON u.id = t.user_id
           WHERE t.status = ?
           ORDER BY t.created_at DESC
           LIMIT ?`
        : `SELECT id, created_at, name, rating, comment, status, source, phone_e164
           FROM testimonials
           WHERE status = ?
           ORDER BY created_at DESC
           LIMIT ?`,
    )
      .bind(cleanStatus, cleanLimit)
      .all()

    return (result?.results || []).map((row) => ({
      id: row.id,
      createdAt: row.created_at,
      name: row.name || '',
      rating: row.rating == null ? null : Number(row.rating),
      comment: row.comment || '',
      status: row.status,
      source: row.source || '',
      phoneE164: row.phone_e164 || '',
      ...(includeContact
        ? { email: row.email || '', preferredName: row.preferred_name || '', thankedAt: row.thanked_at || '' }
        : {}),
    }))
  } catch {
    return []
  }
}

/** Reviewer contact for an admin thank-you email; the address always comes from the account record. */
export const getTestimonialContact = async (env, id) => {
  if (!env.ACCOUNT_DB || !id) return null
  await ensureTestimonialThankedColumn(env.ACCOUNT_DB)
  const row = await env.ACCOUNT_DB.prepare(
    `SELECT t.id, t.name, t.rating, t.thanked_at, u.email, u.preferred_name
     FROM testimonials t LEFT JOIN users u ON u.id = t.user_id
     WHERE t.id = ?`,
  )
    .bind(id)
    .first()
  if (!row) return null
  return {
    id: row.id,
    name: row.name || '',
    rating: row.rating == null ? null : Number(row.rating),
    email: row.email || '',
    preferredName: row.preferred_name || '',
    thankedAt: row.thanked_at || '',
  }
}

/** Returns false if the review was already thanked, so a thank-you is only ever sent once. */
export const markTestimonialThanked = async (env, id) => {
  if (!env.ACCOUNT_DB || !id) return false
  await ensureTestimonialThankedColumn(env.ACCOUNT_DB)
  const result = await env.ACCOUNT_DB.prepare(
    'UPDATE testimonials SET thanked_at = ? WHERE id = ? AND thanked_at IS NULL',
  )
    .bind(isoNow(), id)
    .run()
  return Number(result?.meta?.changes || 0) > 0
}

export const clearTestimonialThanked = async (env, id) => {
  if (!env.ACCOUNT_DB || !id) return
  await env.ACCOUNT_DB.prepare('UPDATE testimonials SET thanked_at = NULL WHERE id = ?').bind(id).run()
}

export const updateTestimonialStatus = async (env, { id, status }) => {
  if (!env.ACCOUNT_DB || !id) {
    return null
  }

  const allowed = new Set(['pending', 'approved', 'rejected'])
  if (!allowed.has(status)) {
    return null
  }

  const existing = await env.ACCOUNT_DB.prepare(`SELECT id, status FROM testimonials WHERE id = ?`)
    .bind(id)
    .first()
  if (!existing) {
    return null
  }

  await env.ACCOUNT_DB.prepare(`UPDATE testimonials SET status = ? WHERE id = ?`).bind(status, id).run()
  return { id, status }
}

const ensurePrintOrderTables = async (db) => {
  await db.batch([
    db.prepare(`
      CREATE TABLE IF NOT EXISTS print_order_counter (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        next_value INTEGER NOT NULL
      )
    `),
    db.prepare(`INSERT OR IGNORE INTO print_order_counter (id, next_value) VALUES (1, 1000)`),
    db.prepare(`
      CREATE TABLE IF NOT EXISTS print_orders (
        order_number INTEGER PRIMARY KEY,
        user_id TEXT,
        card_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        ship_to_name TEXT,
        ship_to_json TEXT NOT NULL,
        mail_from_json TEXT NOT NULL,
        shopper_email TEXT,
        status TEXT NOT NULL DEFAULT 'submitted',
        credit_cost INTEGER NOT NULL DEFAULT 10
      )
    `),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_print_orders_user_id ON print_orders (user_id, created_at)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS idx_print_orders_card_id ON print_orders (card_id)`),
  ])

  for (const column of [
    'shopper_email',
    'ship_date',
    'gcu_order_number',
    'shipment_email_sent_at',
    'order_source',
    'amount_cents',
    'shipment_email_scheduled_for',
  ]) {
    try {
      await db.prepare(`ALTER TABLE print_orders ADD COLUMN ${column} TEXT`).run()
    } catch {
      // Column already exists.
    }
  }
}

const mapPrintOrderRow = (row) => {
  const parseStoredAddress = (raw) => {
    try {
      const parsed = JSON.parse(raw || '{}')
      return parsed && typeof parsed === 'object' ? parsed : {}
    } catch {
      return {}
    }
  }
  const shipTo = parseStoredAddress(row.ship_to_json)
  const mailFrom = parseStoredAddress(row.mail_from_json)
  return {
    orderNumber: row.order_number,
    orderCode: String(row.order_number),
    userId: row.user_id || '',
    cardId: row.card_id,
    createdAt: row.created_at,
    shipToName: row.ship_to_name || shipTo.name || '',
    shipTo,
    mailFrom,
    shopperEmail: row.shopper_email || '',
    status: row.status || 'submitted',
    creditCost: row.credit_cost,
    shipDate: row.ship_date || '',
    gcuOrderNumber: row.gcu_order_number || '',
    shipmentEmailSentAt: row.shipment_email_sent_at || '',
    shipmentEmailScheduledFor: row.shipment_email_scheduled_for || '',
    orderSource: row.order_source || 'shopper',
    amountCents: Number(row.amount_cents) || 0,
  }
}

export const listRecipientPrintOrders = async (env) => {
  if (!env.ACCOUNT_DB) {
    return []
  }
  await ensurePrintOrderTables(env.ACCOUNT_DB)
  const result = await env.ACCOUNT_DB.prepare(
    `SELECT * FROM print_orders WHERE order_source = 'recipient' ORDER BY created_at DESC LIMIT 200`,
  ).all()
  return (result.results || []).map(mapPrintOrderRow)
}

export const countRecipientPrintOrders = async (env) => {
  if (!env.ACCOUNT_DB) {
    return { total: 0, pending: 0, lastAt: '' }
  }
  await ensurePrintOrderTables(env.ACCOUNT_DB)
  const row = await env.ACCOUNT_DB.prepare(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN shipment_email_sent_at IS NULL THEN 1 ELSE 0 END) AS pending,
            MAX(created_at) AS last_at
     FROM print_orders WHERE order_source = 'recipient'`,
  ).first()
  const latest = await env.ACCOUNT_DB.prepare(
    `SELECT p.ship_to_name, p.ship_to_json, p.shopper_email,
            (SELECT d.destination FROM deliveries d
              WHERE d.card_id = p.card_id AND d.method = 'text' AND d.is_sender_copy = 0
              ORDER BY d.created_at DESC LIMIT 1) AS recipient_phone
     FROM print_orders p
     WHERE p.order_source = 'recipient'
     ORDER BY (p.shipment_email_sent_at IS NULL) DESC, p.created_at DESC
     LIMIT 1`,
  ).first()
  let recipientName = latest?.ship_to_name || ''
  if (!recipientName && latest?.ship_to_json) {
    try {
      recipientName = JSON.parse(latest.ship_to_json)?.name || ''
    } catch {
      recipientName = ''
    }
  }
  return {
    total: Number(row?.total) || 0,
    pending: Number(row?.pending) || 0,
    lastAt: row?.last_at || '',
    recipientName,
    recipientPhone: latest?.recipient_phone || '',
    recipientEmail: latest?.shopper_email || '',
  }
}

export const getPrintOrder = async (env, orderNumber) => {
  if (!env.ACCOUNT_DB) {
    return null
  }
  await ensurePrintOrderTables(env.ACCOUNT_DB)
  const row = await env.ACCOUNT_DB.prepare('SELECT * FROM print_orders WHERE order_number = ?')
    .bind(Number(orderNumber))
    .first()
  return row ? mapPrintOrderRow(row) : null
}

export const updatePrintOrderShipping = async (env, { orderNumber, shipDate, gcuOrderNumber }) => {
  await ensurePrintOrderTables(env.ACCOUNT_DB)
  await env.ACCOUNT_DB.prepare('UPDATE print_orders SET ship_date = ?, gcu_order_number = ? WHERE order_number = ?')
    .bind(shipDate || null, gcuOrderNumber || null, Number(orderNumber))
    .run()
  return getPrintOrder(env, orderNumber)
}

export const markPrintOrderShipmentEmailSent = async (env, { orderNumber, sentAt }) => {
  await env.ACCOUNT_DB.prepare(
    "UPDATE print_orders SET shipment_email_sent_at = ?, shipment_email_scheduled_for = NULL, status = 'shipped' WHERE order_number = ?",
  )
    .bind(sentAt, Number(orderNumber))
    .run()
  return getPrintOrder(env, orderNumber)
}

export const setPrintOrderShipmentEmailSchedule = async (env, { orderNumber, scheduledFor }) => {
  await ensurePrintOrderTables(env.ACCOUNT_DB)
  await env.ACCOUNT_DB.prepare('UPDATE print_orders SET shipment_email_scheduled_for = ? WHERE order_number = ?')
    .bind(scheduledFor || null, Number(orderNumber))
    .run()
  return getPrintOrder(env, orderNumber)
}

export const listDueShipmentEmailOrders = async (env, nowIso) => {
  if (!env.ACCOUNT_DB) {
    return []
  }
  await ensurePrintOrderTables(env.ACCOUNT_DB)
  const result = await env.ACCOUNT_DB.prepare(
    `SELECT * FROM print_orders
     WHERE shipment_email_scheduled_for IS NOT NULL AND shipment_email_scheduled_for <= ?
     ORDER BY shipment_email_scheduled_for LIMIT 25`,
  )
    .bind(nowIso)
    .all()
  return (result.results || []).map(mapPrintOrderRow)
}

export const getShopperById = async (env, userId) => {
  if (!env.ACCOUNT_DB || !userId) {
    return null
  }
  return mapUser(await getUserById(env.ACCOUNT_DB, userId))
}

export const listAdminShoppers = async (env, { query = '', limit = 200 } = {}) => {
  if (!env.ACCOUNT_DB) {
    return []
  }
  await ensureUserProfileColumns(env.ACCOUNT_DB)
  await ensurePrintOrderTables(env.ACCOUNT_DB)
  const q = String(query || '').trim().toLowerCase()
  const digits = q.replace(/\D/g, '')
  const where = q
    ? `WHERE LOWER(COALESCE(u.email, '')) LIKE ?1
         OR LOWER(COALESCE(u.preferred_name, '')) LIKE ?1
         OR LOWER(COALESCE(u.mailing_address_json, '')) LIKE ?1
         OR (?2 != '' AND u.phone_e164 LIKE ?2)
         OR EXISTS (SELECT 1 FROM print_orders p WHERE p.user_id = u.id AND (CAST(p.order_number AS TEXT) = ?3 OR LOWER(COALESCE(p.gcu_order_number, '')) = ?3))`
    : ''
  const statement = env.ACCOUNT_DB.prepare(
    `SELECT u.id, u.phone_e164, u.email, u.preferred_name, u.mailing_address_json, u.credit_balance,
            u.created_at, u.last_used_at,
            (SELECT COUNT(*) FROM cards c WHERE c.user_id = u.id) AS cards_count,
            (SELECT COUNT(*) FROM print_orders p WHERE p.user_id = u.id) AS prints_count,
            (SELECT COUNT(*) FROM print_orders p WHERE p.user_id = u.id AND p.shipment_email_sent_at IS NULL) AS prints_pending,
            (SELECT MAX(p.created_at) FROM print_orders p WHERE p.user_id = u.id) AS last_print_at
     FROM users u
     ${where}
     ORDER BY prints_pending DESC, COALESCE(u.last_used_at, u.created_at) DESC
     LIMIT ${Math.max(1, Math.min(500, Math.floor(Number(limit) || 200)))}`,
  )
  const result = await (q ? statement.bind(`%${q}%`, digits ? `%${digits}%` : '', q) : statement).all()
  return (result.results || []).map((row) => ({
    id: row.id,
    phoneE164: publicPhone(row.phone_e164),
    email: row.email || '',
    preferredName: String(row.preferred_name || '').trim(),
    mailingAddress: parseMailingAddressJson(row.mailing_address_json),
    creditBalance: row.credit_balance ?? 0,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    cardsCount: row.cards_count ?? 0,
    printsCount: row.prints_count ?? 0,
    printsPending: row.prints_pending ?? 0,
    lastPrintAt: row.last_print_at || '',
  }))
}

export const saveAccountEmail = async (env, { userId, email }) => {
  if (!env.ACCOUNT_DB || !userId) {
    return null
  }

  const normalized = String(email || '').trim().toLowerCase()
  if (!normalized || !normalized.includes('@')) {
    return null
  }

  const now = isoNow()
  await ensureUserProfileColumns(env.ACCOUNT_DB)
  await env.ACCOUNT_DB.prepare(
    `UPDATE users
     SET email = ?,
         email_updated_at = ?,
         updated_at = ?
     WHERE id = ?`,
  )
    .bind(normalized, now, now, userId)
    .run()

  return normalized
}

export const updateAccountProfile = async (env, { userId, email, preferredName, mailingAddress }) => {
  if (!env.ACCOUNT_DB || !userId) {
    return null
  }

  await ensureUserProfileColumns(env.ACCOUNT_DB)
  const existing = await getUserById(env.ACCOUNT_DB, userId)
  if (!existing) {
    return null
  }

  const now = isoNow()
  let nextEmail = existing.email || ''
  let emailUpdatedAt = existing.email_updated_at || null
  if (typeof email === 'string') {
    const trimmed = email.trim().toLowerCase()
    if (trimmed) {
      if (!trimmed.includes('@')) {
        throw new Error('Enter a valid email address.')
      }
      nextEmail = trimmed
      emailUpdatedAt = now
    } else {
      nextEmail = ''
      emailUpdatedAt = null
    }
  }

  let nextPreferredName = String(existing.preferred_name || '').trim()
  if (typeof preferredName === 'string') {
    nextPreferredName = preferredName.trim().replace(/\s+/g, ' ').slice(0, 60)
  }

  let mailingJson = existing.mailing_address_json || null
  if (mailingAddress !== undefined) {
    if (mailingAddress === null) {
      mailingJson = null
    } else {
      const parsed = parseMailingAddressJson(mailingAddress)
      if (!parsed) {
        mailingJson = null
      } else if (isCompleteMailingAddress(parsed)) {
        if (!/^[A-Z]{2}$/.test(parsed.state)) {
          throw new Error('Enter a valid two-letter state.')
        }
        if (!/^\d{5}(-\d{4})?$/.test(parsed.zip)) {
          throw new Error('Enter a valid ZIP code.')
        }
        mailingJson = JSON.stringify(parsed)
      } else if (
        String(parsed.name || '').trim() &&
        !String(parsed.line1 || '').trim() &&
        !String(parsed.line2 || '').trim() &&
        !String(parsed.city || '').trim() &&
        !String(parsed.state || '').trim() &&
        !String(parsed.zip || '').trim()
      ) {
        // Allow saving just a display name before a full mailing address is known.
        mailingJson = JSON.stringify({
          name: String(parsed.name).trim(),
          line1: '',
          line2: '',
          city: '',
          state: '',
          zip: '',
          country: 'US',
        })
      } else {
        throw new Error('Enter a complete mailing address, or clear all address fields.')
      }
    }
  }

  await env.ACCOUNT_DB.prepare(
    `UPDATE users
     SET email = ?,
         email_updated_at = ?,
         preferred_name = ?,
         mailing_address_json = ?,
         updated_at = ?
     WHERE id = ?`,
  )
    .bind(nextEmail || null, emailUpdatedAt, nextPreferredName || null, mailingJson, now, userId)
    .run()

  return mapUser({
    ...existing,
    email: nextEmail,
    email_updated_at: emailUpdatedAt,
    preferred_name: nextPreferredName || null,
    mailing_address_json: mailingJson,
    updated_at: now,
  })
}

export const saveAccountMailingAddress = async (env, { userId, mailingAddress }) => {
  if (!env.ACCOUNT_DB || !userId || !mailingAddress) {
    return null
  }

  try {
    return await updateAccountProfile(env, { userId, mailingAddress })
  } catch {
    return null
  }
}

/** Allocate the next sequential print order number (1001+) and store the order. */
export const createPrintOrder = async (
  env,
  { userId, cardId, mailFrom, shipTo, shopperEmail = '', creditCost = 10, status = 'submitted', orderSource = 'shopper', amountCents = 0 },
) => {
  if (!env.ACCOUNT_DB || !cardId) {
    return null
  }

  await ensurePrintOrderTables(env.ACCOUNT_DB)

  const allocated = await env.ACCOUNT_DB.prepare(
    `UPDATE print_order_counter
     SET next_value = next_value + 1
     WHERE id = 1
     RETURNING next_value AS order_number`,
  ).first()

  const orderNumber = Number(allocated?.order_number)
  if (!Number.isFinite(orderNumber) || orderNumber < 1) {
    throw new Error('Unable to allocate a print order number.')
  }

  const now = isoNow()
  const email = String(shopperEmail || '').trim().toLowerCase()
  await env.ACCOUNT_DB.prepare(
    `INSERT INTO print_orders (
      order_number, user_id, card_id, created_at, ship_to_name, ship_to_json, mail_from_json, shopper_email, status, credit_cost,
      order_source, amount_cents
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      orderNumber,
      userId || null,
      cardId,
      now,
      shipTo?.name || null,
      JSON.stringify(shipTo || {}),
      JSON.stringify(mailFrom || {}),
      email || null,
      status,
      Math.max(0, Math.floor(Number(creditCost) || 0)),
      orderSource,
      Math.max(0, Math.floor(Number(amountCents) || 0)),
    )
    .run()

  return {
    orderNumber,
    orderCode: String(orderNumber),
    createdAt: now,
    shopperEmail: email || '',
  }
}

const ensureHiddenCardsTable = async (db) => {
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS account_hidden_cards (
        user_id TEXT NOT NULL,
        card_id TEXT NOT NULL,
        hidden_at TEXT NOT NULL,
        PRIMARY KEY (user_id, card_id)
      )`,
    )
    .run()
}

const getHiddenCardIds = async (db, userId) => {
  try {
    await ensureHiddenCardsTable(db)
    const rows = await db.prepare('SELECT card_id FROM account_hidden_cards WHERE user_id = ?').bind(userId).all()
    return new Set((rows.results || []).map((row) => row.card_id))
  } catch {
    return new Set()
  }
}

const resolveAccountUserIds = async (db, { userId, phoneE164 }) => {
  const byPhone = phoneE164 ? await getUserByPhone(db, phoneE164) : null
  return [...new Set([byPhone?.id, userId].filter(Boolean))]
}

const cardHasActivity = async (db, cardId) => {
  const delivery = await db.prepare('SELECT 1 AS n FROM deliveries WHERE card_id = ? LIMIT 1').bind(cardId).first()
  if (delivery) {
    return true
  }
  try {
    const print = await db.prepare('SELECT 1 AS n FROM print_orders WHERE card_id = ? LIMIT 1').bind(cardId).first()
    return Boolean(print)
  } catch {
    return false
  }
}

const cardAnalyticsColumns = [
  ['photo_used', 'INTEGER'],
  ['photo_count', 'INTEGER NOT NULL DEFAULT 0'],
  ['tone', 'TEXT'],
  ['length', 'TEXT'],
  ['image_style', 'TEXT'],
  ['key_details', 'TEXT'],
  ['traffic_channel', 'TEXT'],
  ['traffic_source', 'TEXT'],
  ['traffic_medium', 'TEXT'],
  ['traffic_campaign', 'TEXT'],
  ['traffic_term', 'TEXT'],
  ['traffic_content', 'TEXT'],
  ['referrer_host', 'TEXT'],
  ['landing_path', 'TEXT'],
  ['had_gclid', 'INTEGER NOT NULL DEFAULT 0'],
]

let cardAnalyticsColumnsReady = false

export const ensureCardAnalyticsColumns = async (db) => {
  if (!db || cardAnalyticsColumnsReady) {
    return
  }
  for (const [name, type] of cardAnalyticsColumns) {
    try {
      await db.prepare(`ALTER TABLE cards ADD COLUMN ${name} ${type}`).run()
    } catch {
      // Column already exists.
    }
  }
  cardAnalyticsColumnsReady = true
}

const clipAnalytics = (value, max = 160) => String(value || '').trim().replace(/\s+/g, ' ').slice(0, max)

export const normalizeCardAnalytics = (raw = {}, details = {}, photoCount = 0) => {
  const attribution = raw?.attribution && typeof raw.attribution === 'object' ? raw.attribution : raw
  const count = Math.max(0, Math.min(10, Math.floor(Number(photoCount ?? raw.photoCount) || 0)))
  const channel = clipAnalytics(attribution?.channel || attribution?.trafficChannel, 40)
  const allowedChannels = new Set([
    'paid_search',
    'organic_search',
    'social',
    'referral',
    'email',
    'gcu',
    'direct',
    'brem',
    'reminder',
    'other',
  ])
  const lengthRaw = String(details.length || raw.length || '')
    .trim()
    .toLowerCase()
  const length = /long/.test(lengthRaw) ? 'long' : /short/.test(lengthRaw) ? 'short' : /medium/.test(lengthRaw) ? 'medium' : ''

  return {
    photoUsed: count > 0 || raw.photoUsed === true,
    photoCount: count,
    tone: clipAnalytics(details.tone || raw.tone, 80),
    length,
    imageStyle: clipAnalytics(details.imageStyle || raw.imageStyle, 120),
    keyDetails: clipAnalytics(details.keyDetails || raw.keyDetails, 2000),
    trafficChannel: allowedChannels.has(channel) ? channel : '',
    trafficSource: clipAnalytics(attribution?.source || attribution?.trafficSource),
    trafficMedium: clipAnalytics(attribution?.medium || attribution?.trafficMedium),
    trafficCampaign: clipAnalytics(attribution?.campaign || attribution?.trafficCampaign),
    trafficTerm: clipAnalytics(attribution?.term || attribution?.trafficTerm),
    trafficContent: clipAnalytics(attribution?.content || attribution?.trafficContent),
    referrerHost: clipAnalytics(attribution?.referrerHost, 120),
    landingPath: clipAnalytics(attribution?.landingPath, 240),
    hadGclid: attribution?.gclid === true || attribution?.hadGclid === true || raw.hadGclid === true,
  }
}

export const recordCreatedCard = async (env, { userId, phoneE164, record, replacesCardId, analytics }) => {
  if (!env.ACCOUNT_DB || !userId || !record?.id) {
    return
  }

  const db = env.ACCOUNT_DB
  await ensureAccountUser(env, { userId, phoneE164 })
  await ensureCardAnalyticsColumns(db)
  const [ownerId] = await resolveAccountUserIds(db, { userId, phoneE164 })
  const now = isoNow()
  const details = record.details || {}
  const stats = normalizeCardAnalytics(analytics || {}, details, analytics?.photoCount)
  const existing = await db.prepare('SELECT id, user_id FROM cards WHERE id = ?').bind(record.id).first()

  if (existing) {
    await db
      .prepare(
        `UPDATE cards
         SET updated_at = ?, recipient_name = ?, occasion = ?, sender_name = ?,
             photo_used = CASE WHEN ? = 1 OR COALESCE(photo_used, 0) = 1 THEN 1 ELSE COALESCE(photo_used, ?) END,
             photo_count = MAX(COALESCE(photo_count, 0), ?),
             tone = CASE WHEN ? != '' THEN ? ELSE tone END,
             length = CASE WHEN ? != '' THEN ? ELSE length END,
             image_style = CASE WHEN ? != '' THEN ? ELSE image_style END,
             key_details = CASE WHEN ? != '' THEN ? ELSE key_details END,
             traffic_channel = CASE WHEN COALESCE(traffic_channel, '') = '' AND ? != '' THEN ? ELSE traffic_channel END,
             traffic_source = CASE WHEN COALESCE(traffic_source, '') = '' AND ? != '' THEN ? ELSE traffic_source END,
             traffic_medium = CASE WHEN COALESCE(traffic_medium, '') = '' AND ? != '' THEN ? ELSE traffic_medium END,
             traffic_campaign = CASE WHEN COALESCE(traffic_campaign, '') = '' AND ? != '' THEN ? ELSE traffic_campaign END,
             traffic_term = CASE WHEN COALESCE(traffic_term, '') = '' AND ? != '' THEN ? ELSE traffic_term END,
             traffic_content = CASE WHEN COALESCE(traffic_content, '') = '' AND ? != '' THEN ? ELSE traffic_content END,
             referrer_host = CASE WHEN COALESCE(referrer_host, '') = '' AND ? != '' THEN ? ELSE referrer_host END,
             landing_path = CASE WHEN COALESCE(landing_path, '') = '' AND ? != '' THEN ? ELSE landing_path END,
             had_gclid = CASE WHEN ? = 1 OR COALESCE(had_gclid, 0) = 1 THEN 1 ELSE COALESCE(had_gclid, 0) END
         WHERE id = ?`,
      )
      .bind(
        now,
        details.recipientName || '',
        details.occasion || '',
        details.senderName || record.signature || '',
        stats.photoUsed ? 1 : 0,
        stats.photoUsed ? 1 : 0,
        stats.photoCount,
        stats.tone,
        stats.tone,
        stats.length,
        stats.length,
        stats.imageStyle,
        stats.imageStyle,
        stats.keyDetails,
        stats.keyDetails,
        stats.trafficChannel,
        stats.trafficChannel,
        stats.trafficSource,
        stats.trafficSource,
        stats.trafficMedium,
        stats.trafficMedium,
        stats.trafficCampaign,
        stats.trafficCampaign,
        stats.trafficTerm,
        stats.trafficTerm,
        stats.trafficContent,
        stats.trafficContent,
        stats.referrerHost,
        stats.referrerHost,
        stats.landingPath,
        stats.landingPath,
        stats.hadGclid ? 1 : 0,
        record.id,
      )
      .run()
  } else {
    await db
      .prepare(
        `INSERT INTO cards (
          id, user_id, created_at, updated_at, status, recipient_name, occasion, sender_name,
          photo_used, photo_count, tone, length, image_style, key_details,
          traffic_channel, traffic_source, traffic_medium, traffic_campaign, traffic_term, traffic_content,
          referrer_host, landing_path, had_gclid
         ) VALUES (?, ?, ?, ?, 'created', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        record.id,
        ownerId,
        record.createdAt || now,
        now,
        details.recipientName || '',
        details.occasion || '',
        details.senderName || record.signature || '',
        stats.photoUsed ? 1 : 0,
        stats.photoCount,
        stats.tone || null,
        stats.length || null,
        stats.imageStyle || null,
        stats.keyDetails || null,
        stats.trafficChannel || null,
        stats.trafficSource || null,
        stats.trafficMedium || null,
        stats.trafficCampaign || null,
        stats.trafficTerm || null,
        stats.trafficContent || null,
        stats.referrerHost || null,
        stats.landingPath || null,
        stats.hadGclid ? 1 : 0,
      )
      .run()
  }

  try {
    await ensureHiddenCardsTable(db)
    await db.prepare('DELETE FROM account_hidden_cards WHERE card_id = ?').bind(record.id).run()
  } catch {
    // Hidden-card cleanup is best effort.
  }

  const replaced = typeof replacesCardId === 'string' ? replacesCardId.trim() : ''
  if (replaced && replaced !== record.id && !(await cardHasActivity(db, replaced))) {
    const ownerIds = await resolveAccountUserIds(db, { userId, phoneE164 })
    for (const id of ownerIds) {
      await db.prepare(`DELETE FROM cards WHERE id = ? AND user_id = ? AND status = 'created'`).bind(replaced, id).run()
    }
  }
}

export const userCanAccessCard = async (env, { userId, phoneE164, cardId }) => {
  if (!env.ACCOUNT_DB || !cardId) {
    return false
  }
  const db = env.ACCOUNT_DB
  const ownerIds = await resolveAccountUserIds(db, { userId, phoneE164 })
  for (const id of ownerIds) {
    const card = await db.prepare('SELECT 1 AS n FROM cards WHERE id = ? AND user_id = ?').bind(cardId, id).first()
    if (card) return true
    const delivery = await db
      .prepare('SELECT 1 AS n FROM deliveries WHERE card_id = ? AND user_id = ? LIMIT 1')
      .bind(cardId, id)
      .first()
    if (delivery) return true
    try {
      const print = await db
        .prepare('SELECT 1 AS n FROM print_orders WHERE card_id = ? AND user_id = ? LIMIT 1')
        .bind(cardId, id)
        .first()
      if (print) return true
    } catch {
      // print_orders may not exist yet.
    }
  }
  return false
}

export const hideAccountCards = async (env, { userId, phoneE164, cardIds }) => {
  if (!env.ACCOUNT_DB || !cardIds?.length) {
    return 0
  }
  const db = env.ACCOUNT_DB
  await ensureHiddenCardsTable(db)
  const [ownerId] = await resolveAccountUserIds(db, { userId, phoneE164 })
  const now = isoNow()
  await db.batch(
    cardIds.map((cardId) =>
      db
        .prepare('INSERT OR REPLACE INTO account_hidden_cards (user_id, card_id, hidden_at) VALUES (?, ?, ?)')
        .bind(ownerId, cardId, now),
    ),
  )
  return cardIds.length
}

let scheduledSendsTableReady = false

export const ensureScheduledSendsTable = async (db) => {
  if (!db || scheduledSendsTableReady) {
    return
  }
  await db
    .prepare(
      `CREATE TABLE IF NOT EXISTS scheduled_sends (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        phone_e164 TEXT,
        card_id TEXT NOT NULL,
        method TEXT NOT NULL,
        destinations_json TEXT NOT NULL,
        sender_copy_email TEXT,
        send_at TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'scheduled',
        credits_charged INTEGER NOT NULL DEFAULT 0,
        attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT,
        claimed_at TEXT,
        sent_at TEXT,
        results_json TEXT,
        recipient_name TEXT,
        occasion TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`,
    )
    .run()
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_scheduled_sends_due ON scheduled_sends (status, send_at)').run()
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_scheduled_sends_user ON scheduled_sends (user_id, send_at)').run()
  scheduledSendsTableReady = true
}

const changedRows = (result) => Number(result?.meta?.changes ?? result?.changes ?? 0)

const parseJsonList = (raw) => {
  try {
    const parsed = JSON.parse(raw || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export const mapScheduledSend = (row) => ({
  id: row.id,
  userId: row.user_id,
  phoneE164: row.phone_e164 || '',
  cardId: row.card_id,
  method: row.method,
  destinations: parseJsonList(row.destinations_json),
  senderCopyEmail: row.sender_copy_email || '',
  sendAt: row.send_at,
  status: row.status,
  creditsCharged: Number(row.credits_charged) || 0,
  attempts: Number(row.attempts) || 0,
  lastError: row.last_error || '',
  sentAt: row.sent_at || null,
  results: parseJsonList(row.results_json),
  recipientName: row.recipient_name || '',
  occasion: row.occasion || '',
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

/** Charges the send cost now and stores the send. Returns { scheduledSend, creditBalance } or { error }. */
export const createScheduledSend = async (
  env,
  { userId, phoneE164, cardId, method, destinations, senderCopyEmail, sendAt, creditCost, recipientName, occasion },
) => {
  if (!env.ACCOUNT_DB || !userId) {
    return { error: 'Account storage is not configured.' }
  }
  const db = env.ACCOUNT_DB
  await ensureScheduledSendsTable(db)
  await ensureAccountUser(env, { userId, phoneE164 })
  const user = await getUserById(db, userId)
  const balance = Number(user?.credit_balance) || 0
  if (balance < creditCost) {
    return { error: `You need ${creditCost} credits to schedule this card. You currently have ${balance}.`, code: 'credits' }
  }

  const creditBalance = await applyCreditChange(env, {
    userId,
    phoneE164,
    delta: -creditCost,
    reason: 'card_send_scheduled',
    kind: 'adjustment',
  })
  if (creditBalance === null) {
    const latest = Number((await getUserById(db, userId))?.credit_balance) || 0
    return { error: `You need ${creditCost} credits to schedule this card. You currently have ${latest}.`, code: 'credits' }
  }
  const id = crypto.randomUUID()
  const now = isoNow()
  try {
    await db
      .prepare(
        `INSERT INTO scheduled_sends (
          id, user_id, phone_e164, card_id, method, destinations_json, sender_copy_email, send_at, status,
          credits_charged, recipient_name, occasion, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        userId,
        phoneE164 || null,
        cardId,
        method,
        JSON.stringify(destinations),
        senderCopyEmail || null,
        sendAt,
        creditCost,
        recipientName || '',
        occasion || '',
        now,
        now,
      )
      .run()
  } catch (error) {
    await applyCreditChange(env, { userId, phoneE164, delta: creditCost, reason: 'card_send_scheduled_refund', kind: 'adjustment' })
    throw error
  }
  const row = await db.prepare('SELECT * FROM scheduled_sends WHERE id = ?').bind(id).first()
  return { scheduledSend: mapScheduledSend(row), creditBalance }
}

export const listScheduledSends = async (env, userId) => {
  if (!env.ACCOUNT_DB || !userId) {
    return []
  }
  await ensureScheduledSendsTable(env.ACCOUNT_DB)
  const recentFailedSince = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
  const rows = await env.ACCOUNT_DB.prepare(
    `SELECT * FROM scheduled_sends
     WHERE user_id = ? AND (status IN ('scheduled', 'sending') OR (status = 'failed' AND updated_at >= ?))
     ORDER BY send_at
     LIMIT 50`,
  )
    .bind(userId, recentFailedSince)
    .all()
  return (rows.results || []).map(mapScheduledSend)
}

export const getScheduledSend = async (env, id) => {
  if (!env.ACCOUNT_DB || !id) {
    return null
  }
  await ensureScheduledSendsTable(env.ACCOUNT_DB)
  const row = await env.ACCOUNT_DB.prepare('SELECT * FROM scheduled_sends WHERE id = ?').bind(id).first()
  return row ? mapScheduledSend(row) : null
}

/** Cancels a send that hasn't started and refunds its credits. Only one caller can win the status change. */
export const cancelScheduledSend = async (env, { userId, phoneE164, id }) => {
  if (!env.ACCOUNT_DB || !userId || !id) {
    return { canceled: false }
  }
  await ensureScheduledSendsTable(env.ACCOUNT_DB)
  const row = await env.ACCOUNT_DB.prepare('SELECT * FROM scheduled_sends WHERE id = ? AND user_id = ?').bind(id, userId).first()
  if (!row) {
    return { canceled: false, reason: 'not_found' }
  }
  const result = await env.ACCOUNT_DB.prepare(
    `UPDATE scheduled_sends SET status = 'canceled', updated_at = ? WHERE id = ? AND user_id = ? AND status = 'scheduled'`,
  )
    .bind(isoNow(), id, userId)
    .run()
  if (changedRows(result) !== 1) {
    return { canceled: false, reason: row.status === 'scheduled' ? 'busy' : row.status }
  }
  const credits = Number(row.credits_charged) || 0
  const creditBalance =
    credits > 0
      ? await applyCreditChange(env, { userId, phoneE164, delta: credits, reason: 'card_send_scheduled_refund', kind: 'adjustment' })
      : null
  return { canceled: true, refunded: credits, creditBalance }
}

export const rescheduleScheduledSend = async (env, { userId, id, sendAt }) => {
  if (!env.ACCOUNT_DB || !userId || !id) {
    return null
  }
  await ensureScheduledSendsTable(env.ACCOUNT_DB)
  const result = await env.ACCOUNT_DB.prepare(
    `UPDATE scheduled_sends SET send_at = ?, attempts = 0, last_error = NULL, updated_at = ?
     WHERE id = ? AND user_id = ? AND status = 'scheduled'`,
  )
    .bind(sendAt, isoNow(), id, userId)
    .run()
  return changedRows(result) === 1 ? getScheduledSend(env, id) : null
}

/** Atomically moves due sends from 'scheduled' to 'sending'; a send is only returned to the caller that claimed it. */
export const claimDueScheduledSends = async (env, { now = isoNow(), limit = 20, staleBefore } = {}) => {
  if (!env.ACCOUNT_DB) {
    return []
  }
  const db = env.ACCOUNT_DB
  await ensureScheduledSendsTable(db)
  if (staleBefore) {
    // A worker that died mid-send leaves the row in 'sending'. If any recipient was recorded, treat it as sent;
    // otherwise put it back so the next run retries it.
    const stale = await db
      .prepare(`SELECT * FROM scheduled_sends WHERE status = 'sending' AND claimed_at < ? LIMIT 20`)
      .bind(staleBefore)
      .all()
    for (const row of stale.results || []) {
      const delivered = await db
        .prepare(
          `SELECT COUNT(*) AS n FROM deliveries
           WHERE card_id = ? AND user_id = ? AND is_sender_copy = 0 AND status = 'sent' AND created_at >= ?`,
        )
        .bind(row.card_id, row.user_id, row.claimed_at)
        .first()
      await db
        .prepare(
          `UPDATE scheduled_sends SET status = ?, updated_at = ?, sent_at = CASE WHEN ? = 'sent' THEN ? ELSE sent_at END
           WHERE id = ? AND status = 'sending'`,
        )
        .bind(Number(delivered?.n) > 0 ? 'sent' : 'scheduled', now, Number(delivered?.n) > 0 ? 'sent' : '', now, row.id)
        .run()
    }
  }
  const due = await db
    .prepare(`SELECT id FROM scheduled_sends WHERE status = 'scheduled' AND send_at <= ? ORDER BY send_at LIMIT ?`)
    .bind(now, limit)
    .all()
  const claimed = []
  for (const { id } of due.results || []) {
    const result = await db
      .prepare(
        `UPDATE scheduled_sends SET status = 'sending', claimed_at = ?, attempts = attempts + 1, updated_at = ?
         WHERE id = ? AND status = 'scheduled' AND send_at <= ?`,
      )
      .bind(now, now, id, now)
      .run()
    if (changedRows(result) === 1) {
      claimed.push(await getScheduledSend(env, id))
    }
  }
  return claimed.filter(Boolean)
}

export const finishScheduledSend = async (env, { id, status, results, error, retryAt, refund }) => {
  if (!env.ACCOUNT_DB || !id) {
    return null
  }
  const now = isoNow()
  await env.ACCOUNT_DB.prepare(
    `UPDATE scheduled_sends
     SET status = ?, updated_at = ?, last_error = ?, results_json = COALESCE(?, results_json),
         send_at = COALESCE(?, send_at), sent_at = CASE WHEN ? = 'sent' THEN ? ELSE sent_at END
     WHERE id = ? AND status = 'sending'`,
  )
    .bind(status, now, error ? String(error).slice(0, 300) : null, results ? JSON.stringify(results) : null, retryAt || null, status, now, id)
    .run()
  if (refund?.credits > 0 && refund.userId) {
    return applyCreditChange(env, {
      userId: refund.userId,
      phoneE164: refund.phoneE164,
      delta: refund.credits,
      reason: 'card_send_scheduled_refund',
      kind: 'adjustment',
    })
  }
  return null
}

