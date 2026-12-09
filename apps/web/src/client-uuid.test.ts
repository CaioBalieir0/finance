import { afterEach, expect, it, vi } from 'vitest'
import { clientUuid } from './client-uuid'

afterEach(() => vi.unstubAllGlobals())

it('uses the native UUID generator when available', () => {
  const randomUUID = vi.fn(() => '12345678-1234-4234-8234-123456789abc')
  vi.stubGlobal('crypto', { randomUUID })
  expect(clientUuid()).toBe('12345678-1234-4234-8234-123456789abc')
  expect(randomUUID).toHaveBeenCalledOnce()
})

it('uses cryptographic random bytes with RFC4122 version and variant bits on HTTP', () => {
  const getRandomValues = vi.fn((bytes: Uint8Array) => { bytes.fill(255); return bytes })
  vi.stubGlobal('crypto', { getRandomValues })
  expect(clientUuid()).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff')
  expect(getRandomValues).toHaveBeenCalledOnce()
  expect(getRandomValues.mock.calls[0][0]).toHaveLength(16)
})
