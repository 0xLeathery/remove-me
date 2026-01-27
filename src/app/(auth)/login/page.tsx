import { LoginForm } from "./login-form";

export default function LoginPage() {
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <h1 className="text-2xl font-bold tracking-tight">DataBrokerRemover</h1>
          <p className="mt-2 text-muted-foreground">
            Sign in to manage your data removal requests
          </p>
        </div>
        <LoginForm />
      </div>
    </div>
  );
}
