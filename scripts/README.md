# İngiliscə Öyrən: yedək və bərpa

GitHub hər gecə saat 02:00-da (Bakı) dərsləri, təkrar suallarını və sözləri `backups` budağına yazır. Dəyişiklik olmayan gün commit yaranmır. Köhnə versiyalar git tarixçəsində qalır.

**Daxil deyil:** hesablar və irəliləyiş (repo açıqdır).

Əl ilə yedək: GitHub → Actions → *İngiliscə backup* → **Run workflow**. Böyük dəyişiklikdən (toplu əlavə, toplu silmə) əvvəl faydalıdır.

## Bərpa

1. GitHub-da `backups` budağını açın, lazım olan faylı seçin (`lesson_content.json`, `review_questions.json` və ya `vocab_items.json`). Silinmədən əvvəlki versiya lazımdırsa, **History** bölməsindən həmin günü açın. Faylı adını dəyişmədən yükləyin.
2. SQL hazırlayın:

   ```sh
   # silinmiş sətirləri qaytarır, mövcud olanlara toxunmur
   node scripts/ingilisce-restore.js ~/Downloads/lesson_content.json > ~/Downloads/restore.sql

   # səhvən üstündən yazılmış dərsi əvvəlki halına qaytarır
   node scripts/ingilisce-restore.js ~/Downloads/lesson_content.json say-2 > ~/Downloads/restore.sql
   ```

3. `restore.sql` faylının içini Supabase → SQL Editor-ə yapışdırıb işə salın.

Diqqət: birinci əmr yedəkdən sonra **qəsdən** sildiyiniz sətirləri də qaytarır.

**Səs və şəkillər** `backups` budağında `files/<bucket>/<yol>` kimi saxlanır. Silinibsə, Supabase → Storage-də həmin bucket-ə eyni yol və adla yenidən yükləyin.

## Bilməli olduğunuz

- Gün ərzində yaradılıb həmin gün silinən şey yedəyə düşmür.
- Açıq repo-da 60 gün heç bir fəaliyyət olmasa, GitHub cədvəl üzrə işləri dayandırır və e-poçtla xəbər verir. Actions səhifəsindən yenidən aktivləşdirmək olur.
- Yedək alınmasa, GitHub e-poçtla xəta bildirişi göndərir (bildirişlər açıqdırsa).
