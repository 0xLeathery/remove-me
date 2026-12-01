# Requirements: DataBrokerRemover

**Defined:** 2026-01-27
**Core Value:** Automated, verified removal of personal information from data brokers

## v1 Requirements

Requirements for initial release. Each maps to roadmap phases.

### Profile & Security

- [x] **PROF-01**: User can input personal information (name, addresses, phone numbers, emails)
- [x] **PROF-02**: User can upload identity documents for brokers requiring verification
- [x] **PROF-03**: Personal data is encrypted at rest with user-specific keys
- [x] **PROF-04**: Identity documents are stored in separate encrypted vault
- [x] **PROF-05**: User can create account with email and password
- [x] **PROF-06**: User session persists across browser refresh

### Broker Discovery

- [x] **DISC-01**: App maintains database of known data brokers (seeded with 50-100)
- [x] **DISC-02**: App can discover new data brokers through web search
- [x] **DISC-03**: Each broker has stored removal process metadata

### AI Analysis

- [x] **ANAL-01**: AI analyzes broker removal pages and identifies form fields
- [x] **ANAL-02**: AI proposes removal approach (form fill, email, document upload)
- [x] **ANAL-03**: AI provider is configurable (Claude, OpenAI, local LLM)
- [x] **ANAL-04**: Approved removal approaches are saved for reuse

### User Review

- [x] **REVW-01**: User sees proposed removal approach before any submission
- [x] **REVW-02**: User can approve individual removal requests
- [x] **REVW-03**: User can batch approve multiple requests
- [x] **REVW-04**: User can reject/skip specific brokers

### Submission

- [x] **SUBM-01**: App submits web form removal requests via browser automation
- [x] **SUBM-02**: App sends email removal requests
- [x] **SUBM-03**: App uploads identity documents when required
- [x] **SUBM-04**: App handles multi-step removal workflows
- [x] **SUBM-05**: Failed submissions are retried with exponential backoff

### Verification

- [ ] **VERF-01**: App connects to user email to parse confirmation messages
- [ ] **VERF-02**: App periodically re-checks broker sites to verify data is removed
- [ ] **VERF-03**: App captures before/after screenshots as proof
- [ ] **VERF-04**: Verification status is tracked per broker (pending/confirmed/failed)

### Dashboard & Notifications

- [ ] **DASH-01**: User sees status dashboard showing all brokers and their removal status
- [ ] **DASH-02**: Dashboard shows pending, submitted, confirmed, failed counts
- [ ] **DASH-03**: User receives notification when removal is confirmed
- [ ] **DASH-04**: User receives progress report emails (weekly/monthly summary)

### Ongoing Monitoring

- [ ] **MONR-01**: App automatically re-scans on 60-90 day cycles
- [ ] **MONR-02**: New data appearances trigger new removal workflow
- [ ] **MONR-03**: User can configure scan frequency

### Family Support

- [ ] **FMLY-01**: Account owner can add family member profiles
- [ ] **FMLY-02**: Each family member has their own personal data
- [ ] **FMLY-03**: Family members share the broker database
- [ ] **FMLY-04**: Dashboard shows status per family member

### California DROP

- [ ] **DROP-01**: App integrates with California DELETE Request platform
- [ ] **DROP-02**: User can submit single request covering 500+ CA-registered brokers
- [ ] **DROP-03**: DROP submission status is tracked separately

## v2 Requirements

Deferred to future release. Tracked but not in current roadmap.

### Custom Removals

- **CUST-01**: User can submit sites beyond the standard broker list
- **CUST-02**: AI analyzes custom sites for removal approach

### International

- **INTL-01**: Support UK data protection removal requests
- **INTL-02**: Support EU GDPR erasure requests
- **INTL-03**: Support Canadian PIPEDA requests

### Advanced Features

- **ADVN-01**: Threat severity indicators per broker (spam risk, identity theft risk)
- **ADVN-02**: Free tier showing exposure without removal
- **ADVN-03**: Browser extension for secure copy-paste

## Out of Scope

Explicitly excluded. Documented to prevent scope creep.

| Feature | Reason |
|---------|--------|
| Social media removal | Platforms don't honor automated requests; requires manual account deletion |
| 100% removal guarantee | Legally and technically impossible; data reappears |
| SSN collection | Massive security liability; most brokers don't need it |
| Credit/dark web monitoring | Scope creep; different domain; well-served by dedicated services |
| Real-time status updates | Broker responses take days-weeks; wastes resources |
| Manual agent service | Expensive to scale; AI-first approach instead |
| Subscription/payment system | Personal use first; add if productizing |

## Traceability

Which phases cover which requirements. Updated during roadmap creation.

| Requirement | Phase | Status |
|-------------|-------|--------|
| PROF-01 | Phase 1 | Complete |
| PROF-02 | Phase 1 | Complete |
| PROF-03 | Phase 1 | Complete |
| PROF-04 | Phase 1 | Complete |
| PROF-05 | Phase 1 | Complete |
| PROF-06 | Phase 1 | Complete |
| DISC-01 | Phase 2 | Complete |
| DISC-02 | Phase 2 | Complete |
| DISC-03 | Phase 2 | Complete |
| ANAL-01 | Phase 3 | Complete |
| ANAL-02 | Phase 3 | Complete |
| ANAL-03 | Phase 3 | Complete |
| ANAL-04 | Phase 3 | Complete |
| REVW-01 | Phase 4 | Complete |
| REVW-02 | Phase 4 | Complete |
| REVW-03 | Phase 4 | Complete |
| REVW-04 | Phase 4 | Complete |
| SUBM-01 | Phase 5 | Complete |
| SUBM-02 | Phase 5 | Complete |
| SUBM-03 | Phase 5 | Complete |
| SUBM-04 | Phase 5 | Complete |
| SUBM-05 | Phase 5 | Complete |
| VERF-01 | Phase 6 | Pending |
| VERF-02 | Phase 6 | Pending |
| VERF-03 | Phase 6 | Pending |
| VERF-04 | Phase 6 | Pending |
| DASH-01 | Phase 6 | Pending |
| DASH-02 | Phase 6 | Pending |
| DASH-03 | Phase 6 | Pending |
| DASH-04 | Phase 6 | Pending |
| MONR-01 | Phase 7 | Pending |
| MONR-02 | Phase 7 | Pending |
| MONR-03 | Phase 7 | Pending |
| FMLY-01 | Phase 8 | Pending |
| FMLY-02 | Phase 8 | Pending |
| FMLY-03 | Phase 8 | Pending |
| FMLY-04 | Phase 8 | Pending |
| DROP-01 | Phase 8 | Pending |
| DROP-02 | Phase 8 | Pending |
| DROP-03 | Phase 8 | Pending |

**Coverage:**
- v1 requirements: 40 total
- Mapped to phases: 40
- Unmapped: 0

---
*Requirements defined: 2026-01-27*
*Last updated: 2026-01-27 after roadmap creation*
