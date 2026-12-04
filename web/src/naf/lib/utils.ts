/* من سجلّ ناف: fahadaali/naf-ui#v2.10.0 — العنصر «utils».
   منقول كما هو عدا مسارات الاستيراد المحلية. لا تعدّل هذا الملف —
   أي تغيير يحدث في السجلّ أولاً ثم يُنقل إلى المنصات الخمس. */

import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
