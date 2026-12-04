/* من سجلّ ناف: fahadaali/naf-ui#v2.10.0 — العنصر «naf-appearance».
   منقول كما هو عدا مسارات الاستيراد المحلية. لا تعدّل هذا الملف —
   أي تغيير يحدث في السجلّ أولاً ثم يُنقل إلى المنصات الخمس.

   المنصة تستورد منه parseAppearance وapplyAppearance وreadCachedAppearance
   وحدها، ولا تعرض AppearanceSettings: موضعه الإعدادات العامة في المركز وحده. */

"use client"

import * as React from "react"

import { cn } from "../lib/utils"
import {
  applyThemeChoice,
  isThemeChoice,
  readThemeChoice,
  type ThemeChoice,
} from "./theme-toggle"

// إعدادات الزجاج وألوان الخلفية وحركتها — تحت «المظهر» في الإعدادات العامة.
//
// موضعه واحد: الإعدادات العامة في المركز (naf-id). لا يُعرض في أي منصة أخرى،
// ولا تملك منصةٌ اختياراً خاصاً بها — المنصات تستورد دوال التطبيق وحدها.
//
// مصدر الحقيقة حساب القارئ في مركز الهوية (naf-id)، فالاختيار يسري في المنصات
// كلها وعلى كل جهاز. المكوّن مضبوطٌ من الخارج (`value` و`onValueChange`):
// مركز الهوية يحفظ في الحساب، وكل منصة تقرأ الاختيار من ملف المستخدم وتطبّقه
// بـ`applyAppearance`. والنسخة المحفوظة في المتصفّح ذاكرةٌ مؤقتة تمنع الوميض
// عند التحميل — لا مصدر.
//
// وفي السجلّ نفسه في الحساب اختيار الوضع (`theme`)، لكن موضعه غير موضعها:
// مُبدِّل الوضع في قائمة الحساب في كل منصة وفي المركز، يُغيَّر من أيّها
// فيسري في الكل. هذه الإعدادات في المركز وحده. والتطبيق دالة واحدة للاثنين.
//
// التطبيق ثلاث سمات على عنصر الجذر يقرؤها naf-theme.css، وصنف .dark:
//   data-glass            light | medium | clear
//   data-backdrop         mint | sunset | violet | neutral
//   data-backdrop-motion  off — وغيابها يعني الحركة
//
// إعدادات الجهاز تغلب الحساب ولا تُعرض هنا: تقليل الحركة يوقف الحركة، وتقليل
// الشفافية يجعل الزجاج معتماً — كلاهما في naf-theme.css.
//
// المصطلحات من naf-terms.md §٩ «الزجاج وألوان الخلفية». لا أيقونات: الخيارات
// نصوصٌ، وعيّنة اللون زخرفة تحت اسمها لا بديلٌ عنه.

export type GlassLevel = "light" | "medium" | "clear"
export type BackdropPalette = "mint" | "sunset" | "violet" | "neutral"

export interface AppearancePrefs {
  /** الوضع — من مُبدِّل قائمة الحساب، لا من هذه الإعدادات. */
  theme: ThemeChoice
  glass: GlassLevel
  backdrop: BackdropPalette
  /** حركة الخلفية. */
  motion: boolean
}

export const DEFAULT_APPEARANCE: AppearancePrefs = {
  theme: "system",
  glass: "clear",
  backdrop: "mint",
  motion: true,
}

const CACHE_KEY = "naf-appearance"

const GLASS_OPTIONS: { value: GlassLevel; label: string }[] = [
  { value: "light", label: "خفيف" },
  { value: "medium", label: "متوسط" },
  { value: "clear", label: "واضح" },
]

// العيّنة من رموز اللوحة نفسها في naf-theme.css — لا ألوان تُكتب هنا.
const BACKDROP_OPTIONS: { value: BackdropPalette; label: string; swatch: string }[] = [
  { value: "mint", label: "نعناع", swatch: "from-emphasis to-chart-2" },
  { value: "sunset", label: "غروب", swatch: "from-chart-1 to-chart-5" },
  { value: "violet", label: "بنفسج", swatch: "from-chart-4 to-chart-2" },
  { value: "neutral", label: "محايد", swatch: "from-muted-foreground to-muted" },
]

const TERMS = {
  glass: "الزجاج",
  backdrop: "ألوان الخلفية",
  motion: "حركة الخلفية",
} as const

function isGlass(v: unknown): v is GlassLevel {
  return v === "light" || v === "medium" || v === "clear"
}

function isBackdrop(v: unknown): v is BackdropPalette {
  return v === "mint" || v === "sunset" || v === "violet" || v === "neutral"
}

/**
 * يقرأ الاختيار كما خزّنه الحساب أو المتصفّح. ما نقص أو لم يُعرف يأخذ
 * الافتراضي — قيمةٌ من إصدارٍ أحدث لا تكسر منصةً أقدم.
 */
export function parseAppearance(value: unknown): AppearancePrefs {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>
  return {
    theme: isThemeChoice(v.theme) ? v.theme : DEFAULT_APPEARANCE.theme,
    glass: isGlass(v.glass) ? v.glass : DEFAULT_APPEARANCE.glass,
    backdrop: isBackdrop(v.backdrop) ? v.backdrop : DEFAULT_APPEARANCE.backdrop,
    motion: typeof v.motion === "boolean" ? v.motion : DEFAULT_APPEARANCE.motion,
  }
}

/**
 * الاختيار المحفوظ في هذا المتصفّح — أو الافتراضي. والوضع من نسخة المُبدِّل
 * (`naf-theme`) لا من نسخة هذه الإعدادات: نسختان للقيمة نفسها تفترقان.
 */
export function readCachedAppearance(): AppearancePrefs {
  let cached: unknown = null
  try {
    cached = JSON.parse(window.localStorage.getItem(CACHE_KEY) ?? "null")
  } catch {
    // تخزينٌ محجوب أو قيمة تالفة — الافتراضي.
  }
  return { ...parseAppearance(cached), theme: readThemeChoice() }
}

/**
 * يطبّق السجلّ كلّه — الوضع والزجاج والألوان والحركة — ويحفظ نسخةً في
 * المتصفّح. تستدعيه المنصة عند التحميل بما في الحساب، وعند العودة إلى
 * الصفحة (`visibilitychange`) بعد قراءة الحساب ثانيةً: قارئٌ غيّر الوضع في
 * منصةٍ أخرى ثم عاد إلى هذه يجدها على اختياره الجديد.
 */
export function applyAppearance(prefs: AppearancePrefs): void {
  const root = document.documentElement
  applyThemeChoice(prefs.theme)
  root.dataset.glass = prefs.glass
  root.dataset.backdrop = prefs.backdrop
  if (prefs.motion) delete root.dataset.backdropMotion
  else root.dataset.backdropMotion = "off"
  try {
    const { theme: _theme, ...rest } = prefs
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(rest))
  } catch {
    // تخزينٌ محجوب — يبقى الاختيار لهذه الصفحة، والحساب يعيده في الزيارة التالية.
  }
}

/**
 * سطرٌ يوضع في `<head>` قبل أي CSS يُرسم: يطبّق النسخة المحفوظة قبل الرسم
 * الأول، فلا تظهر اللوحة الافتراضية لحظةً ثم تتبدّل. والمنصة بعده تطبّق ما
 * في الحساب إن اختلف.
 *
 * @example
 *   <script dangerouslySetInnerHTML={{ __html: APPEARANCE_BOOT_SCRIPT }} />
 */
export const APPEARANCE_BOOT_SCRIPT = `try{var t=localStorage.getItem("naf-theme");if(t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark")}catch(e){}try{var a=JSON.parse(localStorage.getItem("${CACHE_KEY}")||"null");if(a){var r=document.documentElement;if(a.glass)r.dataset.glass=a.glass;if(a.backdrop)r.dataset.backdrop=a.backdrop;if(a.motion===false)r.dataset.backdropMotion="off"}}catch(e){}`

/** صنف الخيار: صورة التبويب نفسها، والمختار صفٌّ مرفوع. */
const OPTION_CLASS = cn(
  "inline-flex h-8 shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-sm px-3",
  "text-sm font-medium text-muted-foreground transition-colors hover:text-foreground",
  "has-[:checked]:bg-card has-[:checked]:font-semibold has-[:checked]:text-foreground has-[:checked]:shadow-active",
  "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2",
  "has-[:focus-visible]:ring-offset-background"
)

const GROUP_CLASS = "inline-flex w-fit max-w-full flex-wrap items-center gap-1 rounded-md bg-muted p-1"

const LEGEND_CLASS = "mb-2 text-sm font-semibold text-foreground"

export interface AppearanceSettingsProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onChange"> {
  value: AppearancePrefs
  onValueChange: (value: AppearancePrefs) => void
}

/**
 * الخيارات الثلاثة. أزرار راديو أصلية لا أزرار مصنوعة: الأسهم تنقل بينها
 * وتتبع الاتجاه، وقارئ الشاشة يعدّها، بلا سطرٍ من المنطق هنا.
 */
export const AppearanceSettings = React.forwardRef<HTMLDivElement, AppearanceSettingsProps>(
  ({ value, onValueChange, className, ...props }, ref) => {
    const name = React.useId()
    const set = (patch: Partial<AppearancePrefs>) => onValueChange({ ...value, ...patch })

    return (
      <div ref={ref} className={cn("flex flex-col gap-6 text-start", className)} {...props}>
        <fieldset>
          <legend className={LEGEND_CLASS}>{TERMS.glass}</legend>
          <div className={GROUP_CLASS}>
            {GLASS_OPTIONS.map((o) => (
              <label key={o.value} className={OPTION_CLASS}>
                <input
                  type="radio"
                  name={`${name}-glass`}
                  value={o.value}
                  checked={value.glass === o.value}
                  onChange={() => set({ glass: o.value })}
                  className="sr-only"
                />
                {o.label}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className={LEGEND_CLASS}>{TERMS.backdrop}</legend>
          <div className={GROUP_CLASS}>
            {BACKDROP_OPTIONS.map((o) => (
              <label key={o.value} className={OPTION_CLASS}>
                <input
                  type="radio"
                  name={`${name}-backdrop`}
                  value={o.value}
                  checked={value.backdrop === o.value}
                  onChange={() => set({ backdrop: o.value })}
                  className="sr-only"
                />
                <span
                  aria-hidden="true"
                  className={cn("size-4 shrink-0 rounded-sm bg-linear-to-br", o.swatch)}
                />
                {o.label}
              </label>
            ))}
          </div>
        </fieldset>

        <label className="inline-flex w-fit cursor-pointer items-center gap-3 text-sm font-semibold text-foreground">
          <input
            type="checkbox"
            role="switch"
            checked={value.motion}
            onChange={(e) => set({ motion: e.target.checked })}
            className="peer sr-only"
          />
          {/* المسار والمقبض: المقبض في البداية مطفأً وفي النهاية مفعّلاً، وجهتهما
              من الاتجاه نفسه (justify) لا من إزاحةٍ فيزيائية. */}
          <span
            aria-hidden="true"
            className={cn(
              "flex h-6 w-10 shrink-0 items-center justify-start rounded-sm bg-muted-foreground p-1 transition-colors",
              "peer-checked:justify-end peer-checked:bg-primary",
              "peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-2",
              "peer-focus-visible:ring-offset-background"
            )}
          >
            <span className="size-4 rounded-sm bg-card shadow-sm" />
          </span>
          {TERMS.motion}
        </label>
      </div>
    )
  }
)
AppearanceSettings.displayName = "AppearanceSettings"
