import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import sharp from 'sharp';
import { fileTypeFromBuffer } from 'file-type';
import { mkdir, writeFile } from 'fs/promises';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadDir = path.join(__dirname, '..', 'uploads');

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const MAX_FILE_SIZE = 5 * 1024 * 1024;

async function validateMagicBytes(buffer) {
  const fileType = await fileTypeFromBuffer(buffer);
  if (!fileType) throw new Error('Не удалось определить тип файла по сигнатуре');
  if (!ALLOWED_MIME_TYPES.has(fileType.mime)) throw new Error(`Недопустимый тип файла: ${fileType.mime}`);
  return fileType;
}

async function validateImageDecoding(buffer) {
  try {
    const metadata = await sharp(buffer).metadata();
    if (metadata.pages && metadata.pages > 1) throw new Error('Анимированные изображения запрещены');
    if (metadata.width > 4096 || metadata.height > 4096) throw new Error('Изображение слишком большое (макс. 4096x4096)');
    await sharp(buffer).toBuffer();
    return metadata;
  } catch (err) {
    if (err.message.includes('Анимированные') || err.message.includes('слишком большое')) throw err;
    throw new Error('Файл не является корректным изображением');
  }
}

function checkForSVG(buffer, filename) {
  const ext = path.extname(filename).toLowerCase();
  if (ext === '.svg' || ext === '.svgz') throw new Error('SVG файлы запрещены');
  const startStr = buffer.toString('utf8', 0, Math.min(100, buffer.length)).toLowerCase();
  if (startStr.includes('<svg') || startStr.includes('<?xml')) throw new Error('Обнаружен SVG файл');
}

async function validateFile(file) {
  if (!file.buffer) throw new Error('Файл не загружен');
  if (file.size > MAX_FILE_SIZE) throw new Error(`Файл слишком большой (макс. ${MAX_FILE_SIZE / 1024 / 1024}MB)`);
  
  checkForSVG(file.buffer, file.originalname);
  
  const ext = path.extname(file.originalname).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) throw new Error(`Недопустимое расширение: ${ext}`);
  
  await validateMagicBytes(file.buffer);
  await validateImageDecoding(file.buffer);
  
  return true;
}

// ✅ ИСПРАВЛЕНИЕ: используем memoryStorage, чтобы получить file.buffer
export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE, files: 1 }
});

export const validateUpload = async (req, res, next) => {
  try {
    if (!req.file) return next();

    // 1. Валидируем файл (теперь req.file.buffer существует!)
    await validateFile(req.file);

    // 2. Генерируем безопасное имя файла
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const ext = path.extname(req.file.originalname).toLowerCase();
    const safeFilename = uniqueSuffix + ext;

    // 3. Создаем папку и сохраняем файл ТОЛЬКО после успешной проверки
    await mkdir(uploadDir, { recursive: true });
    const finalPath = path.join(uploadDir, safeFilename);
    await writeFile(finalPath, req.file.buffer);

    // 4. Передаем имя и путь в req.file
    req.file.filename = safeFilename;
    req.file.path = finalPath;

    next();
  } catch (err) {
    console.error('❌ Ошибка загрузки файла:', err.message);
    res.status(400).json({ error: err.message });
  }
};

export default upload;