import { useQueryClient } from "@tanstack/react-query"
import { createFileRoute, Outlet, redirect } from "@tanstack/react-router"
import { isAxiosError } from "axios"
import { useEffect } from "react"

import { Footer } from "@/components/Common/Footer"
import AppSidebar from "@/components/Sidebar/AppSidebar"
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar"
import useAuth, { currentUserQueryOptions, isLoggedIn } from "@/hooks/useAuth"
import { canReadUsersAndMetrics } from "@/lib/roles"

export const Route = createFileRoute("/_layout")({
  component: Layout,
  beforeLoad: async ({ context: { queryClient } }) => {
    if (!isLoggedIn()) {
      throw redirect({
        to: "/login",
      })
    }

    try {
      const currentUser = await queryClient.fetchQuery(currentUserQueryOptions)
      return { currentUser }
    } catch (error) {
      if (isAxiosError(error) && error.response?.status === 401) {
        throw redirect({ to: "/login", replace: true })
      }
      throw error
    }
  },
})

function Layout() {
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const role = user?.role

  useEffect(() => {
    if (!canReadUsersAndMetrics(role)) {
      queryClient.removeQueries({ queryKey: ["users"] })
      queryClient.removeQueries({ queryKey: ["metrics"] })
    }
    if (role !== "admin") {
      queryClient.removeQueries({ queryKey: ["items", "admin"] })
    }
  }, [queryClient, role])

  return (
    <SidebarProvider>
      <AppSidebar />
      <SidebarInset>
        <header className="sticky top-0 z-10 flex h-16 shrink-0 items-center gap-2 border-b bg-background px-4">
          <SidebarTrigger className="-ml-1 text-muted-foreground" />
        </header>
        <main className="flex-1 p-6 md:p-8">
          <div className="mx-auto max-w-7xl">
            <Outlet />
          </div>
        </main>
        <Footer />
      </SidebarInset>
    </SidebarProvider>
  )
}
