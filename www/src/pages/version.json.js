/**
 * Says which commit this build was made from, so that CI can tell when a
 * deploy is live (see .github/workflows/production.yml).
 */
export function GET() {
  // COMMIT_REF is set by Netlify: https://docs.netlify.com/build/configure-builds/environment-variables/
  return Response.json({ commit: process.env.COMMIT_REF ?? null });
}
