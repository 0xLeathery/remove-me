import { describe, expect, it } from 'vitest'
import { REQUEST_STATUSES, type RequestStatus } from '@/lib/db/repositories/requests'
import {
  REPLY_KINDS,
  complaintOffered,
  complaintOverdue,
  complaintRefused,
  regulatorReady,
  repliesFor,
  replyTarget,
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
