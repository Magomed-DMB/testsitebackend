import express from 'express';
import pool from '../config/db.js';
import { authMiddleware } from '../middleware/auth.js';

const router = express.Router();

// Публичный: получить контакты для конкретного товара (по slug)
router.get('/by-product/:slug', async (req, res) => {
  try {
    // Находим товар и его владельца
    const [product] = await pool.query(
      'SELECT user_id FROM products WHERE slug = ?',
      [req.params.slug]
    );
    
    if (!product.length) {
      return res.status(404).json({ error: 'Товар не найден' });
    }
    
    // Получаем контакты владельца товара
    const [rows] = await pool.query(
      `SELECT * FROM messenger_contacts 
       WHERE user_id = ? AND is_active = 1 
       ORDER BY sort_order`,
      [product[0].user_id]
    );
    
    res.json(rows);
  } catch (err) {
    console.error('Ошибка загрузки контактов товара:', err);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// Публичный: все активные контакты (для обратной совместимости)
router.get('/', async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT m.*, u.tenant_name 
       FROM messenger_contacts m
       LEFT JOIN users u ON m.user_id = u.id
       WHERE m.is_active = 1
       ORDER BY m.sort_order`
    );
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// Для авторизованных: СВОИ контакты (арендатор) или все (админ)
router.get('/all', authMiddleware, async (req, res) => {
  try {
    let query, params;
    
    if (req.userRole === 'admin') {
      // Админ видит все контакты с указанием арендатора
      query = `SELECT m.*, u.tenant_name, u.username
               FROM messenger_contacts m
               LEFT JOIN users u ON m.user_id = u.id
               ORDER BY u.tenant_name, m.sort_order`;
      params = [];
    } else {
      // Арендатор видит только свои контакты
      query = `SELECT * FROM messenger_contacts 
               WHERE user_id = ? 
               ORDER BY sort_order`;
      params = [req.userId];
    }
    
    const [rows] = await pool.query(query, params);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// Создание контакта (привязывается к текущему пользователю)
router.post('/', authMiddleware, async (req, res) => {
  try {
    const { type, label, value, icon, color, sort_order } = req.body;
    
    // Валидация типа
    const allowedTypes = ['phone', 'telegram', 'whatsapp', 'max'];
    if (!allowedTypes.includes(type)) {
      return res.status(400).json({ error: 'Недопустимый тип контакта' });
    }
    
    // Валидация обязательных полей
    if (!label || !value) {
      return res.status(400).json({ error: 'Заполните название и значение' });
    }
    
    const [result] = await pool.query(
      `INSERT INTO messenger_contacts 
       (type, label, value, icon, color, sort_order, user_id) 
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        type, 
        label, 
        value, 
        icon || null, 
        color || null, 
        sort_order || 0, 
        req.userId
      ]
    );
    
    res.status(201).json({ 
      id: result.insertId,
      message: 'Контакт создан'
    });
  } catch (err) {
    console.error('Ошибка создания контакта:', err);
    res.status(500).json({ 
      error: 'Ошибка создания: ' + (err.message || 'Неизвестная ошибка') 
    });
  }
});

// Обновление контакта
router.put('/:id', authMiddleware, async (req, res) => {
  try {
    const { type, label, value, icon, color, is_active, sort_order } = req.body;
    const contactId = parseInt(req.params.id);
    
    // Проверка существования контакта
    const [contact] = await pool.query(
      'SELECT user_id FROM messenger_contacts WHERE id = ?',
      [contactId]
    );
    
    if (!contact.length) {
      return res.status(404).json({ error: 'Контакт не найден' });
    }
    
    // ✅ Проверка прав: только владелец или админ
    if (req.userRole !== 'admin' && contact[0].user_id !== req.userId) {
      return res.status(403).json({ error: 'Нет доступа к этому контакту' });
    }
    
    await pool.query(
      `UPDATE messenger_contacts 
       SET type=?, label=?, value=?, icon=?, color=?, is_active=?, sort_order=? 
       WHERE id=?`,
      [type, label, value, icon, color, is_active, sort_order, contactId]
    );
    
    res.json({ success: true });
  } catch (err) {
    console.error('Ошибка обновления контакта:', err);
    res.status(500).json({ error: 'Ошибка обновления' });
  }
});

// Удаление контакта
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const contactId = parseInt(req.params.id);
    
    // Проверка существования контакта
    const [contact] = await pool.query(
      'SELECT user_id FROM messenger_contacts WHERE id = ?',
      [contactId]
    );
    
    if (!contact.length) {
      return res.status(404).json({ error: 'Контакт не найден' });
    }
    
    // ✅ Проверка прав: только владелец или админ
    if (req.userRole !== 'admin' && contact[0].user_id !== req.userId) {
      return res.status(403).json({ error: 'Нет доступа к этому контакту' });
    }
    
    await pool.query('DELETE FROM messenger_contacts WHERE id = ?', [contactId]);
    res.json({ success: true });
  } catch (err) {
    console.error('Ошибка удаления контакта:', err);
    res.status(500).json({ error: 'Ошибка удаления' });
  }
});

export default router;