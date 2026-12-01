import { Suspense } from "react";
import { redirect } from "next/navigation";
import AuthForm from "@/components/AuthForm";
import PasskeyLogin from "@/components/PasskeyLogin";
import { currentUser } from "@/lib/auth";

export const metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }) {
  if (await currentUser()) {
    const { next = "" } = await searchParams;
    redirect(/^\/(app|admin)(\/[\w\-/]*)?$/.test(next) ? next : "/app");
  }
  return (
    <>
      <div>
        <h1>Sign in</h1>
        <p className="lead">Welcome back. Your bot keeps running while you are away.</p>
      </div>
      <Suspense><AuthForm mode="login" /></Suspense>
      <Suspense><PasskeyLogin /></Suspense>
      <p className="au-alt">New to Copixio? <a href="/signup">Create an account</a></p>
    </>
  );
}
