export function shouldRefreshRoomIdentity(currentIdentity, roomUserId, { nowSec, renewWithinSec } = {}) {
  if (currentIdentity?.userId !== roomUserId) return true;
  return Number.isFinite(nowSec) && Number.isFinite(renewWithinSec) && renewWithinSec > 0
    && (!Number.isFinite(currentIdentity?.expiresAt) || currentIdentity.expiresAt - nowSec <= renewWithinSec);
}

export function shouldIssueGuestHandoff(
  currentIdentity,
  roomUserId,
  hasPreviousAccountSession = false,
  sourceIdentityHasAccountOwner = false,
) {
  if (!currentIdentity?.userId || !roomUserId) return false;
  if (currentIdentity.userId === roomUserId) return true;
  return !hasPreviousAccountSession && !sourceIdentityHasAccountOwner;
}

export function shouldMigrateFavorites(
  currentIdentity,
  roomUserId,
  hasPreviousAccountSession = false,
  sourceIdentityHasAccountOwner = false,
) {
  return Boolean(
    !hasPreviousAccountSession
    && !sourceIdentityHasAccountOwner
    && currentIdentity?.userId
    && roomUserId
    && currentIdentity.userId !== roomUserId,
  );
}
