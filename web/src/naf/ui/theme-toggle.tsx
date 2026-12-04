/* من سجلّ ناف: fahadaali/naf-ui#v2.10.0 — العنصر «naf-theme-toggle».
   منقول كما هو عدا مسارات الاستيراد المحلية. لا تعدّل هذا الملف —
   أي تغيير يحدث في السجلّ أولاً ثم يُنقل إلى المنصات الخمس. */

"use client"

import * as React from "react"
import { Monitor, Moon, Sun } from "lucide-react"

import { cn } from "../lib/utils"

// مُبدِّل المظهر: ثلاث حالات لا حالتان — يتبع النظام، فاتح، داكن.
//
// حالتان فقط فخّ: قارئٌ نظامه فاتح واختار «فاتح» لا يجد طريقاً للعودة إلى
// «يتبع النظام» عند تغيّره. ولذلك «يتبع النظام» هي الافتراض وتبقى خياراً ظاهراً.
//
// الاختيار يُحفظ، ويُطبَّق بوضع صنف .dark على عنصر الجذر — وهو ما يتوقّعه
// naf-theme.css عبر @custom-variant dark.
//
// موضعه ثابت: «المظهر» في قائمة الحساب، في كل منصة وفي المركز. والاختيار
// واحدٌ في حساب القارئ — يغيّره في منصةٍ فيجده في الأخرى وفي المركز. فالمنصة
// تمرّر `value` من ملف المستخدم وتحفظ ما يصلها في `onValueChange` إلى الحساب.
// وبلا `value` يعمل وحده بالمتصفّح — للمعاينة لا للمنصات.
//
// المصطلحات من naf-terms.md والأيقونات من naf-icons.md. الأيقونات لا تُقلب.

export type ThemeChoice = "system" | "light" | "dark"

const STORAGE_KEY = "naf-theme"

export function isThemeChoice(v: unknown): v is ThemeChoice {
  return v === "system" || v === "light" || v === "dark"
}

const OPTIONS: { value: ThemeChoice; label: string; Icon: typeof Sun }[] = [
  { value: "system", label: "يتبع النظام", Icon: Monitor },
  { value: "light", label: "الوضع الفاتح", Icon: Sun },
  { value: "dark", label: "الوضع الداكن", Icon: Moon },
]

/** يقرأ الاختيار المحفوظ — «يتبع النظام» إن لم يوجد أو تعذّر التخزين. */
export function readThemeChoice(): ThemeChoice {
  try {
    const v = window.localStorage.getItem(STORAGE_KEY)
    return v === "light" || v === "dark" ? v : "system"
  } catch {
    return "system"
  }
}

// متابعة النظام على مستوى الصفحة لا المكوّن: المُبدِّل داخل قائمةٍ لا تُركَّب
// إلا مفتوحة، فمتابعةٌ في المكوّن تموت بإغلاقها.
let stopWatchingSystem: (() => void) | null = null

/** يطبّق الاختيار على عنصر الجذر ويحفظه نسخةً في المتصفّح. */
export function applyThemeChoice(choice: ThemeChoice): void {
  const root = document.documentElement
  const mq = window.matchMedia("(prefers-color-scheme: dark)")
  const dark = choice === "dark" || (choice === "system" && mq.matches)
  root.classList.toggle("dark", dark)
  stopWatchingSystem?.()
  stopWatchingSystem = null
  if (choice === "system") {
    const onChange = () => root.classList.toggle("dark", mq.matches)
    mq.addEventListener("change", onChange)
    stopWatchingSystem = () => mq.removeEventListener("change", onChange)
  }
  try {
    if (choice === "system") window.localStorage.removeItem(STORAGE_KEY)
    else window.localStorage.setItem(STORAGE_KEY, choice)
  } catch {
    /* التخزين غير متاح — يبقى الاختيار لهذه الجلسة */
  }
}

export interface ThemeToggleProps extends React.HTMLAttributes<HTMLDivElement> {
  /** مقاس الأيقونة من سلّم الأيقونات: 20 داخل الأزرار — الافتراضي. */
  iconSize?: number
  /** الاختيار كما في حساب القارئ. يُمرَّر في كل منصة. */
  value?: ThemeChoice
  /** يصله الاختيار الجديد ليُحفظ في الحساب. التطبيق على الصفحة يتمّ هنا. */
  onValueChange?: (value: ThemeChoice) => void
}

/**
 * مجموعة أزرار للمظهر. تُعرض كمجموعة واحدة لأن الحالات الثلاث متكافئة،
 * ولأن إخفاء «يتبع النظام» داخل قائمة يجعلها خياراً منسيّاً.
 */
export const ThemeToggle = React.forwardRef<HTMLDivElement, ThemeToggleProps>(
  ({ iconSize = 20, value, onValueChange, className, ...props }, ref) => {
    const controlled = value !== undefined
    const [inner, setInner] = React.useState<ThemeChoice>("system")
    const choice = controlled ? value : inner

    // بلا حساب: القراءة من المتصفّح بعد التركيب — localStorage غير متاح
    // أثناء التصيير على الخادم.
    React.useEffect(() => {
      if (controlled) return
      const stored = readThemeChoice()
      setInner(stored)
      applyThemeChoice(stored)
    }, [controlled])

    const select = (next: ThemeChoice) => {
      if (!controlled) setInner(next)
      applyThemeChoice(next)
      onValueChange?.(next)
    }

    return (
      <div
        ref={ref}
        role="radiogroup"
        aria-label="المظهر"
        className={cn(
          "inline-flex items-center gap-1 rounded-md border border-border bg-card p-1",
          className
        )}
        {...props}
      >
        {OPTIONS.map(({ value: option, label, Icon }) => {
          const active = choice === option
          return (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={label}
              title={label}
              onClick={() => select(option)}
              className={cn(
                "inline-flex size-8 items-center justify-center rounded-sm transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
              )}
            >
              <Icon size={iconSize} aria-hidden />
            </button>
          )
        })}
      </div>
    )
  }
)
ThemeToggle.displayName = "ThemeToggle"
