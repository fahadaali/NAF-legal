-- المعرّفات بصورتها المركّبة: همزةٌ مفكوكة في المعرّف تُركَّب.
--
-- معرّفُ المادة ومعرّفُ نظامها وعنوانُه تُقابَل حرفاً بحرف (`c.id = ?` · `c.law_id = ?` ·
-- `law_title = ?`). وفي 29 نوفمبر 2026 استُورد 26 نظاماً (760 مقطعاً) بُنيت معرّفاتها من
-- عناوين فيها الهمزة مفكوكة: «ئ» ياءً تتبعها همزةٌ مستقلّة (U+064A U+0654)، و«أ» ألفاً
-- تتبعها همزة (U+0627 U+0654). فيجدها البحث — يطبّع النصّ — ولا يفتحها الاستدعاءُ
-- بالمعرّف المركّب: «المادة غير موجودة».
--
-- والاستيرادُ والاستدعاء يركّبان المعرّف من الآن (`canonicalKey` في `src/lib/arabic.ts`)،
-- وهذا يركّب ما خُزّن قبل ذلك. وليس في SQLite تطبيعٌ يونيكودي، فالتركيب هنا بأزواجه
-- المعيارية وحدها — حرفٌ تتبعه مدّة (U+0653) أو همزةٌ فوقه (U+0654) أو تحته (U+0655):
--   ا+ٓ → آ · ا+ٔ → أ · و+ٔ → ؤ · ا+ٕ → إ · ي+ٔ → ئ · ە+ٔ → ۀ · ہ+ٔ → ۂ · ے+ٔ → ۓ
-- وهي كلُّ ما يركّبه NFC من هذه العلامات في الحروف العربية.
--
-- يمسّ المعرّفاتِ وحدها لا النصّ المعروض، ولا `seq` — عليه يقوم معرّف المتجه والفهرس
-- اللفظي. وتكرارُه لا يغيّر شيئاً: ما رُكّب لا يُطابق شرطه ثانيةً.
--
-- `UPDATE OR IGNORE` في `legal_chunks`: معرّفٌ مركّبٌ قائمٌ أصلاً بجانب مفكوكه يُترك
-- المفكوكُ كما هو ولا يُكتب فوق القائم — ويظهر في الفحص أدناه.

UPDATE OR IGNORE legal_chunks SET id = replace(replace(replace(replace(replace(replace(replace(replace(id, char(1575, 1619), char(1570)), char(1575, 1620), char(1571)), char(1608, 1620), char(1572)), char(1575, 1621), char(1573)), char(1610, 1620), char(1574)), char(1749, 1620), char(1728)), char(1729, 1620), char(1730)), char(1746, 1620), char(1747))
 WHERE (id LIKE '%' || char(1619) || '%' OR id LIKE '%' || char(1620) || '%' OR id LIKE '%' || char(1621) || '%');

UPDATE legal_chunks SET law_id = replace(replace(replace(replace(replace(replace(replace(replace(law_id, char(1575, 1619), char(1570)), char(1575, 1620), char(1571)), char(1608, 1620), char(1572)), char(1575, 1621), char(1573)), char(1610, 1620), char(1574)), char(1749, 1620), char(1728)), char(1729, 1620), char(1730)), char(1746, 1620), char(1747))
 WHERE (law_id LIKE '%' || char(1619) || '%' OR law_id LIKE '%' || char(1620) || '%' OR law_id LIKE '%' || char(1621) || '%');

UPDATE legal_chunks SET parent_law_id = replace(replace(replace(replace(replace(replace(replace(replace(parent_law_id, char(1575, 1619), char(1570)), char(1575, 1620), char(1571)), char(1608, 1620), char(1572)), char(1575, 1621), char(1573)), char(1610, 1620), char(1574)), char(1749, 1620), char(1728)), char(1729, 1620), char(1730)), char(1746, 1620), char(1747))
 WHERE (parent_law_id LIKE '%' || char(1619) || '%' OR parent_law_id LIKE '%' || char(1620) || '%' OR parent_law_id LIKE '%' || char(1621) || '%');

UPDATE legal_chunks SET law_title = replace(replace(replace(replace(replace(replace(replace(replace(law_title, char(1575, 1619), char(1570)), char(1575, 1620), char(1571)), char(1608, 1620), char(1572)), char(1575, 1621), char(1573)), char(1610, 1620), char(1574)), char(1749, 1620), char(1728)), char(1729, 1620), char(1730)), char(1746, 1620), char(1747))
 WHERE (law_title LIKE '%' || char(1619) || '%' OR law_title LIKE '%' || char(1620) || '%' OR law_title LIKE '%' || char(1621) || '%');

UPDATE legal_chunk_versions SET chunk_id = replace(replace(replace(replace(replace(replace(replace(replace(chunk_id, char(1575, 1619), char(1570)), char(1575, 1620), char(1571)), char(1608, 1620), char(1572)), char(1575, 1621), char(1573)), char(1610, 1620), char(1574)), char(1749, 1620), char(1728)), char(1729, 1620), char(1730)), char(1746, 1620), char(1747))
 WHERE (chunk_id LIKE '%' || char(1619) || '%' OR chunk_id LIKE '%' || char(1620) || '%' OR chunk_id LIKE '%' || char(1621) || '%');

UPDATE legal_chunk_versions SET law_id = replace(replace(replace(replace(replace(replace(replace(replace(law_id, char(1575, 1619), char(1570)), char(1575, 1620), char(1571)), char(1608, 1620), char(1572)), char(1575, 1621), char(1573)), char(1610, 1620), char(1574)), char(1749, 1620), char(1728)), char(1729, 1620), char(1730)), char(1746, 1620), char(1747))
 WHERE (law_id LIKE '%' || char(1619) || '%' OR law_id LIKE '%' || char(1620) || '%' OR law_id LIKE '%' || char(1621) || '%');

UPDATE legal_batch_ids SET chunk_id = replace(replace(replace(replace(replace(replace(replace(replace(chunk_id, char(1575, 1619), char(1570)), char(1575, 1620), char(1571)), char(1608, 1620), char(1572)), char(1575, 1621), char(1573)), char(1610, 1620), char(1574)), char(1749, 1620), char(1728)), char(1729, 1620), char(1730)), char(1746, 1620), char(1747))
 WHERE (chunk_id LIKE '%' || char(1619) || '%' OR chunk_id LIKE '%' || char(1620) || '%' OR chunk_id LIKE '%' || char(1621) || '%');

UPDATE legal_batch_ids SET law_id = replace(replace(replace(replace(replace(replace(replace(replace(law_id, char(1575, 1619), char(1570)), char(1575, 1620), char(1571)), char(1608, 1620), char(1572)), char(1575, 1621), char(1573)), char(1610, 1620), char(1574)), char(1749, 1620), char(1728)), char(1729, 1620), char(1730)), char(1746, 1620), char(1747))
 WHERE (law_id LIKE '%' || char(1619) || '%' OR law_id LIKE '%' || char(1620) || '%' OR law_id LIKE '%' || char(1621) || '%');

UPDATE legal_snapshots SET chunk_id = replace(replace(replace(replace(replace(replace(replace(replace(chunk_id, char(1575, 1619), char(1570)), char(1575, 1620), char(1571)), char(1608, 1620), char(1572)), char(1575, 1621), char(1573)), char(1610, 1620), char(1574)), char(1749, 1620), char(1728)), char(1729, 1620), char(1730)), char(1746, 1620), char(1747))
 WHERE (chunk_id LIKE '%' || char(1619) || '%' OR chunk_id LIKE '%' || char(1620) || '%' OR chunk_id LIKE '%' || char(1621) || '%');

UPDATE legal_snapshots SET law_id = replace(replace(replace(replace(replace(replace(replace(replace(law_id, char(1575, 1619), char(1570)), char(1575, 1620), char(1571)), char(1608, 1620), char(1572)), char(1575, 1621), char(1573)), char(1610, 1620), char(1574)), char(1749, 1620), char(1728)), char(1729, 1620), char(1730)), char(1746, 1620), char(1747))
 WHERE (law_id LIKE '%' || char(1619) || '%' OR law_id LIKE '%' || char(1620) || '%' OR law_id LIKE '%' || char(1621) || '%');

UPDATE legal_review_audit SET chunk_id = replace(replace(replace(replace(replace(replace(replace(replace(chunk_id, char(1575, 1619), char(1570)), char(1575, 1620), char(1571)), char(1608, 1620), char(1572)), char(1575, 1621), char(1573)), char(1610, 1620), char(1574)), char(1749, 1620), char(1728)), char(1729, 1620), char(1730)), char(1746, 1620), char(1747))
 WHERE (chunk_id LIKE '%' || char(1619) || '%' OR chunk_id LIKE '%' || char(1620) || '%' OR chunk_id LIKE '%' || char(1621) || '%');

UPDATE legal_review_audit SET law_id = replace(replace(replace(replace(replace(replace(replace(replace(law_id, char(1575, 1619), char(1570)), char(1575, 1620), char(1571)), char(1608, 1620), char(1572)), char(1575, 1621), char(1573)), char(1610, 1620), char(1574)), char(1749, 1620), char(1728)), char(1729, 1620), char(1730)), char(1746, 1620), char(1747))
 WHERE (law_id LIKE '%' || char(1619) || '%' OR law_id LIKE '%' || char(1620) || '%' OR law_id LIKE '%' || char(1621) || '%');

UPDATE OR IGNORE legal_staging SET id = replace(replace(replace(replace(replace(replace(replace(replace(id, char(1575, 1619), char(1570)), char(1575, 1620), char(1571)), char(1608, 1620), char(1572)), char(1575, 1621), char(1573)), char(1610, 1620), char(1574)), char(1749, 1620), char(1728)), char(1729, 1620), char(1730)), char(1746, 1620), char(1747))
 WHERE (id LIKE '%' || char(1619) || '%' OR id LIKE '%' || char(1620) || '%' OR id LIKE '%' || char(1621) || '%');

UPDATE legal_staging SET law_id = replace(replace(replace(replace(replace(replace(replace(replace(law_id, char(1575, 1619), char(1570)), char(1575, 1620), char(1571)), char(1608, 1620), char(1572)), char(1575, 1621), char(1573)), char(1610, 1620), char(1574)), char(1749, 1620), char(1728)), char(1729, 1620), char(1730)), char(1746, 1620), char(1747))
 WHERE (law_id LIKE '%' || char(1619) || '%' OR law_id LIKE '%' || char(1620) || '%' OR law_id LIKE '%' || char(1621) || '%');

UPDATE OR IGNORE legal_law_locks SET law_id = replace(replace(replace(replace(replace(replace(replace(replace(law_id, char(1575, 1619), char(1570)), char(1575, 1620), char(1571)), char(1608, 1620), char(1572)), char(1575, 1621), char(1573)), char(1610, 1620), char(1574)), char(1749, 1620), char(1728)), char(1729, 1620), char(1730)), char(1746, 1620), char(1747))
 WHERE (law_id LIKE '%' || char(1619) || '%' OR law_id LIKE '%' || char(1620) || '%' OR law_id LIKE '%' || char(1621) || '%');

UPDATE legal_article_links SET to_law_id = replace(replace(replace(replace(replace(replace(replace(replace(to_law_id, char(1575, 1619), char(1570)), char(1575, 1620), char(1571)), char(1608, 1620), char(1572)), char(1575, 1621), char(1573)), char(1610, 1620), char(1574)), char(1749, 1620), char(1728)), char(1729, 1620), char(1730)), char(1746, 1620), char(1747))
 WHERE (to_law_id LIKE '%' || char(1619) || '%' OR to_law_id LIKE '%' || char(1620) || '%' OR to_law_id LIKE '%' || char(1621) || '%');

UPDATE legal_pending_updates SET law_id = replace(replace(replace(replace(replace(replace(replace(replace(law_id, char(1575, 1619), char(1570)), char(1575, 1620), char(1571)), char(1608, 1620), char(1572)), char(1575, 1621), char(1573)), char(1610, 1620), char(1574)), char(1749, 1620), char(1728)), char(1729, 1620), char(1730)), char(1746, 1620), char(1747))
 WHERE (law_id LIKE '%' || char(1619) || '%' OR law_id LIKE '%' || char(1620) || '%' OR law_id LIKE '%' || char(1621) || '%');

UPDATE legal_update_findings SET law_id = replace(replace(replace(replace(replace(replace(replace(replace(law_id, char(1575, 1619), char(1570)), char(1575, 1620), char(1571)), char(1608, 1620), char(1572)), char(1575, 1621), char(1573)), char(1610, 1620), char(1574)), char(1749, 1620), char(1728)), char(1729, 1620), char(1730)), char(1746, 1620), char(1747))
 WHERE (law_id LIKE '%' || char(1619) || '%' OR law_id LIKE '%' || char(1620) || '%' OR law_id LIKE '%' || char(1621) || '%');

UPDATE legal_principles SET parent_law_id = replace(replace(replace(replace(replace(replace(replace(replace(parent_law_id, char(1575, 1619), char(1570)), char(1575, 1620), char(1571)), char(1608, 1620), char(1572)), char(1575, 1621), char(1573)), char(1610, 1620), char(1574)), char(1749, 1620), char(1728)), char(1729, 1620), char(1730)), char(1746, 1620), char(1747))
 WHERE (parent_law_id LIKE '%' || char(1619) || '%' OR parent_law_id LIKE '%' || char(1620) || '%' OR parent_law_id LIKE '%' || char(1621) || '%');

-- فحصٌ بعد التطبيق (لا يغيّر شيئاً): ما بقي مفكوكاً في معرّفات المواد — المتوقع 0.
--   SELECT COUNT(*) FROM legal_chunks WHERE id LIKE '%' || char(1620) || '%' OR law_id LIKE '%' || char(1620) || '%';
