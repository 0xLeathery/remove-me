'use client'

import { useState } from 'react'
import { ScriptFields } from '@/components/forms/script-fields'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'

/**
 * "Restore from a backup file", on the first screen while there is no
 * vault. The file's bytes are posted as they are to `/setup/restore`; its
 * name is not sent. The server checks the file and says why when it will
 * not take it. A restored vault is locked: the next screen is the unlock
 * screen, reached by a full page load.
 *
 * The box and the button are off until the page's scripts have loaded
 * (`ScriptFields`): the chosen file is held by the script, which would not
 * see one chosen before it ran.
 */
export function RestoreBackup() {
  const [file, setFile] = useState<File | null>(null)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string>()

  const restore = async () => {
    if (!file) return
    setWorking(true)
    setError(undefined)
    try {
      const response = await fetch('/setup/restore', {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream' },
        body: file,
        cache: 'no-store',
      })
      const result = (await response.json().catch(() => null)) as { ok?: boolean; error?: string } | null
      if (response.ok && result?.ok) {
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- deliberate full page load, see above
        window.location.assign('/unlock?restored=1')
        return
      }
      setError(result?.error ?? 'The app did not accept the file. Nothing was restored.')
    } catch {
      setError('The file could not be sent to the app. Nothing was restored.')
    }
    setWorking(false)
  }

  return (
    <section aria-labelledby="restore-heading" className="mt-10 border-t pt-6">
      <h2 id="restore-heading" className="text-lg font-semibold">
        Restore from a backup file
      </h2>
      <p className="text-muted-foreground mt-2 text-sm">
        If you downloaded a backup from this app’s Settings, choose that file to bring the vault
        back. It opens with the passphrase, or the recovery key, it had when the backup was made.
        The file stays on this machine.
      </p>

      {/* Off until the page's scripts have loaded: a file chosen before then would not be seen by the script that sends it. */}
      <ScriptFields labelledBy="restore-heading">
        <div className="mt-4 space-y-2">
          <Label htmlFor="backup-file">Backup file</Label>
          <input
            id="backup-file"
            type="file"
            accept=".db"
            className="block w-full text-sm file:mr-3 file:rounded-md file:border file:bg-transparent file:px-3 file:py-1.5 file:text-sm file:font-medium"
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null)
              setError(undefined)
            }}
          />
        </div>

        <p role="alert" aria-live="assertive" data-testid="restore-error" className="text-destructive mt-3 min-h-5 text-sm">
          {error}
        </p>

        <Button type="button" variant="outline" className="mt-1 w-full" disabled={!file || working} onClick={restore}>
          {working ? 'Checking the file…' : 'Restore'}
        </Button>
      </ScriptFields>
    </section>
  )
}
