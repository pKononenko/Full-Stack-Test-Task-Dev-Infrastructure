import type { UserRole } from "@/client"

export const userRoles = ["member", "manager", "admin"] as const

export const roleLabels: Record<UserRole, string> = {
  admin: "Admin",
  manager: "Manager",
  member: "Member",
}

export function canReadUsersAndMetrics(role: UserRole | undefined) {
  return role === "admin" || role === "manager"
}
