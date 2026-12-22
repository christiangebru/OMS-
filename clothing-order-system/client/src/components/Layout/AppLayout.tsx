import { Suspense } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { Sidebar } from "./Sidebar";
import { Header } from "./Header";
import { BackLink } from "../BackLink";
import { PageErrorBoundary } from "../PageErrorBoundary";
import { PasscodeSetup } from "../Passcode";
import { Skeleton } from "../ui/PageHeader";
import { NavIcon } from "./NavIcon";
import { Button } from "../ui/Button";
import { useAuth } from "@/context/AuthContext";

export function AppLayout() {
  const { pathname } = useLocation();
  const { offerPasscode, closeOffer, offline, refreshMe } = useAuth();
  // A new section fades in; moving between tabs or garments of the same page does not.
  const parts = pathname.split("/").filter(Boolean);
  const page = parts[0] === "settings" ? "settings" : `${parts[0] || "home"}:${parts.length}`;

  return (
    <div className="flex min-h-screen bg-canvas print:min-h-0 print:bg-white">
      <div className="print:hidden">
        <Sidebar />
      </div>
      <div className="flex min-w-0 flex-1 flex-col print:bg-white">
        <div className="contents print:hidden">
          <Header />
        </div>
        <main className="flex-1 overflow-auto bg-canvas p-4 pb-24 sm:p-6 sm:pb-24 lg:p-8 print:overflow-visible print:bg-white print:p-0">
          <div className="mx-auto max-w-7xl print:max-w-none print:bg-white">
            {offline && (
              <div role="status" className="glass-note rise mb-4 flex items-center gap-3 rounded-2xl py-1.5 pl-4 pr-1.5 text-sm font-semibold text-ink print:hidden">
                <NavIcon name="alert" className="h-5 w-5 shrink-0 text-ink-muted" />
                <span className="min-w-0 flex-1">Cannot reach the server. Trying again…</span>
                <Button type="button" variant="ghost" onClick={() => void refreshMe()}>Try now</Button>
              </div>
            )}
            <BackLink />
            <PageErrorBoundary>
              <Suspense key={page} fallback={<PageLoading />}>
                <div className="page-in">
                  <Outlet />
                </div>
              </Suspense>
            </PageErrorBoundary>
          </div>
        </main>
      </div>
      {offerPasscode && <PasscodeSetup offer onClose={closeOffer} />}
    </div>
  );
}

/** Stays invisible for a moment, so a page that opens at once does not flicker. */
function PageLoading() {
  return (
    <div className="late-in space-y-4" aria-label="Loading">
      <Skeleton className="h-10 w-48" />
      <Skeleton className="h-40" />
      <Skeleton className="h-40" />
    </div>
  );
}
