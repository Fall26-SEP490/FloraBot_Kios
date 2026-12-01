import { expect, test, type Page } from '@playwright/test';

const kiosk = '40000000-0000-0000-0000-000000000001';
const order = '30000000-0000-0000-0000-000000000099';
async function visible(page: Page, value: boolean) {
  await page.evaluate((shown) => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: !shown });
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: shown ? 'visible' : 'hidden',
    });
    document.dispatchEvent(new Event('visibilitychange'));
  }, value);
}
test.beforeEach(async ({ page }) => {
  await page.addInitScript(
    (id) =>
      sessionStorage.setItem('florabot-device', JSON.stringify({ id, key: 'visibility-test-key' })),
    kiosk,
  );
  await page.route('**/catalog/items', (route) => route.fulfill({ json: [] }));
  await page.clock.install();
  await page.goto('/');
});

test('Receipt input survives a long tab switch; visible inactivity still ends the visit', async ({
  page,
}) => {
  let opens = 0;
  await page.route('**/flows/request_pickup', (route) => {
    opens++;
    return route.fulfill({ json: { result: null } });
  });
  await page.getByRole('button', { name: 'Mua hoa tại chỗ', exact: true }).click();
  await page.getByRole('button', { name: 'Đã thanh toán nhưng chưa nhận hoa?' }).click();
  await page.getByLabel('ID biên nhận', { exact: true }).fill(order);
  await page.getByLabel('Mã biên nhận (8 ký tự)').fill('ABCD2345');
  await visible(page, false);
  await page.clock.fastForward(6 * 60000);
  await visible(page, true);
  await expect(page.getByLabel('ID biên nhận', { exact: true })).toHaveValue(order);
  await expect(page.getByLabel('Mã biên nhận (8 ký tự)')).toHaveValue('ABCD2345');
  expect(opens).toBe(0);
  expect(
    await page.evaluate(() => JSON.stringify({ ...sessionStorage, ...localStorage })),
  ).not.toContain('ABCD2345');
  await page.clock.fastForward(300001);
  await expect(page.getByRole('button', { name: 'Mua hoa tại chỗ', exact: true })).toBeVisible();
  expect(opens).toBe(0);
});

test('Preorder review survives switching tabs without automatically opening a door', async ({
  page,
}) => {
  let opens = 0;
  await page.route('**/preorders/pickup-otp/open', (route) => {
    opens++;
    return route.fulfill({ status: 409, json: { detail: 'OTP đã hết hạn.' } });
  });
  await page.getByRole('button', { name: /Nhận đơn đặt trước/ }).click();
  await page.getByLabel('OTP nhận hoa', { exact: true }).fill('12345678');
  await page.getByRole('button', { name: 'Tiếp tục', exact: true }).click();
  await visible(page, false);
  await page.clock.fastForward(6 * 60000);
  await visible(page, true);
  await expect(page.getByRole('button', { name: 'Xác nhận mở ô nhận hoa' })).toBeVisible();
  expect(opens).toBe(0);
  await page.getByRole('button', { name: 'Xác nhận mở ô nhận hoa' }).click();
  await expect(page.getByRole('alert')).toContainText('OTP đã hết hạn');
  expect(opens).toBe(1);
});
