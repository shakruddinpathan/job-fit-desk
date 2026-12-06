// Vercel serverless function. Vercel runs this file for every /api/* request
// (see the rewrite in vercel.json) and calls the Express app as the handler.
// The React app itself is served by Vercel's CDN from dist/.
import app from '../server/app.js'

export default app
