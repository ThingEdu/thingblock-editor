import { describe, expect, it } from 'vitest'
import manifest from '../src/extensions/devices/thingbot/manifest'

describe('thingbot device manifest', () => {
  it('offers no "learn more" link', () => {
    expect(manifest.learnMore).toBeUndefined()
  })
})
