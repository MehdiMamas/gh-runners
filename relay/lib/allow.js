// allowedIds reads ALLOWED_IDS: the numeric ids of the GitHub accounts that
// may use this relay, separated by commas. Ids, not logins: a login can be
// renamed and then taken by someone else. Empty means nobody.
export function allowedIds(value = process.env.ALLOWED_IDS) {
  return new Set((value || '').split(',').map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n > 0));
}
