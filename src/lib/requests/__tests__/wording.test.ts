import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { rulePackSchema } from '@/lib/registry/schema'
import { complaintWordingNotice, complaintWordingSource, wordingChanged, wordingChecked } from '../wording'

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

describe('complaintWordingSource', () => {
  const pack = {
    regulator: 'Office of the Australian Information Commissioner (OAIC)',
    regulator_complaint: { short_name: 'OAIC' },
    complaint_source_url: 'https://www.oaic.gov.au/privacy/privacy-complaints/complain-to-an-organisation-or-agency',
    complaint_read_on: '2026-12-01',
  }

  const written = { templateId: 'au-complaint', templateVersion: 1 }

  it('takes the regulator, its page and the day it was read from the rule pack', () => {
    expect(complaintWordingSource(written, pack)).toEqual({
      regulator: 'OAIC',
      sourceUrl: 'https://www.oaic.gov.au/privacy/privacy-complaints/complain-to-an-organisation-or-agency',
      readOn: '2026-12-01',
    })
  })

  it('uses the regulator\'s full name when the pack gives no short one', () => {
    expect(complaintWordingSource(written, { ...pack, regulator_complaint: undefined })?.regulator).toBe(pack.regulator)
  })

  it('claims nothing without a page and a day it was read', () => {
    expect(complaintWordingSource(written, null)).toBeNull()
    expect(complaintWordingSource(written, { ...pack, complaint_source_url: undefined })).toBeNull()
    expect(complaintWordingSource(written, { ...pack, complaint_read_on: undefined })).toBeNull()
  })

  it('claims nothing for a complaint written by a version of the template this app does not carry', () => {
    expect(complaintWordingSource({ templateId: 'au-complaint', templateVersion: 2 }, pack)).toBeNull()
    expect(complaintWordingSource({ templateId: 'gone', templateVersion: 1 }, pack)).toBeNull()
    // A letter template is not a complaint template.
    expect(complaintWordingSource({ templateId: 'au-app7', templateVersion: 1 }, pack)).toBeNull()
  })

  it('is what the shipped Australian rule pack gives', () => {
    const shipped = rulePackSchema.parse(parse(readFileSync(join(process.cwd(), 'registry', 'rules', 'au.yaml'), 'utf8')))
    expect(complaintWordingSource(written, shipped)).toEqual({
      regulator: 'OAIC',
      sourceUrl: 'https://www.oaic.gov.au/privacy/privacy-complaints/complain-to-an-organisation-or-agency',
      readOn: '2026-12-01',
    })
  })
})

describe('complaintWordingNotice', () => {
  const source = {
    regulator: 'OAIC',
    sourceUrl: 'https://www.oaic.gov.au/privacy/privacy-complaints/complain-to-an-organisation-or-agency',
    readOn: '2026-12-01',
  }

  it('says where the complaint\'s wording comes from, and that it is not legal advice', () => {
    expect(complaintWordingNotice(source, false)).toBe(
      'This wording is based on the privacy complaint template the OAIC publishes (read on 1 December 2026). It is not legal advice.'
    )
  })

  it('does not say the wording follows, copies or matches the template: it was written from it', () => {
    for (const changed of [false, true]) {
      expect(complaintWordingNotice(source, changed)).toMatch(/based on the privacy complaint template the OAIC publishes/)
      expect(complaintWordingNotice(source, changed)).not.toMatch(/follows|copy|copied|matches|same as/i)
    }
  })

  it('does not speak of a check against the legislation: a complaint has no legislative wording to check', () => {
    for (const changed of [false, true]) {
      for (const given of [source, null]) {
        expect(complaintWordingNotice(given, changed)).not.toMatch(/legislation|checked|draft wording/i)
        expect(complaintWordingNotice(given, changed)).toMatch(/It is not legal advice\.$/)
      }
    }
  })

  it('stops claiming the regulator\'s template for wording the person has changed', () => {
    const changed = complaintWordingNotice(source, true)
    expect(changed).toMatch(/as this app wrote it, not your changes/)
    expect(changed).not.toMatch(/^This wording/)
  })

  it('claims no template when the rule pack names none', () => {
    expect(complaintWordingNotice(null, false)).toBe('Read this complaint through before you send it. It is not legal advice.')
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
