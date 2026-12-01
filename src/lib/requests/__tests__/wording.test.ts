import { describe, expect, it } from 'vitest'
import { complaintWordingChecked, wordingChanged, wordingChecked } from '../wording'

const rules = { wording_verified: true }

describe('wordingChecked', () => {
  it('follows the template version stored on the request', () => {
    expect(wordingChecked({ templateId: 'au-app7', templateVersion: 1 }, rules)).toBe(true)
    expect(wordingChecked({ templateId: 'au-app12', templateVersion: 1 }, rules)).toBe(true)
    expect(wordingChecked({ templateId: 'au-app13', templateVersion: 1 }, rules)).toBe(true)
  })

  it('claims nothing for a version the app does not carry, or a template it does not know', () => {
    // A request written by an older (or newer) version of a letter: today's
    // check says nothing about the words it holds.
    expect(wordingChecked({ templateId: 'au-app7', templateVersion: 2 }, rules)).toBe(false)
    expect(wordingChecked({ templateId: 'au-app7', templateVersion: 0 }, rules)).toBe(false)
    expect(wordingChecked({ templateId: 'gone', templateVersion: 1 }, rules)).toBe(false)
    expect(wordingChecked({ templateId: 'web-form', templateVersion: 1 }, rules)).toBe(false)
  })

  it('claims nothing when the rule pack is missing or not marked as checked', () => {
    expect(wordingChecked({ templateId: 'au-app7', templateVersion: 1 }, { wording_verified: false })).toBe(false)
    expect(wordingChecked({ templateId: 'au-app7', templateVersion: 1 }, null)).toBe(false)
  })
})

describe('complaintWordingChecked', () => {
  it('claims nothing for the complaint: its wording has not been checked against the legislation', () => {
    expect(complaintWordingChecked({ templateId: 'au-complaint', templateVersion: 1 }, rules)).toBe(false)
    expect(complaintWordingChecked({ templateId: 'au-complaint', templateVersion: 2 }, rules)).toBe(false)
    // A letter template is not a complaint template.
    expect(complaintWordingChecked({ templateId: 'au-app7', templateVersion: 1 }, rules)).toBe(false)
  })
})

describe('wordingChanged', () => {
  const written = 'Dear Privacy Officer,\n\nPlease stop.\n\nYours faithfully,\nZ'

  it('is false while the body is what the template wrote', () => {
    expect(wordingChanged(written, written)).toBe(false)
    // A browser hands a text box back with its own line endings.
    expect(wordingChanged(written.replace(/\n/g, '\r\n'), written)).toBe(false)
  })

  it('is true as soon as the body differs at all', () => {
    expect(wordingChanged(`${written} PS: thanks.`, written)).toBe(true)
    expect(wordingChanged(written.replace('Please stop.', 'Please stop'), written)).toBe(true)
    expect(wordingChanged('', written)).toBe(true)
  })

  it('cannot tell for a request made before the original was recorded', () => {
    expect(wordingChanged(written, undefined)).toBe(false)
  })
})
