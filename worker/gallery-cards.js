// Cover gallery duplicate rule. Same recipient, occasion, sender, and inside message
// are one card: keep the newest. A card that was sent or printed stays, and the
// extra unsent copies of it are hidden. Rows are newest first.

export const galleryDuplicateKey = (row, record) => {
  if (!record?.card) return `id:${row.id}`
  const recipientName = String(record.details?.recipientName || row.recipient_name || '').trim()
  const occasion = String(record.details?.occasion || row.occasion || '').trim()
  const senderName = String(record.details?.senderName || row.sender_name || '').trim()
  const message = String(record.card.message || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240)
  return [recipientName, occasion, senderName, message].map((part) => part.toLowerCase()).join('|')
}

export const selectVisibleGalleryCards = (rows) => {
  const groups = new Map()
  for (const row of rows) {
    const key = row.groupKey || `id:${row.id}`
    const members = groups.get(key)
    if (members) members.push(row)
    else groups.set(key, [row])
  }
  const keep = new Set()
  for (const members of groups.values()) {
    const wentOut = members.filter((row) => row.wentOut)
    if (wentOut.length) {
      for (const row of wentOut) keep.add(row.id)
    } else if (members[0]) {
      keep.add(members[0].id)
    }
  }
  return rows.filter((row) => keep.has(row.id))
}
