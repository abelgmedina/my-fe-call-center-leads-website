import type { CommandRole } from "./auth";

/** Pure policy helpers: browser inputs never widen an agent's lead scope. */
export function importAssignee(role: CommandRole, profileId: string | null, requested: string | null) {
  if (role === "owner") return requested;
  return profileId;
}

export function dialListProfiles(role: CommandRole, profileId: string | null, requested: string[]) {
  return role === "owner" ? requested : profileId ? [profileId] : [];
}

export function agentOwnedContactIds(contactIds: string[], assignedContactIds: Iterable<string>) {
  const assigned = new Set(assignedContactIds);
  return contactIds.filter((contactId) => assigned.has(contactId));
}
