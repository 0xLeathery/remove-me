import { describe, expect, it } from 'vitest'
import { REPLY_KINDS } from '../lifecycle'
import { REPLY_HINTS, REPLY_LABELS, eventLabel } from '../timeline'

const letter = { channel: 'email', regulator: 'OAIC' }

describe('eventLabel', () => {
  it('says who did what, in plain words', () => {
    const said = (type: string) => eventLabel({ type }, letter)
    expect(said('created')).toBe('You prepared this request')
    expect(said('sent')).toBe('You sent the letter')
    expect(said('acknowledged')).toBe('They acknowledged it')
    expect(said('action_required')).toBe('They asked you for something')
    expect(said('action_done')).toBe('You dealt with what they asked for')
    expect(said('completed')).toBe('They said it is done')
    expect(said('refused')).toBe('They refused')
    expect(said('closed')).toBe('You closed this request')
    expect(said('complaint_sent')).toBe('You sent them your complaint')
    expect(said('escalated')).toBe('You lodged a complaint with the OAIC')
  })

  it('says in plain text which request a new one follows, and which one followed', () => {
    expect(eventLabel({ type: 'created' }, { ...letter, follows: 'RM-7F3K2Q' })).toBe(
      'You prepared this request, to check again after request RM-7F3K2Q'
    )
    expect(eventLabel({ type: 'recheck_prepared' }, { ...letter, followedBy: ['RM-222222'] })).toBe(
      'You prepared a new request to check again: RM-222222'
    )
    // The new draft was discarded since (or an open draft for the same broker was used, which is not
    // linked): no request is named, and none is said to exist.
    for (const context of [letter, { ...letter, followedBy: [] }]) {
      expect(eventLabel({ type: 'recheck_prepared' }, context)).toBe('You answered the reminder to check this broker again')
      expect(eventLabel({ type: 'recheck_prepared' }, context)).not.toMatch(/new request|RM-/)
    }
    expect(eventLabel({ type: 'recheck_dismissed' }, letter)).toBe('You said checking again is not needed')
  })

  it('says a web form was submitted, not sent', () => {
    expect(eventLabel({ type: 'sent' }, { channel: 'web_form' })).toBe('You submitted their web form')
  })

  it('gives both dates of a corrected sent date', () => {
    expect(
      eventLabel({ type: 'sent_date_corrected', detail: { from: '2026-11-10', to: '2026-11-05' } }, letter)
    ).toBe('You corrected the sent date from 10 November 2026 to 5 November 2026')
    expect(eventLabel({ type: 'sent_date_corrected' }, letter)).toBe('You corrected the sent date')
  })

  it('names the regulator only as the rule pack does', () => {
    expect(eventLabel({ type: 'escalated' }, { channel: 'email' })).toBe('You lodged a complaint with the regulator')
  })

  it('shows a kind it has no words for as it is stored', () => {
    expect(eventLabel({ type: 'note' }, letter)).toBe('note')
  })
})

describe('the words for a reply', () => {
  it('are the ones the brief gives', () => {
    expect(REPLY_LABELS).toEqual({
      acknowledged: 'They acknowledged it',
      action_required: 'They asked me for something',
      action_done: 'I’ve dealt with that',
      completed: 'They say it is done',
      refused: 'They refused',
      closed: 'Close this request',
    })
  })

  it('never call anything a deletion or erasure', () => {
    const everything = [
      ...REPLY_KINDS.flatMap((kind) => [REPLY_LABELS[kind], REPLY_HINTS[kind]]),
      ...['created', 'sent', 'completed', 'closed', 'escalated'].map((type) => eventLabel({ type }, letter)),
    ].join('\n')
    expect(everything).not.toMatch(/delet|eras|remov/i)
  })
})
