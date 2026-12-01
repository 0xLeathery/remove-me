'use client'

import { createContext } from 'react'

/**
 * The person mark the app's frame was rendered under: the header that names
 * the person, which is not rendered again when a link inside the app is
 * followed. `VaultWatch` provides it; `PersonPage` compares the page's own
 * mark with it. `null` outside the frame.
 */
export const FramePersonContext = createContext<string | null>(null)
