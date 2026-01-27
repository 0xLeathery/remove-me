/**
 * Address validation module using Google Address Validation API.
 * In development without API key, mocks validation to return input as valid.
 */

export interface ValidatedAddress {
  street1: string
  street2?: string
  city: string
  state: string
  zip: string
  isValid: boolean
  formattedAddress?: string
}

interface AddressInput {
  street1: string
  street2?: string
  city: string
  state: string
  zip: string
}

/**
 * Validates an address using Google Address Validation API.
 * Falls back to mock validation in development or when API key is not configured.
 *
 * @param address - The address to validate
 * @returns ValidatedAddress with validation status and possibly standardized address
 */
export async function validateAddress(address: AddressInput): Promise<ValidatedAddress> {
  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY

  // If no API key, mock validation in development
  if (!apiKey) {
    console.warn('Google Maps API key not configured. Using mock validation.')
    return mockValidateAddress(address)
  }

  try {
    const response = await fetch(
      `https://addressvalidation.googleapis.com/v1:validateAddress?key=${apiKey}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          address: {
            addressLines: [
              address.street1,
              address.street2,
              `${address.city}, ${address.state} ${address.zip}`,
            ].filter(Boolean),
          },
        }),
      }
    )

    if (!response.ok) {
      console.error('Address validation API error:', response.status)
      // Return as valid with warning if API fails
      return {
        ...address,
        isValid: true,
        formattedAddress: formatAddressString(address),
      }
    }

    const data = await response.json()
    const result = data.result

    // Check validation verdict
    const verdict = result?.verdict
    const isValid = verdict?.addressComplete && !verdict?.hasUnconfirmedComponents

    // Get standardized address from response
    const standardizedAddress = result?.address?.formattedAddress

    return {
      street1: address.street1,
      street2: address.street2,
      city: address.city,
      state: address.state,
      zip: address.zip,
      isValid: isValid ?? true,
      formattedAddress: standardizedAddress || formatAddressString(address),
    }
  } catch (error) {
    console.error('Address validation error:', error)
    // Return as valid if API call fails (don't block user)
    return {
      ...address,
      isValid: true,
      formattedAddress: formatAddressString(address),
    }
  }
}

/**
 * Mock validation for development/testing.
 * Returns the address as valid with basic formatting.
 */
function mockValidateAddress(address: AddressInput): ValidatedAddress {
  // Basic format validation
  const hasRequiredFields =
    address.street1.trim().length > 0 &&
    address.city.trim().length > 0 &&
    address.state.trim().length === 2 &&
    /^\d{5}(-\d{4})?$/.test(address.zip.trim())

  return {
    ...address,
    isValid: hasRequiredFields,
    formattedAddress: formatAddressString(address),
  }
}

/**
 * Formats an address into a single string.
 */
function formatAddressString(address: AddressInput): string {
  const parts = [address.street1]
  if (address.street2) {
    parts.push(address.street2)
  }
  parts.push(`${address.city}, ${address.state} ${address.zip}`)
  return parts.join(', ')
}

/**
 * US state codes for dropdown selection.
 */
export const US_STATES = [
  { code: 'AL', name: 'Alabama' },
  { code: 'AK', name: 'Alaska' },
  { code: 'AZ', name: 'Arizona' },
  { code: 'AR', name: 'Arkansas' },
  { code: 'CA', name: 'California' },
  { code: 'CO', name: 'Colorado' },
  { code: 'CT', name: 'Connecticut' },
  { code: 'DE', name: 'Delaware' },
  { code: 'FL', name: 'Florida' },
  { code: 'GA', name: 'Georgia' },
  { code: 'HI', name: 'Hawaii' },
  { code: 'ID', name: 'Idaho' },
  { code: 'IL', name: 'Illinois' },
  { code: 'IN', name: 'Indiana' },
  { code: 'IA', name: 'Iowa' },
  { code: 'KS', name: 'Kansas' },
  { code: 'KY', name: 'Kentucky' },
  { code: 'LA', name: 'Louisiana' },
  { code: 'ME', name: 'Maine' },
  { code: 'MD', name: 'Maryland' },
  { code: 'MA', name: 'Massachusetts' },
  { code: 'MI', name: 'Michigan' },
  { code: 'MN', name: 'Minnesota' },
  { code: 'MS', name: 'Mississippi' },
  { code: 'MO', name: 'Missouri' },
  { code: 'MT', name: 'Montana' },
  { code: 'NE', name: 'Nebraska' },
  { code: 'NV', name: 'Nevada' },
  { code: 'NH', name: 'New Hampshire' },
  { code: 'NJ', name: 'New Jersey' },
  { code: 'NM', name: 'New Mexico' },
  { code: 'NY', name: 'New York' },
  { code: 'NC', name: 'North Carolina' },
  { code: 'ND', name: 'North Dakota' },
  { code: 'OH', name: 'Ohio' },
  { code: 'OK', name: 'Oklahoma' },
  { code: 'OR', name: 'Oregon' },
  { code: 'PA', name: 'Pennsylvania' },
  { code: 'RI', name: 'Rhode Island' },
  { code: 'SC', name: 'South Carolina' },
  { code: 'SD', name: 'South Dakota' },
  { code: 'TN', name: 'Tennessee' },
  { code: 'TX', name: 'Texas' },
  { code: 'UT', name: 'Utah' },
  { code: 'VT', name: 'Vermont' },
  { code: 'VA', name: 'Virginia' },
  { code: 'WA', name: 'Washington' },
  { code: 'WV', name: 'West Virginia' },
  { code: 'WI', name: 'Wisconsin' },
  { code: 'WY', name: 'Wyoming' },
  { code: 'DC', name: 'District of Columbia' },
] as const
