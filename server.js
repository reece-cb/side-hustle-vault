require('dotenv').config();
const express = require('express');
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
const fs = require('fs');
const path = require('path');

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const PRODUCTS_DIR = process.env.PRODUCTS_DIR;
const PORT = process.env.PORT || 3000;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function parseLowerPrice(priceRange) {
  // "$5 - $15" → 500 cents
  const match = priceRange && priceRange.match(/\$(\d+(?:\.\d+)?)/);
  return match ? Math.round(parseFloat(match[1]) * 100) : 999;
}

function formatPrice(cents) {
  return '$' + (cents / 100).toFixed(2).replace(/\.00$/, '');
}

function nicheColor(niche = '') {
  const map = {
    'notion': '#6366f1',
    'resume': '#10b981',
    'business': '#f59e0b',
    'finance': '#3b82f6',
    'freelance': '#ec4899',
    'marketing': '#8b5cf6',
    'productivity': '#14b8a6',
  };
  const key = Object.keys(map).find(k => niche.toLowerCase().includes(k));
  return key ? map[key] : '#64748b';
}

function getProducts() {
  if (!fs.existsSync(PRODUCTS_DIR)) return [];
  const files = fs.readdirSync(PRODUCTS_DIR);
  return files
    .filter(f => f.endsWith('-listing.json'))
    .map(file => {
      const slug = file.replace('-listing.json', '');
      const listingPath = path.join(PRODUCTS_DIR, file);
      try {
        const data = JSON.parse(fs.readFileSync(listingPath, 'utf8'));
        return { slug, listingPath, data };
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

// ─── Stripe Sync ──────────────────────────────────────────────────────────────

async function syncProducts() {
  const products = getProducts();
  let created = 0;

  for (const { slug, listingPath, data } of products) {
    if (data.stripePriceId) continue;

    const priceAmount = parseLowerPrice(data.priceRange);
    const title = data.listing?.title || slug;
    const description = (data.listing?.description || '').slice(0, 500);

    const stripeProduct = await stripe.products.create({
      name: title,
      description: description || undefined,
      metadata: { slug },
    });

    const stripePrice = await stripe.prices.create({
      product: stripeProduct.id,
      unit_amount: priceAmount,
      currency: 'usd',
    });

    data.stripeProductId = stripeProduct.id;
    data.stripePriceId = stripePrice.id;
    data.priceAmount = priceAmount;
    fs.writeFileSync(listingPath, JSON.stringify(data, null, 2));
    console.log(`[sync] Created Stripe product: ${slug} @ ${formatPrice(priceAmount)}`);
    created++;
  }

  console.log(`[sync] Done — ${created} new product(s) created, ${products.length} total.`);
  return { created, total: products.length };
}

// ─── HTML Renderer ────────────────────────────────────────────────────────────

function renderHomepage(products) {
  const cards = products.map(({ slug, data }) => {
    const { listing = {}, niche = '', priceAmount, priceRange } = data;
    const { title = slug, description = '', features = [] } = listing;
    const displayPrice = priceAmount ? formatPrice(priceAmount) : (priceRange || '');
    const color = nicheColor(niche);
    const featureItems = features.slice(0, 4).map(f =>
      `<li><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M16.704 4.153a.75.75 0 01.143 1.052l-8 10.5a.75.75 0 01-1.127.075l-4.5-4.5a.75.75 0 011.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 011.05-.143z" clip-rule="evenodd"/></svg>${escapeHtml(f)}</li>`
    ).join('');

    return `
    <div class="card">
      <div class="card-header" style="border-top: 3px solid ${color}">
        <span class="badge" style="background:${color}20;color:${color};border:1px solid ${color}40">${escapeHtml(niche)}</span>
        <h2>${escapeHtml(title)}</h2>
        <p class="desc">${escapeHtml(description.slice(0, 140))}${description.length > 140 ? '…' : ''}</p>
      </div>
      <div class="card-body">
        <ul class="features">${featureItems}</ul>
      </div>
      <div class="card-footer">
        <span class="price">${escapeHtml(displayPrice)}</span>
        <form method="POST" action="/checkout/${escapeHtml(slug)}">
          <button type="submit" class="buy-btn" style="background:${color}">Buy Now →</button>
        </form>
      </div>
    </div>`;
  }).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>Side Hustle Vault — Digital Products</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

    :root {
      --bg: #0a0a0f;
      --surface: #12121a;
      --surface2: #1a1a28;
      --border: #ffffff12;
      --text: #e2e8f0;
      --muted: #94a3b8;
      --accent: #6366f1;
    }

    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      background: var(--bg);
      color: var(--text);
      min-height: 100vh;
      line-height: 1.6;
    }

    /* ── Hero ── */
    .hero {
      text-align: center;
      padding: 80px 24px 60px;
      background: radial-gradient(ellipse 80% 50% at 50% -10%, #6366f130, transparent);
      border-bottom: 1px solid var(--border);
    }
    .hero-tag {
      display: inline-block;
      font-size: 12px;
      font-weight: 600;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--accent);
      background: #6366f115;
      border: 1px solid #6366f130;
      border-radius: 999px;
      padding: 4px 14px;
      margin-bottom: 20px;
    }
    .hero h1 {
      font-size: clamp(2rem, 6vw, 3.5rem);
      font-weight: 800;
      letter-spacing: -0.03em;
      background: linear-gradient(135deg, #e2e8f0 40%, #94a3b8);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      background-clip: text;
      margin-bottom: 16px;
    }
    .hero p {
      font-size: 1.1rem;
      color: var(--muted);
      max-width: 520px;
      margin: 0 auto;
    }
    .hero-stats {
      display: flex;
      justify-content: center;
      gap: 40px;
      margin-top: 40px;
    }
    .stat { text-align: center; }
    .stat-num { font-size: 1.5rem; font-weight: 700; color: var(--text); }
    .stat-label { font-size: 0.8rem; color: var(--muted); }

    /* ── Grid ── */
    .container { max-width: 1200px; margin: 0 auto; padding: 60px 24px; }
    .section-title {
      font-size: 1rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--muted);
      margin-bottom: 32px;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
      gap: 24px;
    }

    /* ── Card ── */
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 16px;
      display: flex;
      flex-direction: column;
      transition: transform 0.2s, border-color 0.2s;
    }
    .card:hover {
      transform: translateY(-3px);
      border-color: #ffffff20;
    }
    .card-header { padding: 24px 24px 16px; }
    .badge {
      display: inline-block;
      font-size: 11px;
      font-weight: 600;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      border-radius: 999px;
      padding: 3px 10px;
      margin-bottom: 12px;
    }
    .card-header h2 {
      font-size: 1.1rem;
      font-weight: 700;
      letter-spacing: -0.02em;
      margin-bottom: 10px;
      line-height: 1.3;
    }
    .desc { font-size: 0.875rem; color: var(--muted); line-height: 1.6; }

    .card-body { padding: 0 24px; flex: 1; }
    .features {
      list-style: none;
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding-bottom: 8px;
    }
    .features li {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      font-size: 0.825rem;
      color: var(--muted);
      line-height: 1.4;
    }
    .features li svg {
      width: 14px;
      height: 14px;
      color: #10b981;
      flex-shrink: 0;
      margin-top: 2px;
    }

    .card-footer {
      padding: 20px 24px 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-top: 1px solid var(--border);
      margin-top: 16px;
    }
    .price {
      font-size: 1.5rem;
      font-weight: 800;
      letter-spacing: -0.03em;
    }
    .buy-btn {
      padding: 10px 22px;
      border: none;
      border-radius: 10px;
      font-size: 0.875rem;
      font-weight: 600;
      color: #fff;
      cursor: pointer;
      transition: opacity 0.15s, transform 0.15s;
    }
    .buy-btn:hover { opacity: 0.85; transform: scale(1.02); }
    .buy-btn:active { transform: scale(0.98); }

    /* ── Empty State ── */
    .empty {
      text-align: center;
      padding: 80px 24px;
      color: var(--muted);
    }
    .empty h2 { font-size: 1.25rem; margin-bottom: 8px; color: var(--text); }

    /* ── Footer ── */
    footer {
      border-top: 1px solid var(--border);
      padding: 32px 24px;
      text-align: center;
      color: var(--muted);
      font-size: 0.8rem;
    }
    footer a { color: var(--accent); text-decoration: none; }
    footer a:hover { text-decoration: underline; }

    @media (max-width: 600px) {
      .hero-stats { gap: 24px; }
      .card-footer { flex-direction: column; gap: 12px; align-items: flex-start; }
    }
  </style>
</head>
<body>

<header class="hero">
  <div class="hero-tag">Digital Products</div>
  <h1>Side Hustle Vault</h1>
  <p>Premium templates, tools, and resources to accelerate your side hustle — instant download after purchase.</p>
  <div class="hero-stats">
    <div class="stat">
      <div class="stat-num">${products.length}</div>
      <div class="stat-label">Products</div>
    </div>
    <div class="stat">
      <div class="stat-num">⚡</div>
      <div class="stat-label">Instant Download</div>
    </div>
    <div class="stat">
      <div class="stat-num">🔒</div>
      <div class="stat-label">Secure Checkout</div>
    </div>
  </div>
</header>

<main class="container">
  <div class="section-title">All Products</div>
  ${products.length > 0
    ? `<div class="grid">${cards}</div>`
    : `<div class="empty"><h2>No products yet</h2><p>Check back soon — new products are added regularly.</p></div>`
  }
</main>

<footer>
  <p>Powered by <a href="https://stripe.com" target="_blank">Stripe</a> — Secure payments. Instant downloads.</p>
</footer>

</body>
</html>`;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// ─── Routes ───────────────────────────────────────────────────────────────────

app.get('/', (req, res) => {
  const products = getProducts();
  res.setHeader('Content-Type', 'text/html');
  res.send(renderHomepage(products));
});

app.post('/checkout/:slug', async (req, res) => {
  const { slug } = req.params;
  const products = getProducts();
  const product = products.find(p => p.slug === slug);

  if (!product) return res.status(404).send('Product not found.');
  if (!product.data.stripePriceId) return res.status(500).send('Product not synced with Stripe yet.');

  try {
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: [{ price: product.data.stripePriceId, quantity: 1 }],
      success_url: `${req.protocol}://${req.get('host')}/success?session_id={CHECKOUT_SESSION_ID}&product=${encodeURIComponent(slug)}`,
      cancel_url: `${req.protocol}://${req.get('host')}/`,
      metadata: { slug },
    });
    res.redirect(303, session.url);
  } catch (err) {
    console.error('[checkout]', err.message);
    res.status(500).send('Failed to create checkout session.');
  }
});

app.get('/success', async (req, res) => {
  const { session_id, product: slug } = req.query;

  if (!session_id || !slug) {
    return res.status(400).send('Missing parameters.');
  }

  try {
    const session = await stripe.checkout.sessions.retrieve(session_id);

    if (session.payment_status !== 'paid') {
      return res.status(402).send('Payment not completed.');
    }

    const products = getProducts();
    const product = products.find(p => p.slug === slug);
    if (!product) return res.status(404).send('Product not found.');

    const contentFile = product.data.contentFile;
    if (!contentFile) return res.status(404).send('No content file configured.');

    const filePath = path.join(PRODUCTS_DIR, contentFile);
    if (!fs.existsSync(filePath)) return res.status(404).send('File not found.');

    const filename = path.basename(filePath);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.sendFile(filePath);
  } catch (err) {
    console.error('[success]', err.message);
    res.status(400).send('Invalid or expired session.');
  }
});

app.get('/sync', async (req, res) => {
  try {
    const result = await syncProducts();
    res.json({ success: true, ...result });
  } catch (err) {
    console.error('[sync]', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ─── Start ────────────────────────────────────────────────────────────────────

(async () => {
  try {
    await syncProducts();
  } catch (err) {
    console.error('[startup sync failed]', err.message);
  }

  app.listen(PORT, () => {
    console.log(`\n🏪  Side Hustle Vault → http://localhost:${PORT}`);
    console.log(`   /sync endpoint ready for digital-product-bot\n`);
  });
})();
