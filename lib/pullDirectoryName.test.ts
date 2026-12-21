import { assertEquals } from "@std/assert";
import { getPullDirectoryName } from "./pullDirectoryName.ts";

Deno.test("getPullDirectoryName keeps an ordinary name", () => {
  assertEquals(getPullDirectoryName("my glue.ts", "d_1a2b"), "my glue.ts-d_1a2b");
});

Deno.test("getPullDirectoryName turns a relative path into one directory name", () => {
  assertEquals(getPullDirectoryName("../../outside", "d_1a2b"), ".._.._outside-d_1a2b");
});

Deno.test("getPullDirectoryName turns an absolute path into one directory name", () => {
  assertEquals(getPullDirectoryName("/tmp/outside", "d_1a2b"), "_tmp_outside-d_1a2b");
  assertEquals(getPullDirectoryName("C:\\outside", "d_1a2b"), "C__outside-d_1a2b");
});

Deno.test("getPullDirectoryName removes terminal control characters", () => {
  assertEquals(getPullDirectoryName("a\x1b[2Kb", "d_1a2b"), "a_[2Kb-d_1a2b");
});
