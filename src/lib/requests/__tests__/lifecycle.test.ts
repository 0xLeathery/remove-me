import { describe, expect, it } from 'vitest'
import { REQUEST_STATUSES, type RequestStatus } from '@/lib/db/repositories/requests'
import {
  REPLY_KINDS,
  attentionList,
  attentionReason,
  complaintOffered,
  complaintOverdue,
  complaintRefused,
  latestDate,
  recheckDate,
  recheckDue,
  regulatorReady,
  repliesFor,
  replyTarget,
  standingCounts,
  type ReplyKind,
  type Trackable,
} from '../lifecycle'

const TODAY = '2026-12-01'

function request(status: RequestStatus, overrides: Partial<Trackable> = {}): Trackable {
  return {
    status,
    dueAt: status === 'draft' ? null : '2026-12-31',
    complaintSentAt: null,
    complaintDueAt: null,
    events: [],
    ...overrides,
  }
}

/** A request whose complaint to the organisation went on 1 November, answer due 1 December. */
function complained(status: RequestStatus, later: string[] = []): Trackable {
  return request(status, {
    dueAt: '2026-10-31',
    complaintSentAt: '2026-11-01',
    complaintDueAt: '2026-12-01',
    events: [
      { type: 'created', occurredAt: '2026-10-01T00:00:00.000Z' },
      { type: 'sent', occurredAt: '2026-10-01' },
      ...(status === 'refused' && !later.includes('refused') ? [{ type: 'refused', occurredAt: '2026-10-20' }] : []),
      { type: 'complaint_sent', occurredAt: '2026-11-01' },
      ...later.map((type) => ({ type, occurredAt: '2026-11-20' })),
    ],
  })
}

describe('replyTarget', () => {
  /** The moves of the M3 brief, A1: for each state, where each reply leads. Anything not listed is refused. */
  const MOVES: Record<RequestStatus, Partial<Record<ReplyKind, RequestStatus>>> = {
    draft: {},
    sent: {
      acknowledged: 'acknowledged',
      action_required: 'action_required',
      completed: 'completed',
      refused: 'refused',
      closed: 'closed',
    },
    acknowledged: { action_required: 'action_required', completed: 'completed', refused: 'refused', closed: 'closed' },
    action_required: { action_done: 'acknowledged', completed: 'completed', refused: 'refused', closed: 'closed' },
    refused: { closed: 'closed' },
    escalated: { completed: 'completed', closed: 'closed' },
    completed: {},
    closed: {},
  }

  it.each(REQUEST_STATUSES.map((status) => [status]))('allows exactly the stated moves out of %s', (status) => {
    for (const kind of REPLY_KINDS) {
      expect(replyTarget(kind, request(status)), `${status} + ${kind}`).toBe(MOVES[status][kind] ?? null)
    }
  })

  it('takes no reply on a draft, and lets nothing leave completed or closed', () => {
    for (const status of ['draft', 'completed', 'closed'] as const) {
      expect(repliesFor(request(status))).toEqual([])
    }
  })

  it('offers the replies in a fixed order', () => {
    expect(repliesFor(request('sent'))).toEqual(['acknowledged', 'action_required', 'completed', 'refused', 'closed'])
    expect(repliesFor(request('action_required'))).toEqual(['action_done', 'completed', 'refused', 'closed'])
  })

  it('lets a refused request take the answer to its complaint: done, or refused again', () => {
    const waiting = complained('refused')
    expect(replyTarget('completed', waiting)).toBe('completed')
    expect(replyTarget('refused', waiting)).toBe('refused')
    expect(replyTarget('closed', waiting)).toBe('closed')
    expect(replyTarget('acknowledged', waiting)).toBeNull()
    expect(replyTarget('action_required', waiting)).toBeNull()
  })

  it('records the refusal of a complaint once', () => {
    const answered = complained('refused', ['refused'])
    expect(replyTarget('refused', answered)).toBeNull()
    expect(replyTarget('completed', answered)).toBe('completed')
  })

  it('does not know a reply it was not given', () => {
    expect(replyTarget('escalated' as ReplyKind, request('sent'))).toBeNull()
  })
})

describe('latestDate', () => {
  const created = { type: 'created', occurredAt: '2026-11-28T09:30:00.000Z' }

  it('is the day the request was sent while nothing has been recorded since', () => {
    expect(latestDate({ sentAt: '2026-10-01', events: [created, { type: 'sent', occurredAt: '2026-10-01' }] })).toBe('2026-10-01')
    expect(latestDate({ sentAt: null, events: [created] })).toBeNull()
  })

  it('is the latest day the person gave for a reply, the complaint or the regulator', () => {
    const events = [
      created,
      { type: 'sent', occurredAt: '2026-10-01' },
      { type: 'acknowledged', occurredAt: '2026-10-05' },
      { type: 'refused', occurredAt: '2026-10-20' },
    ]
    expect(latestDate({ sentAt: '2026-10-01', events })).toBe('2026-10-20')
    expect(latestDate({ sentAt: '2026-10-01', events: [...events, { type: 'complaint_sent', occurredAt: '2026-11-01' }] })).toBe(
      '2026-11-01'
    )
    expect(
      latestDate({
        sentAt: '2026-10-01',
        events: [...events, { type: 'complaint_sent', occurredAt: '2026-11-01' }, { type: 'escalated', occurredAt: '2026-12-02' }],
      })
    ).toBe('2026-12-02')
  })

  it('is the latest by date, whatever order the entries were recorded in', () => {
    const events = [
      { type: 'sent', occurredAt: '2026-10-01' },
      { type: 'complaint_sent', occurredAt: '2026-11-01' },
      { type: 'refused', occurredAt: '2026-10-20' },
    ]
    expect(latestDate({ sentAt: '2026-10-01', events })).toBe('2026-11-01')
  })

  it('does not count the moment the draft was made, or the day a sent date was corrected', () => {
    // Prepared on 28 November, recorded as sent on 1 October, and the sent date corrected on 30 November.
    const events = [
      created,
      { type: 'sent', occurredAt: '2026-10-03' },
      { type: 'sent_date_corrected', occurredAt: '2026-11-30' },
    ]
    // The corrected sent date stands; the `sent` entry keeps the day first given.
    expect(latestDate({ sentAt: '2026-10-01', events })).toBe('2026-10-01')
  })
})

describe('complaintOffered', () => {
  it('is offered for a request that is overdue, in each state that still waits', () => {
    for (const status of ['sent', 'acknowledged', 'action_required'] as const) {
      expect(complaintOffered(request(status, { dueAt: '2026-11-30' }), TODAY), status).toBe(true)
      expect(complaintOffered(request(status, { dueAt: TODAY }), TODAY), status).toBe(false)
    }
  })

  it('is offered for a refused request whatever the date', () => {
    expect(complaintOffered(request('refused', { dueAt: '2027-01-15' }), TODAY)).toBe(true)
  })

  it('is not offered for a draft, a finished request or one with the regulator', () => {
    for (const status of ['draft', 'completed', 'closed', 'escalated'] as const) {
      expect(complaintOffered(request(status, { dueAt: '2026-01-01' }), TODAY), status).toBe(false)
    }
  })

  it('is not offered again once a complaint has been sent', () => {
    expect(complaintOffered(complained('sent'), '2027-06-01')).toBe(false)
    expect(complaintOffered(complained('refused'), '2027-06-01')).toBe(false)
  })
})

describe('complaintRefused', () => {
  it('is a refusal recorded after the complaint was sent', () => {
    expect(complaintRefused(complained('refused', ['refused']))).toBe(true)
    expect(complaintRefused(complained('sent', ['acknowledged', 'refused']))).toBe(true)
  })

  it('goes by the dates too: a refusal recorded after the complaint and dated before it is not an answer to it', () => {
    const base = complained('refused')
    const dated = (on: string): Trackable => ({ ...base, events: [...base.events, { type: 'refused', occurredAt: on }] })
    // The complaint went on 1 November.
    expect(complaintRefused(dated('2026-10-31'))).toBe(false)
    expect(complaintRefused(dated('2026-10-20'))).toBe(false)
    // The same day is allowed.
    expect(complaintRefused(dated('2026-11-01'))).toBe(true)
    expect(complaintRefused(dated('2026-11-02'))).toBe(true)
  })

  it('is not the refusal that led to the complaint, or any other reply', () => {
    expect(complaintRefused(complained('refused'))).toBe(false)
    expect(complaintRefused(complained('acknowledged', ['acknowledged']))).toBe(false)
    expect(complaintRefused(request('refused', { events: [{ type: 'refused', occurredAt: '2026-11-20' }] }))).toBe(false)
  })
})

describe('regulatorReady', () => {
  it('is not ready on the day the complaint is due, and is from the day after', () => {
    expect(complaintOverdue(complained('sent'), '2026-12-01')).toBe(false)
    expect(regulatorReady(complained('sent'), '2026-12-01')).toBe(false)
    expect(complaintOverdue(complained('sent'), '2026-12-02')).toBe(true)
    expect(regulatorReady(complained('sent'), '2026-12-02')).toBe(true)
  })

  it('is ready at once when the organisation refuses the complaint', () => {
    expect(regulatorReady(complained('refused', ['refused']), '2026-11-21')).toBe(true)
    expect(regulatorReady(complained('refused'), '2026-11-21')).toBe(false)
  })

  it('is not opened by a refusal dated before the complaint, however the entries are ordered', () => {
    const base = complained('refused')
    const early: Trackable = { ...base, events: [...base.events, { type: 'refused', occurredAt: '2026-10-25' }] }
    // Not until the complaint's own due date (1 December) has passed.
    expect(regulatorReady(early, '2026-11-02')).toBe(false)
    expect(regulatorReady(early, '2026-12-01')).toBe(false)
    expect(regulatorReady(early, '2026-12-02')).toBe(true)
    expect(attentionReason(early, '2026-11-02')).toBeNull()
    // And the answer to the complaint can still be recorded, with its real date.
    expect(replyTarget('refused', early)).toBe('refused')
  })

  it('is never ready without a complaint that was sent', () => {
    for (const status of REQUEST_STATUSES) {
      expect(regulatorReady(request(status, { dueAt: '2026-01-01' }), '2027-06-01'), status).toBe(false)
    }
  })

  it('is over once the request is finished or already with the regulator', () => {
    for (const status of ['completed', 'closed', 'escalated'] as const) {
      expect(regulatorReady(complained(status), '2027-06-01'), status).toBe(false)
    }
    for (const status of ['sent', 'acknowledged', 'action_required', 'refused'] as const) {
      expect(regulatorReady(complained(status), '2027-06-01'), status).toBe(true)
    }
  })
})

describe('attentionReason', () => {
  it('is that they asked for something, before anything else about the request', () => {
    expect(attentionReason(request('action_required'), TODAY)).toBe('asked')
    expect(attentionReason(request('action_required', { dueAt: '2026-11-01' }), TODAY)).toBe('asked')
  })

  it('is a complaint to prepare for an overdue request, and for a refused one', () => {
    expect(attentionReason(request('sent', { dueAt: '2026-11-30' }), TODAY)).toBe('complain')
    expect(attentionReason(request('acknowledged', { dueAt: '2026-11-30' }), TODAY)).toBe('complain')
    expect(attentionReason(request('refused'), TODAY)).toBe('complain')
  })

  it('is the regulator once the complaint is past its due date or was refused', () => {
    expect(attentionReason(complained('sent'), '2026-12-02')).toBe('regulator')
    expect(attentionReason(complained('refused', ['refused']), '2026-11-21')).toBe('regulator')
  })

  it('is a draft that has not been sent', () => {
    expect(attentionReason(request('draft'), TODAY)).toBe('draft')
  })

  it('is nothing while a reply is awaited, and for a finished request', () => {
    expect(attentionReason(request('sent'), TODAY)).toBeNull()
    expect(attentionReason(request('acknowledged', { dueAt: TODAY }), TODAY)).toBeNull()
    // The complaint went on 1 November; its answer is not late until 2 December.
    expect(attentionReason(complained('sent'), TODAY)).toBeNull()
    expect(attentionReason(complained('refused'), TODAY)).toBeNull()
    for (const status of ['completed', 'closed', 'escalated'] as const) {
      expect(attentionReason(request(status, { dueAt: '2026-01-01' }), TODAY), status).toBeNull()
    }
  })
})

describe('attentionList and standingCounts', () => {
  const item = (ref: string, createdAt: string, standing: Trackable) => ({ ...standing, ref, createdAt })
  const asked = (on: string): Trackable =>
    request('action_required', { events: [{ type: 'sent', occurredAt: '2026-11-01' }, { type: 'action_required', occurredAt: on }] })

  const requests = [
    item('draft-new', '2026-11-30T00:00:00.000Z', request('draft')),
    item('waiting', '2026-11-20T00:00:00.000Z', request('sent')),
    item('overdue-recent', '2026-10-20T00:00:00.000Z', request('sent', { dueAt: '2026-11-25' })),
    item('asked-later', '2026-11-01T00:00:00.000Z', asked('2026-11-20')),
    item('regulator', '2026-09-01T00:00:00.000Z', complained('sent')),
    item('done', '2026-09-01T00:00:00.000Z', request('completed')),
    item('overdue-old', '2026-10-01T00:00:00.000Z', request('acknowledged', { dueAt: '2026-11-05' })),
    item('draft-old', '2026-11-10T00:00:00.000Z', request('draft')),
    item('asked-first', '2026-11-01T00:00:00.000Z', asked('2026-11-12')),
    item('refused', '2026-11-01T00:00:00.000Z', request('refused', { dueAt: '2026-12-10' })),
    item('closed', '2026-09-01T00:00:00.000Z', request('closed')),
    item('with-regulator', '2026-08-01T00:00:00.000Z', complained('escalated')),
    item('complained', '2026-10-01T00:00:00.000Z', request('sent', { dueAt: '2026-10-31', complaintSentAt: '2026-11-20', complaintDueAt: '2026-12-20' })),
  ]
  const ON = '2026-12-02'

  it('lists what needs the person, most urgent first: asked, overdue, complaint overdue, drafts', () => {
    expect(attentionList(requests, ON).map((entry) => [entry.reason, entry.request.ref])).toEqual([
      ['asked', 'asked-first'],
      ['asked', 'asked-later'],
      // Longest overdue first; a refused request has no date that is late, so it follows them.
      ['complain', 'overdue-old'],
      ['complain', 'overdue-recent'],
      ['complain', 'refused'],
      ['regulator', 'regulator'],
      ['draft', 'draft-old'],
      ['draft', 'draft-new'],
    ])
  })

  it('counts every request once: drafts, waiting for a reply, needs you, finished', () => {
    const counts = standingCounts(requests, ON)
    expect(counts).toEqual({ drafts: 2, waiting: 3, needsYou: 6, finished: 2 })
    expect(counts.drafts + counts.waiting + counts.needsYou + counts.finished).toBe(requests.length)
    // Needs you is the attention list without the drafts, which have their own count.
    expect(counts.needsYou + counts.drafts).toBe(attentionList(requests, ON).length)
  })

  it('is empty when nothing needs the person', () => {
    const quiet = [item('waiting', '2026-11-20T00:00:00.000Z', request('sent')), item('done', '2026-09-01T00:00:00.000Z', request('completed'))]
    expect(attentionList(quiet, ON)).toEqual([])
    expect(standingCounts(quiet, ON)).toEqual({ drafts: 0, waiting: 1, needsYou: 0, finished: 1 })
    expect(standingCounts([], ON)).toEqual({ drafts: 0, waiting: 0, needsYou: 0, finished: 0 })
  })

  it('moves a request into the list on the day after its due date, by the date it is given', () => {
    const due = [item('r', '2026-11-01T00:00:00.000Z', request('sent', { dueAt: '2026-12-01' }))]
    expect(attentionList(due, '2026-12-01')).toEqual([])
    expect(attentionList(due, '2026-12-02')).toHaveLength(1)
  })
})

describe('recheckDate: the day to check a broker again', () => {
  const done = (events: { type: string; occurredAt: string }[], status: RequestStatus = 'completed') =>
    request(status, { events: [{ type: 'created', occurredAt: '2026-01-01T00:00:00.000Z' }, { type: 'sent', occurredAt: '2026-01-02' }, ...events] })

  it('is the day they said it was done plus the days of the rule pack', () => {
    expect(recheckDate(done([{ type: 'completed', occurredAt: '2026-06-03' }]), 180)).toBe('2026-11-30')
    expect(recheckDate(done([{ type: 'completed', occurredAt: '2026-06-03' }]), 30)).toBe('2026-07-03')
  })

  it('goes by the date of the completion, not by when it was recorded or what else is on the timeline', () => {
    const events = [
      { type: 'acknowledged', occurredAt: '2026-03-01' },
      { type: 'complaint_sent', occurredAt: '2026-04-20' },
      { type: 'completed', occurredAt: '2026-05-01' },
    ]
    expect(recheckDate(done(events), 180)).toBe('2026-10-28')
  })

  it('is none for a request that is not done, or under rules that give no number of days', () => {
    for (const status of REQUEST_STATUSES.filter((status) => status !== 'completed')) {
      expect(recheckDate(done([{ type: 'completed', occurredAt: '2026-06-03' }], status), 180), status).toBeNull()
    }
    for (const days of [null, undefined, 0]) {
      expect(recheckDate(done([{ type: 'completed', occurredAt: '2026-06-03' }]), days)).toBeNull()
    }
    // Done, but with no dated completion on its timeline: nothing to count from.
    expect(recheckDate(done([]), 180)).toBeNull()
    expect(recheckDate(done([{ type: 'completed', occurredAt: '2026-06-03T10:00:00.000Z' }]), 180)).toBeNull()
  })

  it('is none once the person said it is not needed, or prepared a new request from it', () => {
    const completed = { type: 'completed', occurredAt: '2026-06-03' }
    expect(recheckDate(done([completed, { type: 'recheck_dismissed', occurredAt: '2026-12-01' }]), 180)).toBeNull()
    expect(recheckDate(done([completed, { type: 'recheck_prepared', occurredAt: '2026-12-01' }]), 180)).toBeNull()
  })
})

describe('the reminder to check again', () => {
  const finished = (recheckAt: string | null) => request('completed', { recheckAt })

  it('is due once the day has passed, and not on the day or before', () => {
    // Done on 3 June: 180 days later is 30 November.
    expect(recheckDue(finished('2026-11-30'), '2026-11-29')).toBe(false)
    expect(recheckDue(finished('2026-11-30'), '2026-11-30')).toBe(false)
    expect(recheckDue(finished('2026-11-30'), '2026-12-01')).toBe(true)
    expect(recheckDue(finished(null), '2026-12-01')).toBe(false)
    expect(recheckDue(request('completed'), '2026-12-01')).toBe(false)
  })

  it('puts a done request on the attention list when it is due, and only then', () => {
    expect(attentionReason(finished('2026-11-30'), '2026-12-01')).toBe('recheck')
    expect(attentionReason(finished('2026-11-30'), '2026-11-30')).toBeNull()
    expect(attentionReason(finished(null), '2026-12-01')).toBeNull()
    // Only a request that is done: a date on anything else is ignored.
    expect(attentionReason(request('closed', { recheckAt: '2026-01-01' }), '2026-12-01')).toBeNull()
    expect(attentionReason(request('sent', { recheckAt: '2026-01-01' }), '2026-12-01')).toBeNull()
  })

  it('comes last on the list, the longest-due first, and the request still counts as finished', () => {
    const at = (ref: string, status: RequestStatus, overrides: Partial<Trackable> = {}) => ({
      ...request(status, overrides),
      ref,
      createdAt: `2026-01-0${ref.slice(-1)}T00:00:00.000Z`,
    })
    const requests = [
      at('check-2', 'completed', { recheckAt: '2026-11-20' }),
      at('draft-3', 'draft'),
      at('check-4', 'completed', { recheckAt: '2026-10-01' }),
      at('later-5', 'completed', { recheckAt: '2027-01-01' }),
      at('asked-6', 'action_required'),
    ]
    expect(attentionList(requests, '2026-12-01').map((entry) => [entry.reason, entry.request.ref])).toEqual([
      ['asked', 'asked-6'],
      ['draft', 'draft-3'],
      ['recheck', 'check-4'],
      ['recheck', 'check-2'],
    ])
    // A reminder is not a request that is open again: each done request is counted once, as finished.
    expect(standingCounts(requests, '2026-12-01')).toEqual({ drafts: 1, waiting: 0, needsYou: 1, finished: 3 })
  })
})
