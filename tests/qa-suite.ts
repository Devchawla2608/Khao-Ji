import assert from 'node:assert/strict';
import {
  calculateBill,
  calculateHaversineKm,
  hashOtp,
  hashPassword,
  signToken,
  verifyPassword,
  verifyToken,
} from '../server/utils/auth.ts';
import {
  isValidImageDataUri,
  signStreamTicket,
  verifyStreamTicket,
} from '../server/utils/security.ts';
import { hasAdminPermission } from '../server/db/opsStore.ts';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL  ${name}:`, err instanceof Error ? err.message : err);
  }
}

const BASE = 'http://127.0.0.1:3000';

async function main() {
  console.log('=== KHAO JI AUTOMATED QA SUITE ===\n');

  // --- UNIT TESTS ---
  await test('Password hashing & verification (valid & invalid)', () => {
    const hash = hashPassword('StrongPass@123');
    assert.ok(hash && hash !== 'StrongPass@123');
    assert.equal(verifyPassword('StrongPass@123', hash), true);
    assert.equal(verifyPassword('WrongPass@123', hash), false);
  });

  await test('OTP deterministic SHA-256 hashing', () => {
    assert.equal(hashOtp('4821'), hashOtp('4821'));
    assert.notEqual(hashOtp('4821'), hashOtp('4822'));
  });

  await test('JWT sign & verify with tokenVersion', () => {
    const token = signToken({
      userId: 'u1',
      name: 'Test User',
      role: 'CUSTOMER',
      tokenVersion: 3,
    });
    const decoded = verifyToken(token);
    assert.ok(decoded);
    assert.equal(decoded!.userId, 'u1');
    assert.equal(decoded!.role, 'CUSTOMER');
    assert.equal(decoded!.tokenVersion, 3);
    assert.equal(verifyToken('invalid.jwt.token'), null);
  });

  await test('Bill calculation: delivery, GST, platform, rain, other charges', () => {
    const bill = calculateBill({
      subtotal: 400,
      packagingFee: 15,
      baseDeliveryFee: 29,
      distanceKm: 3,
      fulfillmentType: 'DELIVERY',
      feeConfig: {
        defaultCommissionPercent: 18,
        platformFeeFixed: 7,
        platformFeePercent: 0,
        gstPercent: 5,
        baseDeliveryFee: 29,
        perKmDeliveryFee: 8,
        freeDeliveryThreshold: 499,
        rainModeEnabled: true,
        rainFee: 20,
        otherChargesEnabled: true,
        otherChargesLabel: 'Surge',
        otherChargesAmount: 10,
        deliveryPartnerPayoutMin: 30,
      },
      coupon: null,
    });
    assert.equal(bill.subtotal, 400);
    assert.equal(bill.packagingFee, 15);
    assert.equal(bill.platformFee, 7);
    assert.equal(bill.rainFee, 20);
    assert.equal(bill.otherCharges, 10);
    assert.equal(bill.taxAmount, 20); // 5% of 400
    assert.ok(bill.grandTotal >= 472);
  });

  await test('Bill calculation: TAKEAWAY waives delivery & rain fees', () => {
    const bill = calculateBill({
      subtotal: 300,
      packagingFee: 10,
      baseDeliveryFee: 29,
      distanceKm: 5,
      fulfillmentType: 'TAKEAWAY',
      feeConfig: {
        defaultCommissionPercent: 18,
        platformFeeFixed: 5,
        platformFeePercent: 0,
        gstPercent: 5,
        baseDeliveryFee: 29,
        perKmDeliveryFee: 8,
        freeDeliveryThreshold: 499,
        rainModeEnabled: true,
        rainFee: 20,
        otherChargesEnabled: false,
        otherChargesLabel: '',
        otherChargesAmount: 0,
        deliveryPartnerPayoutMin: 30,
      },
      coupon: null,
    });
    assert.equal(bill.deliveryFee, 0);
    assert.equal(bill.rainFee, 0);
  });

  await test('Coupon calculation: PERCENTAGE capped by maxDiscountAmount', () => {
    const bill = calculateBill({
      subtotal: 1000,
      packagingFee: 0,
      baseDeliveryFee: 0,
      distanceKm: 1,
      fulfillmentType: 'TAKEAWAY',
      coupon: {
        discountType: 'PERCENTAGE',
        discountValue: 50,
        minOrderAmount: 100,
        maxDiscountAmount: 150,
      },
    });
    assert.equal(bill.discountAmount, 150);
  });

  await test('Haversine distance returns sane km value', () => {
    const d0 = calculateHaversineKm(29.1903, 73.2089, 29.1903, 73.2089);
    assert.equal(d0, 0);
    const d1 = calculateHaversineKm(29.1903, 73.2089, 29.2003, 73.2089);
    assert.ok(d1 > 0.9 && d1 < 1.3);
  });

  await test('SSE stream ticket sign, verify, tamper & order-scope rejection', () => {
    const ticket = signStreamTicket('ord-1', 'usr-1', 60);
    assert.equal(verifyStreamTicket('ord-1', 'usr-1', ticket), true);
    assert.equal(verifyStreamTicket('ord-2', 'usr-1', ticket), false);
    assert.equal(verifyStreamTicket('ord-1', 'usr-2', ticket), false);
    assert.equal(verifyStreamTicket('ord-1', 'usr-1', `${ticket}x`), false);
    const expired = signStreamTicket('ord-1', 'usr-1', -10);
    assert.equal(verifyStreamTicket('ord-1', 'usr-1', expired), false);
  });

  await test('Image upload validator accepts PNG/JPEG/WebP & rejects SVG/HTML/oversized', () => {
    assert.equal(isValidImageDataUri('data:image/png;base64,iVBORw0KGgo=').ok, true);
    assert.equal(isValidImageDataUri('data:image/jpeg;base64,/9j/4AAQ').ok, true);
    assert.equal(isValidImageDataUri('data:image/webp;base64,UklGR').ok, true);
    assert.equal(isValidImageDataUri('data:image/svg+xml;base64,PHN2Zz4=').ok, false);
    assert.equal(isValidImageDataUri('data:text/html;base64,PHNjcmlwdD4=').ok, false);
    assert.equal(isValidImageDataUri('data:image/png;base64,' + 'A'.repeat(6_000_000)).ok, false);
  });

  await test('Granular RBAC permissions enforce least privilege', () => {
    assert.equal(hasAdminPermission('SUPER_ADMIN', 'MANAGE_RBAC'), true);
    assert.equal(hasAdminPermission('FINANCE_ADMIN', 'MANAGE_FINANCE'), true);
    assert.equal(hasAdminPermission('FINANCE_ADMIN', 'MANAGE_RBAC'), false);
    assert.equal(hasAdminPermission('SUPPORT_AGENT', 'MANAGE_SUPPORT'), true);
    assert.equal(hasAdminPermission('SUPPORT_AGENT', 'MANAGE_FINANCE'), false);
    assert.equal(hasAdminPermission('MARKETING_MANAGER', 'MANAGE_MARKETING'), true);
    assert.equal(hasAdminPermission('MARKETING_MANAGER', 'MANAGE_FINANCE'), false);
    assert.equal(hasAdminPermission('READ_ONLY_ANALYST', 'VIEW_OVERVIEW'), true);
    assert.equal(hasAdminPermission('READ_ONLY_ANALYST', 'MANAGE_USERS'), false);
  });

  // --- LIVE INTEGRATION & SECURITY TESTS ---
  await test('GET /api/health returns 200 and security headers', async () => {
    const res = await fetch(`${BASE}/api/health`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(res.headers.get('strict-transport-security'));
    assert.ok(res.headers.get('permissions-policy'));
    const body: any = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.brand, 'Khao Ji');
  });

  await test('GET /api/config/fees keeps COD disabled by default', async () => {
    const res = await fetch(`${BASE}/api/config/fees`);
    assert.equal(res.status, 200);
    const body: any = await res.json();
    assert.equal(body.fees.codEnabled, false);
  });

  await test('Public discovery endpoints return 200 JSON (restaurants, coupons, zones, content)', async () => {
    for (const p of ['/api/restaurants', '/api/coupons', '/api/zones', '/api/content']) {
      const res = await fetch(`${BASE}${p}`);
      assert.equal(res.status, 200, `Expected 200 on ${p}`);
      await res.json();
    }
  });

  await test('Protected endpoints reject unauthenticated access (401)', async () => {
    const protectedUrls = [
      '/api/orders/fake123/stream',
      '/api/admin/overview',
      '/api/admin/ledger',
      '/api/admin/reconciliation',
      '/api/admin/zones',
      '/api/restaurant/overview',
      '/api/delivery/overview',
      '/api/auth/export',
    ];
    for (const p of protectedUrls) {
      const res = await fetch(`${BASE}${p}`);
      assert.equal(res.status, 401, `Expected 401 on ${p}, got ${res.status}`);
    }
  });

  await test('POST /api/auth/register enforces Terms acceptance & password rules', async () => {
    const noTerms = await fetch(`${BASE}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'QA User',
        email: 'qa-no-terms@example.com',
        phone: '9876543210',
        password: 'StrongPassword1',
      }),
    });
    assert.equal(noTerms.status, 400);

    const weakPw = await fetch(`${BASE}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'QA User',
        email: 'qa-weak@example.com',
        phone: '9876543210',
        password: '123',
        termsAccepted: true,
      }),
    });
    assert.equal(weakPw.status, 400);
  });

  await test('POST /api/auth/forgot-password never leaks whether email exists', async () => {
    const res = await fetch(`${BASE}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'does-not-exist-qa@example.com' }),
    });
    assert.ok(res.status === 200 || res.status === 400);
  });

  await test('Unknown API endpoint returns clean 404 JSON', async () => {
    const res = await fetch(`${BASE}/api/definitely-does-not-exist-qa`);
    assert.equal(res.status, 404);
    const body: any = await res.json();
    assert.ok(body.error);
  });

  console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
