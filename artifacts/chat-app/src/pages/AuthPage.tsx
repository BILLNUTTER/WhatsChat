
import {
  useState,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from "react";
import { useForm, type UseFormRegisterReturn } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useToast } from "@/hooks/use-toast";
import {
  MessageCircle,
  Eye,
  EyeOff,
  Smartphone,
  Phone,
  Send,
  MessageSquare,
  ArrowLeft,
  Mail,
  ShieldCheck,
  X,
  Users,
  Image as ImageIcon,
  Mic,
  Video,
  Heart,
  Smile,
  Paperclip,
  Wifi,
  Bell,
  Camera,
  Music,
  Globe,
  CheckCheck,
  Headphones,
  Sticker,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  mongoLogin,
  mongoRegister,
  mongoVerifyRegistration,
  mongoResendRegistrationCode,
  mongoRequestEmailVerification,
  mongoConfirmEmailVerification,
  mongoForgotPassword,
  mongoResetPassword,
  setMongoToken,
} from "@/lib/storage";

const loginSchema = z.object({
  email: z.string().email("Invalid email"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

const registerSchema = z
  .object({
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
  })
  .refine((data) => data.password === data.confirm_password, {
    message: "Passwords don't match",
    path: ["confirm_password"],
  });

type LoginForm = z.infer<typeof loginSchema>;
type RegisterForm = z.infer<typeof registerSchema>;

type AuthView = "login" | "register" | "forgot-request" | "forgot-reset";
type VerificationMode = "registration" | "legacy";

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

function FloatingBubble({
  Icon,
  className,
  delay = 0,
  duration = 12,
  iconSize = 28,
}: {
  Icon: LucideIcon;
  className: string;
  delay?: number;
  duration?: number;
  iconSize?: number;
}) {
  const animationStyle: CSSProperties = {
    animationDuration: `${duration}s`,
    animationDelay: `${delay}s`,
  };

  return (
    <div
      aria-hidden="true"
      className={`absolute flex items-center justify-center rounded-2xl border border-white/[0.06] bg-white/[0.035] text-white/[0.19] shadow-sm shadow-black/[0.02] backdrop-blur-[2px] animate-whatsapp-float ${className}`}
      style={animationStyle}
    >
      <Icon size={iconSize} strokeWidth={1.5} />
    </div>
  );
}

export default function AuthPage() {
  const [view, setView] = useState<AuthView>(() =>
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

  const [verificationOpen, setVerificationOpen] = useState(false);
  const [verificationMode, setVerificationMode] =
    useState<VerificationMode>("registration");
  const [verificationEmail, setVerificationEmail] = useState("");
  const [verificationCode, setVerificationCode] = useState("");
  const [verificationCodeSent, setVerificationCodeSent] = useState(false);
  const [legacyPassword, setLegacyPassword] = useState("");

  const [resetEmail, setResetEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [resetCode, setResetCode] = useState("");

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

  const notify = (
    title: string,
    description: string,
    variant?: "default" | "destructive",
  ) => {
    toast({
      title,
      description,
      variant,
      duration: 2500,
    });
  };

  const finishAuthentication = (token: string) => {
    setMongoToken(token);
    window.location.reload();
  };

  const handleLogin = async (data: LoginForm) => {
    if (loading) return;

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

      finishAuthentication(result.token);
    } catch (error) {
      const errorCode = (error as { code?: string })?.code;

      if (errorCode === "EMAIL_NOT_VERIFIED") {
        setVerificationEmail(data.email);
        setLegacyPassword(data.password);
        setVerificationCode("");
        setVerificationCodeSent(false);
        setVerificationMode("legacy");
        setVerificationOpen(true);
      } else {
        notify(
          "Login failed",
          error instanceof Error ? error.message : "Please try again.",
          "destructive",
        );
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (data: RegisterForm) => {
    if (loading) return;

    setLoading(true);

    try {
      const result = await mongoRegister({
        name: data.name,
        username: data.username,
        email: data.email,
        phone: data.phone,
        password: data.password,
      });

      setVerificationEmail(result.email || data.email);
      setVerificationCode("");
      setVerificationCodeSent(true);
      setVerificationMode("registration");
      setVerificationOpen(true);
    } catch (error) {
      notify(
        "Registration error",
        error instanceof Error
          ? error.message
          : "Unexpected error. Please try again.",
        "destructive",
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSendVerificationCode = async () => {
    if (loading) return;

    setLoading(true);

    try {
      if (verificationMode === "registration") {
        await mongoResendRegistrationCode(verificationEmail);
      } else {
        await mongoRequestEmailVerification(
          verificationEmail,
          legacyPassword,
        );
      }

      setVerificationCodeSent(true);
      setVerificationCode("");

      notify(
        "Verification request",
        "Check your inbox for the verification code. If you recently requested one, use the existing code.",
      );
    } catch (error) {
      notify(
        "Could not send code",
        error instanceof Error ? error.message : "Please try again later.",
        "destructive",
      );
    } finally {
      setLoading(false);
    }
  };

  const handleEmailVerification = async (
    event: FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();

    if (loading) return;

    if (!verificationCodeSent) {
      notify(
        "Request a code first",
        "Tap Send verification code before entering your code.",
        "destructive",
      );
      return;
    }

    const code = verificationCode.trim();

    if (!/^\d{6}$/.test(code)) {
      notify(
        "Invalid code",
        "Enter the six-digit verification code.",
        "destructive",
      );
      return;
    }

    setLoading(true);

    try {
      const result =
        verificationMode === "registration"
          ? await mongoVerifyRegistration(verificationEmail, code)
          : await mongoConfirmEmailVerification(verificationEmail, code);

      setVerificationOpen(false);

      notify(
        verificationMode === "registration"
          ? "Welcome to ChatWeaver"
          : "Email verified",
        "Your email has been verified successfully.",
      );

      finishAuthentication(result.token);
    } catch (error) {
      notify(
        "Verification failed",
        error instanceof Error ? error.message : "Please try again.",
        "destructive",
      );
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPasswordRequest = async (
    event: FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();

    const email = resetEmail.trim();

    if (!z.string().email().safeParse(email).success) {
      notify("Invalid email", "Enter a valid email address.", "destructive");
      return;
    }

    if (loading) return;

    setLoading(true);

    try {
      await mongoForgotPassword(email);

      setResetEmail(email);
      setResetCode("");
      setView("forgot-reset");

      notify(
        "Check your email",
        "If an account exists, a password reset code will be sent to it.",
      );
    } catch (error) {
      notify(
        "Request failed",
        error instanceof Error ? error.message : "Please try again.",
        "destructive",
      );
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordReset = async (
    event: FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault();

    if (loading) return;

    const code = resetCode.trim();

    if (!/^\d{6}$/.test(code)) {
      notify(
        "Invalid code",
        "Enter the six-digit verification code.",
        "destructive",
      );
      return;
    }

    if (newPassword.length < 6) {
      notify(
        "Weak password",
        "Your new password must have at least 6 characters.",
        "destructive",
      );
      return;
    }

    if (newPassword !== confirmNewPassword) {
      notify(
        "Passwords don't match",
        "Make sure both password fields match.",
        "destructive",
      );
      return;
    }

    setLoading(true);

    try {
      await mongoResetPassword(resetEmail, code, newPassword);

      setResetCode("");
      setNewPassword("");
      setConfirmNewPassword("");
      setView("login");

      loginForm.setValue("email", resetEmail);
      loginForm.setValue("password", "");

      notify(
        "Password updated",
        "Your password has been changed. You can now sign in.",
      );
    } catch (error) {
      notify(
        "Password reset failed",
        error instanceof Error ? error.message : "Please try again.",
        "destructive",
      );
    } finally {
      setLoading(false);
    }
  };

  const closeVerification = () => {
    if (loading) return;

    setVerificationOpen(false);
    setVerificationCode("");
  };

  return (
    <div className="fixed inset-0 isolate overflow-y-auto overscroll-y-contain bg-gradient-to-br from-[#128C7E] via-[#08776B] to-[#075E54] dark:from-[#031916] dark:via-[#061f1c] dark:to-[#020d0b]">
      <style>{`
        @keyframes whatsapp-float {
          0%, 100% {
            transform: translate3d(0, 0, 0) rotate(-4deg);
          }
          25% {
            transform: translate3d(12px, -18px, 0) rotate(3deg);
          }
          50% {
            transform: translate3d(-5px, -30px, 0) rotate(7deg);
          }
          75% {
            transform: translate3d(-14px, -12px, 0) rotate(-2deg);
          }
        }

        @keyframes whatsapp-drift {
          0%, 100% {
            transform: translate3d(0, 0, 0);
          }
          50% {
            transform: translate3d(18px, -24px, 0);
          }
        }

        .animate-whatsapp-float {
          animation-name: whatsapp-float;
          animation-timing-function: ease-in-out;
          animation-iteration-count: infinite;
          will-change: transform;
        }

        .animate-whatsapp-drift {
          animation: whatsapp-drift 16s ease-in-out infinite;
          will-change: transform;
        }

        @media (prefers-reduced-motion: reduce) {
          .animate-whatsapp-float,
          .animate-whatsapp-drift {
            animation: none !important;
          }
        }
      `}</style>

      {/* Full-page subtle messaging background */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      >
        <div className="absolute -left-32 top-[-10%] h-80 w-80 rounded-full bg-emerald-300/[0.07] blur-3xl" />
        <div className="absolute -right-32 top-[30%] h-96 w-96 rounded-full bg-teal-200/[0.06] blur-3xl" />
        <div className="absolute bottom-[-15%] left-[25%] h-96 w-96 rounded-full bg-green-300/[0.06] blur-3xl" />

        <FloatingBubble
          Icon={MessageCircle}
          className="left-[4%] top-[8%] h-16 w-16 sm:left-[7%] sm:h-20 sm:w-20"
          duration={13}
          iconSize={34}
        />

        <FloatingBubble
          Icon={MessageSquare}
          className="left-[42%] top-[5%] hidden h-14 w-14 sm:flex"
          duration={17}
          delay={2}
          iconSize={27}
        />

        <FloatingBubble
          Icon={Send}
          className="right-[7%] top-[12%] h-14 w-14 sm:right-[12%] sm:h-16 sm:w-16"
          duration={15}
          delay={1}
          iconSize={28}
        />

        <FloatingBubble
          Icon={Smartphone}
          className="right-[28%] top-[28%] hidden h-16 w-16 sm:flex"
          duration={19}
          delay={3}
          iconSize={31}
        />

        <FloatingBubble
          Icon={Phone}
          className="bottom-[16%] left-[7%] h-14 w-14 sm:left-[12%] sm:h-16 sm:w-16"
          duration={16}
          delay={2}
          iconSize={28}
        />

        <FloatingBubble
          Icon={Users}
          className="bottom-[8%] right-[9%] h-16 w-16 sm:right-[14%] sm:h-20 sm:w-20"
          duration={18}
          delay={4}
          iconSize={32}
        />

        <FloatingBubble
          Icon={ImageIcon}
          className="left-[18%] top-[36%] hidden h-14 w-14 sm:flex"
          duration={14}
          delay={1}
          iconSize={26}
        />

        <FloatingBubble
          Icon={Mic}
          className="right-[5%] top-[48%] h-14 w-14 sm:right-[8%] sm:h-16 sm:w-16"
          duration={20}
          delay={3}
          iconSize={27}
        />

        <FloatingBubble
          Icon={Video}
          className="bottom-[32%] left-[4%] hidden h-14 w-14 sm:flex"
          duration={17}
          delay={5}
          iconSize={27}
        />

        <FloatingBubble
          Icon={Paperclip}
          className="bottom-[12%] left-[38%] hidden h-12 w-12 sm:flex"
          duration={15}
          delay={2}
          iconSize={23}
        />

        <FloatingBubble
          Icon={Camera}
          className="left-[3%] top-[48%] hidden h-12 w-12 sm:flex"
          duration={18}
          delay={3}
          iconSize={23}
        />

        <FloatingBubble
          Icon={Music}
          className="right-[19%] top-[38%] hidden h-12 w-12 sm:flex"
          duration={16}
          delay={4}
          iconSize={23}
        />

        <FloatingBubble
          Icon={Globe}
          className="right-[38%] bottom-[8%] hidden h-12 w-12 sm:flex"
          duration={20}
          delay={2}
          iconSize={23}
        />

        <FloatingBubble
          Icon={Headphones}
          className="left-[23%] bottom-[22%] hidden h-12 w-12 sm:flex"
          duration={17}
          delay={5}
          iconSize={23}
        />

        <FloatingBubble
          Icon={Sticker}
          className="right-[4%] bottom-[45%] hidden h-11 w-11 sm:flex"
          duration={15}
          delay={3}
          iconSize={21}
        />

        <FloatingBubble
          Icon={CheckCheck}
          className="left-[45%] bottom-[17%] hidden h-11 w-11 sm:flex"
          duration={19}
          delay={4}
          iconSize={21}
        />

        <FloatingBubble
          Icon={Heart}
          className="left-[28%] top-[17%] h-10 w-10 rounded-xl"
          duration={12}
          delay={4}
          iconSize={19}
        />

        <FloatingBubble
          Icon={Smile}
          className="right-[25%] top-[8%] hidden h-11 w-11 rounded-xl sm:flex"
          duration={16}
          delay={2}
          iconSize={21}
        />

        <FloatingBubble
          Icon={Bell}
          className="bottom-[22%] right-[32%] hidden h-12 w-12 rounded-xl sm:flex"
          duration={18}
          delay={1}
          iconSize={22}
        />

        <FloatingBubble
          Icon={Wifi}
          className="left-[9%] top-[61%] hidden h-11 w-11 rounded-xl sm:flex"
          duration={14}
          delay={5}
          iconSize={21}
        />

        <FloatingBubble
          Icon={MessageCircle}
          className="right-[17%] bottom-[48%] h-10 w-10 rounded-xl"
          duration={19}
          delay={3}
          iconSize={19}
        />

        <FloatingBubble
          Icon={Send}
          className="left-[31%] bottom-[7%] hidden h-12 w-12 rounded-xl sm:flex"
          duration={15}
          delay={6}
          iconSize={22}
        />

        <div className="animate-whatsapp-drift absolute left-[52%] top-[20%] h-5 w-5 rounded-full bg-white/[0.06]" />
        <div className="animate-whatsapp-drift absolute right-[42%] top-[65%] h-8 w-8 rounded-full bg-white/[0.045] [animation-delay:2s]" />
        <div className="animate-whatsapp-drift absolute bottom-[18%] left-[22%] h-4 w-4 rounded-full bg-white/[0.07] [animation-delay:4s]" />
        <div className="animate-whatsapp-drift absolute right-[6%] bottom-[30%] h-6 w-6 rounded-full bg-white/[0.055] [animation-delay:3s]" />
        <div className="animate-whatsapp-drift absolute left-[65%] top-[10%] h-3 w-3 rounded-full bg-white/[0.08] [animation-delay:5s]" />
        <div className="animate-whatsapp-drift absolute left-[15%] bottom-[45%] h-3 w-3 rounded-full bg-white/[0.05] [animation-delay:1s]" />
        <div className="animate-whatsapp-drift absolute right-[30%] top-[75%] h-5 w-5 rounded-full bg-white/[0.05] [animation-delay:6s]" />
      </div>

      <main className="relative z-10 flex min-h-full w-full items-center justify-center px-2 py-5 sm:px-6 sm:py-10">
        <div
          className={`my-auto w-full ${
            view === "register" ? "max-w-2xl" : "max-w-md"
          }`}
        >
          <header className="mb-5 text-center sm:mb-8">
            <div className="mb-3 inline-flex h-14 w-14 items-center justify-center rounded-full border border-white/15 bg-white/[0.07] shadow-md shadow-black/[0.04] backdrop-blur-sm sm:mb-4 sm:h-20 sm:w-20">
              <MessageCircle className="h-7 w-7 text-white sm:h-10 sm:w-10" />
            </div>

            <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
              ChatWeaver
            </h1>

            <p className="mt-1 text-sm text-white/70">
              Simple. Reliable. Private.
            </p>
          </header>

          <section className="overflow-hidden rounded-2xl border border-white/10 bg-white shadow-2xl shadow-black/20 dark:border-white/[0.12] dark:bg-[#10231f] dark:shadow-black/50">
            {(view === "login" || view === "register") && (
              <div className="flex border-b border-gray-100 dark:border-white/[0.09]">
                <button
                  type="button"
                  data-testid="tab-login"
                  onClick={() => setView("login")}
                  aria-selected={view === "login"}
                  className={`flex-1 border-b-2 px-3 py-3.5 text-sm font-semibold transition-colors sm:py-4 ${
                    view === "login"
                      ? "border-[#128C7E] text-[#128C7E] dark:text-emerald-400"
                      : "border-transparent text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                  }`}
                >
                  Sign In
                </button>

                <button
                  type="button"
                  data-testid="tab-register"
                  onClick={() => setView("register")}
                  aria-selected={view === "register"}
                  className={`flex-1 border-b-2 px-3 py-3.5 text-sm font-semibold transition-colors sm:py-4 ${
                    view === "register"
                      ? "border-[#128C7E] text-[#128C7E] dark:text-emerald-400"
                      : "border-transparent text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
                  }`}
                >
                  Create Account
                </button>
              </div>
            )}

            <div
              className={`p-3 ${
                view === "register" ? "sm:p-5 md:p-6" : "sm:p-8"
              }`}
            >
              {view === "login" && (
                <form
                  onSubmit={loginForm.handleSubmit(handleLogin)}
                  className="space-y-4"
                >
                  <div>
                    <h2 className="text-xl font-bold text-gray-900 dark:text-white">
                      Welcome back
                    </h2>
                    <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                      Sign in to continue to ChatWeaver.
                    </p>
                  </div>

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
                    <PasswordInput
                      data-testid="input-password"
                      autoComplete="current-password"
                      showPassword={showPassword}
                      onToggle={() => setShowPassword(!showPassword)}
                      registration={loginForm.register("password")}
                    />
                  </Field>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label className="flex items-center gap-2.5 text-sm text-gray-600 dark:text-gray-300">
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
                    </label>

                    <button
                      type="button"
                      onClick={() => {
                        setResetEmail(loginForm.getValues("email"));
                        setResetCode("");
                        setView("forgot-request");
                      }}
                      className="text-sm font-medium text-[#128C7E] hover:underline dark:text-emerald-400"
                    >
                      Forgot password?
                    </button>
                  </div>

                  <button
                    data-testid="button-submit-login"
                    type="submit"
                    disabled={loading}
                    className={submitCls}
                  >
                    {loading ? "Signing in..." : "Sign In"}
                  </button>
                </form>
              )}

              {view === "register" && (
                <form
                  onSubmit={registerForm.handleSubmit(handleRegister)}
                  className="space-y-3"
                >
                  <div className="mb-1">
                    <h2 className="text-lg font-bold text-gray-900 dark:text-white sm:text-xl">
                      Create your account
                    </h2>
                    <p className="mt-1 text-xs text-gray-500 dark:text-gray-400 sm:text-sm">
                      Join ChatWeaver and start connecting.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-x-2 gap-y-3 sm:gap-x-5 sm:gap-y-4">
                    <Field
                      label="Full Name"
                      error={registerForm.formState.errors.name?.message}
                    >
                      <input
                        data-testid="input-name"
                        {...registerForm.register("name")}
                        placeholder="Your name"
                        autoComplete="name"
                        className={compactInputCls}
                      />
                    </Field>

                    <Field
                      label="Username"
                      error={registerForm.formState.errors.username?.message}
                    >
                      <div className="relative">
                        <span className="absolute left-2 top-1/2 -translate-y-1/2 text-xs font-semibold text-gray-500 sm:left-3 sm:text-sm">
                          @
                        </span>
                        <input
                          data-testid="input-username"
                          {...registerForm.register("username", {
                            setValueAs: (value: string) =>
                              value.replace(/^@+/, "").toLowerCase(),
                          })}
                          placeholder="yourhandle"
                          autoComplete="username"
                          className={`${compactInputCls} pl-6 sm:pl-7`}
                        />
                      </div>
                    </Field>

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
                        className={compactInputCls}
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
                        placeholder="+1 234 567"
                        className={compactInputCls}
                      />
                    </Field>

                    <Field
                      label="Password"
                      error={registerForm.formState.errors.password?.message}
                    >
                      <PasswordInput
                        data-testid="input-register-password"
                        autoComplete="new-password"
                        showPassword={showPassword}
                        onToggle={() => setShowPassword(!showPassword)}
                        registration={registerForm.register("password")}
                        compact
                      />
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
                        className={compactInputCls}
                      />
                    </Field>
                  </div>

                  <button
                    data-testid="button-submit-register"
                    type="submit"
                    disabled={loading}
                    className={`${submitCls} mt-2`}
                  >
                    {loading ? "Sending code..." : "Create Account & Send Code"}
                  </button>

                  <p className="pt-1 text-center text-[10px] text-gray-500 dark:text-gray-400 sm:text-xs">
                    Your email is only sent a verification code when you tap
                    this button. Your account is created after verification.
                  </p>
                </form>
              )}

              {view === "forgot-request" && (
                <form
                  onSubmit={handleForgotPasswordRequest}
                  className="space-y-5"
                >
                  <button
                    type="button"
                    onClick={() => setView("login")}
                    className="inline-flex items-center gap-2 text-sm text-gray-500 hover:text-[#128C7E] dark:text-gray-400"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Back to sign in
                  </button>

                  <div className="text-center">
                    <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[#128C7E]/10 text-[#128C7E] dark:bg-emerald-400/10 dark:text-emerald-400">
                      <Mail className="h-7 w-7" />
                    </div>

                    <h2 className="text-xl font-bold text-gray-900 dark:text-white">
                      Forgot your password?
                    </h2>

                    <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
                      Enter your email address and we'll send you a password
                      reset code.
                    </p>
                  </div>

                  <Field label="Email">
                    <input
                      data-testid="input-forgot-email"
                      type="email"
                      autoComplete="email"
                      value={resetEmail}
                      onChange={(event) => setResetEmail(event.target.value)}
                      placeholder="you@example.com"
                      className={inputCls}
                    />
                  </Field>

                  <button
                    type="submit"
                    disabled={loading}
                    className={submitCls}
                  >
                    {loading ? "Sending code..." : "Send Reset Code"}
                  </button>
                </form>
              )}

              {view === "forgot-reset" && (
                <form onSubmit={handlePasswordReset} className="space-y-4">
                  <button
                    type="button"
                    onClick={() => setView("forgot-request")}
                    className="inline-flex items-center gap-2 text-sm text-gray-500 hover:text-[#128C7E] dark:text-gray-400"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Back
                  </button>

                  <div>
                    <h2 className="text-xl font-bold text-gray-900 dark:text-white">
                      Reset your password
                    </h2>
                    <p className="mt-1 break-all text-sm text-gray-500 dark:text-gray-400">
                      Enter the code sent to {resetEmail} and choose a new
                      password.
                    </p>
                  </div>

                  <Field label="Reset Code">
                    <input
                      data-testid="input-reset-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      value={resetCode}
                      onChange={(event) =>
                        setResetCode(
                          event.target.value.replace(/\D/g, "").slice(0, 6),
                        )
                      }
                      placeholder="000000"
                      className={`${inputCls} text-center text-xl font-bold tracking-[0.5em]`}
                    />
                  </Field>

                  <Field label="New Password">
                    <input
                      data-testid="input-new-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(event) => setNewPassword(event.target.value)}
                      placeholder="At least 6 characters"
                      className={inputCls}
                    />
                  </Field>

                  <Field label="Confirm New Password">
                    <input
                      data-testid="input-confirm-new-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      value={confirmNewPassword}
                      onChange={(event) =>
                        setConfirmNewPassword(event.target.value)
                      }
                      placeholder="Enter your new password again"
                      className={inputCls}
                    />
                  </Field>

                  <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
                    <input
                      type="checkbox"
                      checked={showPassword}
                      onChange={(event) =>
                        setShowPassword(event.target.checked)
                      }
                      className="h-4 w-4 rounded accent-[#128C7E]"
                    />
                    Show passwords
                  </label>

                  <button
                    type="submit"
                    disabled={loading}
                    className={submitCls}
                  >
                    {loading ? "Updating password..." : "Reset Password"}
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

      {/* Email verification popup */}
      {verificationOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/60 px-3 py-5 backdrop-blur-sm sm:px-4 sm:py-6"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !loading) {
              closeVerification();
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="verification-title"
            className="relative my-auto w-full max-w-md rounded-2xl border border-gray-200 bg-white p-5 shadow-2xl dark:border-white/[0.12] dark:bg-[#142a25] sm:p-8"
          >
            <button
              type="button"
              onClick={closeVerification}
              disabled={loading}
              aria-label="Close verification popup"
              className="absolute right-4 top-4 rounded-full p-2 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700 disabled:opacity-50 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="text-center">
              <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[#128C7E]/10 text-[#128C7E] dark:bg-emerald-400/10 dark:text-emerald-400 sm:h-16 sm:w-16">
                <ShieldCheck className="h-7 w-7 sm:h-8 sm:w-8" />
              </div>

              <h2
                id="verification-title"
                className="text-xl font-bold text-gray-900 dark:text-white"
              >
                Verify your email
              </h2>

              <p className="mt-2 text-sm leading-6 text-gray-500 dark:text-gray-300">
                {verificationMode === "registration"
                  ? "One more step! Verify your email to finish creating your ChatWeaver account."
                  : "Your account already exists, but your email hasn't been verified. Request a code when you're ready."}
              </p>

              <p className="mt-3 break-all rounded-lg bg-gray-50 px-3 py-2 text-sm font-semibold text-gray-800 dark:bg-[#0b1c18] dark:text-gray-200">
                {verificationEmail}
              </p>
            </div>

            <form onSubmit={handleEmailVerification} className="mt-6 space-y-4">
              {!verificationCodeSent ? (
                <div className="space-y-3">
                  <p className="text-center text-sm text-gray-500 dark:text-gray-400">
                    No verification email has been requested yet.
                  </p>

                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleSendVerificationCode}
                    className={submitCls}
                  >
                    {loading ? "Sending..." : "Send Verification Code"}
                  </button>
                </div>
              ) : (
                <>
                  <Field label="Six-digit verification code">
                    <input
                      data-testid="input-verification-code"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      autoFocus
                      value={verificationCode}
                      onChange={(event) =>
                        setVerificationCode(
                          event.target.value.replace(/\D/g, "").slice(0, 6),
                        )
                      }
                      placeholder="000000"
                      className={`${inputCls} text-center text-2xl font-bold tracking-[0.5em]`}
                    />
                  </Field>

                  <button
                    type="submit"
                    disabled={loading}
                    className={submitCls}
                  >
                    {loading ? "Verifying..." : "Verify Email"}
                  </button>

                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleSendVerificationCode}
                    className="w-full rounded-xl py-2 text-sm font-semibold text-[#128C7E] transition hover:bg-[#128C7E]/5 disabled:opacity-50 dark:text-emerald-400 dark:hover:bg-emerald-400/10"
                  >
                    {loading ? "Please wait..." : "Resend verification code"}
                  </button>
                </>
              )}

              <p className="text-center text-xs text-gray-400 dark:text-gray-500">
                The verification code expires after 10 minutes.
              </p>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}

const inputCls =
  "w-full min-w-0 rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-900 transition focus:outline-none focus:ring-2 focus:ring-[#128C7E] dark:border-white/[0.12] dark:bg-[#091b17] dark:text-white dark:placeholder:text-gray-500 dark:focus:border-emerald-500 dark:focus:ring-emerald-500";

const compactInputCls =
  "w-full min-w-0 rounded-lg border border-gray-200 bg-gray-50 px-2 py-2 text-xs text-gray-900 transition focus:outline-none focus:ring-2 focus:ring-[#128C7E] dark:border-white/[0.12] dark:bg-[#091b17] dark:text-white dark:placeholder:text-gray-500 dark:focus:border-emerald-500 dark:focus:ring-emerald-500 sm:px-3 sm:py-2.5 sm:text-sm";

const submitCls =
  "mt-2 w-full rounded-xl bg-[#128C7E] py-3 text-sm font-semibold text-white transition-colors hover:bg-[#0f7066] focus:outline-none focus:ring-2 focus:ring-[#128C7E] focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 sm:text-base dark:focus:ring-offset-[#10231f]";

function Field({
  label,
  error,
  children,
}: {
  label: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <label className="mb-1 block text-xs font-medium text-gray-700 dark:text-gray-300 sm:text-sm">
        {label}
      </label>

      {children}

      {error && (
        <p
          className="mt-1 break-words text-[10px] text-red-500 sm:text-xs"
          role="alert"
        >
          {error}
        </p>
      )}
    </div>
  );
}

function PasswordInput({
  registration,
  showPassword,
  onToggle,
  compact = false,
  ...props
}: {
  registration: UseFormRegisterReturn;
  showPassword: boolean;
  onToggle: () => void;
  compact?: boolean;
  "data-testid"?: string;
  autoComplete?: string;
}) {
  return (
    <div className="relative min-w-0">
      <input
        {...props}
        {...registration}
        type={showPassword ? "text" : "password"}
        placeholder="••••••••"
        className={`${compact ? compactInputCls : inputCls} pr-8 sm:pr-10`}
      />

      <button
        type="button"
        onClick={onToggle}
        aria-label={showPassword ? "Hide password" : "Show password"}
        className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 sm:right-3"
      >
        {showPassword ? (
          <EyeOff className="h-4 w-4" />
        ) : (
          <Eye className="h-4 w-4" />
        )}
      </button>
    </div>
  );
}
