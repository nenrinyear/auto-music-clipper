import { devices, test, expect } from '@playwright/test';
import { makeWav } from '../test/fixtures';

test('completes the editor flow with keyboard controls and announces the download', async ({ page }) => {
  const externalRequests: string[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (['http:', 'https:'].includes(url.protocol) && url.hostname !== '127.0.0.1') externalRequests.push(request.url());
  });
  await page.setViewportSize({ width: 1280, height: 960 });
  await page.goto('/');
  const skipLink = page.getByRole('link', { name: '本文へ移動' });
  await expect(skipLink).toBeAttached();
  await page.keyboard.press('Tab');
  await expect(skipLink).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'WAVファイルを選択' })).toBeFocused();
  await page.locator('#file').setInputFiles({ name: 'keyboard.wav', mimeType: 'audio/wav', buffer: makeWav() });
  await expect(page.getByRole('button', { name: '解析を開始' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'クリップ範囲を確認する' })).toBeFocused();
  const start = page.getByRole('spinbutton', { name: '開始（秒）' });
  await start.fill('1');
  await page.getByRole('spinbutton', { name: '終了（秒）' }).fill('2');
  const normalize = page.getByRole('checkbox', { name: 'ピークを揃える（ノーマライズ）' });
  const trimTab = page.getByRole('tab', { name: '範囲調整' });
  await trimTab.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: '音量・補正', selected: true })).toBeFocused();
  await expect(page.getByRole('tabpanel')).toHaveCount(1);
  await expect(start).toBeHidden();
  await normalize.focus();
  await page.keyboard.press('Space');
  await expect(normalize).not.toBeChecked();
  await page.locator('#m5-eq').focus();
  await page.keyboard.press('Space');
  const downloadEvent = page.waitForEvent('download');
  await page.locator('#tab-audio').focus();
  await page.keyboard.press('End');
  await expect(page.getByRole('tab', { name: '書き出し', selected: true })).toBeFocused();
  await page.locator('#export').focus();
  await page.keyboard.press('Enter');
  expect((await downloadEvent).suggestedFilename()).toBe('keyboard_clip.wav');
  await expect(page.locator('#export-status')).toContainText('keyboard_clip.wav のダウンロードを開始しました');
  await expect(page.locator('#error')).toBeHidden();
  expect(externalRequests).toEqual([]);
  await page.screenshot({ path: 'test-results/editor-desktop.png', fullPage: true });
});

test('reports invalid files and accepts a replacement through the drop area', async ({ page }) => {
  await page.goto('/');
  await page.locator('#file').setInputFiles({ name: 'unsupported.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('invalid') });
  await expect(page.getByRole('alert')).toContainText('WAVファイルを選択してください');
  await expect(page.getByRole('button', { name: 'WAVファイルを選択' })).toBeEnabled();
  await expect(page.locator('#workspace')).toBeHidden();
  const dataTransfer = await page.evaluateHandle(bytes => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(bytes)], 'replacement.wav', { type: 'audio/wav' }));
    return transfer;
  }, Array.from(makeWav(1)));
  await page.locator('#drop').dispatchEvent('drop', { dataTransfer });
  await dataTransfer.dispose();
  await expect(page.getByRole('alert')).toBeHidden();
  await expect(page.locator('#filename')).toHaveText('replacement.wav');
  await expect(page.getByRole('button', { name: '解析を開始' })).toBeFocused();
});

test('replaces the source from the editor without reloading the page', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 960 });
  await page.goto('/');
  await page.locator('#file').setInputFiles({ name: 'original.wav', mimeType: 'audio/wav', buffer: makeWav() });
  await page.getByRole('button', { name: '解析を開始' }).click();
  await page.getByRole('tab', { name: '書き出し' }).click();

  const fileChange = page.getByRole('button', { name: 'ファイルを変更' });
  const editTabs = page.getByRole('tablist', { name: '編集工程' });
  await expect(editTabs.getByRole('tab')).toHaveCount(3);
  const fileBounds = (await fileChange.boundingBox())!;
  const tabBounds = (await editTabs.boundingBox())!;
  expect(fileBounds.x + fileBounds.width).toBeLessThan(tabBounds.x);
  expect(Math.abs(fileBounds.y - tabBounds.y)).toBeLessThan(fileBounds.height);

  const invalidSelection = page.waitForEvent('filechooser');
  await fileChange.click();
  await (await invalidSelection).setFiles({ name: 'invalid.wav', mimeType: 'audio/wav', buffer: Buffer.from('invalid') });
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('tab', { name: '書き出し', selected: true })).toBeVisible();
  await expect(page.getByText('original.wav', { exact: true }).filter({ visible: true })).toBeVisible();

  const replacement = page.waitForEvent('filechooser');
  await fileChange.click();
  await (await replacement).setFiles({ name: 'replacement.wav', mimeType: 'audio/wav', buffer: makeWav(1) });
  await expect(page.locator('#filename')).toHaveText('replacement.wav');
  await expect(editTabs).toBeHidden();
  await expect(page.getByRole('alert')).toBeHidden();
  const analyze = page.getByRole('button', { name: '解析を開始' });
  await expect(analyze).toBeFocused();
  await analyze.press('Enter');
  await expect(page.getByRole('tab', { name: '範囲調整', selected: true })).toBeVisible();
  await expect(page.locator('#seek')).toHaveAttribute('max', '1');
});

test('keeps the editor readable and operable on narrow screens and with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/');
  await page.locator('#file').setInputFiles({ name: `${'long-filename-'.repeat(8)}.wav`, mimeType: 'audio/wav', buffer: makeWav(1) });
  await page.locator('#begin-analysis').click();
  await expect(page.locator('#editor')).toBeVisible();
  const tabs = page.getByRole('tablist', { name: '編集工程' }).getByRole('tab');
  const phoneViewport = devices['iPhone 17'].viewport;
  const tabRowPositions = () => tabs.evaluateAll(elements =>
    [...new Set(elements.map(element => element.getBoundingClientRect().top))]);
  // Check real rendered targets, including dynamically generated detection buttons.
  for (const button of await page.locator('button:visible:enabled').all()) {
    const bounds = (await button.boundingBox())!;
    expect(bounds.width, await button.textContent() || '').toBeGreaterThanOrEqual(44);
    expect(bounds.height, await button.textContent() || '').toBeGreaterThanOrEqual(44);
  }
  for (const width of [320, 390, phoneViewport.width, 768]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await tabRowPositions(), `editor tabs at ${width}px`).toHaveLength(1);
  }
  await page.setViewportSize(phoneViewport);
  await page.screenshot({ path: 'test-results/editor-mobile.png', fullPage: true });
  await page.addStyleTag({ content: 'html { font-size: 200%; }' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await tabRowPositions(), 'editor tabs at 200% text size').toHaveLength(1);
  expect(await page.locator('.spinner').evaluate(element => getComputedStyle(element).animationName)).toBe('none');
});
