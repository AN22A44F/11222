// ================================
// BACKEND EXAMPLE - Node.js + Express + MySQL
// ================================
// Folosește acest cod când vrei să treci de la localStorage la un server real

// Install dependencies first:
// npm init -y
// npm install express mysql2 multer cors dotenv

const express = require('express');
const mysql = require('mysql2/promise');
const multer = require('multer');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(express.json());
app.use('/uploads', express.static('uploads'));

// Database connection
const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'shop_catalog',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

// Create table if not exists
async function initDatabase() {
  const connection = await pool.getConnection();
  try {
    await connection.query(`
      CREATE TABLE IF NOT EXISTS products (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        price DECIMAL(10, 2) NOT NULL,
        category VARCHAR(50) NOT NULL,
        image_url VARCHAR(500) NOT NULL,
        product_link VARCHAR(500) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_category (category),
        INDEX idx_created (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    console.log('✅ Database initialized');
  } catch (error) {
    console.error('❌ Database initialization error:', error);
  } finally {
    connection.release();
  }
}

// Configure multer for image uploads
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, 'uploads/');
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, 'product-' + uniqueSuffix + path.extname(file.originalname));
  }
});

const upload = multer({
  storage: storage,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB limit
  fileFilter: function (req, file, cb) {
    const filetypes = /jpeg|jpg|png|gif|webp/;
    const mimetype = filetypes.test(file.mimetype);
    const extname = filetypes.test(path.extname(file.originalname).toLowerCase());
    
    if (mimetype && extname) {
      return cb(null, true);
    }
    cb(new Error('Only image files are allowed!'));
  }
});

// ================================
// API ROUTES
// ================================

// Get all products with filters and sorting
app.get('/api/products', async (req, res) => {
  try {
    const { category, search, sort = 'newest', page = 1, limit = 60 } = req.query;
    
    let query = 'SELECT * FROM products WHERE 1=1';
    const params = [];
    
    // Filter by category
    if (category && category !== 'all') {
      query += ' AND category = ?';
      params.push(category);
    }
    
    // Search in product name
    if (search) {
      query += ' AND name LIKE ?';
      params.push(`%${search}%`);
    }
    
    // Sorting
    switch(sort) {
      case 'price-asc':
        query += ' ORDER BY price ASC';
        break;
      case 'price-desc':
        query += ' ORDER BY price DESC';
        break;
      case 'name':
        query += ' ORDER BY name ASC';
        break;
      case 'newest':
      default:
        query += ' ORDER BY created_at DESC';
        break;
    }
    
    // Pagination
    const offset = (page - 1) * limit;
    query += ` LIMIT ${limit} OFFSET ${offset}`;
    
    const [products] = await pool.query(query, params);
    
    // Get total count
    let countQuery = 'SELECT COUNT(*) as total FROM products WHERE 1=1';
    if (category && category !== 'all') {
      countQuery += ' AND category = ?';
    }
    if (search) {
      countQuery += ' AND name LIKE ?';
    }
    const [countResult] = await pool.query(countQuery, params);
    
    res.json({
      success: true,
      data: products,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total: countResult[0].total,
        totalPages: Math.ceil(countResult[0].total / limit)
      }
    });
  } catch (error) {
    console.error('Error fetching products:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Get single product
app.get('/api/products/:id', async (req, res) => {
  try {
    const [products] = await pool.query(
      'SELECT * FROM products WHERE id = ?',
      [req.params.id]
    );
    
    if (products.length === 0) {
      return res.status(404).json({ success: false, error: 'Product not found' });
    }
    
    res.json({ success: true, data: products[0] });
  } catch (error) {
    console.error('Error fetching product:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Add new product
app.post('/api/products', upload.single('image'), async (req, res) => {
  try {
    const { name, price, category, product_link } = req.body;
    
    if (!name || !price || !category || !product_link || !req.file) {
      return res.status(400).json({ 
        success: false, 
        error: 'All fields are required including image' 
      });
    }
    
    const imageUrl = `/uploads/${req.file.filename}`;
    
    const [result] = await pool.query(
      'INSERT INTO products (name, price, category, image_url, product_link) VALUES (?, ?, ?, ?, ?)',
      [name, price, category, imageUrl, product_link]
    );
    
    res.status(201).json({
      success: true,
      data: {
        id: result.insertId,
        name,
        price,
        category,
        image_url: imageUrl,
        product_link
      }
    });
  } catch (error) {
    console.error('Error adding product:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Update product
app.put('/api/products/:id', upload.single('image'), async (req, res) => {
  try {
    const { name, price, category, product_link } = req.body;
    const productId = req.params.id;
    
    // Check if product exists
    const [existing] = await pool.query('SELECT * FROM products WHERE id = ?', [productId]);
    if (existing.length === 0) {
      return res.status(404).json({ success: false, error: 'Product not found' });
    }
    
    let imageUrl = existing[0].image_url;
    if (req.file) {
      imageUrl = `/uploads/${req.file.filename}`;
    }
    
    await pool.query(
      'UPDATE products SET name = ?, price = ?, category = ?, image_url = ?, product_link = ? WHERE id = ?',
      [name, price, category, imageUrl, product_link, productId]
    );
    
    res.json({
      success: true,
      data: {
        id: productId,
        name,
        price,
        category,
        image_url: imageUrl,
        product_link
      }
    });
  } catch (error) {
    console.error('Error updating product:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Delete product
app.delete('/api/products/:id', async (req, res) => {
  try {
    const [result] = await pool.query(
      'DELETE FROM products WHERE id = ?',
      [req.params.id]
    );
    
    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, error: 'Product not found' });
    }
    
    res.json({ success: true, message: 'Product deleted successfully' });
  } catch (error) {
    console.error('Error deleting product:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Get statistics
app.get('/api/stats', async (req, res) => {
  try {
    const [totalProducts] = await pool.query('SELECT COUNT(*) as count FROM products');
    const [categories] = await pool.query('SELECT COUNT(DISTINCT category) as count FROM products');
    const [latest] = await pool.query('SELECT name FROM products ORDER BY created_at DESC LIMIT 1');
    
    res.json({
      success: true,
      data: {
        totalProducts: totalProducts[0].count,
        totalCategories: categories[0].count,
        latestProduct: latest.length > 0 ? latest[0].name : '-'
      }
    });
  } catch (error) {
    console.error('Error fetching stats:', error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'OK', timestamp: new Date().toISOString() });
});

// ================================
// START SERVER
// ================================

async function startServer() {
  try {
    // Initialize database
    await initDatabase();
    
    // Start server
    app.listen(PORT, () => {
      console.log(`
╔════════════════════════════════════════╗
║   🚀 Server running on port ${PORT}      ║
║   📊 API: http://localhost:${PORT}/api  ║
║   ✅ Health: http://localhost:${PORT}/health ║
╚════════════════════════════════════════╝
      `);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
}

startServer();

// Graceful shutdown
process.on('SIGTERM', async () => {
  console.log('SIGTERM received, closing server...');
  await pool.end();
  process.exit(0);
});

// ================================
// .env FILE EXAMPLE
// ================================
/*
Create a .env file with these variables:

PORT=3000
DB_HOST=localhost
DB_USER=root
DB_PASSWORD=your_password
DB_NAME=shop_catalog
*/

// ================================
// FRONTEND API INTEGRATION EXAMPLE
// ================================
/*
// Replace localStorage calls with API calls in your frontend:

// Load products
async function loadProducts() {
  const response = await fetch('http://localhost:3000/api/products?category=all&sort=newest');
  const data = await response.json();
  if (data.success) {
    allProducts = data.data;
    displayProducts(allProducts);
  }
}

// Add product
async function addProduct(formData) {
  const response = await fetch('http://localhost:3000/api/products', {
    method: 'POST',
    body: formData // FormData with image
  });
  const data = await response.json();
  return data;
}

// Delete product
async function deleteProduct(productId) {
  const response = await fetch(`http://localhost:3000/api/products/${productId}`, {
    method: 'DELETE'
  });
  const data = await response.json();
  return data;
}

// Search products
async function searchProducts(searchTerm, category, sort) {
  const params = new URLSearchParams({
    search: searchTerm,
    category: category,
    sort: sort
  });
  const response = await fetch(`http://localhost:3000/api/products?${params}`);
  const data = await response.json();
  return data;
}
*/
