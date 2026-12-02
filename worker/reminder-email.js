const ASSET_BASE = 'https://www.card-genie.com'
const MAILING = 'Card Genie by Greeting Card Universe · 154 East Prospect Avenue, Suite B · Danville, CA 94526'
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

const files = {
  birthday: ['grandma-80th-watercolor.jpg', 'nephew-6th-storybook.jpg', 'best-friend-30th-poster.jpg', 'dad-50th-comic.jpg', 'mom-birthday-pencil.jpg', 'coworker-birthday-collage.jpg'],
  anniversary: ['wife-10th-watercolor.jpg', 'boyfriend-1st-comic.jpg', 'husband-25th-poster.jpg', 'parents-40th-vintage.jpg', 'grandparents-50th-papercut.jpg', 'partner-5th-claymation.jpg'],
  congratulations: ['engagement-watercolor.jpg', 'new-job-editorial.jpg', 'promotion-collage.jpg', 'marathon-poster.jpg', 'new-home-claymation.jpg', 'citizenship-vector.jpg'],
  sympathy: ['father-loss-watercolor.jpg', 'friend-loss-editorial.jpg', 'mother-loss-vintage.jpg', 'grandmother-loss-papercut.jpg', 'pet-loss-pencil.jpg', 'colleague-loss-vector.jpg'],
  graduation: ['college-grad-watercolor.jpg', 'kindergarten-grad-storybook.jpg', 'grad-travel-poster.jpg', 'high-school-grad-comic.jpg', 'law-school-grad-editorial.jpg', 'career-change-grad-3d.jpg'],
  retirement: ['teacher-retire-watercolor.jpg', 'golf-retire-comic.jpg', 'rv-retire-poster.jpg', 'pilot-retire-editorial.jpg', 'boss-retire-collage.jpg', 'trains-retire-pencil.jpg'],
  'thank-you': ['teacher-thanks-storybook.jpg', 'nurse-thanks-editorial.jpg', 'host-thanksgiving-collage.jpg', 'mentor-thanks-vector.jpg', 'neighbor-fence-claymation.jpg', 'babysitter-thanks-3d.jpg'],
  wedding: ['vineyard-wedding-watercolor.jpg', 'beach-wedding-poster.jpg', 'rustic-wedding-papercut.jpg', 'second-wedding-vintage.jpg', 'two-grooms-editorial.jpg', 'courthouse-wedding-vector.jpg'],
  'get-well': ['grandpa-chess-watercolor.jpg', 'kid-tonsils-storybook.jpg', 'runner-get-well-poster.jpg', 'friend-knee-comic.jpg', 'mom-get-well-pencil.jpg', 'coworker-get-well-vector.jpg'],
  christmas: ['cabin-christmas-watercolor.jpg', 'kids-snowman-storybook.jpg', 'vintage-santa.jpg', 'ornaments-mom-pencil.jpg', 'family-pajamas-3d.jpg', 'office-christmas-vector.jpg'],
  'valentines-day': ['wife-valentine-watercolor.jpg', 'kids-valentine-storybook.jpg', 'girlfriend-valentine-poster.jpg', 'husband-valentine-comic.jpg', 'long-distance-papercut.jpg', 'galentine-3d.jpg'],
  'mothers-day': ['mom-pottery-watercolor.jpg', 'grandma-mothers-day-pencil.jpg', 'mom-travel-poster.jpg', 'mom-lasagna-comic.jpg', 'stepmom-editorial.jpg', 'new-mom-nursery.jpg'],
  'fathers-day': ['dad-workshop-pencil.jpg', 'dad-fishing-poster.jpg', 'dad-air-guitar-comic.jpg', 'grandpa-fathers-day-vintage.jpg', 'stepdad-editorial.jpg', 'new-dad-3d.jpg'],
  'new-baby': ['adoption-watercolor.jpg', 'baby-boy-storybook.jpg', 'baby-with-dog-pencil.jpg', 'grandbaby-vintage.jpg', 'baby-girl-nursery.jpg', 'twins-claymation.jpg'],
  invitations: ['baby-shower-invite-watercolor.jpg', 'kids-birthday-invite-storybook.jpg', 'graduation-party-invite-poster.jpg', 'save-the-date-paper-cut.jpg', 'holiday-party-invite-collage.jpg', 'retirement-party-invite-editorial.jpg'],
}

const galleries = {
  birthday: { folder: 'birthday-cards', caption: 'A few birthday cards', files: files.birthday },
  anniversary: { folder: 'anniversary-cards', caption: 'A few anniversary cards', files: files.anniversary },
  congratulations: { folder: 'congratulations-cards', caption: 'A few celebration cards', files: files.congratulations },
  sympathy: { folder: 'sympathy-cards', caption: 'A few sympathy cards', files: files.sympathy },
  graduation: { folder: 'graduation-cards', caption: 'A few graduation cards', files: files.graduation },
  retirement: { folder: 'retirement-cards', caption: 'A few retirement cards', files: files.retirement },
  'thank-you': { folder: 'thank-you-cards', caption: 'A few thank-you cards', files: files['thank-you'] },
  wedding: { folder: 'wedding-cards', caption: 'A few wedding cards', files: files.wedding },
  'get-well': { folder: 'get-well-cards', caption: 'A few get-well cards', files: files['get-well'] },
  christmas: { folder: 'christmas-cards', caption: 'A few Christmas cards', files: files.christmas },
  'valentines-day': { folder: 'valentines-day-cards', caption: 'A few Valentine cards', files: files['valentines-day'] },
  'mothers-day': { folder: 'mothers-day-cards', caption: 'A few Mother’s Day cards', files: files['mothers-day'] },
  'fathers-day': { folder: 'fathers-day-cards', caption: 'A few Father’s Day cards', files: files['fathers-day'] },
  'new-baby': { folder: 'new-baby-cards', caption: 'A few new-baby cards', files: files['new-baby'] },
  invitations: { folder: 'invitations', caption: 'A few invitations', files: files.invitations },
}

const matchers = [
  [/work anniversary|new job|promotion|congrat/, 'congratulations'],
  [/mother/, 'mothers-day'],
  [/father/, 'fathers-day'],
  [/valentine/, 'valentines-day'],
  [/christmas|hanukkah|happy holidays|new year/, 'christmas'],
  [/wedding|engagement/, 'wedding'],
  [/invitation|invite|save the date/, 'invitations'],
  [/baby/, 'new-baby'],
  [/sympathy|condolence/, 'sympathy'],
  [/graduation|\bgrad\b/, 'graduation'],
  [/retirement|retire/, 'retirement'],
  [/thank/, 'thank-you'],
  [/get well|feel better/, 'get-well'],
  [/anniversary/, 'anniversary'],
  [/birthday|\bbday\b/, 'birthday'],
]

const esc = (value) => String(value || '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')

const occasionName = (reminder) => String(reminder?.occasion || 'reminder').trim() || 'reminder'

export const birthdayAge = (reminder, eventYear) => {
  if (!/^birthday$/i.test(occasionName(reminder)) || !reminder?.year) return 0
  const age = Number(eventYear) - Number(reminder.year)
  return age >= 1 && age <= 110 ? age : 0
}

export const reminderWhen = (offset) => (offset === 0 ? 'today' : offset === 1 ? 'tomorrow' : `in ${offset} days`)

export const samplesForOccasion = (occasion) => {
  const text = String(occasion || '').toLowerCase()
  const id = matchers.find(([pattern]) => pattern.test(text))?.[1] || 'birthday'
  return galleries[id]
}

const shortName = (name) => {
  const trimmed = String(name || '').trim()
  if (!trimmed) return 'them'
  if (trimmed.includes('&')) return trimmed
  return trimmed.split(/\s+/)[0]
}

const styleWord = (file) => {
  const found = String(file).match(/watercolor|storybook|poster|comic|pencil|collage|editorial|vintage|papercut|paper-cut|claymation|vector/)
  if (found) return found[0].replace('paper-cut', 'paper-cut').replace('-', ' ')
  if (/3d/.test(file)) return '3D'
  return 'sample'
}

const monthDay = (month, day) => {
  const label = MONTHS[Number(month) - 1] || ''
  return label && day ? `${label} ${Number(day)}` : ''
}

export const buildReminderEmail = ({ reminder, offset, eventYear, link, stop, assetBase = ASSET_BASE }) => {
  const name = String(reminder?.name || 'Someone').trim() || 'Someone'
  const occasion = occasionName(reminder)
  const lower = occasion.toLowerCase()
  const when = reminderWhen(offset)
  const age = birthdayAge(reminder, eventYear)
  const first = shortName(name)
  const date = monthDay(reminder?.month, reminder?.day)
  const sympathy = /sympathy|condolence/i.test(occasion)
  const gallery = samplesForOccasion(occasion)
  const origin = String(assetBase || ASSET_BASE).replace(/\/$/, '')
  const samples = gallery.files.slice(0, 6).map((file) => ({
    src: `${origin}/${gallery.folder}/img/${file}`,
    alt: `${styleWord(file)} ${gallery.caption.replace(/^A few /i, '').replace(/s$/, '')}`,
  }))
  const subject = age ? `${name} turns ${age} ${when}` : `${name}'s ${lower} is ${when}`
  const headline = subject
  const detail = sympathy
    ? `${date ? `${date}. ` : ''}A short card can say you’re thinking of ${first}.`
    : `${date ? `${date}. ` : ''}Make ${first} a ${lower} card. It takes a minute, and ${first}’s name is already filled in.`
  const article = /^[aeiou]/i.test(lower) ? 'an' : 'a'
  const buttonText = sympathy ? 'Make a sympathy card' : `Make ${first} ${article} ${lower} card`
  const text = [
    `${headline}.`,
    '',
    detail,
    '',
    `${buttonText}: ${link}`,
    '',
    gallery.caption,
    ...samples.map((sample) => sample.src),
    '',
    stop ? `Stop these emails: ${stop}` : 'You can turn these off in your Card Genie account.',
    '',
    MAILING,
  ].join('\n')
  const rowHtml = [0, 1].map((row) => `<tr>${samples.slice(row * 3, row * 3 + 3).map((sample) => `<td width="33%" valign="top" style="padding:6px;"><a href="${esc(link)}" style="text-decoration:none;"><img src="${esc(sample.src)}" width="168" alt="${esc(sample.alt)}" style="width:100%;max-width:168px;height:auto;border:0;border-radius:12px;display:block;"></a></td>`).join('')}</tr>`).join('')
  const html = `<div style="margin:0;padding:24px 12px;background:#f4efe8;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:18px;border-collapse:separate;"><tr><td style="padding:28px 28px 6px;font-family:Georgia,'Times New Roman',serif;font-size:26px;line-height:1.3;color:#24312b;">${esc(headline)}</td></tr><tr><td style="padding:8px 28px 18px;font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#3d4a43;">${esc(detail)}</td></tr><tr><td style="padding:0 28px 22px;"><a href="${esc(link)}" style="display:inline-block;padding:14px 22px;background:#f59e33;color:#ffffff;text-decoration:none;border-radius:12px;font-family:Arial,sans-serif;font-size:16px;font-weight:700;">${esc(buttonText)}</a></td></tr><tr><td style="padding:0 28px 4px;font-family:Arial,sans-serif;font-size:13px;letter-spacing:0.04em;text-transform:uppercase;color:#68756b;">${esc(gallery.caption)}</td></tr><tr><td style="padding:4px 18px 18px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;">${rowHtml}</table></td></tr><tr><td style="padding:4px 28px 8px;font-family:Arial,sans-serif;font-size:14px;line-height:1.5;">${stop ? `<a href="${esc(stop)}" style="color:#68756b;">Stop these emails</a>` : '<span style="color:#68756b;">You can turn these off in your Card Genie account.</span>'}</td></tr><tr><td style="padding:0 28px 26px;font-family:Arial,sans-serif;font-size:12px;line-height:1.5;color:#8a948c;">Card Genie by Greeting Card Universe<br>154 East Prospect Avenue, Suite B · Danville, CA 94526</td></tr></table></div>`
  return { subject, text, html, samples }
}

export const MAILING_ADDRESS = MAILING
