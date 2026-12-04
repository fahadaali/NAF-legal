/// <reference types="vite/client" />

/* مكوّنات السجلّ تكتب `process.env.NODE_ENV` لتحذيرات التطوير — صيغة Next.
   وVite يستبدلها نصّاً عند البناء، فلا `process` في المتصفّح ولا حاجة إلى
   أنواع Node كلّها. هذا التصريح وحده يكفي ليقرأها المترجم، ولا يُعدَّل
   الملف المنقول من السجلّ. */
declare const process: { env: { NODE_ENV?: string } };
