const { onRequest } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');
admin.initializeApp();
const db = admin.database();

const DAY = 24 * 60 * 60 * 1000;
const APK_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

// Daftar paket dan harga ada di server, supaya tidak bisa diubah dari browser.
const PLANS = {
  vip:     { label: 'VIP',     price: 1500,  days: 7 },
  vvip:    { label: 'VVIP',    price: 3500,  days: 30 },
  supreme: { label: 'SUPREME', price: 15000, days: 365 },
};

// Login cepat dengan Kode Login APK: kode -> custom token untuk uid pemiliknya.
exports.apkLogin = onRequest({ cors: true }, async (req, res) => {
  const code = String(req.body?.code || '').toUpperCase();
  if (!/^MY[A-Z0-9]{4}$/.test(code)) return res.status(400).json({ error: 'Format kode salah' });
  const uid = (await db.ref('apkCodes/' + code).get()).val();
  if (!uid) return res.status(404).json({ error: 'Kode tidak dikenal' });
  const token = await admin.auth().createCustomToken(uid);
  res.json({ token });
});

// Beli langganan dengan saldo NEV Merchant. uid diambil dari ID token, bukan dari body.
exports.buySubscription = onRequest({ cors: true }, async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Metode tidak diizinkan' });

  const m = /^Bearer (.+)$/.exec(req.get('Authorization') || '');
  if (!m) return res.status(401).json({ error: 'Belum login' });
  let uid;
  try { uid = (await admin.auth().verifyIdToken(m[1])).uid; }
  catch { return res.status(401).json({ error: 'Sesi tidak valid, silakan login ulang' }); }

  const key = req.body?.plan;
  const plan = PLANS[key];
  if (!plan) return res.status(400).json({ error: 'Paket tidak dikenal' });

  // Saldo dihitung ulang di server: pemasukan berhasil dikurangi penarikan dan langganan yang belum ditolak.
  const [txSnap, wdSnap, subSnap] = await Promise.all([
    db.ref('merchant/transactions').orderByChild('uid').equalTo(uid).get(),
    db.ref('merchant/withdrawals').orderByChild('uid').equalTo(uid).get(),
    db.ref('merchant/subscriptions').orderByChild('uid').equalTo(uid).get(),
  ]);
  const sum = (snap, ok) => Object.values(snap.val() || {}).filter(ok).reduce((s, x) => s + (Number(x.amount) || 0), 0);
  const earned = sum(txSnap, t => t.status === 'confirmed');
  const spent = sum(wdSnap, w => w.status !== 'rejected') + sum(subSnap, s => s.status !== 'rejected');
  if (earned - spent < plan.price) return res.status(400).json({ error: 'Saldo tidak cukup' });

  // Kalau langganan masih aktif, masa berlakunya ditambah dari tanggal berakhir, bukan dari sekarang.
  const now = Date.now();
  const cur = (await db.ref(`users/${uid}/subscription`).get()).val();
  const base = cur && cur.expiresAt > now ? cur.expiresAt : now;
  const expiresAt = base + plan.days * DAY;
  const id = 'SUB' + now.toString(36).toUpperCase() + uid.slice(0, 4).toUpperCase();

  await db.ref().update({
    [`merchant/subscriptions/${id}`]: {
      id, uid, plan: key, label: plan.label, amount: plan.price, status: 'done', createdAt: now,
    },
    [`users/${uid}/subscription`]: { plan: key, label: plan.label, expiresAt, updatedAt: now },
  });
  res.json({ ok: true, expiresAt });
});
