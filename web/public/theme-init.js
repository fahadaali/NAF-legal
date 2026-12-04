/* ضبط المظهر قبل أوّل رسم — ملفٌّ لا نصٌّ مضمَّن.
 *
 * APPEARANCE_BOOT_SCRIPT منسوخ حرفاً بحرف من fahadaali/naf-ui#v2.10.0
 * (registry/naf/ui/appearance-settings.tsx). المنصة بلا تصيير خادم فلا تستورده،
 * ونسخته لا تتحدّث وحدها: تُنسخ ثانيةً في الالتزام نفسه الذي يرفع تثبيت
 * السجلّ، وإلا عاد الوميض أو طُبّق اختيارٌ قديم بصمت (عقد المظهر في السجلّ).
 *
 * وهو في ملفٍّ لا في `<script>` داخل `index.html` كما في المنصات الأخرى:
 * سياسة المحتوى هنا (`script-src 'self'`، في `src/index.ts`) تمنع المضمَّن،
 * فلولا إخراجه لسقط النصُّ صامتاً. ويُحمَّل بوسمٍ عاديّ في `<head>` بلا `defer`
 * ولا `type=module`: كلاهما يؤجّل التنفيذ إلى ما بعد أوّل رسم.
 *
 * يطبّق آخر نسخة في المتصفّح قبل أول رسم؛ وما في حساب القارئ يغلبها حين يصل
 * مع الجلسة (`src/lib/appearance.ts`).
 */
try{var t=localStorage.getItem("naf-theme");if(t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark")}catch(e){}try{var a=JSON.parse(localStorage.getItem("naf-appearance")||"null");if(a){var r=document.documentElement;if(a.glass)r.dataset.glass=a.glass;if(a.backdrop)r.dataset.backdrop=a.backdrop;if(a.motion===false)r.dataset.backdropMotion="off"}}catch(e){}
