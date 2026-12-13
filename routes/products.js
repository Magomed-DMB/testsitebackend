import express from 'express';
import pool from '../config/db.js';
import slugify from 'slugify';
import { upload, validateUpload } from '../middleware/upload.js';
import { authMiddleware, adminOnly } from '../middleware/auth.js';
import { deleteUploadedImage, isImageChanged } from '../utils/fileCleanup.js';

const router = express.Router();

// Публичный: список всех товаров (для сайта)
router.get('/', async (req, res) => {
  try {
    const {
      search = '',
      category = '',
      minPrice = '',
      maxPrice = '',
      status = '',
      page = 1,
      limit = 12
    } = req.query;

    const offset = (page - 1) * limit;
    const conditions = ['1=1'];
    const params = [];

    if (search) {
      conditions.push('(p.title LIKE ? OR p.description LIKE ?)');
      params.push(`%${search}%`, `%${search}%`);
    }
    if (category) {
      conditions.push('(c.slug = ? OR c.parent_id IN (SELECT id FROM categories WHERE slug = ?))');
      params.push(category, category);
    }
    if (minPrice) {
      conditions.push('p.price_per_day >= ?');
      params.push(parseFloat(minPrice));
    }
    if (maxPrice) {
      conditions.push('p.price_per_day <= ?');
      params.push(parseFloat(maxPrice));
    }
    if (status) {
      conditions.push('p.status = ?');
      params.push(status);
    }
    if (req.query.location) {
      conditions.push('p.location_id = ?');
      params.push(parseInt(req.query.location));
    }

    conditions.push('c.is_active = 1');
    conditions.push('u.is_active = 1'); // Только активные арендаторы

    const whereClause = conditions.join(' AND ');

    const [countRows] = await pool.query(
      `SELECT COUNT(*) as total FROM products p
       LEFT JOIN categories c ON p.category_id = c.id
       LEFT JOIN users u ON p.user_id = u.id
       WHERE ${whereClause}`,
      params
    );

    const [rows] = await pool.query(
      `SELECT p.*, c.name as category_name, c.slug as category_slug, 
          u.tenant_name, u.id as tenant_id,
          l.name as location_name, l.type as location_type
   FROM products p
   LEFT JOIN categories c ON p.category_id = c.id
   LEFT JOIN users u ON p.user_id = u.id
   LEFT JOIN locations l ON p.location_id = l.id
   WHERE ${whereClause}
   ORDER BY p.created_at DESC
   LIMIT ? OFFSET ?`,
      [...params, parseInt(limit), parseInt(offset)]
    );

    res.json({
      products: rows,
      total: countRows[0].total,
      page: parseInt(page),
      hasMore: offset + rows.length < countRows[0].total
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// Публичный: один товар
router.get('/:slug', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT p.*, c.name as category_name, c.slug as category_slug,
              u.tenant_name, u.id as tenant_id
       FROM products p
       LEFT JOIN categories c ON p.category_id = c.id
       LEFT JOIN users u ON p.user_id = u.id
       WHERE p.slug = ?`,
      [req.params.slug]
    );

    if (!rows.length) return res.status(404).json({ error: 'Товар не найден' });

    await pool.query('UPDATE products SET views = views + 1 WHERE id = ?', [rows[0].id]);
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// Для авторизованных: список СВОИХ товаров (админ видит все)
router.get('/my/list', authMiddleware, async (req, res) => {
  try {
    let query, params;

    if (req.userRole === 'admin') {
      // Админ видит все товары
      query = `SELECT p.*, c.name as category_name, u.tenant_name, u.username
               FROM products p
               LEFT JOIN categories c ON p.category_id = c.id
               LEFT JOIN users u ON p.user_id = u.id
               ORDER BY p.created_at DESC`;
      params = [];
    } else {
      // Арендатор видит только свои
      query = `SELECT p.*, c.name as category_name
               FROM products p
               LEFT JOIN categories c ON p.category_id = c.id
               WHERE p.user_id = ?
               ORDER BY p.created_at DESC`;
      params = [req.userId];
    }

    const [rows] = await pool.query(query, params);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// Создание товара
router.post('/', authMiddleware, upload.single('image'), validateUpload, async (req, res) => {
  try {
    const { title, category_id, description, price_per_day, deposit, is_featured, location_id } = req.body;
    const slug = slugify(title, { lower: true, strict: true }) + '-' + Date.now();
    const image = req.file ? `/uploads/${req.file.filename}` : null;

    const price = parseFloat(price_per_day);
    if (isNaN(price) || price < 0) {
      return res.status(400).json({ error: 'Некорректная цена' });
    }

    if (deposit) {
      const dep = parseFloat(deposit);
      if (isNaN(dep) || dep < 0) {
        return res.status(400).json({ error: 'Некорректный залог' });
      }
    }

    if (!title || title.trim().length < 2) {
      return res.status(400).json({ error: 'Название слишком короткое' });
    }

    const [result] = await pool.query(
      `INSERT INTO products 
       (title, slug, category_id, description, price_per_day, deposit, image, is_featured, user_id, location_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        title, slug, category_id, description,
        price_per_day, deposit ? parseFloat(deposit) : null,
        image, is_featured === 'true', req.userId,
        location_id ? parseInt(location_id) : null
      ]
    );

    res.status(201).json({ id: result.insertId, slug });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка создания товара' });
  }
});

// Обновление статуса
router.patch('/:id/status', authMiddleware, async (req, res) => {
  try {
    const { status } = req.body;
    if (!['available', 'rented'].includes(status)) {
      return res.status(400).json({ error: 'Недопустимый статус' });
    }

    // Проверка прав
    const [product] = await pool.query('SELECT user_id FROM products WHERE id = ?', [req.params.id]);
    if (!product.length) return res.status(404).json({ error: 'Товар не найден' });

    if (req.userRole !== 'admin' && product[0].user_id !== req.userId) {
      return res.status(403).json({ error: 'Нет доступа к этому товару' });
    }

    await pool.query('UPDATE products SET status = ? WHERE id = ?', [status, req.params.id]);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Ошибка обновления' });
  }
});

// Обновление товара
router.put('/:id', authMiddleware, upload.single('image'), validateUpload, async (req, res) => {
  try {
    const { title, category_id, description, price_per_day, deposit, is_featured, location_id } = req.body;
    const productId = parseInt(req.params.id);

    // ✅ Получаем текущее изображение ДО обновления
    const [current] = await pool.query(
      'SELECT image FROM products WHERE id = ?',
      [productId]
    );
    const oldImage = current[0]?.image;

    const updates = ['title = ?', 'category_id = ?', 'description = ?',
      'price_per_day = ?', 'deposit = ?', 'is_featured = ?', 'location_id = ?'];
    const params = [title, category_id, description, price_per_day,
      deposit ? parseFloat(deposit) : null, is_featured === 'true',
      location_id ? parseInt(location_id) : null];

    let newImagePath = null;

    if (req.file) {
      newImagePath = `/uploads/${req.file.filename}`;
      updates.push('image = ?');
      params.push(newImagePath);
    }

    params.push(productId);
    await pool.query(`UPDATE products SET ${updates.join(', ')} WHERE id = ?`, params);

    // ✅ Удаляем старый файл ПОСЛЕ успешного обновления БД
    if (req.file && isImageChanged(oldImage, newImagePath)) {
      await deleteUploadedImage(oldImage);
    }

    res.json({ success: true });
  } catch (err) {
    console.error('Ошибка обновления товара:', err);
    res.status(500).json({ error: 'Ошибка обновления' });
  }
});

// Удаление товара
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const productId = parseInt(req.params.id);

    // ✅ Получаем изображение перед удалением
    const [current] = await pool.query(
      'SELECT image FROM products WHERE id = ?',
      [productId]
    );

    await pool.query('DELETE FROM products WHERE id = ?', [productId]);

    // ✅ Удаляем файл
    if (current[0]?.image) {
      await deleteUploadedImage(current[0].image);
    }

    res.json({ success: true });
  } catch (err) {
    console.error('Ошибка удаления товара:', err);
    res.status(500).json({ error: 'Ошибка удаления' });
  }
});

export default router;