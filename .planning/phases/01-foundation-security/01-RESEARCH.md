# Phase 1: Foundation & Security - Research

**Researched:** 2026-01-27
**Domain:** Authentication, encryption, and secure personal data storage
**Confidence:** HIGH

## Summary

This phase implements passwordless authentication via magic links, client-side encryption of personal data with user-derived keys, and secure document storage. The research confirms that Supabase provides built-in magic link authentication that meets all requirements (7-day sessions, email verification, unlimited devices). For encryption, the Web Crypto API with AES-256-GCM and PBKDF2 key derivation is the established standard for browser-based encryption. Documents should be encrypted client-side before upload to Supabase Storage.

The user decisions from CONTEXT.md constrain this research: magic link only (no passwords), 7-day sessions, up to 5 addresses/3 phones/3 emails per user, strict address validation, and an onboarding wizard flow. This research focuses on implementing these locked decisions, not exploring alternatives.

**Primary recommendation:** Use Supabase Auth for magic links + Supabase Storage for encrypted documents, with Web Crypto API (AES-256-GCM + PBKDF2) for client-side encryption of all personal data before storage.

## Standard Stack

The established libraries/tools for this domain:

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| @supabase/supabase-js | ^2.x | Database, Auth, Storage | Full-stack backend, built-in magic links, RLS security |
| @supabase/ssr | ^0.x | Server-side Supabase client | Required for Next.js App Router SSR patterns |
| next | ^15.x | React framework | App Router, Server Components, middleware for auth |
| react-hook-form | ^7.x | Form state management | Industry standard, minimal re-renders, wizard support |
| zod | ^3.x | Schema validation | Type-safe validation, integrates with RHF |
| @hookform/resolvers | ^3.x | RHF + Zod integration | Bridges validation between libraries |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| zustand | ^4.x | Cross-step state persistence | Wizard form state that survives step changes |
| Web Crypto API | native | AES-256-GCM encryption, PBKDF2 | All client-side encryption (built into browsers) |
| shadcn/ui | latest | UI components | Form inputs, cards, buttons, stepper |
| @radix-ui/* | latest | Accessible primitives | Dialog, dropdown, tooltip (via shadcn) |
| lucide-react | latest | Icons | UI iconography |

### Address Validation
| Service | Purpose | Notes |
|---------|---------|-------|
| Google Address Validation API | CASS-certified address validation | Preferred: USPS Web Tools API shut down Jan 25, 2026 |
| Smarty | Alternative validation | 200M+ addresses, works if Google quotas exhausted |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Supabase Auth | Auth.js | More flexibility, but magic links work out-of-box with Supabase |
| Supabase Auth | Clerk | More features, but adds vendor dependency and cost |
| Web Crypto API | CryptoJS | CryptoJS is slower, less secure; Web Crypto is native |
| zustand | React Context | Context causes more re-renders; zustand is simpler for wizard |

**Installation:**
```bash
npm install @supabase/supabase-js @supabase/ssr next react react-dom
npm install react-hook-form zod @hookform/resolvers zustand
npm install lucide-react
npx shadcn@latest init
```

## Architecture Patterns

### Recommended Project Structure
```
src/
├── app/                      # Next.js App Router pages
│   ├── (auth)/               # Auth routes (login, verify, callback)
│   │   ├── login/
│   │   ├── auth/callback/
│   │   └── verify-email/
│   ├── (protected)/          # Authenticated routes
│   │   ├── onboarding/       # Wizard steps
│   │   ├── profile/          # View/edit profile
│   │   └── documents/        # Document management
│   └── layout.tsx
├── components/
│   ├── ui/                   # shadcn/ui components
│   ├── forms/                # Form components
│   │   ├── wizard/           # Wizard step components
│   │   └── fields/           # Reusable form fields
│   └── profile/              # Profile display cards
├── lib/
│   ├── supabase/
│   │   ├── client.ts         # Browser client
│   │   ├── server.ts         # Server client
│   │   └── middleware.ts     # Auth middleware helpers
│   ├── crypto/
│   │   ├── encryption.ts     # AES-256-GCM encrypt/decrypt
│   │   ├── key-derivation.ts # PBKDF2 key from passphrase
│   │   └── types.ts
│   └── validation/
│       ├── address.ts        # Address validation API
│       └── schemas.ts        # Zod schemas
├── stores/
│   └── wizard-store.ts       # Zustand wizard state
└── types/
    └── profile.ts            # Profile type definitions
```

### Pattern 1: Magic Link Authentication Flow
**What:** Passwordless login using email magic links via Supabase
**When to use:** All authentication (per user decision - no passwords)
**Example:**
```typescript
// Source: https://supabase.com/docs/guides/auth/auth-email-passwordless
import { createBrowserClient } from '@supabase/ssr'

const supabase = createBrowserClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

async function signInWithMagicLink(email: string) {
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: `${window.location.origin}/auth/callback`,
      shouldCreateUser: true, // Creates account if doesn't exist
    },
  })
  return { error }
}
```

### Pattern 2: Client-Side Encryption with User-Derived Key
**What:** Encrypt personal data in browser before storing
**When to use:** All PII (names, addresses, phones, emails)
**Example:**
```typescript
// Source: https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/encrypt
async function deriveKeyFromPassphrase(
  passphrase: string,
  salt: Uint8Array
): Promise<CryptoKey> {
  const encoder = new TextEncoder()
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  )

  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: 600000, // OWASP 2023 recommendation for PBKDF2-SHA256
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

async function encryptData(
  data: string,
  key: CryptoKey
): Promise<{ ciphertext: ArrayBuffer; iv: Uint8Array }> {
  const encoder = new TextEncoder()
  const iv = crypto.getRandomValues(new Uint8Array(12)) // 96-bit IV for AES-GCM

  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoder.encode(data)
  )

  return { ciphertext, iv }
}

async function decryptData(
  ciphertext: ArrayBuffer,
  iv: Uint8Array,
  key: CryptoKey
): Promise<string> {
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    ciphertext
  )

  return new TextDecoder().decode(decrypted)
}
```

### Pattern 3: Multi-Step Wizard with React Hook Form + Zustand
**What:** Guided onboarding with persistent state across steps
**When to use:** Initial profile data collection (per user decision)
**Example:**
```typescript
// Source: https://react-hook-form.com/advanced-usage
// stores/wizard-store.ts
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

interface WizardState {
  step: number
  data: Partial<ProfileData>
  setStep: (step: number) => void
  updateData: (data: Partial<ProfileData>) => void
  reset: () => void
}

export const useWizardStore = create<WizardState>()(
  persist(
    (set) => ({
      step: 1,
      data: {},
      setStep: (step) => set({ step }),
      updateData: (data) => set((state) => ({
        data: { ...state.data, ...data }
      })),
      reset: () => set({ step: 1, data: {} }),
    }),
    { name: 'onboarding-wizard' }
  )
)

// components/forms/wizard/WizardStep.tsx
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'

function WizardStep({ schema, fields, onNext }) {
  const { data, updateData } = useWizardStore()

  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: data,
    mode: 'onBlur',
  })

  const handleSubmit = form.handleSubmit((values) => {
    updateData(values)
    onNext()
  })

  return <form onSubmit={handleSubmit}>{/* fields */}</form>
}
```

### Pattern 4: Encrypted Document Upload
**What:** Encrypt files client-side before uploading to Supabase Storage
**When to use:** Identity document uploads (PROF-02, PROF-04)
**Example:**
```typescript
// Source: https://supabase.com/docs/guides/storage/uploads/standard-uploads
async function uploadEncryptedDocument(
  file: File,
  encryptionKey: CryptoKey,
  userId: string
) {
  // Read file as ArrayBuffer
  const fileBuffer = await file.arrayBuffer()

  // Encrypt the file
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encryptedBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    encryptionKey,
    fileBuffer
  )

  // Combine IV + ciphertext for storage
  const combined = new Uint8Array(iv.length + encryptedBuffer.byteLength)
  combined.set(iv)
  combined.set(new Uint8Array(encryptedBuffer), iv.length)

  // Upload to Supabase Storage
  const { data, error } = await supabase.storage
    .from('documents')
    .upload(
      `${userId}/${crypto.randomUUID()}.encrypted`,
      combined,
      { contentType: 'application/octet-stream' }
    )

  return { data, error }
}
```

### Anti-Patterns to Avoid
- **Storing encryption keys in localStorage:** Keys should be derived from user input each session, never persisted
- **Reusing IVs:** Every encryption operation MUST use a fresh random IV
- **Server-side decryption:** Personal data should only be decrypted in the browser
- **Trusting client-side session data:** Always verify with `supabase.auth.getUser()` on server
- **Using CryptoJS:** Web Crypto API is faster, more secure, and native

## Don't Hand-Roll

Problems that look simple but have existing solutions:

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Magic link tokens | Custom token generation | Supabase Auth OTP | Token security, expiration, rate limiting handled |
| Session management | Custom JWT handling | Supabase Auth sessions | Refresh token rotation, secure cookie handling |
| Encryption | Custom crypto implementation | Web Crypto API | Audited, hardware-accelerated, battle-tested |
| Key derivation | Simple hash of password | PBKDF2 with 600k iterations | Resistant to brute force attacks |
| Address validation | Regex patterns | Google Address Validation API | CASS-certified, handles edge cases |
| Form validation | Custom validation logic | Zod schemas | Type-safe, composable, RHF integration |
| Multi-step form state | React useState + localStorage | Zustand with persist | Proper hydration, devtools, middleware |

**Key insight:** Authentication and encryption have subtle security requirements. A working implementation is not necessarily a secure one. Using established libraries means security audits, CVE patches, and community review.

## Common Pitfalls

### Pitfall 1: Magic Link Opens on Different Device
**What goes wrong:** User clicks magic link on phone, but started login on desktop. Session appears on wrong device.
**Why it happens:** Magic links are URLs - they open wherever clicked.
**How to avoid:**
- Show clear message: "Check your email and click the link on THIS device"
- Use PKCE flow for added security
- Supabase handles this with token exchange in auth callback
**Warning signs:** User complaints about "being logged out" or session confusion

### Pitfall 2: Encryption Key Not Available After Refresh
**What goes wrong:** User refreshes page, encrypted data can't be decrypted.
**Why it happens:** Encryption key was in memory, not re-derivable.
**How to avoid:**
- Derive key from a consistent source (e.g., prompt for passphrase, or derive from auth token claim)
- Store salt in database, re-derive key on each session
- Consider using the user's email + a server-stored secret as derivation input
**Warning signs:** Data displays as encrypted gibberish after page refresh

### Pitfall 3: Lost Data if User Loses Passphrase
**What goes wrong:** User forgets passphrase, all encrypted data unrecoverable.
**Why it happens:** True end-to-end encryption means no backdoor.
**How to avoid:**
- For this project: Consider deriving key from Supabase auth token + server secret
- This trades some E2E security for recoverability (acceptable for personal data removal app)
- Document this tradeoff clearly
**Warning signs:** Requirement PROF-03 mentions "user-specific keys" but doesn't specify passphrase

### Pitfall 4: Address Validation API Costs Spike
**What goes wrong:** Development/testing burns through API quota.
**Why it happens:** Google Address Validation API charges per request.
**How to avoid:**
- Mock validation in development
- Cache validated addresses
- Validate only on blur/submit, not on every keystroke
- Set up billing alerts
**Warning signs:** Unexpected Google Cloud bills

### Pitfall 5: Form Wizard State Lost on Navigation
**What goes wrong:** User navigates away mid-wizard, loses all entered data.
**Why it happens:** React state doesn't survive unmounting.
**How to avoid:**
- Use Zustand with `persist` middleware
- Persist to localStorage after each step
- Show confirmation before leaving incomplete wizard
**Warning signs:** User complaints about starting over

### Pitfall 6: Session Doesn't Persist After 7 Days
**What goes wrong:** User gets logged out unexpectedly.
**Why it happens:** Supabase default session expiry is 1 hour (access token), with 7-day refresh.
**How to avoid:**
- Supabase auto-refreshes sessions when `supabase.auth.getSession()` is called
- Ensure client is created on each page load
- Configure session expiry in Supabase dashboard if needed
**Warning signs:** Users reporting frequent logouts

## Code Examples

Verified patterns from official sources:

### Supabase Auth Callback Route Handler
```typescript
// Source: https://supabase.com/docs/guides/auth/server-side/nextjs
// app/auth/callback/route.ts
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  const next = searchParams.get('next') ?? '/onboarding'

  if (code) {
    const cookieStore = await cookies()
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return cookieStore.getAll()
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            )
          },
        },
      }
    )

    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      return NextResponse.redirect(`${origin}${next}`)
    }
  }

  return NextResponse.redirect(`${origin}/login?error=auth_callback_error`)
}
```

### Zod Schema for Profile with Limits
```typescript
// Source: Zod documentation + user requirements
// lib/validation/schemas.ts
import { z } from 'zod'

const addressSchema = z.object({
  street1: z.string().min(1, 'Street address required'),
  street2: z.string().optional(),
  city: z.string().min(1, 'City required'),
  state: z.string().length(2, 'Use 2-letter state code'),
  zip: z.string().regex(/^\d{5}(-\d{4})?$/, 'Invalid ZIP code'),
  validated: z.boolean().default(false),
})

const phoneSchema = z.object({
  number: z.string().regex(/^\+?1?\d{10,14}$/, 'Invalid phone number'),
  type: z.enum(['mobile', 'home', 'work']),
})

const emailSchema = z.object({
  address: z.string().email('Invalid email address'),
  type: z.enum(['personal', 'work', 'old']),
})

export const profileSchema = z.object({
  firstName: z.string().min(1, 'First name required'),
  lastName: z.string().min(1, 'Last name required'),
  middleName: z.string().optional(),
  addresses: z.array(addressSchema).max(5, 'Maximum 5 addresses'),
  phones: z.array(phoneSchema).max(3, 'Maximum 3 phone numbers'),
  emails: z.array(emailSchema).max(3, 'Maximum 3 email addresses'),
})

export type ProfileData = z.infer<typeof profileSchema>
```

### Middleware for Protected Routes
```typescript
// Source: https://supabase.com/docs/guides/auth/server-side/nextjs
// middleware.ts
import { createServerClient } from '@supabase/ssr'
import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'

export async function middleware(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          )
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  const { data: { user } } = await supabase.auth.getUser()

  // Redirect to login if not authenticated
  if (!user && request.nextUrl.pathname.startsWith('/profile')) {
    return NextResponse.redirect(new URL('/login', request.url))
  }

  return supabaseResponse
}

export const config = {
  matcher: ['/profile/:path*', '/onboarding/:path*', '/documents/:path*'],
}
```

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| USPS Web Tools API | Google Address Validation | Jan 2026 | USPS API shut down; must use Google or alternatives |
| CryptoJS library | Web Crypto API | 2020+ | Native browser API is faster, more secure |
| PBKDF2 100k iterations | PBKDF2 600k iterations | 2023 | OWASP updated recommendation for SHA-256 |
| @supabase/auth-helpers | @supabase/ssr | 2024 | Consolidated SSR package, better Next.js support |
| password + magic link | magic link only | trend | Passwordless reduces attack surface |

**Deprecated/outdated:**
- USPS Web Tools API: Shut down January 25, 2026 - must migrate to alternatives
- @supabase/auth-helpers-nextjs: Replaced by @supabase/ssr
- CryptoJS: Use native Web Crypto API instead

## Open Questions

Things that couldn't be fully resolved:

1. **Encryption Key Derivation Source**
   - What we know: PBKDF2 needs a consistent passphrase to derive the same key
   - What's unclear: Should users enter a separate passphrase, or derive from auth token?
   - Recommendation: Start with auth-token-based derivation (simpler UX), can add passphrase later for higher security

2. **Address Validation Timing**
   - What we know: Google API charges per request; user wants "strict validation"
   - What's unclear: Validate on blur, on submit, or both?
   - Recommendation: Validate on blur for UX, re-validate on submit, cache results

3. **Document Metadata Storage**
   - What we know: Document content must be encrypted; need to track document type
   - What's unclear: Store metadata (filename, type, upload date) encrypted or plaintext?
   - Recommendation: Encrypt filename, store type/date as plaintext metadata for filtering

## Sources

### Primary (HIGH confidence)
- Supabase Auth Docs - magic link configuration, session handling, Next.js integration
  - https://supabase.com/docs/guides/auth/auth-email-passwordless
  - https://supabase.com/docs/guides/auth/server-side/nextjs
- MDN Web Crypto API - AES-GCM encryption, PBKDF2 key derivation
  - https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/encrypt
- Google Address Validation API - CASS certification, API capabilities
  - https://developers.google.com/maps/documentation/address-validation/overview
- React Hook Form - wizard/funnel pattern
  - https://react-hook-form.com/advanced-usage

### Secondary (MEDIUM confidence)
- OWASP Password Storage Cheat Sheet - 600k iterations recommendation
  - Verified via multiple sources including 1Password, LastPass documentation
- shadcn/ui multi-step form patterns
  - https://shadcnstudio.com/blocks/dashboard-and-application/multi-step-form
- Zustand persist middleware for wizard state
  - https://blog.logrocket.com/building-reusable-multi-step-form-react-hook-form-zod/

### Tertiary (LOW confidence)
- USPS Web Tools API shutdown date (Jan 25, 2026) - from Radar blog
  - https://radar.com/blog/usps-api
  - Should verify with official USPS announcement before relying on this

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH - Supabase + Next.js + RHF is well-documented and verified
- Architecture: HIGH - Patterns from official documentation
- Encryption: HIGH - Web Crypto API is W3C standard, MDN documentation authoritative
- Address validation: MEDIUM - USPS shutdown date needs official verification
- Pitfalls: MEDIUM - Based on community patterns and general security knowledge

**Research date:** 2026-01-27
**Valid until:** 2026-02-27 (30 days - stack is stable)
