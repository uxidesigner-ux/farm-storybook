async function chooseAdminMenu(page, name) {
  await page.locator(".adminbody").waitFor();
  const button = page.getByRole("button", { name, exact: true });
  if (!(await button.isVisible())) {
    await page.getByRole("button", { name: "운영 메뉴 펼치기" }).click();
  }
  await button.click();
}
module.exports = { chooseAdminMenu };
