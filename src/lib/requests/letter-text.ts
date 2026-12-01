/** The whole letter as one piece of text, as "Copy letter" gives it. */
export function letterText(subject: string, body: string): string {
  return `Subject: ${subject}\n\n${body}`
}
