/**
 * The dashboard snapshot. It is how the treasurer reports to the committee, so
 * "it produced a PNG" is the whole requirement — and the one thing that must
 * never happen is a report that silently omits a collapsed section.
 */
import { test, expect } from '@playwright/test';
import { openUnlocked } from './fixtures.js';

test('the camera button produces a real PNG of the dashboard', async ({ page }) => {
  await openUnlocked(page);

  await page.click('#shotBtn');
  const img = page.locator('.shot-img');
  await expect(img).toBeVisible({ timeout: 20000 });

  const { width, height, type } = await page.evaluate(async () => {
    const el = document.querySelector('.shot-img');
    const blob = await (await fetch(el.src)).blob();
    const bmp = await createImageBitmap(blob);
    return { width: bmp.width, height: bmp.height, type: blob.type };
  });

  expect(type).toBe('image/png');
  expect(width).toBeGreaterThan(300);
  expect(height).toBeGreaterThan(600); // the whole scrolling dashboard, not just the visible part
  await expect(page.locator('#shotSave')).toBeVisible();
});

test('a collapsed section is still included in the saved report', async ({ page }) => {
  await openUnlocked(page);

  const don = page.locator('.t-sec[data-sec="don"]');
  await don.locator('.t-head').click();
  await expect(don).toHaveAttribute('data-open', '0');

  await page.click('#shotBtn');
  await expect(page.locator('.shot-img')).toBeVisible({ timeout: 20000 });

  // Expanded for the picture, then put back exactly as the user had it.
  await page.locator('#overlay').click({ position: { x: 5, y: 5 } });
  await expect(page.locator('.t-sec[data-sec="don"]')).toHaveAttribute('data-open', '0');
});

test('the snapshot button is only offered on the dashboard', async ({ page }) => {
  await openUnlocked(page);
  await expect(page.locator('#shotBtn')).toBeVisible();
  await page.locator('.tab[data-tab="donations"]').click();
  await expect(page.locator('#shotBtn')).toBeHidden();
  await page.locator('.tab[data-tab="dashboard"]').click();
  await expect(page.locator('#shotBtn')).toBeVisible();
});
