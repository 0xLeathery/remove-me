/**
 * The name as requests give it: first and last name. A middle name is not
 * disclosed unless the person writes it into the letter.
 */
export function requestName(profile: { firstName: string; lastName: string }): string {
  return `${profile.firstName} ${profile.lastName}`
}
