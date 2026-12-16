import { createFileRoute } from "@tanstack/react-router";
import { Dashboard } from "../components/Dashboard";

export const Route = createFileRoute("/")({
  loader: () => Date.now(),
  component: Home,
  head: () => ({ meta: [{ title: "کشف‌بار | داشبورد پایش بار" }] }),
});

function Home() {
  const now = Route.useLoaderData();
  return <Dashboard initialTime={now} />;
}
