/**
 * The production server's entry point. `npm run build` copies this file to
 * `.next/standalone/server.js`, in place of the one `next build` generates
 * (scripts/prepare-standalone.mjs), so `npm start` and the Docker image run
 * it, and nothing in the build starts Next.js any other way.
 *
 *   node .next/standalone/server.js     # by hand; `npm start` sets the data directory first
 *
 * It refuses a Node.js older than the stated minimum, then starts the
 * server with the guard in front of the framework
 * (src/server/standalone.ts, src/lib/security/front.ts). The two files it
 * loads are compiled from those sources into `front/` beside it; in
 * `scripts/` they are not there, and this file is not run from here.
 *
 * Written to load on any Node.js, so that an old one gets the message.
 */
'use strict'
/* eslint-disable @typescript-eslint/no-require-imports -- CommonJS on purpose: this is the entry point of the standalone folder, whose package.json names no module type */

var problem = require('./front/lib/node-floor.js').nodeProblem(process.versions.node)
if (problem) {
  console.error('remove-me: refusing to start. ' + problem)
  process.exit(1)
}

require('./front/server/standalone.js')
  .start(__dirname)
  .catch(function (error) {
    console.error('remove-me: the server could not start.')
    console.error(error)
    process.exit(1)
  })
