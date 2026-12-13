import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import pool from '../config/db.js';
import { authMiddleware, adminOnly } from '../middleware/auth.js';

const router = express.Router();


router.post('/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    const [rows] = await pool.query('SELECT * FROM users WHERE username = ?', [username]);

    if (!rows.length) {
      return res.status(401).json({ error: 'Неверные данные' });
    }

    const user = rows[0];

    if (!user.is_active) {
      return res.status(403).json({ error: 'Аккаунт деактивирован' });
    }

    const valid = await bcrypt.compare(password, user.password);
    if (!valid) return res.status(401).json({ error: 'Неверные данные' });

    const token = jwt.sign(
      { id: user.id, username: user.username, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: '24h' }
    );

    res.cookie('admin_token', token, {
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
      maxAge: 24 * 60 * 60 * 1000,
      path: '/'
    });

    res.json({
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        tenant_name: user.tenant_name,
        location_id: user.location_id
      }
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

router.post('/logout', (req, res) => {
  res.clearCookie('admin_token', {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/'
  });
  res.json({ message: 'Выход выполнен' });
});

router.get('/me', authMiddleware, async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT id, username, email, role, tenant_name, tenant_description, is_active FROM users WHERE id = ?',
      [req.userId]
    );
    if (!rows.length) return res.status(404).json({ error: 'Пользователь не найден' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

router.get('/users', authMiddleware, adminOnly, async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT 
        u.id, 
        u.username, 
        u.email, 
        u.role, 
        u.tenant_name, 
        u.tenant_description, 
        u.is_active, 
        u.created_at,
        COUNT(p.id) as products_count
       FROM users u 
       LEFT JOIN products p ON p.user_id = u.id
       WHERE u.role = 'tenant'
       GROUP BY u.id
       ORDER BY u.created_at DESC`
    );
    res.json(rows);
  } catch (err) {
    console.error('Ошибка получения пользователей:', err);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

router.post('/users', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { username, password, email, tenant_name, tenant_description,} = req.body;

    const [existing] = await pool.query('SELECT id FROM users WHERE username = ?', [username]);
    if (existing.length) {
      return res.status(400).json({ error: 'Пользователь с таким логином уже существует' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const [result] = await pool.query(
      `INSERT INTO users (username, password, email, role, tenant_name, tenant_description, is_active) 
       VALUES (?, ?, ?, 'tenant', ?, ?, TRUE)`,
      [username, hashedPassword, email || null, tenant_name, tenant_description || null]
    );

    res.status(201).json({ id: result.insertId, username });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка создания пользователя' });
  }
});

router.put('/users/:id', authMiddleware, adminOnly, async (req, res) => {
  try {
    const { email, tenant_name, tenant_description, is_active, password } = req.body;
    const userId = parseInt(req.params.id);

    const updates = ['email = ?', 'tenant_name = ?', 'tenant_description = ?', 'is_active = ?'];
    const params = [email || null, tenant_name, tenant_description || null, is_active ? 1 : 0];

    if (password && password.trim()) {
      const hashedPassword = await bcrypt.hash(password, 10);
      updates.push('password = ?');
      params.push(hashedPassword);
    }

    params.push(userId);

    await pool.query(`UPDATE users SET ${updates.join(', ')} WHERE id = ? AND role = 'tenant'`, params);

    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка обновления' });
  }
});

router.delete('/users/:id', authMiddleware, adminOnly, async (req, res) => {
  try {
    const userId = parseInt(req.params.id);

    if (userId === req.userId) {
      return res.status(400).json({ error: 'Нельзя удалить свой аккаунт' });
    }

    await pool.query("DELETE FROM users WHERE id = ? AND role = 'tenant'", [userId]);

    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Ошибка удаления' });
  }
});

export default router;