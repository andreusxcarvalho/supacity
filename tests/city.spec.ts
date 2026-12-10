import { test, expect } from "@playwright/test";

test("a visitor can build, remix, and remove a place while another visitor sees it live", async ({
  page,
  browser,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const observerContext = await browser.newContext();
  const observer = await observerContext.newPage();
  const name = `Little Test Home ${Date.now().toString().slice(-5)}`;
  try {
    await Promise.all([page.goto("/"), observer.goto("/")]);
    await expect(
      page.getByText("A living city", { exact: true }),
    ).toBeVisible();
    await expect(
      observer.getByText("A living city", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Build your little place", exact: true })
      .click();
    await page.getByLabel("Your name", { exact: true }).fill("Browser visitor");
    await page.getByLabel("Name your place").fill(name);
    await page
      .getByRole("button", { name: "Let’s build it", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name, exact: true, level: 2 }),
    ).toBeVisible();
    await expect(
      observer.getByRole("heading", { name, exact: true }),
    ).toBeAttached({ timeout: 25_000 });
    await page
      .getByRole("button", { name: "Remix my little place", exact: true })
      .click();
    await page.getByLabel("Name your place").fill(`${name} Remixed`);
    await page
      .getByRole("button", { name: "Use #97b9d4 color", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Save my new look", exact: true })
      .click();
    await expect(
      page.getByRole("heading", {
        name: `${name} Remixed`,
        exact: true,
        level: 2,
      }),
    ).toBeVisible();
    await expect(
      observer.getByRole("heading", { name: `${name} Remixed`, exact: true }),
    ).toBeAttached();
    await page
      .getByRole("button", { name: "Make room for a fresh start" })
      .click();
    await page.getByRole("button", { name: "Yes, remove my building" }).click();
    await expect(
      page.getByRole("button", {
        name: "Build your little place",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      observer.getByRole("heading", { name: `${name} Remixed`, exact: true }),
    ).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    // If an assertion failed after a successful build, clean up via the same owner's UI.
    const removeButton = page.getByRole("button", {
      name: "Make room for a fresh start",
    });
    if (await removeButton.isVisible().catch(() => false)) {
      await removeButton.click();
      await page
        .getByRole("button", { name: "Yes, remove my building" })
        .click();
    }
    await observerContext.close();
  }
});

test("mobile layout, how-it-works, share, and daylight controls remain usable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Small city. Big imagination." }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "How to explore the city" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page
    .getByRole("button", { name: "Sounds like my kind of place" })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Switch to evening" }).click();
  await expect(
    page.getByRole("button", { name: "Switch to daylight" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Build your little place", exact: true })
    .click();
  await expect(page.getByLabel("Your name", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Corner shop", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Corner shop", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
