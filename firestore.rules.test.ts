export const SECURITY_TEST_CASES = [
  { id: 1, name: 'Reject unauthenticated read of private account PII', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Reject unverified user profile creation', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Reject cross-user customPieces read/write', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Reject profile creation with forged elo != 1200', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Reject profile Elo jump exceeding ±64 in a single match', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Reject profile displayName edit that also modifies elo', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'Reject mutating immutable ownerId or createdAt on customPieces', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Reject forged client timestamp != request.time', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Reject updating or deleting append-only match history records', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Reject match record where eloAfter - eloBefore != eloDelta', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Reject injecting email PII field into public /users/{uid}', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Reject unbounded leaderboard list query without limit <= 50', expected: 'PERMISSION_DENIED' },
] as const;
