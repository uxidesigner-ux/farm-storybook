async function chooseAdminMenu(page, name) {
  await page.locator(".adminbody").waitFor();
  const button = page.getByRole("button", { name, exact: true });
  if (!(await button.isVisible())) {
    await page.getByRole("button", { name: "운영 메뉴 펼치기" }).click();
  }
  await button.click();
}
async function openFarmDocument(page, id) {
  const doc = id ? page.locator(".farm-document").filter({ hasText: id }) : page.locator(".farm-document").first();
  if (!await doc.isVisible()) await doc.locator("xpath=ancestor::details[parent::record-browser][1]/summary").click();
  return doc;
}
module.exports = { chooseAdminMenu, openFarmDocument };
