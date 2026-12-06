"use client";
// 3 Dec (owner): a guided tour for a new user. It starts by itself on the first visit after sign-up, walks through
// every page of the app (highlighting each area with an explanation), and moves to the next page with "Next".
// "Skip tour" ends it. Finished or skipped is stored on the account (POST /api/tour); "Take the tour" in the menu
// starts it again. Progress between pages is kept in sessionStorage.
import { useCallback, useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { driver } from "driver.js";
import "driver.js/dist/driver.css";

const KEY = "cx_tour";
const visible = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
const first = (...sels) => () => { for (const s of sels) { for (const el of document.querySelectorAll(s)) if (visible(el)) return el; } return undefined; };
// an element whose heading says `text` (the closest `box` around it)
const byHeading = (box, text, hs = "h2,h3,b") => () => {
  for (const h of document.querySelectorAll(`.ap-main ${hs}`)) if (h.textContent.trim().startsWith(text)) { const el = h.closest(box); if (visible(el)) return el; }
  return undefined;
};
const navLink = (href) => first(`.ap-side .ap-nav a[href="${href}"]`, `.ap-mobilebar nav a[href="${href}"]`);

// One entry per page, in menu order. Steps whose element is not on the page (e.g. no groups yet) are left out.
const PAGES = [
  { path: "/app", name: "Dashboard", steps: [
    { center: true, title: "Welcome to Copixio", text: "This short tour shows every page and what it does. It takes about two minutes. Use Next to go on, or Skip tour to close it. You can start it again any time from the menu (Take the tour)." },
    { el: first(".ap-side .ap-nav", ".ap-mobilebar nav"), title: "The menu", text: "Every page of Copixio is here. The tour visits them in this order: Dashboard, Connections, Signal groups, Favourites, Trades, Manual trade, Risk & safety, Billing and Settings." },
    { el: first(".ap-top .seg"), title: "Period", text: "Choose the period the numbers below cover: today, this week, this month or all time." },
    { el: first(".ap-main > section.panel:nth-of-type(1)"), title: "Your results", text: "Net result in USDT after fees, how many trades closed, how many won and lost, and your win rate for the chosen period." },
    { el: first(".ap-main > section.panel:nth-of-type(2)"), title: "Bot activity", text: "Open trades right now, the groups and channels you follow, how many are trading, and how many signals the bot read, traded or skipped." },
    { el: first(".dash-grid > .panel:nth-child(1)"), title: "Open trades", text: "Positions the bot has open for you, with the entry and the stop loss. All trades opens the full list." },
    { el: first(".dash-grid > .panel:nth-child(2)"), title: "Accounts", text: "Your connected exchanges, Telegram and your plan. A red label means something needs your attention, for example an API key that stopped working." },
    { el: first(".ap-main > section.panel:nth-of-type(3)"), title: "Results by group", text: "How each signal group is doing: trades, wins, losses and result. Use this to keep the groups that work and switch off the ones that do not." },
  ] },
  { path: "/app/connections", name: "Connections", steps: [
    { el: first(".ap-top"), title: "Connections", text: "Everything Copixio needs to trade for you is connected on this page: an exchange or broker account, and the places your signals come from." },
    { el: first(".ex-pick", ".tiles"), title: "Exchanges", text: "Connect your exchange with an API key that can trade but NOT withdraw. Your money stays on your exchange; Copixio only places orders. MetaTrader 5 connects through the free Copixio EA." },
    { el: byHeading("article", "Telegram"), title: "Telegram", text: "Sign in with your Telegram account so the bot can read the signal groups and channels you choose. It only reads; it never posts from your account." },
    { el: byHeading("article", "WhatsApp"), title: "WhatsApp", text: "Signals from WhatsApp groups: link your WhatsApp by scanning a QR code, like WhatsApp Web, then choose the groups." },
  ] },
  { path: "/app/groups", name: "Signal groups", steps: [
    { el: first(".ap-top"), title: "Signal groups", text: "The groups and channels the bot reads, and the money rules for each one. Each group has its own rules." },
    { el: first(".grp-bar"), title: "Add groups", text: "Add the Telegram groups and channels, or the WhatsApp groups, whose signals you want traded. The counter shows how many are trading." },
    { el: first(".grp-list"), title: "Your groups", text: "Pick a group here to see and change its rules. A green dot means the group is trading." },
    { el: byHeading(".rsec", "Trade on", "b"), title: "Trade on", text: "Which of your exchange accounts this group's signals use." },
    { el: byHeading(".rsec", "Market", "b"), title: "Market", text: "Spot, futures or both. On spot only long (buy) signals are traded; futures can go long and short with your leverage." },
    { el: byHeading(".rsec", "Position size", "b"), title: "Position size", text: "How much each trade uses (fixed USDT or a % of your free balance) and how many trades this group may have open at once." },
    { el: byHeading(".rsec", "Stop loss", "b"), title: "Stop loss", text: "Use the signal's stop loss or your own %. Optionally move the stop to break-even after the first target." },
    { el: byHeading(".rsec", "Take profit", "b"), title: "Take profit", text: "Use the signal's targets or your own %, and how to sell over the targets." },
    { el: byHeading(".rsec", "Entry", "b"), title: "Entry and slippage protection", text: "If the price already moved too far past the signal's entry (1% by default), the bot does not chase it. It waits for the price to come back, up to the hours you set." },
    { el: byHeading(".rsec", "Loss limits", "b"), title: "Loss limits", text: "Stop this group after it loses a set amount in a day, week or month." },
    { el: byHeading(".rsec", "Who can post signals", "b"), title: "Who can post signals", text: "Trade signals from everyone in the group, only its admins, or only the people you choose." },
    { el: first(".rules-f"), title: "Start trading", text: "Save and start trading switches the group on. The first time, Copixio shows the slippage protection note for you to confirm." },
  ] },
  { path: "/app/favourites", name: "Favourites", steps: [
    { el: first(".fv-mode"), title: "Favourites only", text: "Optional: trade only the coins you starred. When it is off, every signal that fits your rules is traded." },
    { el: first(".fv-search"), title: "Find a coin", text: "Search any coin and star it to add it to your favourites." },
    { el: first(".fv-list"), title: "My favourites", text: "The coins you starred. Remove one with its star." },
  ] },
  { path: "/app/trades", name: "Trades", steps: [
    { el: first(".ap-top .seg"), title: "Open, closed and the signal log", text: "Open shows live positions with their price and P&L. Closed shows the last 30 days. Signal log shows every message the bot read and what it did with it, including why a signal was skipped." },
    { el: first(".ap-main > section.panel"), title: "Your trades", text: "Each trade with its group, size, entry, stop loss and targets. You can close an open trade yourself here at any time." },
  ] },
  { path: "/app/manual", name: "Manual trade", steps: [
    { el: first(".ap-top"), title: "Manual trade", text: "Paste or type a signal yourself and Copixio places it on your exchange with the same rules, like a signal from a group." },
    { el: first(".mt-grid", ".ap-main .panel"), title: "Your signal", text: "Write the coin, side, entry, stop loss and targets, choose the account, market and size, then check the preview before you place it." },
  ] },
  { path: "/app/risk", name: "Risk & safety", steps: [
    { el: first(".rk-kill"), title: "Kill switch", text: "One button that stops the bot and closes every open trade at market. Use it if something looks wrong. You can switch the bot back on afterwards." },
    { el: byHeading(".panel", "Account loss limits"), title: "Account loss limits", text: "Limits for your whole account per day, week and month. When one is reached, no new trade opens until the period ends." },
  ] },
  { path: "/app/billing", name: "Billing", steps: [
    { el: byHeading(".panel", "Choose a plan"), title: "Plans", text: "Your plan decides how many groups can trade at once and how many exchange accounts you can connect. Click a plan to pay by card or USDT, or get it free with our Binance referral link." },
    { el: byHeading(".panel", "Payments"), title: "Payments", text: "Your payments and the date your plan runs until." },
  ] },
  { path: "/app/settings", name: "Settings", steps: [
    { el: byHeading(".panel", "Bot"), title: "Bot", text: "Pause or resume the bot. While it is paused, no new trades are opened." },
    { el: byHeading(".panel", "Telegram notifications"), title: "Notifications", text: "Get a Telegram message from Copixio for every trade opened and closed." },
    { center: true, title: "You are ready", text: "That is the whole tour. Connect an exchange, add a signal group, check its rules and start trading. Start small, and watch your first trades. You can replay this tour from the menu." },
  ] },
];

const DONE = "cx_tour_done"; // set when finished / skipped, so the layout's autoStart (server-rendered once) cannot restart it
const isDone = () => { try { return sessionStorage.getItem(DONE) === "1"; } catch { return false; } };
const read = () => { try { return JSON.parse(sessionStorage.getItem(KEY) || "null"); } catch { return null; } };
const write = (v) => { try { if (v) sessionStorage.setItem(KEY, JSON.stringify(v)); else sessionStorage.removeItem(KEY); } catch { /* private mode */ } };

export default function AppTour({ autoStart }) {
  const path = usePathname();
  const router = useRouter();
  const drv = useRef(null);
  const timer = useRef(null);

  const finish = useCallback(() => {
    write(null);
    try { sessionStorage.setItem(DONE, "1"); } catch { /* private mode */ }
    fetch("/api/tour", { method: "POST" }).catch(() => {});
  }, []);

  const run = useCallback((pageIdx, attempt = 0) => {
    const page = PAGES[pageIdx];
    const nextPage = PAGES[pageIdx + 1];
    const found = page.steps.map((s) => ({ s, el: s.center ? undefined : s.el() }));
    // a page that loads its data after it paints: give it up to ~2 s before leaving out the steps it has not drawn
    if (attempt < 3 && found.some(({ s, el }) => !s.center && !el)) { timer.current = setTimeout(() => run(pageIdx, attempt + 1), 700); return; }
    const steps = found
      .filter(({ s, el }) => s.center || el)
      .map(({ s, el }) => ({ element: el, popover: { title: s.title, description: s.text } }));
    if (!steps.length) { // nothing to show on this page (e.g. an empty state): go straight on
      if (nextPage) { write({ page: pageIdx + 1 }); router.push(nextPage.path); } else finish();
      return;
    }
    const last = steps[steps.length - 1];
    last.popover.nextBtnText = nextPage ? `Next: ${nextPage.name} →` : "Finish";
    let leaving = false;
    drv.current?.destroy();
    const d = driver({
      steps,
      showProgress: true,
      progressText: `${page.name} · {{current}} of {{total}}`,
      nextBtnText: "Next →",
      prevBtnText: "← Back",
      doneBtnText: nextPage ? `Next: ${nextPage.name} →` : "Finish",
      popoverClass: "cx-tour",
      overlayOpacity: 0.55,
      stagePadding: 6,
      stageRadius: 10,
      allowClose: true,
      onPopoverRender: (pop) => {
        // a "Skip tour" button beside Back / Next
        if (pop.footerButtons.querySelector(".cx-skip")) return;
        const b = document.createElement("button");
        b.type = "button"; b.className = "cx-skip"; b.textContent = "Skip tour";
        b.onclick = () => { leaving = true; d.destroy(); finish(); };
        pop.footer.insertBefore(b, pop.footer.firstChild);
      },
      onNextClick: () => {
        if (d.isLastStep()) {
          leaving = true; d.destroy();
          if (nextPage) { write({ page: pageIdx + 1 }); router.push(nextPage.path); } else finish();
          return;
        }
        d.moveNext();
      },
      onDestroyStarted: () => { if (!leaving) { leaving = true; d.destroy(); finish(); } else d.destroy(); },
    });
    drv.current = d;
    d.drive();
  }, [finish, router]);

  // start on the first visit, or continue on the page the tour moved to
  useEffect(() => {
    let st = read();
    if (!st && autoStart && !isDone() && path === "/app") { st = { page: 0 }; write(st); }
    if (!st) return undefined;
    const idx = PAGES.findIndex((p) => p.path === path);
    if (idx !== st.page) return undefined;
    timer.current = setTimeout(() => run(idx), 700); // let the page paint
    return () => { clearTimeout(timer.current); drv.current?.destroy(); }; // e.g. the Back button during the tour
  }, [path, autoStart, run]);

  useEffect(() => () => drv.current?.destroy(), []);
  return null;
}

// "Take the tour" in the menu
export function TourButton() {
  const router = useRouter();
  const path = usePathname();
  return (
    <button className="ap-logout" type="button" onClick={() => {
      try { sessionStorage.removeItem(DONE); } catch { /* private mode */ }
      write({ page: 0 });
      if (path === "/app") window.location.reload(); else router.push("/app");
    }}>Take the tour</button>
  );
}
