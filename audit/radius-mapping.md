# مطابقة الانحناء — د٢ (الثيم 2.0)

> في v2.10 تغيّرت قيم الأسماء القديمة: `--radius-lg` كان 8 بكسل وصار درجة البطاقة (20)، و`--radius-xl` كان 12 وصار درجة اللوحة (26).
> ولو بقيت `styles.css` على أسمائها القديمة لصار كل زرّ وحقل وشارة بانحناء البطاقة.
> لذلك يُبدَّل كل موضع إلى الاسم الدلالي بحسب **دوره**، لا بحسب قيمته القديمة: `--radius-control` و`--radius-row` و`--radius-card` و`--radius-panel` و`--radius-frame` (CLAUDE.md §4).
> القاعدة الحاكمة: الداخل لا ينحني أعرض من حاويه.

الثقة: **عالية** حين يطابق الدورُ وصفَ السلّم أو مكوّناً في السجل. **متوسطة** حين يكون اجتهاداً بين درجتين.

| السطر في styles.css | المحدِّد | القديم | الجديد | الثقة | السبب |
|---|---|---|---|---|---|
| 58 | `.new-chat-btn` | lg (8) | control | عالية | زرّ |
| 72 | `.search-box input` | lg | control | عالية | حقل |
| 79 | `.tools-link` | lg | control | عالية | زرّ رابط |
| 90 | `.folder-chip` | lg | control | عالية | شريحة (filter-chip في السجل rounded-sm = control) |
| 134 | `.conv-item` | lg | row | عالية | صفّ قائمة في لوحة الأقسام |
| 165 | `.conv-item .conv-del` | sm (4) | control | عالية | زرّ داخل الصفّ (10 < 14) |
| 190 | `.appearance-toggle` | lg | control | متوسطة | مجموعة أزرار مقطّعة. الأزرار الداخلية بالدرجة نفسها، فلا درجة أصغر من control |
| 194 | `.appearance-toggle button` | sm | control | متوسطة | كما أعلاه |
| 207 | `.theme-toggle` | lg | control | عالية | زرّ |
| 229 | `.card` | xl (12) | card | عالية | بطاقة |
| 235 | `.card .card-icon` | xl | control | متوسطة | مربّع أيقونة داخل البطاقة. لا يُعطى card داخل card |
| 249 | `.folder-select` | lg | control | عالية | قائمة منسدلة |
| 255 | `.chat-header .ch-badge` | lg | control | عالية | شارة مستطيلة |
| 264 | `.msg-avatar` | xl | control | متوسطة | مربّع صورة صغير بجانب الرسالة |
| 273 | `.msg-content` | xl | card | عالية | فقاعة الرسالة سطحٌ بمقام البطاقة |
| 286 | `.msg-content .lawyer-notes` | sm | row | متوسطة | كتلة داخل الفقاعة (14 < 20) |
| 297 | `.msg-content code` | sm | control | متوسطة | شيفرة سطرية. 10 على عنصر سطري صغير أكثر استدارة من القديم |
| 304 | `.citation-chip` | lg | control | عالية | شريحة |
| 326 | `.chip-note` | md (6) | row | متوسطة | ملاحظة تحت الشريحة |
| 373 | `.clarify-note` | lg | card | متوسطة | تنبيه مستقلّ (alert في السجل rounded-lg = card) |
| 378 | `.missing-reg-note` | lg | card | متوسطة | كما أعلاه |
| 384 | `.verify-badge` | lg | control | عالية | شارة |
| 394 | `.msg-actions button` | lg | control | عالية | زرّ |
| 426 | `.msg-highlight` | sm | control | متوسطة | علامة سطرية على النصّ. قد تبدو أكثر استدارة على سطر واحد |
| 443 | `.selection-toolbar` | lg | card | عالية | شريط عائم (popover في السجل rounded-lg = card) |
| 465 | `.attach-chip` | lg | control | عالية | شريحة |
| 504 | `.reply-length-select` | lg | control | عالية | قائمة منسدلة |
| 511 | `.composer-box` | xl | card | عالية | صندوق الكتابة سطحٌ بمقام البطاقة |
| 525 | `.icon-btn` | xl | control | عالية | زرّ |
| 532 | `.send-btn` | xl | control | عالية | زرّ |
| 546 | `.auth-card` | xl | card | عالية | بطاقة |
| 43، 549 | `.brand-logo`، `.auth-brand .brand-logo` | xl | control | متوسطة | إطار الشعار الصغير. الشعار نفسه لا يُمسّ |
| 558، 562 | `.field input`، `.field select` | lg | control | عالية | حقل |
| 568 | `.btn-primary` | lg | control | عالية | زرّ |
| 578 | `.error-box` | lg | card | عالية | تنبيه (alert = card) |
| 604 | `.pill` | lg | control | عالية | «الشارة المستطيلة» نصّاً في تعليق السلّم. وتصير rounded-full حين تُستبدل بـ Badge في د٦أ |
| 617 | `.user-add-row input/select` | lg | control | عالية | حقل |
| 625 | `.btn-sm` | lg | control | عالية | زرّ |
| 641 | `.stat-card` | xl | card | عالية | بطاقة (stat-card في السجل rounded-lg) |
| 648 | `.dropzone` | xl | card | متوسطة | منطقة إفلات بحجم بطاقة |
| 658 | `.tool-textarea` | xl | control | عالية | حقل (textarea في السجل rounded-sm) |
| 668، 1102 | `.review-card` (تعريفان) | xl ثم md | card | متوسطة | التعريف الثاني يغلب الأول في الترتيب. أوحّدهما على card، وهو دورها |
| 674 | `.review-comment` | lg | row | متوسطة | تعليق داخل بطاقة المراجعة |
| 682 | `.source-note` | lg | row | متوسطة | ملاحظة داخل سطح |
| 698 | `.modal-card` | xl | card | عالية | نافذة حوار |
| 707 | `.modal-close` | lg | control | عالية | زرّ |
| 733 | `.import-held` | md | row | متوسطة | كتلة داخل لوحة الاستيراد |
| 760 | `.modal-imgwrap img` | lg | row | متوسطة | صورة داخل النافذة (14 < 20) |
| 778 | `.intake-textarea` | lg | control | عالية | حقل |
| 786 | `.intake-toggle .seg` | lg | control | عالية | زرّ مقطّع |
| 803 | `.notif-badge` | sm | control | متوسطة | شارة عدّاد صغيرة. ستُراجع مع Badge |
| 819 | `.draft-textarea` | lg | control | عالية | حقل |
| 824 | `.version-row` | lg | row | عالية | صفّ قائمة |
| 829 | `.diff-view` | lg | card | متوسطة | سطح عرض الفروق |
| 838 | `.cfg-field-row input/select` | lg | control | عالية | حقل |
| 843 | `.cfg-prompt` | lg | control | عالية | حقل نصّي |
| 950، 966، 974 | `.legal-notice`، `.legal-amendment`، `.probe-report` | md | row | متوسطة | كتل داخل صفحة المادة أو داخل بطاقة |
| 989 | `.kb-status` | xl | card | عالية | بطاقة |
| 1009 | `.kb-index` | lg | card | متوسطة | لوحة فهرس |
| 1022 | `.kb-nav` | lg | card | متوسطة | لوحة تنقّل |
| 1028 | `.kb-nav-item` | md | row | عالية | صفّ قائمة |
| 1043 | `.kb-source` | xl | card | عالية | بطاقة |
| 1072 | `.kb-skeleton-row` | md | row | عالية | صفّ |
| 1116 | `.review-raw` | md | row | متوسطة | كتلة داخل بطاقة |
| 1125 | `.review-raw del/ins` | sm | control | متوسطة | علامة سطرية |
| 1155 | `.search-page-box input` | lg | control | عالية | حقل |
| 1164 | `.search-hit` | lg | row | عالية | صفّ نتيجة |
| 1182 | `.amendment-event` | md | row | عالية | صفّ في الخط الزمني |
| 1256، 1260 | `.review-events li`، `.review-event-reason` | md | row | عالية | صفّ |
| 745، 748 | `.pane-switch .btn-sm` (الزاويتان الخارجيتان لزرّين متلاصقين) | lg | control | عالية | زرّ مقطّع |

## لا تتغيّر
- `50%` في `.folder-dot` و`.user-avatar` و`.typing-dots span` و`.spinner`: دوائر هندسية، لا درجة انحناء.
- `inherit` في `.conv-item.active::before`، و`0` في `.pane-switch .btn-sm` و`.amendment-card`.
- `var(--radius-full, 999px)` في `.amendment-seq` (1192): **معلّق بانتظار قرار المنسِّق.** ليس شارة، بل دائرة رقم الحدث في الخط الزمني (`min-width: 1.75rem; height: 1.75rem`).
- `borderRadius: 9` في `Admin.tsx:1358`: يُعالج في د٤ مع `--surface-2`.
