import { expect, test } from "@playwright/test"
import { LoginService, UsersService } from "../src/client"
import { firstSuperuser, firstSuperuserPassword } from "./config.ts"
import { createUser } from "./utils/privateApi"
import { randomEmail, randomPassword } from "./utils/random"
import { logInUser } from "./utils/user"

test("Admin page is accessible and shows correct title", async ({ page }) => {
  await page.goto("/admin")
  await expect(page.getByRole("heading", { name: "Users" })).toBeVisible()
  await expect(
    page.getByText("Manage user accounts and permissions"),
  ).toBeVisible()
})

test("Add User button is visible", async ({ page }) => {
  await page.goto("/admin")
  await expect(page.getByRole("button", { name: "Add User" })).toBeVisible()
})

test.describe("Admin user management", () => {
  test("Create a new user successfully", async ({ page }) => {
    await page.goto("/admin")

    const email = randomEmail()
    const password = randomPassword()
    const fullName = "Test User Admin"

    await page.getByRole("button", { name: "Add User" }).click()

    await page.getByPlaceholder("Email").fill(email)
    await page.getByPlaceholder("Full name").fill(fullName)
    await page.getByPlaceholder("Password").first().fill(password)
    await page.getByPlaceholder("Password").last().fill(password)

    await page.getByRole("button", { name: "Save" }).click()

    await expect(page.getByText("User created successfully")).toBeVisible()

    await expect(page.getByRole("dialog")).not.toBeVisible()

    const userRow = page.getByRole("row").filter({ hasText: email })
    await expect(userRow).toBeVisible()
  })

  test("Create an admin", async ({ page }) => {
    await page.goto("/admin")

    const email = randomEmail()
    const password = randomPassword()

    await page.getByRole("button", { name: "Add User" }).click()

    await page.getByPlaceholder("Email").fill(email)
    await page.getByPlaceholder("Password").first().fill(password)
    await page.getByPlaceholder("Password").last().fill(password)
    await page.getByRole("combobox", { name: "Role" }).click()
    await page.getByRole("option", { name: "Admin", exact: true }).click()
    await page.getByLabel("Is active?").check()

    await page.getByRole("button", { name: "Save" }).click()

    await expect(page.getByText("User created successfully")).toBeVisible()

    await expect(page.getByRole("dialog")).not.toBeVisible()

    const userRow = page.getByRole("row").filter({ hasText: email })
    await expect(userRow.getByText("Admin", { exact: true })).toBeVisible()
  })

  test("Edit a user successfully", async ({ page }) => {
    await page.goto("/admin")

    const email = randomEmail()
    const password = randomPassword()
    const originalName = "Original Name"
    const updatedName = "Updated Name"

    await page.getByRole("button", { name: "Add User" }).click()
    await page.getByPlaceholder("Email").fill(email)
    await page.getByPlaceholder("Full name").fill(originalName)
    await page.getByPlaceholder("Password").first().fill(password)
    await page.getByPlaceholder("Password").last().fill(password)
    await page.getByRole("button", { name: "Save" }).click()

    await expect(page.getByText("User created successfully")).toBeVisible()
    await expect(page.getByRole("dialog")).not.toBeVisible()

    const userRow = page.getByRole("row").filter({ hasText: email })
    await userRow.getByRole("button").click()

    await page.getByRole("menuitem", { name: "Edit User" }).click()

    await page.getByPlaceholder("Full name").fill(updatedName)
    await page.getByRole("combobox", { name: "Role" }).click()
    await page.getByRole("option", { name: "Manager", exact: true }).click()
    await page.getByRole("button", { name: "Save" }).click()

    await expect(page.getByText("User updated successfully")).toBeVisible()
    await expect(page.getByText(updatedName)).toBeVisible()
    await expect(userRow.getByText("Manager", { exact: true })).toBeVisible()
  })

  test("Delete a user successfully", async ({ page }) => {
    await page.goto("/admin")

    const email = randomEmail()
    const password = randomPassword()

    await page.getByRole("button", { name: "Add User" }).click()
    await page.getByPlaceholder("Email").fill(email)
    await page.getByPlaceholder("Password").first().fill(password)
    await page.getByPlaceholder("Password").last().fill(password)
    await page.getByRole("button", { name: "Save" }).click()

    await expect(page.getByText("User created successfully")).toBeVisible()

    await expect(page.getByRole("dialog")).not.toBeVisible()

    const userRow = page.getByRole("row").filter({ hasText: email })
    await userRow.getByRole("button").click()

    await page.getByRole("menuitem", { name: "Delete User" }).click()

    await page.getByRole("button", { name: "Delete" }).click()

    await expect(
      page.getByText("The user was deleted successfully"),
    ).toBeVisible()

    await expect(
      page.getByRole("row").filter({ hasText: email }),
    ).not.toBeVisible()
  })

  test("Cancel user creation", async ({ page }) => {
    await page.goto("/admin")

    await page.getByRole("button", { name: "Add User" }).click()
    await page.getByPlaceholder("Email").fill("test@example.com")

    await page.getByRole("button", { name: "Cancel" }).click()

    await expect(page.getByRole("dialog")).not.toBeVisible()
  })

  test("Email is required and must be valid", async ({ page }) => {
    await page.goto("/admin")

    await page.getByRole("button", { name: "Add User" }).click()

    await page.getByPlaceholder("Email").fill("invalid-email")
    await page.getByPlaceholder("Email").blur()

    await expect(page.getByText("Invalid email address")).toBeVisible()
  })

  test("Password must be at least 8 characters", async ({ page }) => {
    await page.goto("/admin")

    await page.getByRole("button", { name: "Add User" }).click()

    await page.getByPlaceholder("Email").fill(randomEmail())
    await page.getByPlaceholder("Password").first().fill("short")
    await page.getByPlaceholder("Password").last().fill("short")
    await page.getByRole("button", { name: "Save" }).click()

    await expect(
      page.getByText("Password must be at least 8 characters"),
    ).toBeVisible()
  })

  test("Passwords must match", async ({ page }) => {
    await page.goto("/admin")

    await page.getByRole("button", { name: "Add User" }).click()

    await page.getByPlaceholder("Email").fill(randomEmail())
    await page.getByPlaceholder("Password").first().fill(randomPassword())
    await page.getByPlaceholder("Password").last().fill("different12345")
    await page.getByPlaceholder("Password").last().blur()

    await expect(page.getByText("The passwords don't match")).toBeVisible()
  })
})

test.describe("Role-based page access", () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test("Member is redirected from Users and Metrics and stays signed in", async ({
    page,
  }) => {
    const email = randomEmail()
    const password = randomPassword()

    await createUser({ email, password })
    await logInUser(page, email, password)

    for (const path of ["/admin", "/metrics"]) {
      await page.goto(path)
      await expect(page).toHaveURL("/")
      await expect(page.getByTestId("user-menu")).toBeVisible()
    }

    await expect(page.getByRole("link", { name: "Metrics" })).toHaveCount(0)
    await page.goto("/settings")
    await expect(page.getByRole("tab", { name: "My profile" })).toBeVisible()
    await expect(page.getByRole("tab", { name: "Danger zone" })).toBeVisible()
  })

  test("Admin can access Users and Metrics", async ({ page }) => {
    await logInUser(page, firstSuperuser, firstSuperuserPassword)

    await page.goto("/admin")

    await expect(page.getByRole("heading", { name: "Users" })).toBeVisible()
    await page.getByRole("link", { name: "Metrics" }).click()
    await expect(page.getByText("Total users", { exact: true })).toBeVisible()
  })

  test("Demotion keeps the session and deactivation ends it", async ({
    page,
  }) => {
    const email = randomEmail()
    const password = randomPassword()
    const { data: token } = await LoginService.loginAccessToken({
      body: { username: firstSuperuser, password: firstSuperuserPassword },
    })
    const { data: actor } = await UsersService.createUser({
      auth: token.access_token,
      body: { email, password, is_active: true, role: "admin" },
    })
    await logInUser(page, email, password)
    const sessionToken = await page.evaluate(() =>
      localStorage.getItem("access_token"),
    )
    expect(sessionToken).toBeTruthy()

    await page.goto("/admin")
    await page.getByRole("button", { name: "Add User" }).click()
    const dialog = page.getByRole("dialog", { name: "Add User" })
    const newPassword = randomPassword()
    await dialog.getByPlaceholder("Email").fill(randomEmail())
    await dialog.getByPlaceholder("Password").first().fill(newPassword)
    await dialog.getByPlaceholder("Password").last().fill(newPassword)

    await UsersService.updateUser({
      auth: token.access_token,
      path: { user_id: actor.id },
      body: { role: "manager" },
    })
    const forbidden = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/users/") &&
        response.request().method() === "POST" &&
        response.status() === 403,
    )
    await dialog.getByRole("button", { name: "Save" }).click()
    await forbidden

    await expect(page).toHaveURL("/admin")
    await expect(page.getByTestId("user-menu")).toBeVisible()
    await expect(page.getByRole("row").filter({ hasText: email })).toBeVisible()
    await expect(page.getByRole("button", { name: "Add User" })).toHaveCount(0)
    await expect(
      page.getByRole("columnheader", { name: "Actions" }),
    ).toHaveCount(0)

    await page.getByRole("link", { name: "Metrics" }).click()
    await expect(page.getByText("Total users", { exact: true })).toBeVisible()
    expect(
      await page.evaluate(() => localStorage.getItem("access_token")),
    ).toBe(sessionToken)
    await page.getByRole("link", { name: "Dashboard" }).click()
    await expect(page).toHaveURL("/")

    await UsersService.updateUser({
      auth: token.access_token,
      path: { user_id: actor.id },
      body: { is_active: false },
    })
    const unauthorized = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/users/me") &&
        response.status() === 401,
    )
    await page.evaluate(() => {
      window.dispatchEvent(new Event("visibilitychange"))
    })
    await unauthorized
    await expect(page).toHaveURL("/login")
    await expect(page.getByText("Your account is inactive.")).toBeVisible()
    expect(
      await page.evaluate(() => localStorage.getItem("access_token")),
    ).toBeNull()
  })
})
