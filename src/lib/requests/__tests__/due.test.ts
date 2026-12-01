import { describe, expect, it } from 'vitest'
import { dueDate, isOverdue } from '../due'

describe('dueDate', () => {
  it('is the sent date plus the response time', () => {
    expect(dueDate('2026-12-01', 30)).toBe('2026-12-31')
    expect(dueDate('2026-10-31', 30)).toBe('2026-11-30')
  })
})

describe('isOverdue', () => {
  const sent = { status: 'sent' as const, dueAt: '2026-12-31' }

  it('is false up to and on the due date', () => {
    expect(isOverdue(sent, '2026-12-01')).toBe(false)
    expect(isOverdue(sent, '2026-12-31')).toBe(false)
  })

  it('is true from the day after the due date', () => {
    expect(isOverdue(sent, '2027-01-01')).toBe(true)
  })

  it('is true for a request sent 31 days ago with 30 days to answer', () => {
    expect(isOverdue({ status: 'sent', dueAt: dueDate('2026-10-31', 30) }, '2026-12-01')).toBe(true)
    expect(isOverdue({ status: 'sent', dueAt: dueDate('2026-11-01', 30) }, '2026-12-01')).toBe(false)
  })

  it('applies in every state that still waits for the broker', () => {
    for (const status of ['sent', 'acknowledged', 'action_required'] as const) {
      expect(isOverdue({ status, dueAt: '2026-11-30' }, '2026-12-01'), status).toBe(true)
      expect(isOverdue({ status, dueAt: '2026-12-01' }, '2026-12-01'), status).toBe(false)
    }
    expect(isOverdue({ status: 'escalated', dueAt: '2026-01-01' }, '2026-12-01')).toBe(false)
  })

  it('never applies to a draft or a finished request', () => {
    for (const status of ['draft', 'completed', 'refused', 'closed'] as const) {
      expect(isOverdue({ status, dueAt: '2026-01-01' }, '2026-12-01'), status).toBe(false)
    }
    expect(isOverdue({ status: 'sent', dueAt: null }, '2026-12-01')).toBe(false)
  })
})
