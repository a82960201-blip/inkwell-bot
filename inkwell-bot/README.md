# 🤖 Inkwell Auto-Bot — Setup Guide

Posts a fresh news article to your site + X account **every 2 minutes**, automatically.

---

## How It Works

```
GNews API  →  Bot filters by section  →  Saves to Firebase (site updates live)
                                      →  Posts tweet to @YourAccount
```

Every 2 minutes, the bot:
1. Picks the next article from queue (rotates through all 10 sections)
2. Saves it to your Firestore `articles` collection → **your site shows it instantly**
3. Tweets it to your X account with a link to Inkwell

---

## Step 1 — Get Your API Keys

### 🔑 GNews API (Free — 100 requests/day)
1. Go to https://gnews.io
2. Click **Get API Key** → Sign up free
3. Copy your API key

### 🔥 Firebase Admin SDK
1. Go to https://console.firebase.google.com
2. Select your `inkwell-47c0e` project
3. Click ⚙️ **Project Settings** → **Service Accounts** tab
4. Click **Generate new private key** → Download the JSON file
5. Open the JSON and copy:
   - `project_id` → `FIREBASE_PROJECT_ID`
   - `client_email` → `FIREBASE_CLIENT_EMAIL`
   - `private_key` → `FIREBASE_PRIVATE_KEY` (the whole thing including `-----BEGIN...`)

### 🐦 X (Twitter) API — Free Tier
The Free tier gives you **1,500 tweets/month** — enough for every-2-minute posting.

1. Go to https://developer.twitter.com/en/portal/dashboard
2. Sign in with your X account
3. Click **+ Create Project** → name it "Inkwell Bot"
4. Inside the project, click **+ Add App** → name it "inkwell-bot"
5. In App Settings → **Keys and Tokens**:
   - Copy **API Key** → `X_API_KEY`
   - Copy **API Key Secret** → `X_API_SECRET`
6. Scroll to **Access Token and Secret** → click **Generate**:
   - Copy **Access Token** → `X_ACCESS_TOKEN`
   - Copy **Access Token Secret** → `X_ACCESS_TOKEN_SECRET`
7. ⚠️ Make sure your app has **Read and Write** permissions:
   - App Settings → **User authentication settings** → Edit
   - Set **App permissions** to **Read and Write**
   - Re-generate your access tokens after changing permissions!

---

## Step 2 — Install & Configure

```bash
# 1. Install dependencies
npm install

# 2. Copy the env template
cp .env.example .env

# 3. Open .env and fill in all your keys
nano .env   # or use any text editor
```

Your `.env` should look like:
```
GNEWS_API_KEY=abc123yourkeyhere
FIREBASE_PROJECT_ID=inkwell-47c0e
FIREBASE_CLIENT_EMAIL=firebase-adminsdk-xxx@inkwell-47c0e.iam.gserviceaccount.com
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nMIIE...\n-----END PRIVATE KEY-----\n"
X_API_KEY=yourxapikey
X_API_SECRET=yourxapisecret
X_ACCESS_TOKEN=youraccesstoken
X_ACCESS_TOKEN_SECRET=youraccesstokensecret
POST_INTERVAL_MS=120000
ARTICLES_PER_SECTION=5
```

---

## Step 3 — Run the Bot

```bash
# Start the bot
npm start

# You'll see:
# ╔══════════════════════════════════════╗
# ║        INKWELL AUTO-BOT v1.0         ║
# ╚══════════════════════════════════════╝
# ✅ Firebase connected
# 🔄 Refilling article queue...
# ✅ Queue refilled: 47 fresh articles ready
# 📌 Posting: [News] "Breaking: ..."
# 💾 Saved to Firestore
# 🐦 Tweeted! ID: 1234567890
```

---

## Step 4 — Keep It Running 24/7

### Option A: Free — Railway.app
1. Push this folder to a GitHub repo
2. Go to https://railway.app → Deploy from GitHub
3. Add all your env vars in Railway's Variables tab
4. Deploy — it runs forever for free

### Option B: Free — Render.com
1. Push to GitHub
2. https://render.com → New Web Service → Connect repo
3. Build command: `npm install`
4. Start command: `npm start`
5. Add env vars → Deploy

### Option C: Your own server / VPS
```bash
npm install -g pm2
pm2 start bot.js --name inkwell-bot
pm2 save
pm2 startup
```

---

## Firestore Security Rules

Add this rule so the bot (admin SDK) can write but public users can only read:

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /articles/{doc} {
      allow read: if true;
      allow write: if request.auth != null;
    }
    match /bot_posted/{doc} {
      allow read, write: if false; // admin SDK only
    }
  }
}
```

---

## Customization

Edit `bot.js` — the `SECTION_MAP` array controls what each section fetches:

```js
{ key: 'sports', label: 'Sports', topic: 'sports', query: 'sports', path: 'sports/all' }
```

- `topic` — GNews topic (more curated): `breaking-news`, `sports`, `entertainment`, `health`, `business`, `science`, `technology`
- `query` — fallback search query if no topic match
- `path` — where it appears on your Inkwell site (must match a path in Firebase)

Change `POST_INTERVAL_MS` in `.env` to adjust speed:
- `120000` = every 2 minutes
- `300000` = every 5 minutes
- `60000`  = every 1 minute

---

## Troubleshooting

| Error | Fix |
|-------|-----|
| `403 Forbidden` on X | Re-generate access tokens after setting Read+Write permissions |
| `Firebase permission denied` | Check Firestore security rules allow admin SDK writes |
| `GNews 429` | You hit 100 req/day limit — bot will retry next day |
| `No new articles` | All fetched articles already posted — bot waits for next cycle |
