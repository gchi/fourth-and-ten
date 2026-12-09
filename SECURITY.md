# Security

Report vulnerabilities through the repository's private vulnerability reporting
feature when available. Do not put keys, tokens, ballots, or personal account
information in a public issue. If a credential is exposed, revoke it with its
provider; deleting a file does not remove it from Git history.

## Boundaries

- Personal Kalshi keys are encrypted at rest and bound to a verified Sites user
  ID. The encryption key and optional group credential live in runtime secrets.
  Key setup uses a fixed read-only authentication check. Combo preparation signs
  the fixed creation endpoint. Users submit purchases separately on Kalshi.
- Public visitors can browse markets. Group records, voter attribution and
  ballot writes require authenticated identity. Any signed-in member can change
  settings, lock or reopen voting, and start the next round. Personal keys and
  ballots can be changed only by their own account. Voter names/email fallbacks are
  visible to other signed-in members; ballots are not anonymous.
- Production identity comes from the trusted Sites gateway. Never expose the
  Worker directly behind a proxy that accepts caller-supplied
  `oai-authenticated-user-*` headers. The local development identity is not a
  production authentication system.
- Initialize a new deployment privately so the intended organizer claims it
  before expanding access. Any signed-in visitor admitted by the Site's access
  policy can join that Site's single group.
- Upstream Kalshi destinations, returned market tickers and sides are validated.
  Redirects cannot forward signed credentials. Logs omit upstream bodies and
  credential values.

## Repository checks

CI runs a public-source guard, Gitleaks, dependency auditing, type checking, unit tests, Worker/D1
regressions and a production build. CI has read-only repository permissions,
uses pinned actions and receives no deployment or Kalshi secrets. It does not
place bets. Keep dependency security advisories under review; scans are useful
checks, not a guarantee that all vulnerabilities have been found.
