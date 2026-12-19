import test from 'node:test'
import assert from 'node:assert/strict'
import { COVER_WATERMARK_TEXT, shouldWatermarkCover } from '../worker/cover-watermark.js'

test('an unsent cover keeps the preview mark, and a sent cover does not', () => {
  assert.equal(COVER_WATERMARK_TEXT, 'card-genie.com')
  assert.equal(shouldWatermarkCover(false), true)
  assert.equal(shouldWatermarkCover(true), false)
})
