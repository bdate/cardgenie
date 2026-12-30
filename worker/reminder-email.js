const ASSET_BASE = 'https://www.card-genie.com'
const MAILING = 'Card Genie by GreetingCardUniverse.com · 154 East Prospect Avenue, Suite B · Danville, CA 94526'
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

const files = {
  birthday: [
    'grandma-80th-watercolor.jpg', 'nephew-6th-storybook.jpg', 'best-friend-30th-poster.jpg', 'dad-50th-comic.jpg', 'mom-birthday-pencil.jpg', 'coworker-birthday-collage.jpg',
    'toddler-first-storybook.jpg', 'teen-girl-watercolor.jpg', 'young-man-poster.jpg', 'woman-forties-editorial.jpg', 'older-man-pencil.jpg', 'elder-woman-vintage.jpg',
    'cake-candles-watercolor.jpg', 'balloons-vector.jpg', 'gifts-collage.jpg', 'flowers-cake-papercut.jpg',
    'cupcakes-watercolor.jpg', 'party-hats-comic.jpg', 'sundae-storybook.jpg', 'donuts-vector.jpg', 'picnic-claymation.jpg',
    'blonde-woman-twenties-watercolor.jpg', 'blonde-man-thirties-poster.jpg', 'woman-twenties-comic.jpg', 'man-twenties-pencil.jpg', 'woman-thirties-vintage.jpg',
    'white-man-thirties-editorial.jpg', 'black-woman-twenties-watercolor.jpg', 'white-girl-nine-storybook.jpg',
    'black-boy-toddler-storybook.jpg', 'white-boy-five-comic.jpg', 'black-girl-eight-watercolor.jpg', 'teen-boy-poster.jpg',
    'man-forties-editorial.jpg', 'woman-fifties-watercolor.jpg', 'woman-sixties-pencil.jpg', 'man-sixties-vintage.jpg',
    'white-girl-toddler-claymation.jpg', 'girl-eleven-editorial.jpg', 'boy-nine-pencil.jpg',
    'woman-late-fifties-watercolor.jpg', 'woman-sixty-editorial.jpg', 'woman-early-sixties-pencil.jpg',
    'woman-seventy-vintage.jpg', 'woman-late-seventies-watercolor.jpg', 'woman-eighties-pencil.jpg',
    'man-late-fifties-comic.jpg', 'man-early-sixties-watercolor.jpg', 'man-seventy-poster.jpg',
    'man-late-seventies-vintage.jpg', 'man-eighties-pencil.jpg', 'man-mid-eighties-watercolor.jpg',
    'teen-girl-sixteen-watercolor.jpg', 'teen-girl-fifteen-comic.jpg', 'teen-girl-seventeen-poster.jpg',
    'teen-boy-fifteen-watercolor.jpg', 'teen-boy-seventeen-comic.jpg',
    'white-boy-toddler-storybook.jpg', 'black-girl-toddler-claymation.jpg', 'white-girl-five-storybook.jpg',
    'black-boy-six-comic.jpg', 'boy-eleven-pencil.jpg',
    'woman-mid-thirties-watercolor.jpg', 'woman-late-thirties-editorial.jpg',
    'man-mid-thirties-comic.jpg', 'man-late-thirties-poster.jpg',
    'woman-mid-forties-watercolor.jpg', 'woman-late-forties-vintage.jpg',
    'man-mid-forties-editorial.jpg', 'man-late-forties-comic.jpg',
    'woman-early-fifties-watercolor.jpg', 'man-early-fifties-pencil.jpg',
    'late-fifties-still-life-watercolor.jpg', 'eightieth-still-life-vintage.jpg',
    'fiftieth-dad-still-life-watercolor.jpg', 'eightieth-man-still-life-vintage.jpg',
    'eightieth-garden-still-life-watercolor.jpg', 'latina-girl-toddler-storybook.jpg',
    'white-boy-six-watercolor.jpg', 'boy-sixth-still-life-comic.jpg',
    'toddler-second-still-life-storybook.jpg', 'teen-sixteenth-still-life-poster.jpg',
    'late-fifties-garden-still-life-watercolor.jpg', 'black-girl-ten-comic.jpg',
    'teen-boy-sixteen-poster.jpg', 'blonde-boy-sixteen-watercolor.jpg', 'white-girl-eleven-editorial.jpg', 'man-fifty-one-watercolor.jpg',
    'woman-fifty-nine-watercolor.jpg', 'woman-fifty-eight-editorial.jpg',
    'late-fifties-books-still-life-watercolor.jpg', 'white-girl-nine-watercolor.jpg',
    'ninth-still-life-storybook.jpg', 'woman-twenty-six-poster.jpg',
    'woman-forty-five-watercolor.jpg', 'man-sixty-two-watercolor.jpg',
    'sixties-man-still-life-vintage.jpg', 'woman-seventy-two-pencil.jpg',
    'seventieth-still-life-watercolor.jpg', 'seventieth-garden-still-life-vintage.jpg',
    'man-eighty-watercolor.jpg', 'eightieth-man-chess-still-life-vintage.jpg',
    'fiftieth-dad-grill-still-life-watercolor.jpg', 'black-boy-nine-comic.jpg',
    'toddler-boy-second-still-life-storybook.jpg', 'woman-late-fifties-vintage.jpg',
    'woman-seventy-one-editorial.jpg', 'woman-sixty-five-watercolor.jpg',
    'woman-sixty-four-editorial.jpg', 'mid-sixties-still-life-watercolor.jpg',
    'seventieth-man-still-life-vintage.jpg', 'mid-sixties-tea-still-life-vintage.jpg',
    'mid-forties-still-life-watercolor.jpg', 'mid-forties-garden-still-life-vintage.jpg',
    'woman-seventy-three-watercolor.jpg', 'early-sixties-man-still-life-watercolor.jpg',
    'woman-forty-four-editorial.jpg',
  ],
  anniversary: [
    'wife-10th-watercolor.jpg', 'boyfriend-1st-comic.jpg', 'husband-25th-poster.jpg', 'parents-40th-vintage.jpg', 'grandparents-50th-papercut.jpg', 'partner-5th-claymation.jpg',
    'young-couple-watercolor.jpg', 'older-couple-vintage.jpg', 'two-women-editorial.jpg', 'two-men-poster.jpg', 'couple-comic.jpg',
    'rings-watercolor.jpg', 'glasses-vector.jpg', 'roses-papercut.jpg', 'candle-table-pencil.jpg', 'hearts-claymation.jpg',
    'white-couple-twenties-watercolor.jpg', 'white-couple-thirties-comic.jpg', 'white-couple-forties-editorial.jpg', 'white-couple-fifties-vintage.jpg',
    'champagne-picnic-watercolor.jpg', 'love-letter-pencil.jpg', 'heart-lock-vector.jpg', 'tea-strawberries-papercut.jpg',
    'white-couple-forties-watercolor.jpg', 'mixed-couple-fifties-watercolor.jpg', 'mixed-couple-sixties-vintage.jpg',
  ],
  congratulations: ['engagement-watercolor.jpg', 'new-job-editorial.jpg', 'promotion-collage.jpg', 'marathon-poster.jpg', 'new-home-claymation.jpg', 'citizenship-vector.jpg', 'man-new-job-editorial.jpg', 'woman-promotion-watercolor.jpg', 'man-work-anniversary-poster.jpg', 'woman-work-anniversary-vintage.jpg'],
  sympathy: ['father-loss-watercolor.jpg', 'friend-loss-editorial.jpg', 'mother-loss-vintage.jpg', 'grandmother-loss-papercut.jpg', 'pet-loss-pencil.jpg', 'colleague-loss-vector.jpg', 'man-sympathy-watercolor.jpg', 'woman-sympathy-pencil.jpg', 'man-friend-sympathy-editorial.jpg', 'elder-woman-sympathy-vintage.jpg'],
  graduation: ['college-grad-watercolor.jpg', 'kindergarten-grad-storybook.jpg', 'grad-travel-poster.jpg', 'high-school-grad-comic.jpg', 'law-school-grad-editorial.jpg', 'career-change-grad-3d.jpg', 'kindergarten-boy-grad-storybook.jpg', 'teen-girl-grad-watercolor.jpg', 'college-man-grad-poster.jpg', 'woman-career-grad-editorial.jpg'],
  retirement: ['teacher-retire-watercolor.jpg', 'golf-retire-comic.jpg', 'rv-retire-poster.jpg', 'pilot-retire-editorial.jpg', 'boss-retire-collage.jpg', 'trains-retire-pencil.jpg', 'woman-garden-retire-watercolor.jpg', 'woman-travel-retire-comic.jpg', 'grandma-retire-vintage.jpg', 'man-fishing-retire-pencil.jpg'],
  'thank-you': ['teacher-thanks-storybook.jpg', 'nurse-thanks-editorial.jpg', 'host-thanksgiving-collage.jpg', 'mentor-thanks-vector.jpg', 'neighbor-fence-claymation.jpg', 'babysitter-thanks-3d.jpg', 'male-teacher-thanks-storybook.jpg', 'female-nurse-thanks-editorial.jpg', 'coach-thanks-comic.jpg', 'host-thanks-watercolor.jpg'],
  wedding: ['vineyard-wedding-watercolor.jpg', 'beach-wedding-poster.jpg', 'rustic-wedding-papercut.jpg', 'second-wedding-vintage.jpg', 'two-grooms-editorial.jpg', 'courthouse-wedding-vector.jpg', 'mixed-wedding-watercolor.jpg'],
  'get-well': ['grandpa-chess-watercolor.jpg', 'kid-tonsils-storybook.jpg', 'runner-get-well-poster.jpg', 'friend-knee-comic.jpg', 'mom-get-well-pencil.jpg', 'coworker-get-well-vector.jpg', 'woman-get-well-watercolor.jpg', 'boy-get-well-comic.jpg', 'man-get-well-poster.jpg', 'grandma-get-well-vintage.jpg'],
  christmas: ['cabin-christmas-watercolor.jpg', 'kids-snowman-storybook.jpg', 'vintage-santa.jpg', 'ornaments-mom-pencil.jpg', 'family-pajamas-3d.jpg', 'office-christmas-vector.jpg'],
  'valentines-day': ['wife-valentine-watercolor.jpg', 'kids-valentine-storybook.jpg', 'girlfriend-valentine-poster.jpg', 'husband-valentine-comic.jpg', 'long-distance-papercut.jpg', 'galentine-3d.jpg'],
  'mothers-day': ['mom-pottery-watercolor.jpg', 'grandma-mothers-day-pencil.jpg', 'mom-travel-poster.jpg', 'mom-lasagna-comic.jpg', 'stepmom-editorial.jpg', 'new-mom-nursery.jpg'],
  'fathers-day': ['dad-workshop-pencil.jpg', 'dad-fishing-poster.jpg', 'dad-air-guitar-comic.jpg', 'grandpa-fathers-day-vintage.jpg', 'stepdad-editorial.jpg', 'new-dad-3d.jpg'],
  'new-baby': ['adoption-watercolor.jpg', 'baby-boy-storybook.jpg', 'baby-with-dog-pencil.jpg', 'grandbaby-vintage.jpg', 'baby-girl-nursery.jpg', 'twins-claymation.jpg', 'mixed-new-baby-watercolor.jpg'],
  invitations: ['baby-shower-invite-watercolor.jpg', 'kids-birthday-invite-storybook.jpg', 'graduation-party-invite-poster.jpg', 'save-the-date-paper-cut.jpg', 'holiday-party-invite-collage.jpg', 'retirement-party-invite-editorial.jpg'],
}

const plain = {
  birthday: [
    'coworker-birthday-collage.jpg', 'cake-candles-watercolor.jpg', 'balloons-vector.jpg', 'gifts-collage.jpg', 'flowers-cake-papercut.jpg',
    'cupcakes-watercolor.jpg', 'party-hats-comic.jpg', 'sundae-storybook.jpg', 'donuts-vector.jpg', 'picnic-claymation.jpg',
    'late-fifties-still-life-watercolor.jpg', 'eightieth-still-life-vintage.jpg',
    'fiftieth-dad-still-life-watercolor.jpg', 'eightieth-man-still-life-vintage.jpg',
    'eightieth-garden-still-life-watercolor.jpg', 'boy-sixth-still-life-comic.jpg',
    'toddler-second-still-life-storybook.jpg', 'teen-sixteenth-still-life-poster.jpg',
    'late-fifties-garden-still-life-watercolor.jpg', 'late-fifties-books-still-life-watercolor.jpg',
    'ninth-still-life-storybook.jpg', 'sixties-man-still-life-vintage.jpg',
    'seventieth-still-life-watercolor.jpg', 'seventieth-garden-still-life-vintage.jpg',
    'eightieth-man-chess-still-life-vintage.jpg', 'fiftieth-dad-grill-still-life-watercolor.jpg',
    'toddler-boy-second-still-life-storybook.jpg', 'mid-sixties-still-life-watercolor.jpg',
    'seventieth-man-still-life-vintage.jpg', 'mid-sixties-tea-still-life-vintage.jpg',
    'mid-forties-still-life-watercolor.jpg', 'mid-forties-garden-still-life-vintage.jpg',
    'early-sixties-man-still-life-watercolor.jpg',
  ],
  anniversary: [
    'grandparents-50th-papercut.jpg', 'rings-watercolor.jpg', 'glasses-vector.jpg', 'roses-papercut.jpg', 'candle-table-pencil.jpg', 'hearts-claymation.jpg',
    'champagne-picnic-watercolor.jpg', 'love-letter-pencil.jpg', 'heart-lock-vector.jpg', 'tea-strawberries-papercut.jpg',
  ],
}

const sameSex = {
  anniversary: ['two-women-editorial.jpg', 'two-men-poster.jpg'],
  wedding: ['two-grooms-editorial.jpg'],
  'new-baby': ['adoption-watercolor.jpg'],
}

const blonde = {
  birthday: ['teen-girl-sixteen-watercolor.jpg', 'blonde-boy-sixteen-watercolor.jpg'],
}

const whiteLook = {
  birthday: [
    'grandma-80th-watercolor.jpg', 'nephew-6th-storybook.jpg', 'dad-50th-comic.jpg', 'mom-birthday-pencil.jpg', 'older-man-pencil.jpg',
    'blonde-woman-twenties-watercolor.jpg', 'blonde-man-thirties-poster.jpg', 'man-twenties-pencil.jpg', 'woman-thirties-vintage.jpg',
    'white-man-thirties-editorial.jpg', 'white-girl-nine-storybook.jpg', 'white-boy-five-comic.jpg', 'teen-boy-poster.jpg',
    'man-forties-editorial.jpg', 'woman-fifties-watercolor.jpg', 'woman-sixties-pencil.jpg', 'man-sixties-vintage.jpg',
    'white-girl-toddler-claymation.jpg', 'boy-nine-pencil.jpg', 'woman-late-fifties-watercolor.jpg', 'woman-early-sixties-pencil.jpg',
    'woman-seventy-vintage.jpg', 'man-late-fifties-comic.jpg', 'man-late-seventies-vintage.jpg', 'man-eighties-pencil.jpg',
    'teen-girl-sixteen-watercolor.jpg', 'teen-boy-seventeen-comic.jpg', 'white-boy-toddler-storybook.jpg', 'white-girl-five-storybook.jpg',
    'boy-eleven-pencil.jpg', 'woman-mid-thirties-watercolor.jpg', 'man-mid-thirties-comic.jpg', 'woman-mid-forties-watercolor.jpg',
    'man-mid-forties-editorial.jpg', 'woman-early-fifties-watercolor.jpg', 'man-early-fifties-pencil.jpg', 'white-boy-six-watercolor.jpg',
    'white-girl-nine-watercolor.jpg', 'woman-forty-five-watercolor.jpg', 'man-sixty-two-watercolor.jpg', 'man-eighty-watercolor.jpg',
    'woman-sixty-five-watercolor.jpg', 'woman-seventy-three-watercolor.jpg', 'man-fifty-one-watercolor.jpg',
    'blonde-boy-sixteen-watercolor.jpg', 'white-girl-eleven-editorial.jpg',
  ],
  anniversary: [
    'wife-10th-watercolor.jpg', 'parents-40th-vintage.jpg', 'white-couple-twenties-watercolor.jpg', 'white-couple-thirties-comic.jpg',
    'white-couple-forties-editorial.jpg', 'white-couple-fifties-vintage.jpg', 'white-couple-forties-watercolor.jpg',
  ],
  congratulations: [
    'engagement-watercolor.jpg', 'marathon-poster.jpg', 'man-new-job-editorial.jpg', 'man-work-anniversary-poster.jpg', 'woman-work-anniversary-vintage.jpg',
  ],
  sympathy: ['man-sympathy-watercolor.jpg', 'woman-sympathy-pencil.jpg', 'elder-woman-sympathy-vintage.jpg'],
  graduation: ['career-change-grad-3d.jpg', 'kindergarten-boy-grad-storybook.jpg', 'teen-girl-grad-watercolor.jpg', 'woman-career-grad-editorial.jpg'],
  retirement: ['golf-retire-comic.jpg', 'pilot-retire-editorial.jpg', 'trains-retire-pencil.jpg', 'woman-garden-retire-watercolor.jpg', 'grandma-retire-vintage.jpg', 'man-fishing-retire-pencil.jpg'],
  'thank-you': ['nurse-thanks-editorial.jpg', 'mentor-thanks-vector.jpg', 'babysitter-thanks-3d.jpg', 'male-teacher-thanks-storybook.jpg', 'female-nurse-thanks-editorial.jpg', 'host-thanks-watercolor.jpg'],
  wedding: ['vineyard-wedding-watercolor.jpg', 'second-wedding-vintage.jpg', 'mixed-wedding-watercolor.jpg'],
  'get-well': ['friend-knee-comic.jpg', 'mom-get-well-pencil.jpg', 'woman-get-well-watercolor.jpg', 'boy-get-well-comic.jpg', 'man-get-well-poster.jpg', 'grandma-get-well-vintage.jpg'],
  christmas: ['kids-snowman-storybook.jpg', 'ornaments-mom-pencil.jpg', 'family-pajamas-3d.jpg'],
  'valentines-day': ['wife-valentine-watercolor.jpg', 'kids-valentine-storybook.jpg', 'husband-valentine-comic.jpg'],
  'mothers-day': ['mom-pottery-watercolor.jpg', 'grandma-mothers-day-pencil.jpg', 'new-mom-nursery.jpg'],
  'fathers-day': ['dad-workshop-pencil.jpg', 'dad-fishing-poster.jpg', 'dad-air-guitar-comic.jpg', 'grandpa-fathers-day-vintage.jpg', 'stepdad-editorial.jpg', 'new-dad-3d.jpg'],
  'new-baby': ['grandbaby-vintage.jpg', 'mixed-new-baby-watercolor.jpg'],
}

const people = {
  birthday: {
    'grandma-80th-watercolor.jpg': { gender: 'female', min: 78, max: 82 },
    'nephew-6th-storybook.jpg': { gender: 'male', min: 5, max: 7 },
    'best-friend-30th-poster.jpg': { gender: 'female', min: 28, max: 31 },
    'dad-50th-comic.jpg': { gender: 'male', min: 48, max: 52 },
    'mom-birthday-pencil.jpg': { gender: 'female', min: 63, max: 67 },
    'coworker-birthday-collage.jpg': { gender: 'female', min: 29, max: 33 },
    'toddler-first-storybook.jpg': { gender: 'female', min: 1, max: 3 },
    'teen-girl-watercolor.jpg': { gender: 'female', min: 14, max: 16 },
    'young-man-poster.jpg': { gender: 'male', min: 18, max: 22 },
    'woman-forties-editorial.jpg': { gender: 'female', min: 39, max: 43 },
    'older-man-pencil.jpg': { gender: 'male', min: 68, max: 72 },
    'elder-woman-vintage.jpg': { gender: 'female', min: 78, max: 83 },
    'cake-candles-watercolor.jpg': { gender: 'female', min: 38, max: 42 },
    'balloons-vector.jpg': { min: 5, max: 8 },
    'gifts-collage.jpg': { min: 22, max: 27 },
    'flowers-cake-papercut.jpg': { gender: 'male', min: 63, max: 67 },
    'cupcakes-watercolor.jpg': { gender: 'female', min: 29, max: 33 },
    'party-hats-comic.jpg': { gender: 'female', min: 3, max: 6 },
    'sundae-storybook.jpg': { min: 29, max: 33 },
    'donuts-vector.jpg': { min: 8, max: 12 },
    'picnic-claymation.jpg': { gender: 'male', min: 32, max: 37 },
    'blonde-woman-twenties-watercolor.jpg': { gender: 'female', min: 21, max: 25 },
    'blonde-man-thirties-poster.jpg': { gender: 'male', min: 30, max: 34 },
    'woman-twenties-comic.jpg': { gender: 'female', min: 23, max: 27 },
    'man-twenties-pencil.jpg': { gender: 'male', min: 22, max: 26 },
    'woman-thirties-vintage.jpg': { gender: 'female', min: 33, max: 37 },
    'white-man-thirties-editorial.jpg': { gender: 'male', min: 32, max: 36 },
    'black-woman-twenties-watercolor.jpg': { gender: 'female', min: 23, max: 27 },
    'white-girl-nine-storybook.jpg': { gender: 'female', min: 8, max: 10 },
    'black-boy-toddler-storybook.jpg': { gender: 'male', min: 1, max: 3 },
    'white-boy-five-comic.jpg': { gender: 'male', min: 4, max: 6 },
    'black-girl-eight-watercolor.jpg': { gender: 'female', min: 7, max: 9 },
    'teen-boy-poster.jpg': { gender: 'male', min: 15, max: 17 },
    'man-forties-editorial.jpg': { gender: 'male', min: 40, max: 44 },
    'woman-fifties-watercolor.jpg': { gender: 'female', min: 53, max: 56 },
    'woman-sixties-pencil.jpg': { gender: 'female', min: 60, max: 61 },
    'man-sixties-vintage.jpg': { gender: 'male', min: 58, max: 62 },
    'white-girl-toddler-claymation.jpg': { gender: 'female', min: 1, max: 3 },
    'girl-eleven-editorial.jpg': { gender: 'female', min: 10, max: 12 },
    'boy-nine-pencil.jpg': { gender: 'male', min: 8, max: 10 },
    'woman-late-fifties-watercolor.jpg': { gender: 'female', min: 57, max: 60 },
    'woman-sixty-editorial.jpg': { gender: 'female', min: 60, max: 61 },
    'woman-early-sixties-pencil.jpg': { gender: 'female', min: 61, max: 63 },
    'woman-seventy-vintage.jpg': { gender: 'female', min: 68, max: 72 },
    'woman-late-seventies-watercolor.jpg': { gender: 'female', min: 76, max: 79 },
    'woman-eighties-pencil.jpg': { gender: 'female', min: 80, max: 84 },
    'man-late-fifties-comic.jpg': { gender: 'male', min: 57, max: 60 },
    'man-early-sixties-watercolor.jpg': { gender: 'male', min: 60, max: 64 },
    'man-seventy-poster.jpg': { gender: 'male', min: 68, max: 72 },
    'man-late-seventies-vintage.jpg': { gender: 'male', min: 76, max: 79 },
    'man-eighties-pencil.jpg': { gender: 'male', min: 80, max: 84 },
    'man-mid-eighties-watercolor.jpg': { gender: 'male', min: 82, max: 86 },
    'teen-girl-sixteen-watercolor.jpg': { gender: 'female', min: 15, max: 17 },
    'teen-girl-fifteen-comic.jpg': { gender: 'female', min: 14, max: 16 },
    'teen-girl-seventeen-poster.jpg': { gender: 'female', min: 16, max: 18 },
    'teen-boy-fifteen-watercolor.jpg': { gender: 'male', min: 14, max: 16 },
    'teen-boy-seventeen-comic.jpg': { gender: 'male', min: 16, max: 18 },
    'white-boy-toddler-storybook.jpg': { gender: 'male', min: 1, max: 3 },
    'black-girl-toddler-claymation.jpg': { gender: 'female', min: 1, max: 3 },
    'white-girl-five-storybook.jpg': { gender: 'female', min: 4, max: 6 },
    'black-boy-six-comic.jpg': { gender: 'male', min: 5, max: 7 },
    'boy-eleven-pencil.jpg': { gender: 'male', min: 10, max: 12 },
    'woman-mid-thirties-watercolor.jpg': { gender: 'female', min: 33, max: 36 },
    'woman-late-thirties-editorial.jpg': { gender: 'female', min: 36, max: 39 },
    'man-mid-thirties-comic.jpg': { gender: 'male', min: 33, max: 37 },
    'man-late-thirties-poster.jpg': { gender: 'male', min: 36, max: 39 },
    'woman-mid-forties-watercolor.jpg': { gender: 'female', min: 43, max: 46 },
    'woman-late-forties-vintage.jpg': { gender: 'female', min: 46, max: 49 },
    'man-mid-forties-editorial.jpg': { gender: 'male', min: 43, max: 46 },
    'man-late-forties-comic.jpg': { gender: 'male', min: 46, max: 49 },
    'woman-early-fifties-watercolor.jpg': { gender: 'female', min: 50, max: 53 },
    'man-early-fifties-pencil.jpg': { gender: 'male', min: 50, max: 54 },
    'late-fifties-still-life-watercolor.jpg': { gender: 'female', min: 57, max: 60 },
    'eightieth-still-life-vintage.jpg': { gender: 'female', min: 78, max: 83 },
    'fiftieth-dad-still-life-watercolor.jpg': { gender: 'male', min: 48, max: 52 },
    'eightieth-man-still-life-vintage.jpg': { gender: 'male', min: 78, max: 83 },
    'eightieth-garden-still-life-watercolor.jpg': { gender: 'female', min: 78, max: 83 },
    'latina-girl-toddler-storybook.jpg': { gender: 'female', min: 1, max: 3 },
    'white-boy-six-watercolor.jpg': { gender: 'male', min: 5, max: 7 },
    'boy-sixth-still-life-comic.jpg': { gender: 'male', min: 5, max: 7 },
    'toddler-second-still-life-storybook.jpg': { gender: 'female', min: 1, max: 3 },
    'teen-sixteenth-still-life-poster.jpg': { gender: 'male', min: 15, max: 17 },
    'late-fifties-garden-still-life-watercolor.jpg': { gender: 'female', min: 57, max: 60 },
    'black-girl-ten-comic.jpg': { gender: 'female', min: 9, max: 11 },
    'teen-boy-sixteen-poster.jpg': { gender: 'male', min: 15, max: 17 },
    'blonde-boy-sixteen-watercolor.jpg': { gender: 'male', min: 15, max: 17 },
    'white-girl-eleven-editorial.jpg': { gender: 'female', min: 10, max: 12 },
    'man-fifty-one-watercolor.jpg': { gender: 'male', min: 49, max: 52 },
    'woman-fifty-nine-watercolor.jpg': { gender: 'female', min: 57, max: 60 },
    'woman-fifty-eight-editorial.jpg': { gender: 'female', min: 56, max: 59 },
    'late-fifties-books-still-life-watercolor.jpg': { gender: 'female', min: 57, max: 60 },
    'white-girl-nine-watercolor.jpg': { gender: 'female', min: 8, max: 10 },
    'ninth-still-life-storybook.jpg': { min: 8, max: 10 },
    'woman-twenty-six-poster.jpg': { gender: 'female', min: 24, max: 27 },
    'woman-forty-five-watercolor.jpg': { gender: 'female', min: 43, max: 47 },
    'man-sixty-two-watercolor.jpg': { gender: 'male', min: 60, max: 64 },
    'sixties-man-still-life-vintage.jpg': { gender: 'male', min: 60, max: 64 },
    'woman-seventy-two-pencil.jpg': { gender: 'female', min: 70, max: 74 },
    'seventieth-still-life-watercolor.jpg': { gender: 'female', min: 68, max: 72 },
    'seventieth-garden-still-life-vintage.jpg': { gender: 'female', min: 68, max: 72 },
    'man-eighty-watercolor.jpg': { gender: 'male', min: 78, max: 82 },
    'eightieth-man-chess-still-life-vintage.jpg': { gender: 'male', min: 78, max: 83 },
    'fiftieth-dad-grill-still-life-watercolor.jpg': { gender: 'male', min: 48, max: 52 },
    'black-boy-nine-comic.jpg': { gender: 'male', min: 8, max: 10 },
    'toddler-boy-second-still-life-storybook.jpg': { gender: 'male', min: 1, max: 3 },
    'woman-late-fifties-vintage.jpg': { gender: 'female', min: 57, max: 61 },
    'woman-seventy-one-editorial.jpg': { gender: 'female', min: 69, max: 73 },
    'woman-sixty-five-watercolor.jpg': { gender: 'female', min: 63, max: 67 },
    'woman-sixty-four-editorial.jpg': { gender: 'female', min: 62, max: 66 },
    'mid-sixties-still-life-watercolor.jpg': { gender: 'female', min: 63, max: 67 },
    'seventieth-man-still-life-vintage.jpg': { gender: 'male', min: 68, max: 72 },
    'mid-sixties-tea-still-life-vintage.jpg': { gender: 'female', min: 63, max: 67 },
    'mid-forties-still-life-watercolor.jpg': { gender: 'female', min: 43, max: 47 },
    'mid-forties-garden-still-life-vintage.jpg': { gender: 'female', min: 43, max: 47 },
    'woman-seventy-three-watercolor.jpg': { gender: 'female', min: 71, max: 75 },
    'early-sixties-man-still-life-watercolor.jpg': { gender: 'male', min: 60, max: 64 },
    'woman-forty-four-editorial.jpg': { gender: 'female', min: 42, max: 46 },
  },
  congratulations: {
    'engagement-watercolor.jpg': { gender: 'couple' },
    'new-job-editorial.jpg': { gender: 'female', min: 22, max: 40 },
    'promotion-collage.jpg': { gender: 'male' },
    'marathon-poster.jpg': { gender: 'female', min: 22, max: 40 },
    'new-home-claymation.jpg': { gender: 'couple' },
    'citizenship-vector.jpg': {},
    'man-new-job-editorial.jpg': { gender: 'male', min: 25, max: 42 },
    'woman-promotion-watercolor.jpg': { gender: 'female', min: 25, max: 45 },
    'man-work-anniversary-poster.jpg': { gender: 'male', min: 35, max: 55 },
    'woman-work-anniversary-vintage.jpg': { gender: 'female', min: 45, max: 65 },
  },
  sympathy: {
    'father-loss-watercolor.jpg': { gender: 'female' },
    'friend-loss-editorial.jpg': {},
    'mother-loss-vintage.jpg': { gender: 'female' },
    'grandmother-loss-papercut.jpg': { gender: 'male' },
    'pet-loss-pencil.jpg': {},
    'colleague-loss-vector.jpg': {},
    'man-sympathy-watercolor.jpg': { gender: 'male', min: 35, max: 55 },
    'woman-sympathy-pencil.jpg': { gender: 'female', min: 45, max: 65 },
    'man-friend-sympathy-editorial.jpg': { gender: 'male', min: 25, max: 45 },
    'elder-woman-sympathy-vintage.jpg': { gender: 'female', min: 68, max: 90 },
  },
  graduation: {
    'college-grad-watercolor.jpg': { gender: 'female', min: 20, max: 26 },
    'kindergarten-grad-storybook.jpg': { gender: 'female', min: 4, max: 7 },
    'grad-travel-poster.jpg': { gender: 'female', min: 20, max: 28 },
    'high-school-grad-comic.jpg': { gender: 'male', min: 16, max: 19 },
    'law-school-grad-editorial.jpg': { gender: 'male', min: 23, max: 32 },
    'career-change-grad-3d.jpg': { gender: 'male', min: 40, max: 60 },
    'kindergarten-boy-grad-storybook.jpg': { gender: 'male', min: 4, max: 7 },
    'teen-girl-grad-watercolor.jpg': { gender: 'female', min: 16, max: 19 },
    'college-man-grad-poster.jpg': { gender: 'male', min: 20, max: 26 },
    'woman-career-grad-editorial.jpg': { gender: 'female', min: 35, max: 55 },
  },
  retirement: {
    'teacher-retire-watercolor.jpg': { gender: 'female', min: 55, max: 72 },
    'golf-retire-comic.jpg': { gender: 'male', min: 55, max: 72 },
    'rv-retire-poster.jpg': { gender: 'male', min: 55, max: 72 },
    'pilot-retire-editorial.jpg': { gender: 'female', min: 55, max: 72 },
    'boss-retire-collage.jpg': { gender: 'male' },
    'trains-retire-pencil.jpg': { gender: 'male', min: 65, max: 85 },
    'woman-garden-retire-watercolor.jpg': { gender: 'female', min: 58, max: 75 },
    'woman-travel-retire-comic.jpg': { gender: 'female', min: 58, max: 75 },
    'grandma-retire-vintage.jpg': { gender: 'female', min: 68, max: 88 },
    'man-fishing-retire-pencil.jpg': { gender: 'male', min: 58, max: 75 },
  },
  'thank-you': {
    'teacher-thanks-storybook.jpg': { gender: 'female', min: 28, max: 50 },
    'nurse-thanks-editorial.jpg': { gender: 'male', min: 28, max: 50 },
    'host-thanksgiving-collage.jpg': { gender: 'couple' },
    'mentor-thanks-vector.jpg': { gender: 'female', min: 45, max: 65 },
    'neighbor-fence-claymation.jpg': { gender: 'male' },
    'babysitter-thanks-3d.jpg': { gender: 'female', min: 16, max: 28 },
    'male-teacher-thanks-storybook.jpg': { gender: 'male', min: 28, max: 45 },
    'female-nurse-thanks-editorial.jpg': { gender: 'female', min: 25, max: 45 },
    'coach-thanks-comic.jpg': { gender: 'male', min: 30, max: 50 },
    'host-thanks-watercolor.jpg': { gender: 'female', min: 45, max: 68 },
  },
  'get-well': {
    'grandpa-chess-watercolor.jpg': { gender: 'male', min: 65, max: 88 },
    'kid-tonsils-storybook.jpg': { gender: 'female', min: 4, max: 10 },
    'runner-get-well-poster.jpg': { gender: 'female' },
    'friend-knee-comic.jpg': { gender: 'male', min: 30, max: 55 },
    'mom-get-well-pencil.jpg': { gender: 'female', min: 55, max: 78 },
    'coworker-get-well-vector.jpg': { gender: 'female' },
    'woman-get-well-watercolor.jpg': { gender: 'female', min: 35, max: 55 },
    'boy-get-well-comic.jpg': { gender: 'male', min: 5, max: 11 },
    'man-get-well-poster.jpg': { gender: 'male', min: 25, max: 42 },
    'grandma-get-well-vintage.jpg': { gender: 'female', min: 68, max: 90 },
  },
  anniversary: {
    'wife-10th-watercolor.jpg': { pair: 'mixed' },
    'boyfriend-1st-comic.jpg': { pair: 'mixed' },
    'husband-25th-poster.jpg': { pair: 'mixed' },
    'parents-40th-vintage.jpg': { pair: 'mixed' },
    'young-couple-watercolor.jpg': { pair: 'mixed' },
    'older-couple-vintage.jpg': { pair: 'mixed' },
    'two-women-editorial.jpg': { pair: 'women' },
    'two-men-poster.jpg': { pair: 'men' },
    'couple-comic.jpg': { pair: 'mixed' },
    'white-couple-twenties-watercolor.jpg': { pair: 'mixed' },
    'white-couple-thirties-comic.jpg': { pair: 'mixed' },
    'white-couple-forties-editorial.jpg': { pair: 'mixed' },
    'white-couple-fifties-vintage.jpg': { pair: 'mixed' },
    'white-couple-forties-watercolor.jpg': { pair: 'mixed' },
    'mixed-couple-fifties-watercolor.jpg': { pair: 'mixed' },
    'mixed-couple-sixties-vintage.jpg': { pair: 'mixed' },
  },
  wedding: {
    'vineyard-wedding-watercolor.jpg': { pair: 'mixed' },
    'beach-wedding-poster.jpg': { pair: 'mixed' },
    'second-wedding-vintage.jpg': { pair: 'mixed' },
    'two-grooms-editorial.jpg': { pair: 'men' },
    'courthouse-wedding-vector.jpg': { pair: 'mixed' },
    'mixed-wedding-watercolor.jpg': { pair: 'mixed' },
  },
  'new-baby': {
    'adoption-watercolor.jpg': { pair: 'men' },
    'baby-with-dog-pencil.jpg': { pair: 'mixed' },
    'grandbaby-vintage.jpg': { pair: 'mixed' },
    'mixed-new-baby-watercolor.jpg': { pair: 'mixed' },
  },
}

const galleries = {
  birthday: { folder: 'birthday-cards', caption: 'A few birthday card samples', files: files.birthday, plain: plain.birthday, people: people.birthday, white: whiteLook.birthday, blonde: blonde.birthday },
  anniversary: { folder: 'anniversary-cards', caption: 'A few anniversary card samples', files: files.anniversary, plain: plain.anniversary, sameSex: sameSex.anniversary, people: people.anniversary, white: whiteLook.anniversary },
  congratulations: { folder: 'congratulations-cards', caption: 'A few celebration card samples', files: files.congratulations, people: people.congratulations, white: whiteLook.congratulations },
  sympathy: { folder: 'sympathy-cards', caption: 'A few sympathy card samples', files: files.sympathy, people: people.sympathy, white: whiteLook.sympathy },
  graduation: { folder: 'graduation-cards', caption: 'A few graduation card samples', files: files.graduation, people: people.graduation, white: whiteLook.graduation },
  retirement: { folder: 'retirement-cards', caption: 'A few retirement card samples', files: files.retirement, people: people.retirement, white: whiteLook.retirement },
  'thank-you': { folder: 'thank-you-cards', caption: 'A few thank-you card samples', files: files['thank-you'], people: people['thank-you'], white: whiteLook['thank-you'] },
  wedding: { folder: 'wedding-cards', caption: 'A few wedding card samples', files: files.wedding, sameSex: sameSex.wedding, people: people.wedding, white: whiteLook.wedding },
  'get-well': { folder: 'get-well-cards', caption: 'A few get-well card samples', files: files['get-well'], people: people['get-well'], white: whiteLook['get-well'] },
  christmas: { folder: 'christmas-cards', caption: 'A few Christmas card samples', files: files.christmas, white: whiteLook.christmas },
  'valentines-day': { folder: 'valentines-day-cards', caption: 'A few Valentine card samples', files: files['valentines-day'], white: whiteLook['valentines-day'] },
  'mothers-day': { folder: 'mothers-day-cards', caption: 'A few Mother’s Day card samples', files: files['mothers-day'], white: whiteLook['mothers-day'] },
  'fathers-day': { folder: 'fathers-day-cards', caption: 'A few Father’s Day card samples', files: files['fathers-day'], white: whiteLook['fathers-day'] },
  'new-baby': { folder: 'new-baby-cards', caption: 'A few new-baby card samples', files: files['new-baby'], sameSex: sameSex['new-baby'], people: people['new-baby'], white: whiteLook['new-baby'] },
  invitations: { folder: 'invitations', caption: 'A few invitation samples', files: files.invitations },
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

const shuffle = (items, random) => {
  const pool = [...items]
  for (let index = pool.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1))
    ;[pool[index], pool[swap]] = [pool[swap], pool[index]]
  }
  return pool
}

const layoutFlavors = [
  ['character', 'character', 'plain', 'plain', 'character', 'character'],
  ['plain', 'character', 'character', 'character', 'character', 'plain'],
  ['character', 'plain', 'character', 'character', 'plain', 'character'],
  ['character', 'character', 'plain', 'character', 'plain', 'character'],
  ['plain', 'character', 'character', 'character', 'plain', 'character'],
]

export const reminderLayoutFlavors = layoutFlavors

const femaleNames = new Set('ava emma olivia sophia isabella mia charlotte amelia harper evelyn abigail emily ella elizabeth sofia mila scarlett madison luna chloe penelope layla zoey nora lily eleanor hannah lillian addison ellie stella natalie zoe leah hazel violet aurora savannah audrey brooklyn bella claire lucy paisley anna caroline genesis aaliyah kennedy kinsley allison maya sarah madelyn adeline ariana elena gabriella alice madeline cora ruby eva serenity autumn hailey gianna valentina isla eliana nevaeh ivy sadie piper lydia josephine julia delilah arianna vivian kaylee sophie brielle clara hadley melanie mackenzie reagan liliana aubrey jade katherine isabelle mary natalia maria athena ximena aria leilani faith rose khloe alexandra jasmine london molly brianna sydney margaret katrina mindy priya aisha nina karen patricia diane susan denise helen lisa tess linda kayla rachel laura emma carol margaret ruth zoe sofia hannah barbara mrs ms miss mom mommy mother grandma grandmother nana gigi wife daughter sister aunt girlfriend'.split(' '))
const maleNames = new Set('liam noah oliver elijah james william benjamin lucas henry theodore jack levi alexander jackson mateo daniel michael mike mason sebastian ethan logan owen samuel jacob asher aiden john joseph leo luke david julian hudson grayson matthew ezra gabriel carter isaac jayden luca anthony dylan lincoln thomas maverick elias josiah charles christopher andrew nolan easton colton adrian robert paul frank richard gary tom marcus andre victor ben jake omar malik male mr sir dad daddy father grandpa grandfather papa husband son brother uncle boyfriend coach'.split(' '))
const femaleWords = new Set(['mom', 'mommy', 'mother', 'grandma', 'grandmother', 'nana', 'gigi', 'wife', 'daughter', 'sister', 'aunt', 'girlfriend', 'mrs', 'ms', 'miss'])
const maleWords = new Set(['dad', 'daddy', 'father', 'grandpa', 'grandfather', 'papa', 'husband', 'son', 'brother', 'uncle', 'boyfriend', 'mr', 'sir'])

export const genderFromName = (name) => {
  const raw = String(name || '').trim()
  if (!raw || /&|\band\b/i.test(raw)) return ''
  const words = raw.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean)
  if (words.some((word) => femaleWords.has(word))) return 'female'
  if (words.some((word) => maleWords.has(word))) return 'male'
  const first = words.find((word) => !['mr', 'mrs', 'ms', 'miss', 'dr', 'coach', 'nurse'].includes(word)) || ''
  if (femaleNames.has(first) && !maleNames.has(first)) return 'female'
  if (maleNames.has(first) && !femaleNames.has(first)) return 'male'
  return ''
}

export const coupleFromName = (name) => {
  const raw = String(name || '').trim()
  if (!raw || !/&|\band\b/i.test(raw)) return ''
  const parts = raw.split(/\s*(?:&|\band\b)\s*/i).map((part) => part.trim()).filter(Boolean)
  if (parts.length < 2) return ''
  const genders = parts.map((part) => genderFromName(part))
  if (genders.every((gender) => gender === 'female')) return 'women'
  if (genders.every((gender) => gender === 'male')) return 'men'
  if (genders.includes('female') && genders.includes('male')) return 'mixed'
  if (genders.filter(Boolean).length === 1) return 'one'
  return ''
}

export const reminderSampleHint = (reminder, eventYear) => ({
  age: birthdayAge(reminder, eventYear),
  gender: genderFromName(reminder?.name),
  couple: coupleFromName(reminder?.name),
})

const tagFor = (gallery, file) => gallery.people?.[file] || {}

const ageDistance = (tag, age) => {
  if (!age) return 0
  if (tag.min == null || tag.max == null) return 8
  if (age >= tag.min && age <= tag.max) return 0
  return age < tag.min ? tag.min - age : age - tag.max
}

const ageGap = (tag, age) => ageDistance(tag, age) * 8

const nearestPool = (candidates, gallery, age, needed) => {
  if (!age) return candidates
  let distance = 0
  let pool = candidates.filter((file) => ageDistance(tagFor(gallery, file), age) <= distance)
  while (pool.length < needed && distance < 12) {
    distance += 1
    pool = candidates.filter((file) => ageDistance(tagFor(gallery, file), age) <= distance)
  }
  return pool.length ? pool : candidates
}

const ageBandGap = (tag, age) => {
  if (!age || tag.min == null || tag.max == null) return 0
  if (age <= 12 && tag.min >= 18) return 80
  if (age >= 20 && tag.max <= 12) return 80
  if (age >= 13 && age <= 19 && tag.max <= 11) return 80
  if (age <= 5 && tag.min >= 13) return 80
  if (age >= 8 && age <= 12 && tag.max <= 3) return 40
  if (age >= 6 && age <= 12 && tag.min >= 13) return 12
  return 0
}

const genderGap = (tag, gender) => {
  if (!gender) return 0
  if (!tag.gender) return 0.4
  if (tag.gender === 'couple') return 6
  return tag.gender === gender ? 0 : 40
}

const rankFiles = (items, gallery, hint, random) => shuffle(items, random).sort((left, right) => {
  const leftTag = tagFor(gallery, left)
  const rightTag = tagFor(gallery, right)
  const leftScore = genderGap(leftTag, hint.gender) * 10 + ageGap(leftTag, hint.age) + ageBandGap(leftTag, hint.age)
  const rightScore = genderGap(rightTag, hint.gender) * 10 + ageGap(rightTag, hint.age) + ageBandGap(rightTag, hint.age)
  return leftScore - rightScore
})

const pairFits = (gallery, file, couple) => {
  if (!couple) return true
  const pair = tagFor(gallery, file).pair
  if (!pair) return true
  if (couple === 'mixed' || couple === 'one') return pair === 'mixed'
  if (couple === 'women') return pair !== 'men'
  if (couple === 'men') return pair !== 'women'
  return true
}

const isSameSexCard = (gallery, file) => {
  const pair = tagFor(gallery, file).pair
  return pair === 'women' || pair === 'men' || (gallery.sameSex || []).includes(file)
}

const isWhiteCard = (gallery, file) => (gallery.white || []).includes(file)

const isBlondeCard = (gallery, file) => (gallery.blonde || []).includes(file)

const genderFits = (gallery, file, gender) => {
  if (!gender) return true
  const tagged = tagFor(gallery, file).gender
  return !tagged || tagged === gender
}

const ensureMatch = (picked, pool, predicate) => {
  if (picked.some(predicate)) return picked
  const extra = pool.find((file) => predicate(file) && !picked.includes(file))
  if (!extra) return picked
  for (let index = picked.length - 1; index >= 0; index -= 1) {
    if (!predicate(picked[index])) {
      const next = [...picked]
      next[index] = extra
      return next
    }
  }
  return picked
}

const takeCards = (pool, gallery, hint, count) => {
  const picked = []
  let sameSexCount = 0
  const couple = hint.couple
  for (const file of pool) {
    if (picked.length >= count) break
    if (isSameSexCard(gallery, file)) {
      if (couple === 'mixed' || couple === 'one') continue
      if (!couple && sameSexCount >= 1) continue
      sameSexCount += 1
    }
    picked.push(file)
  }
  return picked
}

export const pickReminderSamples = (galleryOrFiles, count = 6, random = Math.random, hint = {}) => {
  const gallery = Array.isArray(galleryOrFiles) ? { files: galleryOrFiles, plain: [] } : galleryOrFiles
  const files = gallery.files || []
  const plainFiles = gallery.plain || []
  const sampleHint = hint || {}
  const whitePoolFor = (pool) => pool.filter((file) => isWhiteCard(gallery, file) && genderFits(gallery, file, sampleHint.gender) && pairFits(gallery, file, sampleHint.couple))
  if (plainFiles.length >= 2 && files.length - plainFiles.length >= 4) {
    const rankedCharacters = rankFiles(files.filter((item) => !plainFiles.includes(item)), gallery, sampleHint, random)
    const genderedCharacters = rankedCharacters.filter((file) => genderFits(gallery, file, sampleHint.gender) && pairFits(gallery, file, sampleHint.couple))
    const characterPool = nearestPool(genderedCharacters, gallery, sampleHint.age, 4)
    let characters = takeCards(characterPool, gallery, sampleHint, 4)
    if (sampleHint.age === 16) {
      characters = ensureMatch(characters, characterPool, (file) => isBlondeCard(gallery, file) && genderFits(gallery, file, sampleHint.gender))
    }
    characters = ensureMatch(characters, whitePoolFor(characterPool), (file) => isWhiteCard(gallery, file))
    const rankedPlains = rankFiles(plainFiles, gallery, sampleHint, random)
    const genderedPlains = sampleHint.gender
      ? rankedPlains.filter((file) => {
        const gender = tagFor(gallery, file).gender
        return !gender || gender === sampleHint.gender
      })
      : rankedPlains
    const plains = nearestPool(genderedPlains, gallery, sampleHint.age, 2).slice(0, 2)
    const flavor = layoutFlavors[Math.floor(random() * layoutFlavors.length)]
    let characterIndex = 0
    let plainIndex = 0
    return flavor.map((slot) => (slot === 'plain' ? plains[plainIndex++] : characters[characterIndex++]))
  }
  const ranked = rankFiles(files, gallery, sampleHint, random).filter((file) => pairFits(gallery, file, sampleHint.couple))
  let picked = takeCards(ranked, gallery, sampleHint, Math.min(count, ranked.length))
  if (picked.length < Math.min(count, files.length)) {
    const extra = rankFiles(files, gallery, sampleHint, random).filter((file) => pairFits(gallery, file, sampleHint.couple) && !picked.includes(file))
    picked = takeCards([...picked, ...extra], gallery, sampleHint, Math.min(count, files.length))
  }
  picked = ensureMatch(picked, whitePoolFor(ranked.length ? ranked : files), (file) => isWhiteCard(gallery, file))
  return picked.slice(0, Math.min(count, picked.length))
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

export const buildReminderEmail = ({ reminder, offset, eventYear, link, stop, assetBase = ASSET_BASE, planCredits = false, renewalNote = null }) => {
  const name = String(reminder?.name || 'Someone').trim() || 'Someone'
  const occasion = occasionName(reminder)
  const lower = occasion.toLowerCase()
  const when = reminderWhen(offset)
  const age = birthdayAge(reminder, eventYear)
  const first = shortName(name)
  const date = monthDay(reminder?.month, reminder?.day)
  const gallery = samplesForOccasion(occasion)
  const origin = String(assetBase || ASSET_BASE).replace(/\/$/, '')
  const remindersPage = `${origin}/reminders/?start=1#email-reminders`
  const samples = pickReminderSamples(gallery, 6, Math.random, reminderSampleHint(reminder, eventYear)).map((file) => ({
    src: `${origin}/${gallery.folder}/img/${file}`,
    alt: `${styleWord(file)} ${gallery.caption.replace(/^A few /i, '').replace(/s$/, '')}`,
  }))
  const subject = age ? `${name} turns ${age} ${when}` : `${name}'s ${lower} is ${when}`
  const headline = subject
  const detail = `${date ? `${date}. ` : ''}Make ${first} a custom ${lower} card. It only takes a minute.${planCredits ? ' Your plan includes credits to send it.' : ''}`
  const buttonText = `Make ${first} a personalized ${lower} card`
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
    ...(renewalNote?.text ? [renewalNote.text, ...(renewalNote.href ? [`Renew: ${renewalNote.href}`] : []), ''] : []),
    stop ? `Stop these emails: ${stop}` : `You can turn these off in your Card Genie account: ${remindersPage}`,
    '',
    MAILING,
  ].join('\n')
  const rowHtml = [0, 1].map((row) => `<tr>${samples.slice(row * 3, row * 3 + 3).map((sample) => `<td width="33%" valign="top" style="padding:6px;"><a href="${esc(link)}" style="text-decoration:none;"><img src="${esc(sample.src)}" width="168" alt="${esc(sample.alt)}" style="width:100%;max-width:168px;height:auto;border:0;border-radius:12px;display:block;"></a></td>`).join('')}</tr>`).join('')
  const renewalStyle = renewalNote?.tone === 'urgent'
    ? 'padding:8px 28px 12px;font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#8a3f1d;font-weight:700;'
    : renewalNote?.tone === 'soon'
      ? 'padding:8px 28px 12px;font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#3d4a43;'
      : 'padding:4px 28px 10px;font-family:Arial,sans-serif;font-size:13px;line-height:1.5;color:#68756b;'
  const renewalHtml = renewalNote?.text
    ? `<tr><td style="${renewalStyle}">${esc(renewalNote.text)}${renewalNote.href ? ` <a href="${esc(renewalNote.href)}" style="color:inherit;">Renew</a>` : ''}</td></tr>`
    : ''
  const html = `<div style="margin:0;padding:24px 12px;background:#f4efe8;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:18px;border-collapse:separate;"><tr><td style="padding:28px 28px 6px;font-family:Georgia,'Times New Roman',serif;font-size:26px;line-height:1.3;color:#24312b;">${esc(headline)}</td></tr><tr><td style="padding:8px 28px 18px;font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#3d4a43;">${esc(detail)}</td></tr><tr><td style="padding:0 28px 22px;"><a href="${esc(link)}" style="display:inline-block;padding:14px 22px;background:#f59e33;color:#ffffff;text-decoration:none;border-radius:12px;font-family:Arial,sans-serif;font-size:16px;font-weight:700;">${esc(buttonText)}</a></td></tr><tr><td style="padding:0 28px 4px;font-family:Arial,sans-serif;font-size:13px;letter-spacing:0.04em;text-transform:uppercase;color:#68756b;">${esc(gallery.caption)}</td></tr><tr><td style="padding:4px 18px 18px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="border-collapse:collapse;">${rowHtml}</table></td></tr>${renewalHtml}<tr><td style="padding:4px 28px 8px;font-family:Arial,sans-serif;font-size:14px;line-height:1.5;">${stop ? `<a href="${esc(stop)}" style="color:#68756b;">Stop these emails</a>` : `<a href="${esc(remindersPage)}" style="color:#68756b;">You can turn these off in your Card Genie account.</a>`}</td></tr><tr><td style="padding:0 28px 26px;font-family:Arial,sans-serif;font-size:12px;line-height:1.5;color:#8a948c;">Card Genie by GreetingCardUniverse.com<br>154 East Prospect Avenue, Suite B · Danville, CA 94526</td></tr></table></div>`
  return { subject, text, html, samples }
}

export const MAILING_ADDRESS = MAILING
