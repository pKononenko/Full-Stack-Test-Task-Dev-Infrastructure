import { useQuery } from "@tanstack/react-query"
import { createFileRoute, Navigate, redirect } from "@tanstack/react-router"

import { type UserPublic, UsersService } from "@/client"
import AddUser from "@/components/Admin/AddUser"
import {
  adminColumns,
  columns,
  type UserTableData,
} from "@/components/Admin/columns"
import { DataTable } from "@/components/Common/DataTable"
import PendingUsers from "@/components/Pending/PendingUsers"
import useAuth from "@/hooks/useAuth"
import { canReadUsersAndMetrics } from "@/lib/roles"

export const Route = createFileRoute("/_layout/admin")({
  component: UsersPage,
  beforeLoad: ({ context: { currentUser } }) => {
    if (!canReadUsersAndMetrics(currentUser.role)) {
      throw redirect({ to: "/", replace: true })
    }
  },
  head: () => ({
    meta: [
      {
        title: "Users - FastAPI Template",
      },
    ],
  }),
})

function UsersTable({ currentUser }: { currentUser: UserPublic }) {
  const { data: users, isError } = useQuery({
    queryFn: async ({ signal }) =>
      (await UsersService.readUsers({ query: { skip: 0, limit: 100 }, signal }))
        .data,
    queryKey: ["users"],
  })

  if (isError) return <p role="alert">Unable to load users.</p>
  if (!users) return <PendingUsers />

  const tableData: UserTableData[] = users.data.map((user) => ({
    ...user,
    isCurrentUser: currentUser.id === user.id,
  }))

  return (
    <DataTable
      columns={currentUser.role === "admin" ? adminColumns : columns}
      data={tableData}
    />
  )
}

function UsersPage() {
  const { user } = useAuth()
  if (!user) return null
  if (!canReadUsersAndMetrics(user.role)) return <Navigate to="/" replace />

  const canManage = user.role === "admin"

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Users</h1>
          <p className="text-muted-foreground">
            {canManage
              ? "Manage user accounts and permissions"
              : "View user accounts"}
          </p>
        </div>
        {canManage && <AddUser />}
      </div>
      <UsersTable currentUser={user} />
    </div>
  )
}
