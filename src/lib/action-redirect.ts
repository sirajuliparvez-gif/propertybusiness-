// How most server actions finish: a redirect, which reaches the form as an error with this digest,
// "NEXT_REDIRECT;push;/bn/tenants;307;".
export const isRedirect = (error: unknown): error is { digest: string } =>
  typeof error === "object" && error !== null && "digest" in error && String(error.digest).startsWith("NEXT_REDIRECT");

// A redirect means it was saved, unless the action sent the person away instead: to the page that says
// only an admin may do this, or to the login page.
export function redirectMeansSaved(error: unknown) {
  if (!isRedirect(error)) return false;
  const path = String(error.digest).split(";")[2]?.split("?")[0] ?? "";
  return !/\/(forbidden|login)$/.test(path);
}
