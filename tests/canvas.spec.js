const { test, expect } = require('@playwright/test');

const BASE = 'http://localhost:8823';
const BRIDGE_KEY = 'habitat-bridge-2026';

test.describe('Habitat Canvas', () => {

  test('health endpoint returns ok', async ({ request }) => {
    const res = await request.get(`${BASE}/health`);
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    expect(body.status).toBe('ok');
    expect(body.app).toBe('habitat-canvas');
  });

  test('canvas API: list canvases returns default', async ({ request }) => {
    const res = await request.get(`${BASE}/api/canvases`);
    expect(res.ok()).toBeTruthy();
    const canvases = await res.json();
    expect(Array.isArray(canvases)).toBeTruthy();
    expect(canvases.some(c => c.id === 'default')).toBeTruthy();
  });

  test('canvas API: create and delete a canvas', async ({ request }) => {
    const create = await request.post(`${BASE}/api/canvases`, {
      data: { name: 'Test Canvas' }
    });
    expect(create.ok()).toBeTruthy();
    const { id } = await create.json();
    expect(id).toBeTruthy();

    const del = await request.delete(`${BASE}/api/canvases/${id}`);
    expect(del.ok()).toBeTruthy();
  });

  test('canvas API: save and retrieve snapshot', async ({ request }) => {
    const snapshot = { document: { store: { 'shape:test': { id: 'shape:test', type: 'geo' } }, schema: { schemaVersion: 2 } }, session: {} };
    
    const save = await request.put(`${BASE}/api/canvases/default/snapshot`, {
      data: { snapshot }
    });
    expect(save.ok()).toBeTruthy();

    const load = await request.get(`${BASE}/api/canvases/default/snapshot`);
    expect(load.ok()).toBeTruthy();
    const loaded = await load.json();
    expect(loaded?.document?.store?.['shape:test']).toBeTruthy();

    // Clean up
    await request.put(`${BASE}/api/canvases/default/snapshot`, { data: { snapshot: {} } });
  });

  test('auth: valid credentials accepted', async ({ request }) => {
    const res = await request.post(`${BASE}/api/auth`, {
      data: { username: 'ali', password: 'canvas2026' }
    });
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.name).toBe('Ali');
  });

  test('auth: invalid credentials rejected', async ({ request }) => {
    const res = await request.post(`${BASE}/api/auth`, {
      data: { username: 'ali', password: 'wrongpassword' }
    });
    expect(res.status()).toBe(401);
  });

  test('auth: walid credentials accepted', async ({ request }) => {
    const res = await request.post(`${BASE}/api/auth`, {
      data: { username: 'walid', password: 'walid2026' }
    });
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.name).toBe('Walid');
  });

  test('bridge API: rejects missing key', async ({ request }) => {
    const res = await request.post(`${BASE}/bridge/note`, {
      data: { canvas_id: 'default', zone: 'inbox', content: 'test' }
    });
    expect(res.status()).toBe(401);
  });

  test('bridge API: accepts valid note', async ({ request }) => {
    const res = await request.post(`${BASE}/bridge/note`, {
      headers: { 'X-API-Key': BRIDGE_KEY },
      data: { canvas_id: 'default', zone: 'inbox', content: 'Playwright test note', title: 'Test', color: 'teal', type: 'note' }
    });
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    expect(body.ok).toBe(true);
  });

  test('bridge API: list shapes returns queued note', async ({ request }) => {
    const res = await request.get(`${BASE}/bridge/shapes?canvas_id=default`, {
      headers: { 'X-API-Key': BRIDGE_KEY }
    });
    expect(res.ok()).toBeTruthy();
    const shapes = await res.json();
    expect(Array.isArray(shapes)).toBeTruthy();
    expect(shapes.some(s => s.payload?.content === 'Playwright test note')).toBeTruthy();
  });

  test('agent context API: returns canvases and notes', async ({ request }) => {
    const res = await request.get(`${BASE}/api/agent/context`);
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    expect(body.canvases).toBeDefined();
    expect(body.recent_notes).toBeDefined();
    expect(body.summary).toBeDefined();
  });

  test('UI: login screen loads', async ({ page }) => {
    await page.goto(BASE);
    await expect(page.locator('text=Sign in')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('input[placeholder="ali or walid"]')).toBeVisible();
  });

  test('UI: login and reach canvas', async ({ page }) => {
    await page.goto(BASE);
    await page.fill('input[placeholder="ali or walid"]', 'ali');
    await page.fill('input[type="password"]', 'canvas2026');
    await page.click('button[type="submit"]');
    // tldraw canvas should mount
    await expect(page.locator('[data-testid="canvas"]')).toBeVisible({ timeout: 15000 });
  });

  test('UI: can create a new canvas', async ({ page }) => {
    await page.goto(BASE);
    await page.fill('input[placeholder="ali or walid"]', 'ali');
    await page.fill('input[type="password"]', 'canvas2026');
    await page.click('button[type="submit"]');
    await page.waitForSelector('.sidebar', { timeout: 10000 });
    
    await page.fill('input[placeholder="New canvas name…"]', 'Playwright Canvas');
    await page.keyboard.press('Enter');
    await expect(page.locator("text=Playwright Canvas").first()).toBeVisible({ timeout: 10000 });
  });

});
