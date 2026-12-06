
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useToast } from "@/hooks/use-toast";
import { MessageCircle, Eye, EyeOff } from "lucide-react";
import { mongoLogin, mongoRegister, setMongoToken } from "@/lib/storage";

const loginSchema = z.object({
  email: z.string().email("Invalid email"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

const registerSchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters"),
  username: z
    .string()
    .min(3, "Username must be at least 3 characters")
    .regex(/^[a-z0-9_]+$/, "Only lowercase letters, numbers, underscores"),
  email: z.string().email("Invalid email"),
  phone: z
    .string()
    .min(7, "Invalid phone number")
    .regex(/^\+?[0-9\s\-()+]+$/, "Invalid phone format"),
  password: z.string().min(6, "Password must be at least 6 characters"),
  confirm_password: z.string(),
}).refine(
  (data) => data.password === data.confirm_password,
  { message: "Passwords don't match", path: ["confirm_password"] },
);

type LoginForm = z.infer<typeof loginSchema>;
type RegisterForm = z.infer<typeof registerSchema>;

const REMEMBERED_LOGIN_KEY = "whatschat_remembered_login";

function getRememberedLogin(): LoginForm {
  try {
    const raw = window.localStorage.getItem(REMEMBERED_LOGIN_KEY);

    if (!raw) {
      return { email: "", password: "" };
    }

    const saved = JSON.parse(raw) as Partial<LoginForm>;

    return {
      email: typeof saved.email === "string" ? saved.email : "",
      password: typeof saved.password === "string" ? saved.password : "",
    };
  } catch {
    return { email: "", password: "" };
  }
}

export default function AuthPage() {
  const [mode, setMode] = useState<"login" | "register">(() =>
    new URLSearchParams(window.location.search).has("invite")
      ? "register"
      : "login",
  );

  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  const [rememberMe, setRememberMe] = useState(() => {
    try {
      return Boolean(window.localStorage.getItem(REMEMBERED_LOGIN_KEY));
    } catch {
      return false;
    }
  });

  const { toast } = useToast();

  const loginForm = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
    defaultValues: getRememberedLogin(),
  });

  const registerForm = useForm<RegisterForm>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      name: "",
      username: "",
      email: "",
      phone: "",
      password: "",
      confirm_password: "",
    },
  });

  const handleLogin = async (data: LoginForm) => {
    setLoading(true);

    try {
      const result = await mongoLogin(data.email, data.password);

      if (rememberMe) {
        window.localStorage.setItem(
          REMEMBERED_LOGIN_KEY,
          JSON.stringify(data),
        );
      } else {
        window.localStorage.removeItem(REMEMBERED_LOGIN_KEY);
      }

      setMongoToken(result.token);
      window.location.reload();
    } catch (error) {
      toast({
        title: "Login failed",
        description:
          error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (data: RegisterForm) => {
    setLoading(true);

    try {
      const result = await mongoRegister({
        name: data.name,
        username: data.username,
        email: data.email,
        phone: data.phone,
        password: data.password,
      });

      setMongoToken(result.token);

      toast({
        title: "Welcome!",
        description: "Account created successfully.",
      });

      window.location.reload();
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unexpected error. Please try again.";

      toast({
        title: "Registration error",
        description: message,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 overflow-y-auto overscroll-y-contain bg-gradient-to-br from-[#128C7E] to-[#075E54] dark:from-gray-900 dark:to-gray-800">
      <main className="flex min-h-full w-full items-center justify-center px-4 py-8 sm:px-6 sm:py-10">
        <div className="my-auto w-full max-w-md">
          {/* Logo */}
          <header className="mb-6 text-center sm:mb-8">
            <div className="mb-3 inline-flex h-16 w-16 items-center justify-center rounded-full bg-white/10 backdrop-blur sm:mb-4 sm:h-20 sm:w-20">
              <MessageCircle className="h-8 w-8 text-white sm:h-10 sm:w-10" />
            </div>

            <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
              WhatsChat
            </h1>

            <p className="mt-1 text-sm text-white/70">
              Simple. Reliable. Private.
            </p>
          </header>

          {/* Authentication Card */}
          <section className="overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-gray-900">
            {/* Tabs */}
            <div className="flex border-b border-gray-100 dark:border-gray-800">
              <button
                type="button"
                data-testid="tab-login"
                onClick={() => setMode("login")}
                aria-selected={mode === "login"}
                className={`flex-1 border-b-2 px-3 py-4 text-sm font-semibold transition-colors ${
                  mode === "login"
                    ? "border-[#128C7E] text-[#128C7E]"
                    : "border-transparent text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                }`}
              >
                Sign In
              </button>

              <button
                type="button"
                data-testid="tab-register"
                onClick={() => setMode("register")}
                aria-selected={mode === "register"}
                className={`flex-1 border-b-2 px-3 py-4 text-sm font-semibold transition-colors ${
                  mode === "register"
                    ? "border-[#128C7E] text-[#128C7E]"
                    : "border-transparent text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
                }`}
              >
                Create Account
              </button>
            </div>

            <div className="p-5 sm:p-8">
              {mode === "login" ? (
                <form
                  onSubmit={loginForm.handleSubmit(handleLogin)}
                  className="space-y-4"
                >
                  <Field
                    label="Email"
                    error={loginForm.formState.errors.email?.message}
                  >
                    <input
                      data-testid="input-email"
                      type="email"
                      autoComplete="email"
                      {...loginForm.register("email")}
                      placeholder="you@example.com"
                      className={inputCls}
                    />
                  </Field>

                  <Field
                    label="Password"
                    error={loginForm.formState.errors.password?.message}
                  >
                    <div className="relative">
                      <input
                        data-testid="input-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="current-password"
                        {...loginForm.register("password")}
                        placeholder="••••••••"
                        className={`${inputCls} pr-12`}
                      />

                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        aria-label={
                          showPassword ? "Hide password" : "Show password"
                        }
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </Field>

                  <label className="flex flex-wrap items-center gap-2.5 text-sm text-gray-600 dark:text-gray-400">
                    <input
                      data-testid="checkbox-remember-me"
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(event) =>
                        setRememberMe(event.target.checked)
                      }
                      className="h-4 w-4 rounded border-gray-300 accent-[#128C7E] focus:ring-2 focus:ring-[#128C7E]"
                    />

                    <span>Remember me</span>

                    <span className="text-xs text-gray-400 dark:text-gray-500">
                      (on this device)
                    </span>
                  </label>

                  <button
                    data-testid="button-submit-login"
                    type="submit"
                    disabled={loading}
                    className={submitCls}
                  >
                    {loading ? "Signing in..." : "Sign In"}
                  </button>
                </form>
              ) : (
                <form
                  onSubmit={registerForm.handleSubmit(handleRegister)}
                  className="space-y-4"
                >
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Field
                      label="Full Name"
                      error={registerForm.formState.errors.name?.message}
                    >
                      <input
                        data-testid="input-name"
                        {...registerForm.register("name")}
                        placeholder="Your name"
                        autoComplete="name"
                        className={inputCls}
                      />
                    </Field>

                    <Field
                      label="Username"
                      error={registerForm.formState.errors.username?.message}
                    >
                      <input
                        data-testid="input-username"
                        {...registerForm.register("username")}
                        placeholder="@handle"
                        autoComplete="username"
                        className={inputCls}
                      />
                    </Field>
                  </div>

                  <Field
                    label="Email"
                    error={registerForm.formState.errors.email?.message}
                  >
                    <input
                      data-testid="input-register-email"
                      type="email"
                      autoComplete="email"
                      {...registerForm.register("email")}
                      placeholder="you@example.com"
                      className={inputCls}
                    />
                  </Field>

                  <Field
                    label="Phone Number"
                    error={registerForm.formState.errors.phone?.message}
                  >
                    <input
                      data-testid="input-phone"
                      type="tel"
                      autoComplete="tel"
                      {...registerForm.register("phone")}
                      placeholder="+1 234 567 8900"
                      className={inputCls}
                    />
                  </Field>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Field
                      label="Password"
                      error={registerForm.formState.errors.password?.message}
                    >
                      <div className="relative">
                        <input
                          data-testid="input-register-password"
                          type={showPassword ? "text" : "password"}
                          autoComplete="new-password"
                          {...registerForm.register("password")}
                          placeholder="••••••••"
                          className={`${inputCls} pr-12`}
                        />

                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          aria-label={
                            showPassword ? "Hide password" : "Show password"
                          }
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                        >
                          {showPassword ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </Field>

                    <Field
                      label="Confirm Password"
                      error={
                        registerForm.formState.errors.confirm_password?.message
                      }
                    >
                      <input
                        data-testid="input-confirm-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="new-password"
                        {...registerForm.register("confirm_password")}
                        placeholder="••••••••"
                        className={inputCls}
                      />
                    </Field>
                  </div>

                  <button
                    data-testid="button-submit-register"
                    type="submit"
                    disabled={loading}
                    className={submitCls}
                  >
                    {loading ? "Creating account..." : "Create Account"}
                  </button>
                </form>
              )}
            </div>
          </section>

          <p className="mt-5 text-center text-xs text-white/60">
            Simple. Reliable. Private.
          </p>
        </div>
      </main>
    </div>
  );
}

const inputCls =
  "w-full min-w-0 rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-900 transition focus:outline-none focus:ring-2 focus:ring-[#128C7E] dark:border-gray-700 dark:bg-gray-800 dark:text-white";

const submitCls =
  "mt-2 w-full rounded-xl bg-[#128C7E] py-3 font-semibold text-white transition-colors hover:bg-[#0f7066] focus:outline-none focus:ring-2 focus:ring-[#128C7E] focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60";

function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <label className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">
        {label}
      </label>

      {children}

      {error && (
        <p className="mt-1 text-xs text-red-500" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
