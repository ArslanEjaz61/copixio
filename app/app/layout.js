import "./app.css";
import { redirect } from "next/navigation";
import { Brand } from "@/components/Logo";
import { AppNav, LogoutButton } from "@/components/app/AppNav";
import AppTour, { TourButton } from "@/components/app/AppTour";
import TermsGate from "@/components/app/TermsGate";
import { currentUser } from "@/lib/auth";
import { TERMS_VERSION } from "@/lib/terms";

export const dynamic = "force-dynamic";
const TOUR_SINCE = new Date("2026-12-03T00:00:00Z"); // the tour starts by itself only for accounts made from now on
export const metadata = { title: "Dashboard" };

export default async function AppLayout({ children }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  // 3 Dec: nothing in the app opens before the current Terms of Use + Risk Disclaimer are accepted
  const termsOk = user.termsVersion === TERMS_VERSION;
  return (
    <div className="ap">
      <aside className="ap-side">
        <Brand href="/app" size={28} />
        <AppNav admin={user.role === "admin"} />
        <div className="ap-user">
          <b>{user.name || "Your account"}</b>
          <span>{user.email}</span>
          {termsOk && <TourButton />}
          <LogoutButton />
        </div>
      </aside>
      <div>
        <div className="ap-mobilebar">
          <Brand href="/app" size={24} />
          <AppNav className="" admin={user.role === "admin"} />
        </div>
        <main className="ap-main">{termsOk ? children : <TermsGate version={TERMS_VERSION} />}</main>
      </div>
      {termsOk && <AppTour autoStart={!user.tourDoneAt && new Date(user.createdAt) >= TOUR_SINCE} />}
    </div>
  );
}
