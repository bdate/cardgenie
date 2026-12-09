// Shared send-card controls. Card Genie imports this module. The GCU card page
// inlines the same file, so a wording or method change here shows up in both
// once each place is deployed. Mail stays in the list for Card Genie; the GCU
// page asks for the list without it.

export const DELIVERY_METHODS = [
  { id: 'email', label: 'Email' },
  { id: 'text', label: 'Text' },
  { id: 'list', label: 'List' },
  { id: 'mail', label: 'Mail' },
]

export const deliveryMethods = ({ includeMail = true } = {}) =>
  DELIVERY_METHODS.filter((method) => includeMail || method.id !== 'mail')

export const SEND_PANEL_COPY = {
  kicker: 'Send this card',
  readyKicker: 'Ready to send this card',
  addRecipient: 'Add another recipient',
  removeRecipient: 'Remove',
  sendCopy: 'Send me a copy',
  copyEmailLabel: 'Your email for a copy',
  copyEmailPlaceholder: 'your-email@example.com',
  sendNow: 'Send now',
  sendLater: 'Send later',
  recipientEmail: 'Recipient email',
  recipientPhone: 'Recipient phone number',
  emailPlaceholder: 'jamie@example.com',
  phonePlaceholder: '(925) 555-1234',
  listNote: 'Saved lists are sent from Card Genie.',
  listLink: 'Open your lists',
}

export const normalizeCardMessage = (value) =>
  String(value || '')
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .join('\n')
    .trim()

// Cover lines compare exactly with the card’s original wording. The inside
// message compares the same way the editor decides it is still the original.
export const unchangedDefaultLines = ({ cover = [], inside = null } = {}) => {
  const lines = []
  for (const item of cover) {
    const original = String(item.original ?? '')
    if (!original) continue
    if (String(item.current ?? '') === original) {
      lines.push({ label: item.label || 'Cover', text: original, kind: item.kind || 'cover', index: item.index })
    }
  }
  if (inside && String(inside.original || '').trim()) {
    const original = normalizeCardMessage(inside.original)
    if (normalizeCardMessage(inside.current) === original) {
      lines.push({ label: inside.label || 'Inside', text: original, kind: 'inside' })
    }
  }
  return lines
}

const escAttr = (esc, value) => esc(String(value ?? ''))

export const deliveryPanelHtml = ({ includeMail = false, appUrl = '', esc = (value) => value } = {}) => {
  const methods = deliveryMethods({ includeMail })
  const radios = methods
    .map(
      (method) =>
        `<button type="button" role="radio" data-method="${escAttr(esc, method.id)}">${escAttr(esc, method.label)}</button>`,
    )
    .join('')
  const listHref = `${String(appUrl || '').replace(/\/$/, '')}/?account=1`
  return `<span class="delivery-kicker" id="sendTitle">${escAttr(esc, SEND_PANEL_COPY.kicker)}</span>
    <div class="mode-toggle delivery-methods choice-radios" role="radiogroup" aria-label="Delivery method">${radios}</div>
    <div data-delivery-direct>
      <div class="send-row">
        <label><span>To <small>(their name, optional)</small></span><input id="sendTo" maxlength="40" autocomplete="off" placeholder="Jamie"></label>
        <label><span>From <small>(your name)</small></span><input id="sendFrom" maxlength="40" autocomplete="name" placeholder="Alex"></label>
      </div>
      <div id="recipientList"></div>
      <button type="button" class="text-action-link delivery-add-recipient" data-add-recipient>${escAttr(esc, SEND_PANEL_COPY.addRecipient)}</button>
      <label class="sender-copy">
        <input type="checkbox" id="sendCopy">
        <span>${escAttr(esc, SEND_PANEL_COPY.sendCopy)}</span>
      </label>
      <label data-copy-field hidden>
        <span>${escAttr(esc, SEND_PANEL_COPY.copyEmailLabel)}</span>
        <input id="sendCopyEmail" type="email" inputmode="email" autocomplete="email" placeholder="${escAttr(esc, SEND_PANEL_COPY.copyEmailPlaceholder)}">
      </label>
      <label class="sms-consent" hidden>
        <input type="checkbox" id="sendConsent">
        <span>OK to text them this card — one message, no marketing. Msg &amp; data rates may apply. Reply STOP to opt out, HELP for help.
          <span class="sms-consent-links"><a href="${escAttr(esc, appUrl)}/privacy/index.html" target="_blank" rel="noopener">Privacy</a> · <a href="${escAttr(esc, appUrl)}/terms/index.html" target="_blank" rel="noopener">Terms</a></span>
        </span>
      </label>
      <div class="send-timing">
        <div class="mode-toggle choice-radios send-timing-toggle" role="radiogroup" aria-label="When to send">
          <button type="button" role="radio" data-timing="now">${escAttr(esc, SEND_PANEL_COPY.sendNow)}</button>
          <button type="button" role="radio" data-timing="later">${escAttr(esc, SEND_PANEL_COPY.sendLater)}</button>
        </div>
        <div class="send-later-fields" id="sendLaterFields" hidden>
          <label>Date <input id="sendDate" type="date"></label>
          <label>Time <input id="sendTime" type="time" step="300"></label>
          <p class="field-help send-later-help" id="sendLaterHelp"></p>
        </div>
      </div>
    </div>
    <div data-delivery-list hidden>
      <p class="send-sub">${escAttr(esc, SEND_PANEL_COPY.listNote)} <a href="${escAttr(esc, listHref)}">Open your lists</a></p>
    </div>`
}

export const defaultTextWarningHtml = (lines, esc = (value) => value) => {
  const items = lines
    .map(
      (line) =>
        `<li><span class="default-warn-where">${escAttr(esc, line.label)}</span><span class="default-warn-text">${escAttr(esc, line.text)}</span></li>`,
    )
    .join('')
  return `<div class="default-warn" role="alertdialog" aria-labelledby="defaultWarnTitle">
      <p id="defaultWarnTitle" class="default-warn-title">Keep the default text?</p>
      <p>You haven’t changed this wording. Send the card with it?</p>
      <ul>${items}</ul>
      <div class="default-warn-actions">
        <button type="button" class="send-secondary" id="defaultWarnChange">Change it</button>
        <button type="button" class="send-submit" id="defaultWarnKeep">Keep this text</button>
      </div>
    </div>`
}

const panel = {
  DELIVERY_METHODS,
  deliveryMethods,
  SEND_PANEL_COPY,
  normalizeCardMessage,
  unchangedDefaultLines,
  deliveryPanelHtml,
  defaultTextWarningHtml,
}
globalThis.SendCardPanel = panel
