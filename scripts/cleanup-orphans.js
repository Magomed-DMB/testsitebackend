import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import mysql from 'mysql2/promise';
import dotenv from 'dotenv';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UPLOADS_DIR = path.join(__dirname, '..', 'uploads');

async function cleanupOrphans() {
  console.log(' Начинаю поиск orphaned файлов...\n');

  const connection = await mysql.createConnection({
    host: process.env.MYSQL_HOST || 'mysql',
    port: parseInt(process.env.MYSQL_PORT || '3306'),
    user: process.env.MYSQL_USER || 'renthub_user',
    password: process.env.MYSQL_PASSWORD || 'renthub_pass',
    database: process.env.MYSQL_DATABASE || 'renthub'
  });

  try {
    // Собираем все пути из БД
    const [products] = await connection.query('SELECT image FROM products WHERE image IS NOT NULL');
    const [categories] = await connection.query('SELECT image FROM categories WHERE image IS NOT NULL');
    const [settings] = await connection.query("SELECT `value` as image FROM settings WHERE `key` = 'site_logo' AND `value` IS NOT NULL");

    const usedFiles = new Set([
      ...products.map(p => path.basename(p.image)),
      ...categories.map(c => path.basename(c.image)),
      ...settings.map(s => path.basename(s.image))
    ]);

    console.log(`📊 Найдено ${usedFiles.size} используемых файлов в БД`);

    // Проверяем существование папки uploads
    try {
      await fs.access(UPLOADS_DIR);
    } catch {
      console.log('️ Папка uploads не существует, выходим');
      await connection.end();
      return;
    }

    // Сканируем папку uploads
    const files = await fs.readdir(UPLOADS_DIR);
    let deleted = 0;
    let kept = 0;
    let errors = 0;

    for (const file of files) {
      // Пропускаем скрытые файлы
      if (file.startsWith('.')) continue;

      if (usedFiles.has(file)) {
        kept++;
      } else {
        try {
          await fs.unlink(path.join(UPLOADS_DIR, file));
          console.log(`🗑️ Удалён orphan: ${file}`);
          deleted++;
        } catch (err) {
          console.error(`❌ Ошибка удаления ${file}: ${err.message}`);
          errors++;
        }
      }
    }

    console.log(`\n✅ Готово!`);
    console.log(`   📁 Всего файлов: ${files.length}`);
    console.log(`   ✅ Оставлено: ${kept}`);
    console.log(`   🗑️ Удалено: ${deleted}`);
    if (errors > 0) console.log(`   ❌ Ошибок: ${errors}`);

  } catch (err) {
    console.error('❌ Критическая ошибка:', err.message);
  } finally {
    await connection.end();
  }
}

cleanupOrphans().catch(console.error);