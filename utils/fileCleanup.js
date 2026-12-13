import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UPLOADS_DIR = path.join(__dirname, '..', 'uploads');

/**
 * Безопасно удаляет файл из папки uploads
 * @param {string} imagePath - путь из БД (например, '/uploads/xxx.webp')
 */
export async function deleteUploadedImage(imagePath) {
  if (!imagePath) return;

  // Защита от path traversal
  const normalized = path.normalize(imagePath).replace(/^(\.\.[\/\\])+/, '');
  const fullPath = path.join(UPLOADS_DIR, path.basename(normalized));

  // Проверяем, что файл действительно внутри uploads
  if (!fullPath.startsWith(UPLOADS_DIR)) {
    console.warn('️ Попытка удалить файл вне uploads:', fullPath);
    return;
  }

  try {
    await fs.unlink(fullPath);
    console.log(`🗑️ Удалён файл: ${path.basename(fullPath)}`);
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.error('❌ Ошибка удаления файла:', err.message);
    }
    // ENOENT = файл уже не существует, это нормально
  }
}

/**
 * Проверяет, изменилось ли изображение
 */
export function isImageChanged(oldPath, newPath) {
  if (!oldPath && !newPath) return false;
  if (!oldPath || !newPath) return true;
  return path.basename(oldPath) !== path.basename(newPath);
}

export default { deleteUploadedImage, isImageChanged };