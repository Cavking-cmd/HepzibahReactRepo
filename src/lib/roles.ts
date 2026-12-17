const ROLE_PRIORITY = [
  "AccountsAdmin",
  "Admin",
  "AccountsOfficer",
  // Fellowship roles come before Church Member: officers are usually members too, and should land
  // on their fellowship page.
  "FellowshipAdmin",
  "FellowshipOfficer",
  "ChurchMember",
  "AttendanceOfficer",
  "InventoryOfficer",
];

const ALL_ROLES = [...ROLE_PRIORITY];

const ROLE_ROUTE: Record<string, string> = {
  AccountsAdmin: "/admin",
  Admin: "/admin",
  AccountsOfficer: "/accounts-officer",
  ChurchMember: "/member",
  AttendanceOfficer: "/attendance-officer",
  FellowshipAdmin: "/fellowship-admin",
  FellowshipOfficer: "/fellowship-officer",
  InventoryOfficer: "/inventory-officer",
};

export { ALL_ROLES };

export function routeForRoles(roles: string[]): string {
  const primary = ROLE_PRIORITY.find((r) => roles.includes(r));
  return ROLE_ROUTE[primary ?? ""] ?? "/login";
}
