import { assertEquals, assertThrows } from "@std/assert";
import { ValidationError } from "@cliffy/command";
import { validateEmail } from "./validateEmail.ts";

Deno.test("validateEmail - accepts strings with one @ and characters on each side", () => {
  for (const email of ["a@b", "user@example.com", "first.last+tag@sub.example.co.uk"]) {
    assertEquals(validateEmail({ value: email }), email);
  }
});

Deno.test("validateEmail - rejects invalid email addresses", () => {
  for (
    const invalid of [
      "",
      "--invalid",
      "-v",
      "notanemail",
      "@",
      "@example.com",
      "user@",
      "a@b@c",
      "a@@b",
    ]
  ) {
    assertThrows(
      () => validateEmail({ value: invalid }),
      ValidationError,
      `"${invalid}" is not a valid email address.`,
    );
  }
});
