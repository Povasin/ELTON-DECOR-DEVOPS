import { expect, test } from "vitest"

test("demonstrates that CI detects a failed assertion", () => {
  expect("actual").toBe("expected")
})
