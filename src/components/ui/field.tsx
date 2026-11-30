"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

const base =
  "w-full rounded-xl border bg-white px-3.5 text-sm text-ink placeholder:text-ink-mute transition-colors focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/10 disabled:bg-slate-50";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...props }, ref) {
    return <input ref={ref} className={cn(base, "h-11 border-slate-300", className)} {...props} />;
  },
);

export const PasswordInput = React.forwardRef<
  HTMLInputElement,
  Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">
>(function PasswordInput({ className, ...props }, ref) {
  const [shown, setShown] = React.useState(false);
  return (
    <div className="relative">
      <input ref={ref} type={shown ? "text" : "password"} className={cn(base, "h-11 border-slate-300 pl-16", className)} {...props} />
      <button
        type="button"
        onClick={() => setShown((v) => !v)}
        aria-pressed={shown}
        className="absolute left-2 top-1/2 -translate-y-1/2 rounded-md px-2 py-1 text-[12px] font-semibold text-ink-mute hover:text-ink"
      >
        {shown ? "إخفاء" : "إظهار"}
      </button>
    </div>
  );
});

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(function Textarea({ className, ...props }, ref) {
  return (
    <textarea
      ref={ref}
      className={cn(base, "min-h-[92px] border-slate-300 py-2.5 leading-6", className)}
      {...props}
    />
  );
});

export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(function Select({ className, children, ...props }, ref) {
  return (
    <select
      ref={ref}
      className={cn(base, "h-11 border-slate-300 pl-3 pr-3", className)}
      {...props}
    >
      {children}
    </select>
  );
});

export function Label({
  children,
  htmlFor,
  hint,
  required,
}: {
  children: React.ReactNode;
  htmlFor?: string;
  hint?: string;
  required?: boolean;
}) {
  return (
    <label
      htmlFor={htmlFor}
      className="mb-1.5 flex items-baseline gap-1 text-[13px] font-semibold text-ink-soft"
    >
      {children}
      {required ? <span className="text-rose-500">*</span> : null}
      {hint ? <span className="text-[11px] font-normal text-ink-mute">{hint}</span> : null}
    </label>
  );
}

export function FieldError({ children }: { children?: string }) {
  if (!children) return null;
  return <p key={children} role="alert" className="field-error-in mt-1.5 text-[12px] font-medium text-rose-600">{children}</p>;
}
