/**
 * INKWELL AUTO-BOT
 * ─────────────────────────────────────────────────────────────────
 *  Every 2 minutes:
 *   1. Fetches fresh news from GNews API (filtered per section)
 *   2. Saves new articles to Firebase Firestore (your site's DB)
 *   3. Posts the article to your X (Twitter) account
 * ─────────────────────────────────────────────────────────────────
 */

require('dotenv').config();
const axios   = require('axios');
const admin   = require('firebase-admin');
const crypto  = require('crypto');
const OAuth   = require('oauth-1.0a');

// ══════════════════════════════════════════════
//  1. SECTION → GNEWS QUERY MAP
//  Maps each Inkwell section to a GNews topic/query
// ══════════════════════════════════════════════
const SECTION_MAP = [
  { key: 'news',      label: 'News',      topic: 'breaking-news',  query: 'world news',          path: 'news/world'          },
  { key: 'sports',    label: 'Sports',    topic: 'sports',         query: 'sports',               path: 'sports/all'          },
  { key: 'politics',  label: 'Politics',  topic: null,             query: 'politics government',  path: 'politics/us-politics' },
  { key: 'celeb',     label: 'Celeb',     topic: 'entertainment',  query: 'celebrity hollywood',  path: 'celeb/hollywood'     },
  { key: 'music',     label: 'Music',     topic: 'entertainment',  query: 'music album artist',   path: 'music/all'           },
  { key: 'health',    label: 'Health',    topic: 'health',         query: 'health medicine',      path: 'health/wellness'     },
  { key: 'money',     label: 'Money',     topic: 'business',       query: 'finance economy markets', path: 'money/markets'    },
  { key: 'lifestyle', label: 'Lifestyle', topic: null,             query: 'lifestyle food travel',path: 'lifestyle/travel'    },
  { key: 'science',   label: 'Science',   topic: 'science',        query: 'science research',     path: 'science/all'         },
  { key: 'beauty',    label: 'Beauty',    topic: null,             query: 'beauty skincare fashion',path: 'beauty/trends'     },
];

// ══════════════════════════════════════════════
//  2. FIREBASE ADMIN INIT
// ══════════════════════════════════════════════
let db;

function initFirebase() {
  if (admin.apps.length) return;

  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n');

  admin.initializeApp({
    credential: admin.credential.cert({
      projectId:   process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey,
    }),
  });

  db = admin.firestore();
  console.log('✅ Firebase connected');
}

// ══════════════════════════════════════════════
//  3. GNEWS FETCH — per section
// ══════════════════════════════════════════════
async function fetchArticlesForSection(section) {
  const apiKey = process.env.GNEWS_API_KEY;
  const max    = parseInt(process.env.ARTICLES_PER_SECTION || '5');

  try {
    let url;

    if (section.topic) {
      // Use topic endpoint (more curated)
      url = `https://gnews.io/api/v4/top-headlines?topic=${section.topic}&lang=en&max=${max}&apikey=${apiKey}`;
    } else {
      // Use search endpoint
      const q = encodeURIComponent(section.query);
      url = `https://gnews.io/api/v4/search?q=${q}&lang=en&max=${max}&sortby=publishedAt&apikey=${apiKey}`;
    }

    const res  = await axios.get(url, { timeout: 10000 });
    const arts = res.data?.articles || [];
    console.log(`  📰 ${section.label}: fetched ${arts.length} articles`);
    return arts;
  } catch (err) {
    console.error(`  ❌ ${section.label} fetch error:`, err.response?.data?.errors || err.message);
    return [];
  }
}

// ══════════════════════════════════════════════
//  4. CHECK IF ARTICLE ALREADY POSTED
//   (uses title hash to avoid duplicates)
// ══════════════════════════════════════════════
async function isAlreadyPosted(title) {
  const hash = crypto.createHash('md5').update(title).digest('hex');
  const doc  = await db.collection('bot_posted').doc(hash).get();
  return doc.exists;
}

async function markAsPosted(title, articleId) {
  const hash = crypto.createHash('md5').update(title).digest('hex');
  await db.collection('bot_posted').doc(hash).set({
    articleId,
    postedAt: admin.firestore.FieldValue.serverTimestamp(),
  });
}

// ══════════════════════════════════════════════
//  5. SAVE TO FIRESTORE (your site's articles collection)
// ══════════════════════════════════════════════
async function saveToFirestore(article, section, gnewsItem) {
  await db.collection('articles').doc(article.id).set({
    ...article,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });
  console.log(`  💾 Saved to Firestore: "${article.title.slice(0, 50)}..."`);
}

// ══════════════════════════════════════════════
//  6. POST TO X (Twitter) via API v2
// ══════════════════════════════════════════════
function buildOAuth() {
  return OAuth({
    consumer: {
      key:    process.env.X_API_KEY,
      secret: process.env.X_API_SECRET,
    },
    signature_method: 'HMAC-SHA1',
    hash_function(base, key) {
      return crypto.createHmac('sha1', key).update(base).digest('base64');
    },
  });
}

async function postToX(article, section) {
  try {
    const siteUrl  = 'https://inkwell-6tf.pages.dev';
    const emoji    = getSectionEmoji(section.key);
    const tag      = `#${section.label.replace(/\s+/g, '')} #Inkwell`;

    // Build tweet text (max 280 chars)
    const title    = article.title.slice(0, 160);
    const tweet    = `${emoji} ${title}\n\n${tag}\n\n🔗 ${siteUrl}`;

    // X API v2 uses Bearer token for app-auth, but for posting
    // on behalf of a user we need OAuth 1.0a user context
    const requestData = {
      url:    'https://api.twitter.com/2/tweets',
      method: 'POST',
    };

    const oauth  = buildOAuth();
    const token  = {
      key:    process.env.X_ACCESS_TOKEN,
      secret: process.env.X_ACCESS_TOKEN_SECRET,
    };

    const headers = {
      ...oauth.toHeader(oauth.authorize(requestData, token)),
      'Content-Type': 'application/json',
    };

    const res = await axios.post(
      'https://api.twitter.com/2/tweets',
      { text: tweet },
      { headers, timeout: 15000 }
    );

    console.log(`  🐦 Tweeted! ID: ${res.data?.data?.id}`);
    return true;
  } catch (err) {
    const detail = err.response?.data?.detail || err.response?.data?.title || err.message;
    console.error(`  ❌ X post error:`, detail);
    return false;
  }
}

function getSectionEmoji(key) {
  const map = {
    news:      '🌍',
    sports:    '🏆',
    politics:  '🏛️',
    celeb:     '⭐',
    music:     '🎵',
    health:    '🩺',
    money:     '💰',
    lifestyle: '🌸',
    science:   '🔬',
    beauty:    '💄',
  };
  return map[key] || '📰';
}

// ══════════════════════════════════════════════
//  7. CONVERT GNEWS → INKWELL ARTICLE FORMAT
// ══════════════════════════════════════════════
function gnewsToInkwell(gnewsItem, section) {
  const now     = new Date();
  const timeStr = now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const id      = 'bot_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);

  // Build body from description + content
  const bodyText = gnewsItem.content
    ? gnewsItem.content.replace(/\[\d+ chars\]$/, '').trim()
    : gnewsItem.description || '';

  const body = bodyText
    ? bodyText.split(/\n+/).filter(p => p.trim()).map(p => `<p>${p.trim()}</p>`).join('')
    : `<p>${gnewsItem.description || ''}</p>`;

  return {
    id,
    title:      gnewsItem.title.replace(/ - [^-]+$/, '').trim(), // remove " - Source" suffix
    excerpt:    gnewsItem.description?.slice(0, 200) || gnewsItem.title,
    body,
    source:     gnewsItem.source?.name || 'GNews',
    tag:        section.label,
    path:       section.path,
    hero:       false,
    sub:        section.path.split('/')[1] || '',
    time:       timeStr,
    coverImage: gnewsItem.image || null,
    sourceUrl:  gnewsItem.url || null,
    createdAt:  Date.now(),
    _bot:       true, // mark as auto-posted
  };
}

// ══════════════════════════════════════════════
//  8. QUEUE — rotate through sections every 2 min
// ══════════════════════════════════════════════
let articleQueue  = [];  // { article, section } objects to post
let sectionIndex  = 0;   // which section to fetch next
let cycleCount    = 0;

async function refillQueue() {
  console.log('\n🔄 Refilling article queue...');

  for (const section of SECTION_MAP) {
    const gnewsItems = await fetchArticlesForSection(section);

    for (const item of gnewsItems) {
      if (!item.title || !item.description) continue;

      const alreadyDone = await isAlreadyPosted(item.title);
      if (alreadyDone) continue;

      const article = gnewsToInkwell(item, section);
      articleQueue.push({ article, section });
    }

    // Small delay between section fetches to be gentle on API rate limits
    await sleep(500);
  }

  console.log(`✅ Queue refilled: ${articleQueue.length} fresh articles ready`);
}

// ══════════════════════════════════════════════
//  9. MAIN TICK — runs every POST_INTERVAL_MS
// ══════════════════════════════════════════════
async function tick() {
  cycleCount++;
  console.log(`\n⏰ Tick #${cycleCount} — ${new Date().toLocaleTimeString()}`);

  // Refill queue if empty
  if (articleQueue.length === 0) {
    await refillQueue();
  }

  if (articleQueue.length === 0) {
    console.log('⚠️  No new articles to post this cycle (all already seen)');
    return;
  }

  // Take the next article from queue
  const { article, section } = articleQueue.shift();

  console.log(`\n📌 Posting: [${section.label}] "${article.title.slice(0, 60)}..."`);

  // 1. Save to Firebase (site goes live)
  await saveToFirestore(article, section);

  // 2. Mark as posted (dedup)
  await markAsPosted(article.title, article.id);

  // 3. Tweet it
  await postToX(article, section);

  console.log(`✅ Done. ${articleQueue.length} articles left in queue.`);
}

// ══════════════════════════════════════════════
//  10. STARTUP
// ══════════════════════════════════════════════
async function main() {
  console.log('');
  console.log('╔══════════════════════════════════════╗');
  console.log('║        INKWELL AUTO-BOT v1.0         ║');
  console.log('╚══════════════════════════════════════╝');

  // Validate env vars
  const required = [
    'GNEWS_API_KEY',
    'FIREBASE_PROJECT_ID',
    'FIREBASE_CLIENT_EMAIL',
    'FIREBASE_PRIVATE_KEY',
    'X_API_KEY',
    'X_API_SECRET',
    'X_ACCESS_TOKEN',
    'X_ACCESS_TOKEN_SECRET',
  ];

  const missing = required.filter(k => !process.env[k] || process.env[k].includes('YOUR_'));
  if (missing.length) {
    console.error('\n❌ Missing environment variables:');
    missing.forEach(k => console.error(`   - ${k}`));
    console.error('\n👉 Copy .env.example to .env and fill in your keys.\n');
    process.exit(1);
  }

  const interval = parseInt(process.env.POST_INTERVAL_MS || '120000');
  console.log(`\n⚙️  Settings:`);
  console.log(`   Interval:    ${interval / 1000}s (${interval / 60000} min)`);
  console.log(`   Per section: ${process.env.ARTICLES_PER_SECTION || 5} articles`);
  console.log(`   Sections:    ${SECTION_MAP.length}`);

  // Init Firebase
  initFirebase();

  // Initial fetch
  await refillQueue();

  // Run first tick immediately
  await tick();

  // Then repeat on interval
  setInterval(tick, interval);

  console.log(`\n🚀 Bot is running. Posting every ${interval / 60000} min.\n`);
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

main().catch(err => {
  console.error('💥 Fatal error:', err);
  process.exit(1);
});
