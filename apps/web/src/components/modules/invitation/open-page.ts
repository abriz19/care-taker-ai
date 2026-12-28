/**
 * A page load and not the router: it leaves nothing of this page behind, not
 * the token, not older data of the account and not the page's referrer policy.
 */
export function openPage(path: string) {
  window.location.replace(path);
}
