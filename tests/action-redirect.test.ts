import assert from "node:assert/strict";
import test from "node:test";
import { isRedirect, redirectMeansSaved } from "../src/lib/action-redirect";

const redirectTo = (path: string) => ({ digest: `NEXT_REDIRECT;push;${path};307;` });

test("finishing on another page means it was saved", () => {
  assert.equal(redirectMeansSaved(redirectTo("/bn/tenants")), true);
  assert.equal(redirectMeansSaved(redirectTo("/en/properties/p1?tab=staff")), true);
});

test("being sent to the admin-only or login page does not mean it was saved", () => {
  for (const path of ["/bn/forbidden", "/en/forbidden", "/bn/login", "/bn/login?next=/bn"]) {
    assert.equal(isRedirect(redirectTo(path)), true);
    assert.equal(redirectMeansSaved(redirectTo(path)), false);
  }
});

test("a real error is neither", () => {
  for (const error of [new Error("x"), { digest: "123" }, null, undefined, "NEXT_REDIRECT"]) {
    assert.equal(isRedirect(error), false);
    assert.equal(redirectMeansSaved(error), false);
  }
});
