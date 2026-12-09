import { useQuery } from "@tanstack/react-query"
import { createFileRoute, Navigate, redirect } from "@tanstack/react-router"

import { MetricsService } from "@/client"
import useAuth from "@/hooks/useAuth"
import { canReadUsersAndMetrics } from "@/lib/roles"

export const Route = createFileRoute("/_layout/metrics")({
  component: MetricsPage,
  beforeLoad: ({ context: { currentUser } }) => {
    if (!canReadUsersAndMetrics(currentUser.role)) {
      throw redirect({ to: "/", replace: true })
    }
  },
  head: () => ({ meta: [{ title: "Metrics - FastAPI Template" }] }),
})

function MetricsSummary() {
  const { data: metrics, isError } = useQuery({
    queryFn: async ({ signal }) =>
      (await MetricsService.readMetrics({ signal })).data,
    queryKey: ["metrics"],
  })

  if (isError) return <p role="alert">Unable to load metrics.</p>
  if (!metrics) return <p>Loading metrics…</p>

  return (
    <dl className="grid gap-4 sm:grid-cols-2">
      <div className="rounded-lg border p-4">
        <dt className="text-muted-foreground">Total users</dt>
        <dd className="text-2xl font-semibold">{metrics.total_users}</dd>
      </div>
      <div className="rounded-lg border p-4">
        <dt className="text-muted-foreground">Active users</dt>
        <dd className="text-2xl font-semibold">{metrics.active_users}</dd>
      </div>
    </dl>
  )
}

function MetricsPage() {
  const { user } = useAuth()
  if (!user) return null
  if (!canReadUsersAndMetrics(user.role)) return <Navigate to="/" replace />

  return (
    <section className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold tracking-tight">Metrics</h1>
      <MetricsSummary />
    </section>
  )
}
