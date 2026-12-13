import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import rateLimit from 'express-rate-limit';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import helmet from "helmet";
import productsRouter from './routes/products.js';
import categoriesRouter from './routes/categories.js';
import messengersRouter from './routes/messengers.js';
import authRouter from './routes/auth.js';
import cookieParser from 'cookie-parser';
import locationsRouter from './routes/locations.js';
import pool from './config/db.js';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
app.set('trust proxy', 1);
app.use(helmet());
app.use(cors({
  origin: process.env.CORS_ORIGIN?.split(',') || ['http://localhost', 'https://magomed-dmb.github.io'],
  credentials: true
}));

app.use(express.json({ limit: '10mb' }));
app.use(cookieParser());
app.use(express.urlencoded({ extended: true }));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));
app.use('/api/locations', locationsRouter);

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  message: { error: 'Слишком много запросов' }
});
app.use('/api/', limiter);

app.use('/api/products', productsRouter);
app.use('/api/categories', categoriesRouter);
app.use('/api/messengers', messengersRouter);
app.use('/api/vaydb', authRouter);
app.get('/api/health', (req, res) => res.json({ status: 'ok', time: new Date() }));

app.use((err, req, res, next) => {
  console.error('❌ Ошибка:', err);
  res.status(err.status || 500).json({
    error: process.env.NODE_ENV === 'production' ? 'Внутренняя ошибка сервера' : err.message
  });
});

const initSql = fs.readFileSync(path.resolve('init.sql'), 'utf8');
pool.query(initSql)
  .then(() => console.log('✅ Таблицы из init.sql успешно загружены!'))
  .catch(err => console.error('❌ Ошибка init.sql:', err.message));

const PORT = process.env.PORT || 8080;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 RentHub API работает на порту ${PORT}`);
});
